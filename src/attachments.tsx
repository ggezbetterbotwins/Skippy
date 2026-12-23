import {memo,useEffect,useState} from 'react'
import {ArrowDownToLine,Check,Film,LoaderCircle,Paperclip,X} from 'lucide-react'
import {api} from './common'
import './attachments.css'

export const acceptMedia='image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.mp4,.webm,.gif'
const maxFile=8*1024*1024
const isClip=(value:string)=>value.startsWith('data:video/')
const isGif=(value:string)=>value.startsWith('data:image/gif;')
const format=(value:string)=>value.slice(value.indexOf('/')+1,value.indexOf(';')).toUpperCase()
function size(value:string){
  const n=(value.length-value.indexOf(',')-1)*.75-(value.endsWith('==')?2:value.endsWith('=')?1:0)
  return n>=1048576?(n/1048576).toFixed(1)+' MiB':Math.ceil(n/1024)+' KiB'
}
function objectURL(value:string){
  const raw=atob(value.slice(value.indexOf(',')+1))
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
  const type=value.slice(5,value.indexOf(';'))
  return URL.createObjectURL(new Blob([bytes],{type}))
}
function readData(file:File,mime:string){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onabort=reader.onerror=()=>reject(Error('Could not read the selected file.'))
    reader.readAsDataURL(file.slice(0,file.size,mime))
  })
}
async function checkVideo(value:string){
  const url=objectURL(value),video=document.createElement('video')
  try{
    await new Promise<void>((resolve,reject)=>{
      const fail=()=>reject(Error('Cannot preview this video. Try WebM with VP8 or VP9, or an MP4 with a supported codec.'))
      const timer=setTimeout(fail,15000)
      video.onerror=()=>{clearTimeout(timer);fail()}
      video.onloadedmetadata=()=>{
        clearTimeout(timer)
        const {videoWidth:w,videoHeight:h}=video
        if(!w||!h||w*h>4096*2160)fail()
        else resolve()
      }
      video.preload='metadata'
      video.src=url
    })
  }finally{
    video.onloadedmetadata=null
    video.onerror=null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}
export async function prepare(file:File){
  const ext=file.name.split('.').pop()?.toLowerCase()
  const mime=ext==='gif'?'image/gif':ext==='mp4'?'video/mp4':ext==='webm'?'video/webm':file.type
  if(!file.size)throw Error('Choose a nonempty file.')
  if(['image/gif','video/mp4','video/webm'].includes(mime)){
    if(file.size>maxFile)throw Error('Choose a GIF or video up to 8 MiB.')
    const value=await readData(file,mime)
    await api.inspectFile(value)
    if(isClip(value))await checkVideo(value)
    return value
  }
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>15000000)
    throw Error('Use JPG, PNG or WebP up to 15 MB, or GIF, MP4 or WebM up to 8 MiB.')
  const bitmap=await createImageBitmap(file)
  try {
    let scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height))
    const canvas=document.createElement('canvas')
    for(let i=0;i<5;i++){
      canvas.width=Math.max(1,Math.round(bitmap.width*scale))
      canvas.height=Math.max(1,Math.round(bitmap.height*scale))
      const context=canvas.getContext('2d')!
      context.fillStyle='white'
      context.fillRect(0,0,canvas.width,canvas.height)
      context.drawImage(bitmap,0,0,canvas.width,canvas.height)
      const photo=canvas.toDataURL('image/jpeg',.84)
      if(photo.length<1400000)return photo
      scale*=.75
    }
    throw Error('That photo is too large.')
  } finally {bitmap.close()}
}
function Clip({value,ready}:{value:string,ready?:()=>void}){
  const [failed,fail]=useState(false)
  const [src,setSrc]=useState('')
  useEffect(()=>{
    const url=objectURL(value)
    setSrc(url);fail(false)
    return ()=>URL.revokeObjectURL(url)
  },[value])
  if(failed)return <p className="mediaError"><Film/>Playback unavailable for this codec.</p>
  return src?<video src={src} controls playsInline controlsList="nodownload noremoteplayback" disablePictureInPicture
    preload={ready?'none':'metadata'} onLoadedMetadata={ready} onError={()=>fail(true)}/>:null
}
export function FilePreview({value,remove}:{value:string,remove:()=>void}){
  return <div className="pendingFile">
    {isClip(value)?<Clip value={value}/>:<img src={value} alt="Ready to send"/>}
    <div><b>{format(value)} · {size(value)}</b>
      <small>{isGif(value)||isClip(value)?'Original file. It may contain location or device metadata.':'Converted to JPEG'}</small>
    </div>
    <button className="icon" title="Remove attachment" onClick={remove}><X/></button>
  </div>
}
export const Attachment=memo(function Attachment({post,open,ready}:{post:Post,open:(src:string)=>void,ready:()=>void}){
  const [saved,setSaved]=useState(false)
  const [error,setError]=useState('')
  const [hidden,hide]=useState(()=>isGif(post.photo)&&matchMedia('(prefers-reduced-motion: reduce)').matches)
  async function save(){
    try{setError('');if(await api.saveMedia(post.sig))setSaved(true)}
    catch(e){setError((e as Error).message)}
  }
  const value=post.photo
  return <div className="attachment">
    {isClip(value)?<Clip value={value} ready={ready}/>:hidden?
      <button className="showGif" onClick={()=>hide(false)}>Play GIF</button>:
      <button className="picture" onClick={()=>open(value)}><img alt={(isGif(value)?'GIF':'Photo')+' from '+post.name}
        src={value} loading="lazy" onLoad={ready} onError={()=>setError('Cannot display this image.')}/></button>}
    <div className="mediaMeta">
      <span>{format(value)} · {size(value)}</span>
      {isGif(value)&&!hidden&&<button onClick={()=>hide(true)}>Hide GIF</button>}
      <button title="Save a local copy" onClick={save}>{saved?<Check/>:<ArrowDownToLine/>}{saved?'Saved':'Save'}</button>
    </div>
    {error&&<small role="alert">{error}</small>}
  </div>
})
export function TransferNotice(){
  const [notice,setNotice]=useState('')
  useEffect(()=>{
    let active=true
    const timer=setInterval(async()=>{
      try{
        const {sending,receiving}=await api.transferStatus()
        if(active)setNotice([sending?'Sending media':'',receiving?'Receiving media':''].filter(Boolean).join(' · '))
      }catch{if(active)setNotice('')}
    },600)
    return ()=>{active=false;clearInterval(timer)}
  },[])
  return notice?<div className="transferNote" role="status"><LoaderCircle className="spin"/>{notice} · Keep the room open</div>:null
}
export function AttachButton({busy,choose}:{busy:boolean,choose:()=>void}){
  return <button className="icon" disabled={busy} title="Attach photo, GIF or video" onClick={choose}>
    {busy?<LoaderCircle className="spin"/>:<Paperclip/>}
  </button>
}
