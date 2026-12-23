'use strict'
// Use tests/direct-isolated.sh. In a fresh Linux network namespace only lo exists.
const os=require('node:os')
const assert=require('node:assert/strict')
const {setTimeout:sleep}=require('node:timers/promises')
const {Room}=require('../desktop/room.cjs')
const {Receiver}=require('../desktop/invites.cjs')
const local='11.0.0.1'
assert.deepEqual(Object.keys(os.networkInterfaces()),['lo'])
assert.ok(os.networkInterfaces().lo.some(x=>x.address===local))
async function until(fn,ms=20000){
  const end=Date.now()+ms
  while(!fn()){if(Date.now()>end)throw Error('Timeout '+fn);await sleep(25)}
}
async function run(mode){
  const all=[]
  async function create(host){
    const receiver=new Receiver()
    const code=await host?.invite(receiver.request)
    const r=new Room({name:'Test '+all.length,avatar:1,network:'direct',publicIP:host?undefined:local,
      directConsent:true,port:host?0:45454,room:'Lab',mode,seats:mode==='call'?8:12001,code},receiver)
    all.push(r)
    await until(()=>r.roomId)
    assert.equal(r.address.host,local)
    return r
  }
  try{
    const a=await create()
    a.post('retained','data:image/jpeg;base64,/9j/AAAA')
    const b=await create(a),c=await create(a)
    if(a.stage)await until(()=>a.stage.continuity.ready)
    else await until(()=>all.every(r=>r.links.size===2))
    await until(()=>c.history.length===1)
    for(const r of all)r.setVoice(true,mode==='stage'&&r!==a)
    const heard=new Set(),seen=new Set()
    for(const r of [b,c]){
      r.on('audio',()=>heard.add(r.id))
      r.on('video',(id,kind,bytes)=>{if(id===a.id&&kind==='screen'&&bytes.length===32000)seen.add(r.id)})
    }
    for(let i=0;i<30;i++){
      a.audio(Buffer.alloc(mode==='open'?640:32,1))
      if(i%5===0)a.video.send('screen',Buffer.alloc(32000,1))
      await sleep(20)
    }
    await until(()=>heard.size===2&&seen.size===2)
    a.close()
    await until(()=>b.host!==a.id&&b.host===c.host)
    assert.equal(b.history[0].photo,c.history[0].photo)
    const d=await create(b.host===b.id?b:c)
    await until(()=>d.history.length===1)
    console.log('PASS direct',mode,'voice, video transport, photo, handoff and new invite')
  }finally{for(const r of all)r.close()}
}
;(async()=>{for(const mode of ['call','open','stage'])await run(mode)})().catch(err=>{console.error(err);process.exitCode=1})
