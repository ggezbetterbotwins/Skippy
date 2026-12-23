'use strict'
const crypto=require('hypercore-crypto')
const {Bucket}=require('./limits.cjs')
// Binary frames live only on authenticated links. Stage broadcasts also carry
// the current host's signature so intermediate relays cannot replace the image.
const kinds=['camera','screen']
const limit=98304
function validVP8(bytes){
  if(!(bytes instanceof Uint8Array)||bytes.length>limit)return false
  if(!bytes.length)return true // explicit stop
  if(bytes.length<3)return false
  if(bytes[0]&1)return true
  if(bytes.length<10||bytes[3]!==157||bytes[4]!==1||bytes[5]!==42)return false
  const w=(bytes[6]|bytes[7]<<8)&16383,h=(bytes[8]|bytes[9]<<8)&16383
  return w>0&&h>0&&w<=1280&&h<=720
}
function signed(room,packet){
  return Buffer.concat([Buffer.from('skippy/video/1/'+room.roomId+'/'),packet])
}
class Video {
  constructor(room){
    this.room=room
    this.seq=0
    this.out=new Bucket(65,40)
    this.bytes=new Bucket(500000,275000)
  }
  send(kind,bytes){
    const r=this.room,channel=kinds.indexOf(kind)
    if(r.closed||!r.roomId||channel<0||!validVP8(bytes)||(r.stage&&!r.stage.isHost))return
    if(bytes.length&&(!this.out.take()||!this.bytes.take(bytes.length)))return
    const header=Buffer.alloc(6)
    header[0]=1
    header[1]=channel
    header.writeUInt32BE(++this.seq,2)
    let packet=Buffer.concat([header,bytes])
    if(r.stage)packet=Buffer.concat([packet,crypto.sign(signed(r,packet),r.net.keys.secretKey)])
    for(const l of r.links.values())if(l.video&&!l.spare)l.voice(packet)
  }
  receive(l,packet){
    const r=this.room,s=r.stage
    if(!l.video||l.spare||s&&(s.isHost||l.id!==s.parent))return
    const size=packet.length-(s?64:0)
    if(size<6||size>limit+6||packet[0]!==1||packet[1]>1)return
    const data=packet.subarray(6,size)
    if(!validVP8(data))return
    const id=s?s.root:l.id
    const seq=packet.readUInt32BE(2)
    l.videoRate??=new Bucket(80,45)
    l.videoBytes??=new Bucket(700000,320000)
    if(!l.videoRate.take()||!l.videoBytes.take(size))return
    const state=s?this:l
    if(state.sender===id&&seq<=state.lastVideo)return
    if(s&&!crypto.verify(signed(r,packet.subarray(0,size)),packet.subarray(size),Buffer.from(id,'hex')))return
    state.sender=id
    state.lastVideo=seq
    if(s)for(const child of s.children())if(child.video)child.voice(packet)
    r.emit('video',id,kinds[packet[1]],data)
  }
}
module.exports={Video,validVP8}
