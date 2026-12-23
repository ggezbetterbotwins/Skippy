'use strict'
// A symmetric mix-minus tree. Every edge carries at most one 20 ms sum in
// each direction. Excluding that edge's input prevents digital feedback.
// 16 kHz mono. Signed 8-bit samples with one shared scale per block.
const crypto=require('hypercore-crypto')
const {performance}=require('node:perf_hooks')
const samples=320, header=10, frameSize=header+samples
function sum(inputs){
  const pcm=new Float64Array(samples)
  let n=0
  for(const frame of inputs){
    n+=frame.n
    for(let i=0;i<samples;i++)pcm[i]+=frame.pcm[i]
  }
  return {pcm,n}
}
function minus(total,excluded){
  const n=total.n-(excluded?.n||0)
  if(!n)return null
  if(!excluded)return total
  const pcm=new Float64Array(samples)
  for(let i=0;i<samples;i++)pcm[i]=total.pcm[i]-excluded.pcm[i]
  return {pcm,n}
}
function pack(frame,seq){
  const out=Buffer.alloc(frameSize)
  out.writeUInt32BE(seq,0)
  out.writeUInt16BE(frame.n|(frame.hostTalking?0x8000:0),4)
  let peak=0
  for(let i=0;i<samples;i++)peak=Math.max(peak,Math.abs(frame.pcm[i]))
  peak=Math.max(0.00001,Math.min(frame.n,peak))
  out.writeFloatBE(peak,6)
  const scale=127/peak
  for(let i=0;i<samples;i++)out[header+i]=Math.round(Math.max(-127,Math.min(127,frame.pcm[i]*scale)))
  return out
}
function unpack(bytes,max){
  if(bytes.length!==frameSize)return
  const n=bytes.readUInt16BE(4)&0x7fff,peak=bytes.readFloatBE(6)
  if(n<1||n>max||!(peak>0&&peak<=n))return
  const pcm=new Float32Array(samples)
  for(let i=0;i<samples;i++)pcm[i]=bytes.readInt8(header+i)*(peak/127)
  return {pcm,n,hostTalking:!!(bytes[4]&128)}
}
function playback(frame){
  const bytes=Buffer.alloc(samples*2)
  const scale=24576/Math.sqrt(frame.n)
  for(let i=0;i<samples;i++)bytes.writeInt16LE(Math.round(Math.max(-32767,Math.min(32767,frame.pcm[i]*scale))),i*2)
  return bytes
}
const signed=(r,to,data)=>Buffer.concat([Buffer.from('skippy/mix/1/'+r.roomId+'/'+to+'/'),data])
class Mixer {
  constructor(stage){
    this.stage=stage
    this.r=stage.r
    this.queue=new Map()
    this.pending=new Map()
    this.recent=[]
    this.seq=0
    this.inbound=0
    this.dropped=0
  }
  enqueue(id,frame){
    if(!this.queue.has(id))this.queue.set(id,[])
    const frames=this.queue.get(id)
    // Onion circuits can deliver multiple authenticated packets in one
    // read. Absorb short bursts, while limiting delay accumulated at relays.
    const remote=id!==this.r.id
    const limit=remote&&this.r.private?(this.stage.children().length>0&&this.stage.grant.capacity>2?14:28):5
    if(remote)this.inbound++
    if(frames.length>=limit){
      if(remote)this.dropped+=frames.length-limit+1
      frames.splice(0,frames.length-limit+1)
    }
    frames.push(frame)
    if(!this.timer){
      this.next=performance.now()+8
      this.timer=setTimeout(()=>this.tick(),8)
    }
  }
  local(bytes){
    if(bytes.length!==samples*2)return
    const raw=Buffer.from(bytes)
    const pcm=new Float32Array(samples)
    for(let i=0;i<samples;i++)pcm[i]=raw.readInt16LE(i*2)/32768
    const hostTalking=!!(this.stage.isHost&&this.r.me.motion&&pcm.some(x=>Math.abs(x)>.025))
    this.enqueue(this.r.id,{pcm,n:1,hostTalking})
  }
  accept(l,bytes){
    if(l.spare||(bytes.length!==64+frameSize&&(!l.batch||bytes.length!==64+frameSize*2)))return
    const body=bytes.subarray(64)
    const seq=body.readUInt32BE(0)
    if(seq<=(l.mixLast||0))return
    const max=l.id===this.stage.parent?this.stage.grant.capacity-1:l.budget
    if(!crypto.verify(signed(this.r,this.r.id,body),bytes.subarray(0,64),Buffer.from(l.id,'hex')))return
    const first=unpack(body.subarray(0,frameSize),max)
    if(!first)return
    if(body.length>frameSize){
      const second=unpack(body.subarray(frameSize),max)
      if(!second||body.readUInt32BE(frameSize)!==seq+1)return
      l.mixLast=seq+1
      this.enqueue(l.id,first)
      this.enqueue(l.id,second)
    }else{
      l.mixLast=seq
      this.enqueue(l.id,first)
    }
  }
  send(l,data){
    if(this.r.links.get(l.id)!==l||l.spare)return
    const sig=crypto.sign(signed(this.r,l.id,data),this.r.net.keys.secretKey)
    l.voice(Buffer.concat([Buffer.from([0]),sig,data]))
  }
  tick(){
    this.timer=null
    if(this.r.closed)return
    if(!this.queue.size&&!this.pending.size&&this.idle>=3)return
    this.idle=this.queue.size?0:(this.idle||0)+1
    const inputs=new Map()
    for(const [id,q] of this.queue){
      const f=q.shift()
      if(!q.length)this.queue.delete(id)
      if(id===this.r.id?this.r.me.voice&&!this.r.me.muted:this.r.links.has(id)&&!this.r.links.get(id).spare)
        inputs.set(id,f)
    }
    const total=sum(inputs.values())
    const hostTalking=!!inputs.get(this.stage.isHost?this.r.id:this.stage.parent)?.hostTalking
    if(this.r.me.voice){
      const own=minus(total,inputs.get(this.r.id))
      if(own){
        this.recent.push({at:performance.now(),n:own.n})
        if(this.recent.length>300)this.recent.shift()
        this.r.emit('audio','mix',playback(own),own.n,hostTalking?this.stage.root:undefined)
      }
    }
    this.seq++
    for(const l of this.r.links.values()){
      if(l.spare)continue
      const out=minus(total,inputs.get(l.id))
      if(!out||out.n>=this.stage.grant.capacity)continue
      out.hostTalking=l.batch&&hostTalking&&l.id!==this.stage.parent
      const data=pack(out,this.seq)
      if(!l.batch)this.send(l,data)
      else if(this.pending.has(l)){
        this.send(l,Buffer.concat([this.pending.get(l),data]))
        this.pending.delete(l)
      }else this.pending.set(l,data)
    }
    // Flush unpaired tails on the next clock edge, including the final
    // frame before silence. Never hold an unpaired block across a gap.
    for(const [l,block] of this.pending){
      if(block.readUInt32BE(0)===this.seq)continue
      this.pending.delete(l)
      this.send(l,block)
    }
    const now=performance.now()
    this.next=Math.max(this.next+20,now-40)
    this.timer=setTimeout(()=>this.tick(),Math.max(1,this.next-now))
  }
  stats(){
    const start=performance.now()-5000
    const recent=this.recent.filter(x=>x.at>=start)
    return {blocks:recent.length,peak:recent.reduce((n,x)=>Math.max(n,x.n),0)}
  }
  reset(){
    clearTimeout(this.timer)
    this.timer=null
    this.queue.clear()
    this.pending.clear()
    this.recent.length=0
  }
}
module.exports={Mixer,sum,minus,pack,unpack,playback,samples}
