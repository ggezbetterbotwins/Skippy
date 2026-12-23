// Decode inside the isolated renderer. Peers only receive the bounded JPEG
// sprite and frame durations, never the source GIF, path or comments.
type Decoder={
  tracks:{ready:Promise<void>,selectedTrack?:{frameCount:number}}
  decode(options:{frameIndex:number}):Promise<{image:VideoFrame}>
  close():void
}
type DecoderType=new(options:{type:string,data:ArrayBuffer,preferAnimation:boolean})=>Decoder

export async function gif(file:File){
  if(file.size>8_000_000)throw Error('Choose a GIF under 8 MB.')
  const data=await file.arrayBuffer()
  if(data.byteLength<13)throw Error('Invalid GIF.')
  const header=new DataView(data)
  const width=header.getUint16(6,true),height=header.getUint16(8,true)
  if(!width||!height||width>2048||height>2048)throw Error('Choose a GIF up to 2048 × 2048.')
  const DecoderClass=(window as unknown as {ImageDecoder:DecoderType}).ImageDecoder
  if(!DecoderClass)throw Error('GIF decoding is unavailable on this device.')
  const decoder=new DecoderClass({data,type:'image/gif',preferAnimation:true})
  const frames:HTMLCanvasElement[]=[]
  const times:number[]=[]
  try{
    await decoder.tracks.ready
    const n=decoder.tracks.selectedTrack?.frameCount||0
    if(!n||n>240||width*height*n>64000000)throw Error('Choose a shorter or smaller GIF.')
    const edge=Math.min(width,height)
    for(let i=0;i<n;i++){
      const {image}=await decoder.decode({frameIndex:i})
      try{
        const tile=document.createElement('canvas')
        tile.width=tile.height=64
        const ctx=tile.getContext('2d')!
        ctx.fillStyle='#eeeaff'
        ctx.fillRect(0,0,64,64)
        ctx.drawImage(image,(width-edge)/2,(height-edge)/2,edge,edge,0,0,64,64)
        frames.push(tile)
        times.push(Math.max(60,Math.min(3000,Math.round((image.duration||100000)/1000))))
      }finally{image.close()}
    }
  }finally{decoder.close()}
  if(frames.length===1)return {picture:frames[0].toDataURL('image/jpeg',.45),motion:undefined}
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')!
  for(const count of [...new Set([Math.min(16,frames.length),Math.min(8,frames.length),Math.min(4,frames.length)])]){
    for(const size of [64,48,40,32,24]){
      canvas.width=canvas.height=size*4
      const motion:number[]=[]
      ctx.fillStyle='#eeeaff'
      ctx.fillRect(0,0,canvas.width,canvas.height)
      for(let i=0;i<count;i++){
        const a=Math.floor(i*frames.length/count),b=Math.floor((i+1)*frames.length/count)
        motion.push(Math.min(3000,times.slice(a,b).reduce((x,y)=>x+y,0)))
        ctx.drawImage(frames[a],i%4*size,Math.floor(i/4)*size,size,size)
      }
      for(const q of [.8,.55,.35,.2]){
        const picture=canvas.toDataURL('image/jpeg',q)
        if(picture.length<=2800)return {picture,motion}
      }
    }
  }
  throw Error('This GIF is too detailed. Try a simpler animation.')
}
