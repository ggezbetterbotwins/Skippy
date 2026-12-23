'use strict'
const {EventEmitter}=require('node:events')
const {performance}=require('node:perf_hooks')
class Bucket {
  constructor(capacity,rate) {
    this.capacity=capacity
    this.available=capacity
    this.rate=rate
    this.updated=performance.now()
  }
  take(amount=1){
    const now=performance.now()
    this.available=Math.min(this.capacity,this.available+(now-this.updated)*this.rate/1000)
    this.updated=now
    if(amount>this.available)return false
    this.available-=amount
    return true
  }
}

// secret-stream 6.x uses a 24-bit little-endian ciphertext length. Reject
// excessive declarations before the library allocates a reassembly buffer.
class BoundedStream extends EventEmitter {
  constructor(raw){
    super()
    this.raw=raw
    this.header=Buffer.alloc(3)
    this.offset=0
    this.remaining=0
    this.frames=new Bucket(350,150)
    this.bytes=new Bucket(18000000,1500000)
    for(const event of ['drain','end','error','close'])raw.on(event,(...args)=>this.emit(event,...args))
    raw.on('data',data=>this.parse(data))
  }
  parse(data){
    if(this.closed)return
    if(!this.bytes.take(data.length))return this.destroy()
    let pos=0
    while(pos<data.length && !this.closed){
      if(this.remaining===0) {
        while(pos<data.length && this.offset<3)this.header[this.offset++]=data[pos++]
        if(this.offset!==3)return
        this.remaining=this.header.readUIntLE(0,3)
        this.offset=0
        // The pinned host may coalesce its welcome and the first history photo
        // in one read. Inbound guests still need a redeemed invitation first.
        const pinned=this.link?.initiator && this.link.verified && this.link.expected===this.link.id
        const max=this.link?.ready || pinned ? 1500100 : 8192
        if(!this.remaining || this.remaining>max || !this.frames.take())return this.destroy()
        this.emit('data',this.header)
      }
      const n=Math.min(this.remaining,data.length-pos)
      if(n)this.emit('data',data.subarray(pos,pos+n))
      this.remaining-=n
      pos+=n
    }
  }
  write(bytes){return this.raw.write(bytes)}
  end(){this.raw.end()}
  resume(){this.raw.resume()}
  pause(){this.raw.pause()}
  destroy(err){this.closed=true;this.raw.destroy(err)}
}
module.exports={Bucket,BoundedStream}
