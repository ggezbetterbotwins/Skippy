'use strict'
const {MAX_CHARS}=require('./attachments.cjs')
const postType=type=>type==='post'||type==='history'||type==='replay'
const unit=32768
// One ordered media transfer per direction per authenticated link. Leave the
// stream available for voice, video and control between attachment slices.
class Transfers {
  constructor(tor,write,busy,close){
    this.write=write
    this.busy=busy
    this.close=close
    this.delay=tor?280:52
    this.queue=[]
    this.queued=0
  }
  enqueue(packet){
    const value=packet.item.photo
    const weight=value.length+24576
    if(this.queued+weight>28*1024*1024||this.queue.length>=220)return this.close()
    this.queue.push({packet,value,weight,offset:0,started:false})
    this.queued+=weight
    if(this.queue.length===1)this.pump()
  }
  pump(){
    while(this.queue.length&&!this.busy()){
      const current=this.queue[0]
      const {packet,value,weight,offset}=current
      if(value.length<=unit){
        this.write(Buffer.from(JSON.stringify(packet)))
      }else{
        if(!current.started){
          current.started=true
          this.write(Buffer.from(JSON.stringify({type:packet.type,mediaChars:value.length,item:{...packet.item,photo:''}})))
          if(this.busy())break
        }
        const count=Math.min(unit,value.length-offset)
        const part=Buffer.allocUnsafe(1+count)
        part[0]=2
        part.write(value.slice(offset,offset+count),1,count,'ascii')
        current.offset+=count
        this.write(part)
        if(current.offset<value.length)break
      }
      this.queued-=weight
      this.queue.shift()
      if(value.length>unit)break
    }
    if(this.queue.length)this.timer=setTimeout(()=>{
      try{this.pump()}catch{this.close()}
    },this.delay)
  }
  header(packet){
    if(this.incoming)throw Error('Overlapping posts')
    const n=packet.mediaChars
    if(n===undefined)return packet
    if(!Number.isSafeInteger(n)||n<=unit||n>MAX_CHARS||packet.item?.photo!==''||
       typeof packet.item.sig!=='string'||!/^[a-f0-9]{128}$/.test(packet.item.sig))throw Error('Invalid attachment header')
    this.incoming={packet,parts:[],remaining:n}
    this.deadline=setTimeout(this.close,300000)
  }
  part(bytes){
    const current=this.incoming
    if(!current||bytes.length!==1+Math.min(current.remaining,unit))throw Error('Invalid attachment chunk')
    current.parts.push(bytes.toString('latin1',1))
    current.remaining-=bytes.length-1
    if(current.remaining)return
    clearTimeout(this.deadline)
    this.incoming=null
    current.packet.item.photo=current.parts.join('')
    return current.packet
  }
  dispose(){
    clearTimeout(this.deadline)
    clearTimeout(this.timer)
    this.incoming=null
    this.queue.length=0
    this.queued=0
  }
}
module.exports={Transfers,postType}
