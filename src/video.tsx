import {useEffect,useRef,useState} from 'react'
import {Video,VideoOff,ScreenShare,ScreenShareOff,Monitor,AppWindow,Maximize2,Minimize2,LoaderCircle} from 'lucide-react'
import {api,Modal} from './common'
import './video.css'

type Tile={id:string,kind:VideoKind,key:string,canvas:HTMLCanvasElement}
type Remote=Tile & {decoder:VideoDecoder,expires:number,next:number,ready:boolean}
type Source={close:Stop}
const tileKey=(id:string,kind:VideoKind)=>id+kind
const label=(kind:VideoKind)=>kind==='screen'?'Screen':'Camera'

// Encode local media into the same peer links as the call. No ICE, STUN,
// WebRTC peer connection, file recording or alternate network path.
class Broadcasts {
  private local=new Map<VideoKind,Source>()
  private remote=new Map<string,Remote>()
  private cleanup:Stop[]
  private closed=false
  constructor(private state:State,private render:(tiles:Tile[],sources:VideoKind[])=>void,
              private problem:(why:string)=>void,private choose:(sources:ShareChoice[])=>void){
    const timer=window.setInterval(()=>{
      for(const row of this.remote.values())if(row.expires<performance.now())this.remove(row)
    },500)
    this.cleanup=[api.onVideo((...args)=>this.receive(...args)),api.onSources(choose),()=>clearInterval(timer)]
  }
  private draw(){
    if(!this.closed)this.render([...this.remote.values()].filter(r=>r.ready),[...this.local.keys()])
  }
  private remove(row:Remote){
    if(this.remote.get(row.key)!==row)return
    this.remote.delete(row.key)
    if(row.decoder.state!=='closed')row.decoder.close()
    row.canvas.width=0
    this.draw()
  }
  update(s:State){
    this.state=s
    if(s.stage&&s.id!==s.host)for(const kind of this.local.keys())this.stop(kind)
    for(const row of this.remote.values()){
      if(s.stage?row.id!==s.host:!s.people.some(p=>p.connected&&p.id===row.id))this.remove(row)
    }
  }
  private receive(id:string,kind:VideoKind,data:Uint8Array){
    if(this.closed)return
    const key=tileKey(id,kind)
    let row=this.remote.get(key)
    if(!data.length){if(row)this.remove(row);return}
    const isKey=!(data[0]&1)
    if(!row){
      if(!isKey||this.remote.size>=16)return
      const canvas=document.createElement('canvas')
      const ctx=canvas.getContext('2d',{alpha:false})!
      const decoder=new VideoDecoder({
        output:frame=>{
          try{
            if(this.remote.get(key)!==row||!row)return
            if(canvas.width!==frame.displayWidth||canvas.height!==frame.displayHeight){
              canvas.width=frame.displayWidth;canvas.height=frame.displayHeight
            }
            ctx.drawImage(frame,0,0)
            row.expires=performance.now()+4500
            if(!row.ready){row.ready=true;this.draw()}
          }finally{frame.close()}
        },
        error:()=>{if(row)this.remove(row)}
      })
      row={id,kind,key,canvas,decoder,next:0,ready:false,expires:performance.now()+4500}
      this.remote.set(key,row)
      decoder.configure({codec:'vp8',optimizeForLatency:true})
    }
    try{
      if(row.decoder.decodeQueueSize>4){this.remove(row);return}
      row.decoder.decode(new EncodedVideoChunk({type:isKey?'key':'delta',timestamp:++row.next*60000,data:new Uint8Array(data)}))
    }catch{this.remove(row)}
  }
  stop(kind:VideoKind){
    const source=this.local.get(kind)
    if(!source)return
    this.local.delete(kind)
    source.close()
    if(kind==='screen'&&!this.closed)this.choose([])
    const tile=this.remote.get(tileKey(this.state.id,kind))
    if(tile)this.remove(tile)
    void api.stopVideo(kind).catch(()=>{})
    this.draw()
  }
  async start(kind:VideoKind){
    if(this.local.has(kind)){this.stop(kind);return}
    this.problem('')
    const screen=kind==='screen',tor=this.state.scope==='tor'
    const fps=tor?(screen?5:7):(screen?10:15)
    const w=tor?(screen?768:480):(screen?1280:640)
    const h=w*9/16
    let stream:MediaStream|undefined,encoder:VideoEncoder|undefined,interval:number|undefined
    const video=document.createElement('video')
    video.muted=true
    video.playsInline=true
    const source:Source={close:()=>{
      clearInterval(interval)
      if(encoder&&encoder.state!=='closed')encoder.close()
      stream?.getTracks().forEach(t=>t.stop())
      video.srcObject=null
    }}
    this.local.set(kind,source)
    this.draw()
    const active=()=>this.local.get(kind)===source&&!this.closed
    const fail=(why:string)=>{if(active()){this.stop(kind);this.problem(why)}}
    try{
      if(!screen){
        await api.camera()
        if(!active())return
      }
      stream=screen?await navigator.mediaDevices.getDisplayMedia({video:{frameRate:fps},audio:false}):
        await navigator.mediaDevices.getUserMedia({video:{width:{ideal:w},height:{ideal:h},frameRate:{ideal:fps}},audio:false})
      if(!active()){source.close();return}
      const track=stream.getVideoTracks()[0]
      track.onended=()=>fail(label(kind)+' sharing ended.')
      video.srcObject=stream
      await video.play()
      if(!active())return
      const canvas=document.createElement('canvas')
      const ctx=canvas.getContext('2d',{alpha:false})!
      canvas.width=w;canvas.height=h
      let seq=0,refresh=true
      encoder=new VideoEncoder({
        output:chunk=>{
          if(!active())return
          if(chunk.byteLength>98304){refresh=true;return}
          const bytes=new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          api.video(kind,bytes)
          this.receive(this.state.id,kind,bytes)
        },
        error:()=>fail('Video encoding stopped. Check your graphics driver.')
      })
      encoder.configure({codec:'vp8',width:w,height:h,framerate:fps,latencyMode:'realtime',
        bitrate:tor?(screen?150000:100000):(screen?640000:360000)})
      interval=window.setInterval(()=>{
        if(!active()||!encoder||encoder.encodeQueueSize>=2||video.readyState<2||!video.videoWidth)return
        const scale=Math.min(w/video.videoWidth,h/video.videoHeight)
        const dw=video.videoWidth*scale,dh=video.videoHeight*scale
        ctx.fillStyle='#111223'
        ctx.fillRect(0,0,w,h)
        ctx.drawImage(video,(w-dw)/2,(h-dh)/2,dw,dh)
        const frame=new VideoFrame(canvas,{timestamp:Math.round(performance.now()*1000)})
        try{
          encoder.encode(frame,{keyFrame:refresh||seq%fps===0})
          seq++
          refresh=false
        }catch{fail('Could not encode video.')}finally{frame.close()}
      },1000/fps)
    }catch{
      fail(screen?'Screen sharing was canceled or unavailable. Check your desktop capture permissions.':'Camera unavailable. Check permissions and close other apps using it.')
    }
  }
  close(){
    this.closed=true
    this.cleanup.forEach(stop=>stop())
    for(const kind of this.local.keys())this.stop(kind)
    for(const row of this.remote.values())this.remove(row)
  }
}
function Surface({tile}:{tile:Tile}){
  const mount=useRef<HTMLSpanElement>(null)
  useEffect(()=>{
    mount.current?.replaceChildren(tile.canvas)
    return ()=>tile.canvas.remove()
  },[tile])
  return <span className="surface" ref={mount}/>
}
export function VideoPanel({state:s,problem}:{state:State,problem:(message:string)=>void}){
  const engine=useRef<Broadcasts|null>(null)
  const [tiles,setTiles]=useState<Tile[]>([])
  const [local,setLocal]=useState<VideoKind[]>([])
  const [choices,setChoices]=useState<ShareChoice[]>([])
  const [big,expand]=useState('')
  useEffect(()=>{
    const session=engine.current=new Broadcasts(s,(rows,sources)=>{setTiles(rows);setLocal(sources)},problem,setChoices)
    return ()=>session.close()
  },[])
  useEffect(()=>engine.current?.update(s),[s])
  useEffect(()=>{
    if(!big)return
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')expand('')}
    document.addEventListener('keydown',key)
    return ()=>document.removeEventListener('keydown',key)
  },[big])
  const pick=(key?:string)=>{setChoices([]);void api.pick(key)}
  const camera=local.includes('camera'),screen=local.includes('screen')
  const ready=(kind:VideoKind)=>tiles.some(t=>t.id===s.id&&t.kind===kind)
  return <>
    {(!s.stage||s.id===s.host)&&<div className="broadcast">
      <button aria-pressed={camera} onClick={()=>void engine.current?.start('camera')}>
        {camera?ready('camera')?<VideoOff/>:<LoaderCircle className="spin"/>:<Video/>}{camera?'Stop camera':'Camera'}</button>
      <button aria-pressed={screen} onClick={()=>void engine.current?.start('screen')}>
        {screen?ready('screen')?<ScreenShareOff/>:<LoaderCircle className="spin"/>:<ScreenShare/>}{screen?'Stop sharing':'Share screen'}</button>
      <small>{local.length?'Visible to everyone in the room':'Video only · Entire room'}</small>
    </div>}
    {!!tiles.length&&<div className="streams">
      {tiles.map(tile=>{
        const mine=tile.id===s.id
        const name=mine?'You':s.people.find(p=>p.id===tile.id)?.name||'Member'
        const full=big===tile.key
        return <div key={tile.key} className={'videoTile'+(full?' expanded':'')}>
          <button className="videoView" aria-label={(full?'Minimize ':'Expand ')+name+' '+tile.kind} onClick={()=>expand(full?'':tile.key)}>
            <Surface tile={tile}/><span className="videoTag">{name} · {label(tile.kind)}</span>{full?<Minimize2/>:<Maximize2/>}
          </button>
          {full&&<div className="endStreams">{local.map(kind=><button key={kind} className="endStream" onClick={()=>{expand('');engine.current?.stop(kind)}}>Stop {kind==='screen'?'sharing':'camera'}</button>)}</div>}
        </div>
      })}
    </div>}
    {!!choices.length&&<Modal title="Choose what to share" close={()=>pick()}>
      <p>Everyone in the room can see your selection, including new arrivals. Hide private content and notifications first. System audio stays off.</p>
      <div className="pickSources">{choices.map(c=><button key={c.key} onClick={()=>pick(c.key)}>
        {c.screen?<Monitor/>:<AppWindow/>}<span>{c.name}</span><small>{c.screen?'Display':'Window'}</small></button>)}</div>
      <button className="subtle" onClick={()=>pick()}>Cancel</button>
    </Modal>}
  </>
}
