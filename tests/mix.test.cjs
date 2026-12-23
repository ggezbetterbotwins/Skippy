'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {Mixer,sum,minus,pack,unpack,samples}=require('../desktop/mix.cjs')
const {quota}=require('../desktop/stage.cjs')
const Noise=require('@hyperswarm/secret-stream')
const {performance}=require('node:perf_hooks')

test('paired blocks verify before playback, ignore replays and flush an odd tail',t=>{
 const create=()=>{
   const keys=Noise.keyPair()
   const r={id:keys.publicKey.toString('hex'),net:{keys},links:new Map(),me:{voice:false,muted:true},roomId:'a'.repeat(64)}
   const mixer=new Mixer({r,grant:{capacity:3}})
   t.after(()=>mixer.reset())
   return mixer
 }
 const a=create(),b=create(),sent=[]
 const out={id:b.r.id,batch:true,voice:bytes=>sent.push(bytes.subarray(1))}
 const input={id:a.r.id,batch:true,budget:2}
 a.r.links.set(out.id,out)
 a.r.me={voice:true,muted:false}
 a.r.emit=()=>{}
 function tick(){clearTimeout(a.timer);a.tick()}
 a.local(Buffer.alloc(640,1));tick()
 assert.equal(sent.length,0)
 a.local(Buffer.alloc(640,2));tick()
 const invalid=Buffer.from(sent[0])
 invalid[invalid.length-1]^=1
 b.accept(input,invalid)
 assert.equal(b.queue.size,0)
 b.accept(input,sent[0]);b.accept(input,sent[0])
 assert.equal(b.queue.get(a.r.id).length,2)
 a.local(Buffer.alloc(640,3));tick();tick()
 assert.equal(sent.length,2)
 b.accept(input,sent[1])
 assert.equal(b.queue.get(a.r.id).length,3)
})

test('profile animation requires bounded frame durations and a local thumbnail',()=>{
 const {valid}=require('../desktop/profile.cjs')
 const profile={avatar:0,name:'Guest',picture:'data:image/jpeg;base64,/9j/AAAA',motion:[120,120]}
 assert.ok(valid(profile))
 for(const motion of [[1],[-1,80],Array(17).fill(60),[80,4000],[NaN,80],'url']){
   assert.ok(!valid({...profile,motion}))
 }
 assert.ok(!valid({...profile,picture:'https://test.invalid/pic.gif'}))
})

test('mix-minus excludes the receiving branch, preserves concurrent signals and rejects invalid blocks',()=>{
 const tone=n=>({pcm:Float32Array.from({length:samples},(_,i)=>Math.sin(i*n/8)*0.1),n:1})
 const frames=[tone(1),tone(2),tone(3)]
 const others=minus(sum(frames),frames[1])
 const raw=pack(others,1)
 const out=unpack(raw,2)
 assert.equal(out.n,2)
 for(let i=0;i<samples;i++)assert.ok(Math.abs(out.pcm[i]-frames[0].pcm[i]-frames[2].pcm[i])<0.001)
 assert.equal(unpack(raw,1),undefined)
 raw.writeFloatBE(NaN,6)
 assert.equal(unpack(raw,2),undefined)
 assert.equal(minus(frames[0],frames[0]),null)
})

test('synchronous round simulation of concurrent microphones, hop signatures, mix-minus and replay protection',()=>{
 const size=process.env.SKIPPY_SCALE_TEST==='yes'?12001:43
 const nodes=[],packets=[]
 let depth=0,checked=0
 function build(n,parent,level){
   depth=Math.max(depth,level)
   const keys=Noise.keyPair()
   const r={id:keys.publicKey.toString('hex'),net:{keys},links:new Map(),me:{voice:true,muted:false},
     roomId:'c'.repeat(64),emit:(type,id,bytes)=>{
       assert.equal(type,'audio')
       assert.equal(id,'mix')
       r.played=bytes.readInt16LE(0)
     }}
   const stage={r,parent:parent?.r.id,grant:{capacity:size}}
   const m=new Mixer(stage)
   nodes.push(m)
   if(parent){
     const down={id:r.id,budget:n},up={id:parent.r.id}
     const send=(to,link,data)=>packets.push([to,link,data.subarray(1)])
     down.voice=data=>send(m,up,data)
     up.voice=data=>send(parent,down,data)
     r.links.set(up.id,up)
     parent.r.links.set(down.id,down)
   }
   for(let i=0;i<6;i++)if(quota(n,i))build(quota(n,i),m,level+1)
 }
 build(size,null,0)
 const pcm=Buffer.alloc(samples*2)
 for(let i=0;i<samples;i++)pcm.writeInt16LE(48,i*2)
 const now=performance.now()
 const rounds=2*depth+1
 try{
   for(let k=0;k<rounds;k++){
     for(const m of nodes){
       m.local(pcm)
       clearTimeout(m.timer)
       m.tick()
     }
     assert.equal(packets.length,2*(size-1))
     for(const [to,link,data] of packets){
       if(!checked){
         const bad=Buffer.from(data)
         bad[bad.length-1]^=1
         to.accept(link,bad)
         assert.ok(!to.queue.has(link.id))
       }
       to.accept(link,data)
       if(!checked)to.accept(link,data)
       assert.equal(to.queue.get(link.id)?.length,1)
       checked++
     }
     packets.length=0
   }
   const expected=Math.round(36*Math.sqrt(size-1))
   for(const node of nodes){
     assert.ok(Math.abs(node.r.played-expected)<=1)
     assert.equal([...node.queue.values()].reduce((s,q)=>s+q[0].n,0),size-1)
   }
   console.log('Concurrent mics',nodes.length,'rounds',rounds,'verified packets',checked,
     'other voices per mix',size-1,'elapsed ms',Math.round(performance.now()-now))
 }finally{for(const node of nodes)node.reset()}
})
