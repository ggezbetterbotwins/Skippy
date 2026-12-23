'use strict'
// A signed post keeps its original media string. Only the transport splits it.
// Validate both locally supplied files and received content before retention.
const MAX_FILE=8*1024*1024
const MAX_CHARS=4*Math.ceil(MAX_FILE/3)+32
const formats=new Map([
  ['image/jpeg','jpg'],['image/gif','gif'],['video/mp4','mp4'],['video/webm','webm']
])
const prefix=mime=>'data:'+mime+';base64,'
function gifOK(b){
  if(!['GIF87a','GIF89a'].includes(b.toString('latin1',0,6))||b.length<14)return false
  const w=b.readUInt16LE(6),h=b.readUInt16LE(8)
  if(!w||!h||w>4096||h>4096||w*h>4194304)return false
  const table=bits=>bits&128?6<<(bits&7):0
  let i=13+table(b[10]),frames=0
  while(i<b.length){
    const type=b[i++]
    if(type===0x3b)return frames>0&&i===b.length
    if(type===0x21)i++ // extension label, followed by length-prefixed sub-blocks
    else if(type===0x2c){
      if(i+10>b.length||++frames>500||frames*w*h>160000000)return false
      const x=b.readUInt16LE(i),y=b.readUInt16LE(i+2)
      const width=b.readUInt16LE(i+4),height=b.readUInt16LE(i+6)
      if(!width||!height||x+width>w||y+height>h)return false
      i+=10+table(b[i+8]) // descriptor, optional palette, LZW code size
    }else return false
    while(i<b.length&&b[i])i+=1+b[i]
    if(i>=b.length)return false
    i++
  }
  return false
}
function parseMedia(value){
  if(typeof value!=='string'||value.length>MAX_CHARS)return null
  const mime=[...formats.keys()].find(type=>value.startsWith(prefix(type)))
  if(!mime||mime==='image/jpeg'&&value.length>=1400000)return null
  const ascii=value.slice(prefix(mime).length)
  const bytes=Buffer.from(ascii,'base64')
  if(!bytes.length||bytes.length>MAX_FILE||bytes.toString('base64')!==ascii)return null
  let valid=false
  switch(mime){
    case 'image/jpeg':valid=bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;break
    case 'image/gif':valid=gifOK(bytes);break
    case 'video/mp4':
      valid=bytes.length>=16&&bytes.toString('latin1',4,8)==='ftyp'&&
        bytes.readUInt32BE(0)>=16&&bytes.readUInt32BE(0)<=bytes.length&&
        /^(isom|iso[2-9]|mp4[12]|avc1|M4V |MSNV|dash|mp71|cmf[cs])$/.test(bytes.toString('latin1',8,12))
      break
    case 'video/webm':
      valid=bytes.length>=16&&bytes.readUInt32BE(0)===0x1a45dfa3&&
        bytes.subarray(4,256).includes(Buffer.from([0x42,0x82,0x84,0x77,0x65,0x62,0x6d]))
      break
  }
  return valid?{mime,extension:formats.get(mime),bytes}:null
}
module.exports={MAX_CHARS,parseMedia}
