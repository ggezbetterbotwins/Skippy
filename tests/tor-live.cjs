'use strict'
// Explicit opt-in only. This contacts real Tor relays and uses two onion services.
const assert=require('node:assert/strict')
const path=require('node:path')
const {setTimeout:sleep}=require('node:timers/promises')
const {Room}=require('../desktop/room.cjs')
const {Receiver}=require('../desktop/invites.cjs')
const {onion}=require('../desktop/network.cjs')
async function run(){
 if(process.env.SKIPPY_LIVE_TEST!=='yes')throw Error('Live network test disabled')
 const rooms=[]
 const mixed=process.env.SKIPPY_OPEN_STAGE==='yes'
 const create=async(name,host)=>{
   const receiver=new Receiver()
   const r=new Room({name,avatar:1,network:'tor',room:'Synthetic',mode:mixed?'open':'call',seats:mixed?12001:8,
     code:await host?.invite(receiver.request)},receiver,path.resolve('.checks','tor-'+name))
   rooms.push(r)
   r.on('failure',why=>console.error(name,why))
   r.on('progress',status=>console.log(name,status))
   return r
 }
 async function wait(fn,ms=200000){
   const until=Date.now()+ms
   while(!fn()){
     if(rooms.some(r=>r.closed)||Date.now()>until)throw Error('Failed waiting for '+fn)
     await sleep(100)
   }
 }
 try{
   const a=await create('Alpha')
   await wait(()=>a.net.ready)
   console.log('Host service ready')
   a.post('synthetic history','data:image/jpeg;base64,/9j/AAAA')
   const b=await create('Bravo',a)
   await wait(()=>b.history.length===1 && a.links.size===1 && b.links.size===1,300000)
   for(const r of rooms){
     assert.ok(onion([...r.links.values()][0].to.host))
     assert.equal(r.net.server.address().address,'127.0.0.1')
     assert.equal(r.net.socket,undefined)
   }
   if(mixed){
     await wait(()=>a.stage.continuity.ready,60000)
     a.setVoice(true,false)
     b.setVoice(true,false)
     const counts=[0,0],lags=[[],[]],sent=[]
     const total=150
     rooms.forEach((r,i)=>r.on('audio',(id,chunk)=>{
       const seq=chunk.readInt16LE(0)/3-1
       if(id==='mix'&&chunk.length===640&&Number.isInteger(seq)&&sent[seq]){
         counts[i]++
         lags[i].push(Date.now()-sent[seq])
       }
     }))
     for(let i=0;i<total;i++){
       const block=Buffer.alloc(640)
       for(let j=0;j<320;j++)block.writeInt16LE((i+1)*4,j*2)
       sent.push(Date.now())
       a.audio(block);b.audio(block)
       await sleep(20)
     }
     for(let i=0;i<60&&counts.some(n=>n<total);i++)await sleep(100)
     const report=rooms.map((r,i)=>{
       const m=r.stage.mixer
       const delays=lags[i].sort((a,b)=>a-b)
       return {sent:total,verified:m.inbound,played:counts[i],dropped:m.dropped,p95ms:delays[Math.ceil(delays.length*.95)-1]}
     })
     console.log('Live Tor two open mics',JSON.stringify(report))
     a.close()
     for(let i=0;i<550&&b.host!==b.id;i++)await sleep(100)
     assert.equal(b.host,b.id)
     assert.equal(b.history[0].photo,'data:image/jpeg;base64,/9j/AAAA')
     assert.ok(b.me.voice&&!b.me.muted)
     console.log('PASS live Tor Open Stage handoff and synthetic photo retention')
     assert.ok(report.every(x=>x.played>=.95*total&&x.p95ms<=1000),'Tor media quality threshold missed')
     return
   }
   b.post('synthetic reply')
   await wait(()=>a.history.length===2,30000)
   a.setVoice(true,false); b.setVoice(true,true)
   await wait(()=>a.links.get(b.id).profile.voice && !b.links.get(a.id).profile.muted,30000)
   let count=0
   b.on('audio',()=>count++)
   for(let i=0;i<30;i++){a.audio(Buffer.from([0xf8,0xff,0xfe]));await sleep(20)}
   await wait(()=>count===30,30000)
   console.log('PASS live Tor onion-only links, history, messages, 30 voice packets')
   a.close()
   for(let i=0;i<550&&b.host!==b.id;i++)await sleep(100)
   assert.equal(b.host,b.id)
   console.log('PASS Tor handoff')
 }finally{rooms.forEach(r=>r.close())}
}
run().catch(e=>{console.error(e);process.exitCode=1})
