'use strict'
const net=require('node:net')
const {once}=require('node:events')
const Noise=require('@hyperswarm/secret-stream')
const {SocksClient}=require('socks')
const {randomBytes}=require('node:crypto')
const {TorService}=require('./tor.cjs')
const {virtualPort,onion}=require('./network.cjs')
const {secureLink}=require('./transport.cjs')
const {Bucket}=require('./limits.cjs')

// Deliberately separate from UDX: private mode cannot construct a UDP listener
// or pass a peer-controlled hostname to a system resolver.
class OnionTransport {
  constructor(network,accept,receive,disconnected,dir,progress,failed) {
    this.network=network
    this.keys=Noise.keyPair()
    this.id=this.keys.publicKey.toString('hex')
    this.live=new Set()
    this.pending=new Set()
    this.attempts=new Bucket(14,1)
    this.outgoing=new Bucket(10,0.5)
    this.port=virtualPort
    this.disconnected=disconnected
    this.receive=(l,p)=>{
      if(!l.ready && !l.initiator) {
        if(!onion(p?.service) || p.service===this.host)return l.close()
        const to={host:p.service,port:virtualPort}
        const rule=accept(to)
        if(!rule || (rule.expected && l.id!==rule.expected))return l.close()
        l.to=to
        l.intent=rule.intent
      }
      receive(l,p)
    }
    this.service=new TorService(dir,progress,failed)
    this.server=net.createServer(socket=>{
      if(!this.ready || this.closed || socket.remoteAddress!=='127.0.0.1' ||
          this.live.size>=12 || !this.attempts.take())return socket.destroy()
      socket.setNoDelay(true)
      secureLink.call(this,socket,0,{},false,null,null,()=>{})
    })
    this.server.maxConnections=12
    this.server.on('error',()=>failed('The private listener stopped.'))
    this.timer=setInterval(()=>{
      for(const l of this.live) if(!l.ready && Date.now()>l.until)l.close()
    },1000)
  }

  async start() {
    this.server.listen({host:'127.0.0.1',port:0,exclusive:true})
    await once(this.server,'listening')
    if(this.closed){this.server.close();return}
    await this.service.start(this.server.address().port)
    if(this.closed)return
    if(!onion(this.service.host) || !this.service.proxy)throw Error('Missing private route')
    this.host=this.service.host
    this.ready=true
  }

  async dial(to,expected,intent) {
    if(!this.ready || this.closed || !onion(to?.host) || to.host===this.host ||
       to.port!==virtualPort || this.pending.has(expected) || this.pending.size>=7 ||
       [...this.live].some(l=>l.id===expected || l.expected===expected) || !this.outgoing.take())return
    this.pending.add(expected)
    let socket
    try {
      // SOCKS domain destination, never a locally resolved hostname.
      const result=await SocksClient.createConnection({
        proxy:{host:'127.0.0.1',port:this.service.proxy,type:5,
          userId:randomBytes(16).toString('hex'),password:randomBytes(16).toString('hex')},
        command:'connect',destination:{host:to.host,port:virtualPort},timeout:35000
      })
      socket=result.socket
      if(this.closed || !this.ready)return socket.destroy()
      socket.setNoDelay(true)
      secureLink.call(this,socket,0,to,true,expected,intent,()=>{})
    }catch{socket?.destroy()}finally{this.pending.delete(expected)}
  }

  close(){
    if(this.closed)return
    this.closed=true
    this.ready=false
    clearInterval(this.timer)
    for(const l of this.live)l.close()
    this.server.close()
    this.service.close()
  }
}
module.exports={OnionTransport}
