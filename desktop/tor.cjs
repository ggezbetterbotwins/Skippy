'use strict'
const fs=require('node:fs/promises')
const path=require('node:path')
const net=require('node:net')
const {spawn}=require('node:child_process')
const {randomBytes,createHash,createHmac,timingSafeEqual}=require('node:crypto')
const {setTimeout:sleep}=require('node:timers/promises')
const {once}=require('node:events')
const {createInterface}=require('node:readline')
const {onion,virtualPort}=require('./network.cjs')

const linux=process.platform==='linux'
const pins=linux?{
  'tor':'b552fc01a8d81f131b5f73cf3bbc88531fccc0af733ff5f18f309db7f688b742',
  'libcrypto.so.3':'5aeabfdc44a25644ba8aa1fca1195eb8d1ee5620dd997071de96e1e7c8e60323',
  'libevent-2.1.so.7':'d252ad9c63de5ac276bdcf73f466ecf6ce0b390f33c3d241b6a32ea4e2f59ef6',
  'libssl.so.3':'174da9f11040f8458da324dd9f12bd5580ac74106300b3fb37ac40ac429c3bcb'
}:{'tor.exe':'67a4e82af0ff88e04d0cda06d185ce9f140001f182d485295f6e0442925abf43'}
const loopback='127.0.0.1'

// One private Tor process per active profile. No system proxy, fallback or
// outside controller. Bootstrap remains disabled until authentication succeeds.
class TorService {
  constructor(directory,progress,failed) {
    this.dir=directory
    this.progress=progress
    this.failed=failed
    this.closed=false
  }

