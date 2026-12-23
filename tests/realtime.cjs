'use strict'
// Wall-clock media, independent Node processes and real encrypted loopback
// sockets. No mocked routes, Tor, other computers or human audio.
const {fork}=require('node:child_process')
const {setTimeout:sleep}=require('node:timers/promises')
const {Room}=require('../desktop/room.cjs')
const {Receiver}=require('../desktop/invites.cjs')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const size=Number(process.env.SKIPPY_LOCAL_CALLERS||24)
const seconds=Number(process.env.SKIPPY_LOCAL_SECONDS||10)
assert.ok(Number.isInteger(size)&&size>=9&&size<=160)
assert.ok(Number.isInteger(seconds)&&seconds>=6&&seconds<=120)
function sample(i){
 const pcm=Buffer.alloc(640)
 for(let j=0;j<320;j++)pcm.writeInt16LE(Math.round(1000*Math.sin((3+i)*Math.PI*2*j/320)),j*2)
 return pcm
}
async function worker(){
 const clients=[],receivers=new Map()
 let host
 async function run({action,i,request,code,start}){
   if(action==='key'){
     const key=new Receiver()
     receivers.set(i,key)
     return key.request
   }
   if(action==='ticket')return host.invite(request)
   if(action==='join'){
     const r=new Room({name:'Audio '+i,room:'Loopback',avatar:i%6,mode:'open',seats:size,port:i===0?45285:0,code},receivers.get(i))
     const stat={sent:0,output:0,contributions:0,longest:0,last:0,closed:false}
     clients.push({r,stat,pcm:sample(i)})
     if(i===0)host=r
     else await once(r,'state',{signal:AbortSignal.timeout(12000)})
     receivers.get(i)?.destroy()
     receivers.delete(i)
     r.setVoice(true,false)
     r.on('audio',(_,payload,count)=>{
       const now=Date.now()
       if(now<stat.start||now>=stat.end||!stat.start)return
       assert.equal(payload.length,640)
       stat.output++
       stat.longest=Math.max(stat.longest,now-(stat.last||stat.start))
       stat.last=now
       stat.contributions+=count
     })
     return true
   }
   if(action==='ready')return {members:host.stage.count,ready:host.stage.continuity.ready}
   if(action==='start'){
     const end=start+seconds*1000
     for(const {stat} of clients)Object.assign(stat,{start,end})
     let due=start-2000
     function step(){
       const now=Date.now()
       if(now>=end)return
       if(now>=due){
         for(const {r,stat,pcm} of clients){
           if(now>=start)stat.sent++
           r.audio(pcm)
         }
         due+=20
         if(now>due+80)due=now+20
       }
       setTimeout(step,Math.max(1,due-Date.now()-1))
     }
     step()
     return true
   }
   if(action==='collect')return clients.map(({r,stat})=>({...stat,closed:r.closed,longest:Math.max(stat.longest,stat.end-stat.last)}))
   if(action==='close'){clients.forEach(c=>c.r.close());return true}
 }
 process.on('message',async msg=>{
   try{process.send({id:msg.id,value:await run(msg)})}
   catch(e){process.send({id:msg.id,error:e.message})}
 })
 process.once('disconnect',()=>process.exit(0))
}
async function test(){
 let seq=0
 const workers=Array.from({length:Math.min(size,6)},()=>{
   const proc=fork(__filename,['worker'],{stdio:['ignore','inherit','inherit','ipc']})
   const pending=new Map()
   proc.on('message',m=>{pending.get(m.id)?.(m);pending.delete(m.id)})
   return {proc,call:msg=>new Promise((resolve,reject)=>{
     const id=++seq,timer=setTimeout(()=>reject(Error('Timeout '+msg.action)),22000)
     pending.set(id,m=>{clearTimeout(timer);if(m.error)reject(Error(m.error));else resolve(m.value)})
     proc.send({...msg,id})
   })}
 })
 try{
   const host=workers[0]
   await host.call({action:'join',i:0})
   for(let i=1;i<size;i++){
     if(i>10)await sleep(550)
     const w=workers[i%workers.length]
     const request=await w.call({action:'key',i})
     const code=await host.call({action:'ticket',request})
     await w.call({action:'join',i,code})
   }
   let ready
   for(let n=0;n<100;n++){
     ready=await host.call({action:'ready'})
     if(ready.ready&&ready.members===size)break
     await sleep(200)
   }
   assert.deepEqual(ready,{members:size,ready:true})
   const start=Date.now()+3000
   await Promise.all(workers.map(w=>w.call({action:'start',start})))
   await sleep(seconds*1000+3300)
   const all=(await Promise.all(workers.map(w=>w.call({action:'collect'})))).flat()
   const target=seconds*50
   const minimum=k=>Math.min(...all.map(x=>x[k]))
   const stats={callers:all.length,seconds,closed:all.filter(s=>s.closed).length,
     targetPerCaller:target,minSent:minimum('sent'),minPlaybackBlocks:minimum('output'),
     maxOutputGapMs:Math.max(...all.map(x=>x.longest)),minInputCoveragePct:+(100*minimum('contributions')/(target*(size-1))).toFixed(2)}
   console.log(JSON.stringify(stats))
   assert.ok(stats.closed===0&&stats.minSent>=target*.98&&stats.minPlaybackBlocks>=target*.95&&
     stats.maxOutputGapMs<250&&stats.minInputCoveragePct>=90,'Real-time acceptance threshold missed')
 }finally{
   await Promise.allSettled(workers.map(w=>w.call({action:'close'})))
   workers.forEach(w=>w.proc.disconnect())
 }
}
;(process.argv[2]==='worker'?worker():test()).catch(e=>{console.error(e);process.exitCode=1})
