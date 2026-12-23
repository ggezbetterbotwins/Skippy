'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {setTimeout:sleep}=require('node:timers/promises')
const {Room}=require('../desktop/room.cjs')
const {Receiver}=require('../desktop/invites.cjs')

test('a live Stage repairs a failed relay, preserves photos, then replaces its host',async t=>{
 const n=process.env.SKIPPY_DEEP_TEST==='yes'?55:18
 const a=new Room({name:'Host',room:'Relay test',mode:'open',seats:n,port:45282,avatar:1})
 const rooms=[a]
 const live=()=>rooms.filter(r=>!r.closed)
 const by=id=>rooms.find(r=>r.id===id)
 const failures=[]
 t.after(()=>rooms.forEach(r=>r.close()))
 async function wait(fn,ms=16000){
   const until=Date.now()+ms
   while(!fn()){
     if(Date.now()>until){
       console.log('Connected',live().length,'waiting',live().filter(r=>r.stage.repair.pending||r.stage.repair.stranded).map(r=>r.me.name),'count',a.stage.count)
       assert.fail(String(fn))
     }
     await sleep(20)
   }
 }
 a.post('Keep this photo','data:image/jpeg;base64,/9j/AAAA')
 for(let i=1;i<n;i++){
   if(i>=11)await sleep(550)
   const receiver=new Receiver()
   const b=new Room({code:await a.invite(receiver.request),avatar:1,port:0,name:'Guest '+i},receiver)
   b.on('failure',why=>failures.push(why))
   rooms.push(b)
   await wait(()=>!!b.history.length)
 }
 for(const r of rooms){
   r.setVoice(true,false)
   r.heard=0
   r.on('audio',()=>r.heard++)
 }
 const interval=setInterval(()=>{for(const r of live())r.audio(Buffer.alloc(640,1))},20)
 t.after(()=>clearInterval(interval))
 const ready=()=>live().every(r=>!r.stage.repair.pending&&r.stage.repair.prepared)&&a.stage.count===live().length
 await wait(ready)
 const edge=rooms[7],peer=by(edge.stage.parent),old=edge.links.get(peer.id)
 old.close()
 await wait(()=>edge.links.has(peer.id)&&edge.links.get(peer.id)!==old&&ready())
 assert.equal(edge.stage.parent,peer.id)
 assert.equal(peer.links.get(edge.id).intent,'resume')
 console.log('Re-established a broken authenticated circuit without changing parent')
 let remaining=n
 async function remove(relay){
   const nominee=relay.stage.repair.sent.next.id
   const next=by(nominee)
   assert.ok(next.stage.repair.offers.has(relay.id))
   const upstream=by(relay.stage.parent)
   console.log('Removing',relay.me.name,'children',relay.stage.children().length,'subtree',relay.stage.count)
   relay.net.close()
   relay.close()
   remaining--
   await wait(()=>next.stage.parent===upstream.id&&ready())
   assert.equal(live().length,remaining)
   assert.equal(live().reduce((n,r)=>n+r.stage.children().length,0),remaining-1)
   a.post('Still here '+remaining)
   for(const r of live())r.heard=0
   await wait(()=>live().every(r=>r.heard>=8&&r.history.at(-1)?.text==='Still here '+remaining))
   for(const r of live()){
     assert.ok(r.me.voice&&!r.me.muted)
     assert.equal(r.history[0].photo,'data:image/jpeg;base64,/9j/AAAA')
   }
 }
 const heavy=live().filter(r=>r!==a&&r!==peer).sort((a,b)=>b.stage.count-a.stage.count)[0]
 await remove(heavy)
 if(n>40)await remove(live().find(r=>r!==a&&r.stage.parent!==a.id&&r.stage.children().length))
 else await remove(live().find(r=>r!==a&&r.stage.children().length))
 const next=a.stage.continuity.plan.next.id
 a.close()
 await wait(()=>live().every(r=>r.host===next))
 assert.equal(live().length,remaining-1)
 assert.deepEqual(failures,[])
 for(const r of live())r.heard=0
 await wait(()=>live().every(r=>r.heard>=8&&r.history[0].photo))
})