  async start(localPort,offline=false) {
    const vendor=path.join(__dirname,'..','vendor')
    const dir=path.join(vendor,linux?'linux-x64':'tor')
    const bin=path.join(dir,linux?'tor':'tor.exe')
    for(const [name,digest] of Object.entries(pins)){
      if(createHash('sha256').update(await fs.readFile(path.join(dir,name))).digest('hex')!==digest)
        throw Error('Tor verification failed')
    }
    await fs.mkdir(this.dir,{recursive:true,mode:0o700})
    if(this.closed) throw Error('Cancelled')
    const controlFile=path.join(this.dir,'controller-'+randomBytes(8).toString('hex'))
    const cookie=controlFile+'.cookie'
    this.temp=[controlFile,cookie]
    const args=[
      '--ignore-missing-torrc','-f',controlFile+'.empty',
      '--DataDirectory',this.dir,'--DisableNetwork','1',
      '--ControlPort','127.0.0.1:auto','--ControlPortWriteToFile',controlFile,
      '--CookieAuthentication','1','--CookieAuthFile',cookie,
      '--SocksPort','127.0.0.1:auto OnionTrafficOnly IsolateSOCKSAuth',
      '--GeoIPFile',path.join(vendor,'data','geoip'),'--GeoIPv6File',path.join(vendor,'data','geoip6'),
      '--SafeLogging','1','--AvoidDiskWrites','1','--Log','notice stdout',
      '--__OwningControllerProcess',String(process.pid)
    ]
    const env=linux?{LD_LIBRARY_PATH:dir,HOME:this.dir,LANG:'C',PATH:'/usr/bin:/bin'}:process.env
    const proc=this.proc=spawn(bin,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env})
    const lost=()=>{
      if(!this.closed) {
        this.close()
        this.failed('The private Tor connection stopped. No direct connection was attempted.')
      }
    }
    proc.on('error',lost)
    proc.once('exit',lost)
    // Keep diagnostics local and in memory. Never log controller secrets.
    const consume=buf=>{
      if(process.env.SKIPPY_TOR_DIAGNOSTICS==='1' && !process.versions.electron)
        process.stderr.write(buf.toString().replaceAll(this.dir,'[profile]'))
    }
    proc.stdout.on('data',consume)
    proc.stderr.on('data',consume)
    let auth,port
    for(let i=0;i<200 && !this.closed;i++) {
      try {
        const info=await fs.readFile(controlFile,'utf8')
        port=Number(info.match(/^PORT=127\.0\.0\.1:(\d+)/m)?.[1])
        auth=await fs.readFile(cookie)
        if(port && auth.length===32)break
      }catch{}
      await sleep(100)
    }
    if(this.closed || !port || auth?.length!==32)throw Error('Controller unavailable')
    const socket=this.control=net.connect({host:loopback,port})
    socket.on('error',lost)
    socket.on('close',lost)
    await once(socket,'connect')
    const lines=createInterface({input:socket,crlfDelay:Infinity})
    const iter=lines[Symbol.asyncIterator]()
    const cmd=async command=>{
      if(this.closed)throw Error('Tor stopped')
      socket.setTimeout(10000,()=>socket.destroy())
      socket.write(command+'\r\n')
      let reply=''
      try {
        for(;;) {
          const {value,done}=await iter.next()
          if(done || !/^250[ -]/.test(value) || reply.length>16384)
            throw Error('Tor rejected '+command.split(' ')[0])
          reply+=value.slice(4)+'\n'
          if(value[3]===' ')return reply
        }
      }finally{socket.setTimeout(0);socket.removeAllListeners('timeout')}
    }
    // SAFECOOKIE authenticates the controller and local daemon to each other.
    const nonce=randomBytes(32)
    const challenge=await cmd('AUTHCHALLENGE SAFECOOKIE '+nonce.toString('hex'))
    const m=/SERVERHASH=([0-9a-f]{64}) SERVERNONCE=([0-9a-f]{64})/i.exec(challenge)
    if(!m)throw Error('Control challenge failed')
    const mac=direction=>createHmac('sha256','Tor safe cookie authentication '+direction+' hash')
      .update(auth).update(nonce).update(Buffer.from(m[2],'hex')).digest()
    if(!timingSafeEqual(mac('server-to-controller'),Buffer.from(m[1],'hex')))throw Error('Untrusted Tor control port')
    await cmd('AUTHENTICATE '+mac('controller-to-server').toString('hex'))
    auth.fill(0)
    await cmd('TAKEOWNERSHIP')
    const reply=await cmd('ADD_ONION NEW:ED25519-V3 Flags=DiscardPK,MaxStreamsCloseCircuit MaxStreams=3 PoWDefensesEnabled=1 Port='+virtualPort+',127.0.0.1:'+localPort)
    this.host=reply.match(/ServiceID=([a-z2-7]{56})\n/)?.[1]+'.onion'
    if(!onion(this.host))throw Error('Invalid onion service')
    if(offline)return
    await cmd('SETCONF DisableNetwork=0')
    const listeners=await cmd('GETINFO net/listeners/socks')
    this.proxy=Number(listeners.match(/"127\.0\.0\.1:(\d+)"/)?.[1])
    if(!this.proxy)throw Error('Tor proxy unavailable')
    let previous=-1
    for(let i=0;i<240 && !this.closed;i++) {
      const status=await cmd('GETINFO status/bootstrap-phase')
      const progress=Number(status.match(/PROGRESS=(\d+)/)?.[1])
      if(progress===100)return
      if(progress!==previous && Number.isFinite(progress)){
        previous=progress
        this.progress('Connecting to Tor · '+progress+'%')
      }
      await sleep(1000)
    }
    throw Error('Tor bootstrap timed out')
  }

  close() {
    if(this.closed)return
    this.closed=true
    this.control?.destroy() // ephemeral service is bound to this control connection
    const proc=this.proc
    if(!proc)return
    const cleanup=()=>{for(const f of this.temp)fs.unlink(f).catch(()=>{})}
    if(proc.exitCode!==null || proc.signalCode!==null)cleanup()
    else {
      proc.once('exit',cleanup)
      if(!this.control)proc.kill()
      else setTimeout(()=>{if(proc.exitCode===null && proc.signalCode===null)proc.kill()},3000).unref()
    }
  }
}
module.exports={TorService}
