const test=require('node:test')
const assert=require('node:assert/strict')
const {setTimeout:sleep}=require('node:timers/promises')
const {Stage,branches,quota}=require('../desktop/stage.cjs')
const {Room}=require('../desktop/room.cjs')
const {Receiver,Tickets,stageEnvelope}=require('../desktop/invites.cjs')
const {selectNetwork,virtualPort}=require('../desktop/network.cjs')
const {EventEmitter}=require('node:events')
const Noise=require('@hyperswarm/secret-stream')

async function wait(condition,ms=12000){
 const until=Date.now()+ms
 while(!condition()){
  if(Date.now()>until)assert.fail('Timeout '+condition)
  await sleep(20)
 }
}
test('stage guest checks the host pin before connecting to a delegated relay',()=>{
 const receiver=new Receiver(), net=selectNetwork('tor')
 const root='1'.repeat(64),relay='2'.repeat(64)
 const inner=new Tickets().issue(receiver.request,'tor','a'.repeat(56)+'.onion',virtualPort,relay,root)
 const code=stageEnvelope(receiver.request,root,inner)
 assert.ok(code.length<860)
 assert.equal(receiver.open(code,net).stage,root)
 assert.throws(()=>receiver.open(inner,net))
 assert.throws(()=>receiver.open(stageEnvelope(receiver.request,relay,inner),net))
 assert.throws(()=>new Receiver().open(code,net))
})
test('room limits and encrypted multi-hop stage, signed microphone, replay and teardown',async t=>{
 const rooms=[]
 t.after(()=>rooms.forEach(r=>r.close()))
 const options={avatar:0,name:'Host',room:'Stage',port:35218}
 assert.throws(()=>new Room({...options,mode:'stage',seats:20001}))
 assert.throws(()=>new Room({...options,seats:9}))
 const a=new Room({...options,mode:'stage',seats:13})
 rooms.push(a)
 a.post('Opening')
 const batch=[]
 for(let i=1;i<13;i++){
  if(i===7){
    for(let n=0;n<6;n++){
      const guest=new Receiver()
      batch.push([guest,await a.invite(guest.request)])
    }
    await assert.rejects(a.invite(new Receiver().request),/seat/i)
  }
  const [r,ticket]=batch.shift()||[new Receiver()]
  const code=ticket||await a.invite(r.request)
  const guest=new Room({name:'Guest '+i,avatar:2,port:0,code},r)
  rooms.push(guest)
  await wait(()=>guest.history.length===1)
 }
 await wait(()=>a.stage.count===13)
 assert.equal(a.links.size,6)
 await assert.rejects(a.invite(new Receiver().request),/seat/i)
 const b=rooms.at(-1), c=rooms[5]
 assert.notEqual(b.stage.parent,a.id)
 b.setVoice(true,true)
 c.setVoice(true,true)
 a.setVoice(true,false)
 assert.throws(()=>b.setVoice(true,false))
 const seen=[]
 b.on('audio',(_,x)=>seen.push(x.toString()))
 a.audio(Buffer.from('host'))
 await wait(()=>seen.length===1)
 assert.deepEqual(seen,['host'])
 b.stage.action()
 await wait(()=>a.stage.hands.has(b.id))
 a.stage.action(b.id)
 await wait(()=>rooms.every(r=>r.stage.grant.speaker.id===b.id))
 assert.throws(()=>a.setVoice(true,false))
 b.setVoice(true,false)
 const output=[]
 c.on('audio',(id,x)=>output.push([id,x.toString()]))
 const parent=b.links.get(b.stage.parent)
 const send=parent.voice
 let frame
 parent.voice=data=>{frame=Buffer.from(data);send(data)}
 b.audio(Buffer.from('guest'))
 await wait(()=>output.length===1)
 send(frame)
 frame[68]++
 send(frame)
 await sleep(140)
 assert.deepEqual(output,[[b.id,'guest']])
 a.stage.action(a.id)
 await wait(()=>b.me.muted)
 a.post('Closing')
 await wait(()=>rooms.every(r=>r.history.length===2))
 await wait(()=>a.stage.continuity.ready)
 const next=a.stage.continuity.plan.next.id
 a.close()
 await wait(()=>rooms.slice(1).every(r=>!r.closed&&r.host===next))
 const successor=rooms.find(r=>r.id===next)
 successor.post('Back')
 await wait(()=>rooms.slice(1).every(r=>r.history.length===3))
 await wait(()=>successor.stage.continuity.ready)
 const nominated=successor.stage.continuity.plan.next.id
 successor.net.close()
 successor.close()
 await wait(()=>rooms.filter(r=>r!==a&&r!==successor).every(r=>!r.closed&&r.host===nominated))
})
test('standby receipt tracks retained photos and another branch repairs an interrupted photo transfer',async t=>{
 const a=new Room({name:'A',avatar:0,port:35222,room:'Photos',mode:'open',seats:3})
 const rooms=[a]
 t.after(()=>rooms.forEach(r=>r.close()))
 for(const name of ['B','C']){
   const receiver=new Receiver()
   const b=new Room({name,avatar:1,port:0,code:await a.invite(receiver.request)},receiver)
   rooms.push(b)
   await wait(()=>!!b.roomId)
 }
 await wait(()=>a.stage.continuity.ready)
 const next=a.stage.continuity.plan.next.id
 const target=rooms.find(r=>r.id===next)
 const other=rooms.find(r=>r!==a&&r!==target)
 a.post('First photo','data:image/jpeg;base64,/9j/AAAA')
 assert.ok(!a.stage.continuity.ready)
 await wait(()=>a.stage.continuity.ready)
 assert.equal(target.history.length,1)
 const direct=a.links.get(next)
 const write=direct.write
 direct.write=p=>{if(p.type!=='post')write(p)}
 a.post('Second photo','data:image/jpeg;base64,/9j/BBBB')
 await wait(()=>other.history.length===2)
 assert.equal(target.history.length,1)
 assert.ok(!a.stage.continuity.ready)
 a.net.close()
 a.close()
 await wait(()=>target.host===next&&other.host===next&&target.history.length===2)
 assert.deepEqual(target.history,other.history)
 await wait(()=>target.stage.continuity.ready)
})
test('in-memory stage delivers every signed frame to every listener',()=>{
 const extended=process.env.SKIPPY_SCALE_TEST==='yes'
 const size=extended?12001:10001, frames=extended?50:1
 const keys=Noise.keyPair(), id=keys.publicKey.toString('hex')
 const root={id,roomId:'a'.repeat(64),room:'Simulation',me:{name:'Host',avatar:0},net:{keys},links:new Map()}
 const stage=new Stage(root,null,size)
 let listeners=0,maxDepth=0,delivered=0
 function build(parent,budget,depth){
   maxDepth=Math.max(maxDepth,depth)
   for(let i=0;i<branches;i++){
     const n=quota(budget,i)
     if(!n)continue
     const r=new EventEmitter()
     r.id=(++listeners).toString(16).padStart(64,'0')
     r.me={name:'Guest',avatar:0,voice:true}
     r.links=new Map()
     const s=new Stage(r,{id:parent.r.id,stage:id})
     s.budget=n
     assert.ok(s.authentic(stage.grant))
     s.apply(stage.grant)
     r.on('audio',()=>{delivered++})
     parent.r.links.set(r.id,{id:r.id,count:n,voice:data=>s.acceptAudio(null,data.subarray(1))})
     build(s,n,depth+1)
     assert.equal(s.count,n)
   }
 }
 build(stage,size,0)
 assert.equal(listeners,size-1)
 assert.equal(stage.count,size)
 const start=performance.now()
 for(let i=1;i<=frames;i++){
   stage.audio(Buffer.from([0xf8,0xff,0xfe]))
   assert.equal(delivered,i*(size-1))
 }
 console.log('Simulated listeners',listeners,'frames',frames,'deliveries',delivered,
   'depth',maxDepth,'downstream fanout',branches,'elapsed ms',Math.round(performance.now()-start))
})
