'use strict'
// Opt-in pair of real onion services. Use a fresh shared test directory.
// Only a public guest key, sealed invitation and timing markers use that directory.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:sleep}=require('node:timers/promises')
async function run(){
  const [role,shared,app]=process.argv.slice(2)
  if(process.env.SKIPPY_LIVE_TEST!=='yes'||!['host','guest'].includes(role)||!shared||!app)
    throw Error('Opt in and pass host or guest, shared directory and extracted resources/app path')
  const {Room}=require(path.resolve(app,'desktop/room.cjs'))
  const {Receiver}=require(path.resolve(app,'desktop/invites.cjs'))
  const {onion}=require(path.resolve(app,'desktop/network.cjs'))
  const host=role==='host'
  fs.mkdirSync(shared,{recursive:true,mode:0o700})
  const file=name=>path.join(shared,name)
  function signal(name,value='ok'){
    fs.writeFileSync(file(name+'.tmp'),value,{flag:'wx',mode:0o600})
    fs.renameSync(file(name+'.tmp'),file(name))
  }
  let room
  async function wait(fn,ms=320000){
    const until=Date.now()+ms
    while(!fn()){
      if(room?.closed||Date.now()>until)throw Error('Failed waiting for '+fn)
      await sleep(100)
    }
  }
  async function read(name){
    await wait(()=>fs.existsSync(file(name)))
    return fs.readFileSync(file(name),'utf8')
  }
  const receiver=new Receiver()
  const photo='data:image/jpeg;base64,/9j/AAAA'
  try{
    if(!host)signal('key',receiver.request)
    const code=host?undefined:await read('invite')
    room=new Room({name:host?'Alpha':'Bravo',avatar:1,network:'tor',room:'Interop',mode:'open',seats:12001,code},
      receiver,path.resolve('.checks','interop-tor-'+role))
    room.on('failure',why=>console.error(role,why))
    room.on('progress',status=>console.log(role,status))
    if(host){
      await wait(()=>room.net.ready)
      room.post('synthetic history',photo)
      signal('invite',await room.invite(await read('key')))
    }
    await wait(()=>room.links.size===1&&room.history[0]?.photo===photo)
    assert.ok(onion([...room.links.values()][0].to.host))
    assert.equal(room.net.server.address().address,'127.0.0.1')
    assert.equal(room.net.socket,undefined)
    room.setVoice(true,false)
    const seen=new Set()
    // Deterministic opaque payloads exercise the video transport only.
    // desktop.cjs separately checks actual VP8 capture, encoding and decoding.
    const pictures=new Set()
    room.on('video',(id,kind,block)=>{
      if(id===room.host&&block.length===1800&&block.equals(Buffer.alloc(1800,1)))
        pictures.add(kind)
    })
    room.on('audio',(id,block)=>{
      const seq=block.readInt16LE(0)/3
      if(id==='mix'&&block.length===640&&Number.isInteger(seq)&&seq>=1&&seq<=150)seen.add(seq)
    })
    if(host){
      await wait(()=>room.stage.continuity.ready,60000)
      await read('ready')
      signal('start')
    }else{
      signal('ready')
      await read('start')
    }
    for(let i=1;i<=150;i++){
      const block=Buffer.alloc(640)
      for(let j=0;j<320;j++)block.writeInt16LE(i*4,j*2)
      room.audio(block)
      if(host&&i%20===0)room.video.send(i%40===0?'camera':'screen',Buffer.alloc(1800,1))
      await sleep(20)
    }
    for(let i=0;i<60&&seen.size<150;i++)await sleep(100)
    console.log(process.platform,role,'received',seen.size,'of 150 unique synthetic audio blocks')
    if(host)await read('heard')
    else{
      for(let i=0;i<60&&pictures.size<2;i++)await sleep(100)
      signal('heard')
      await wait(()=>room.host===room.id,60000)
      assert.equal(room.history[0].photo,photo)
      assert.ok(room.me.voice&&!room.me.muted)
      assert.equal(pictures.size,2)
      console.log('PASS signed camera and screen payloads over Tor')
      console.log('PASS cross-platform host handoff with photo and voice retained')
    }
    assert.ok(seen.size>=143,'Playback below 95%')
  }finally{room?.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
