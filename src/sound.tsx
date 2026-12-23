import {useEffect,useState} from 'react'
import {Modal} from './common'
import {initial,Voice,type Sound} from './voice'

function Level({label,value,update}:{label:string,value:number,update:(value:number)=>void}){
  return <label className="level"><span>{label}</span><b>{value===0?'Muted':value+'%'}</b>
    <input aria-label={label} type="range" min="0" max="200" step="5" value={value} onChange={e=>update(Number(e.target.value))}/>
  </label>
}
export function AudioSettings({voice,state,close}:{voice:Voice,state:State,close:()=>void}){
  const [values,set]=useState(voice.settings)
  const [levels,refresh]=useState(0)
  const [muted,wasMuted]=useState(false)
  const [devices,setDevices]=useState<MediaDeviceInfo[]>([])
  useEffect(()=>{
    navigator.mediaDevices.enumerateDevices().then(d=>setDevices(d.filter(i=>i.kind==='audioinput'&&i.deviceId&&i.deviceId!=='default'))).catch(()=>{})
  },[state.people[0].muted])
  const apply=(patch:Partial<Sound>)=>{
    const next={...values,...patch}
    if(voice.configure(next))wasMuted(true)
    set(next)
  }
  const peers=state.stage?.open?[]:state.people.filter(p=>p.id!==state.id&&p.connected)
  return <Modal title="Voice settings" close={close}><div className="audioSettings">
    <Level label="Playback volume" value={values.master} update={master=>apply({master})}/>
    <Level label="Microphone gain" value={values.mic} update={mic=>apply({mic})}/>
    <small>Start low. Levels over 100% can be loud or distorted.</small>
    {peers.length>0&&<><h4>Individual playback</h4>{peers.map(p=>
      <Level key={p.id} label={p.name} value={voice.getLevel(p.id)} update={n=>{voice.level(p.id,n);refresh(levels+1)}}/>)}</>}
    <label htmlFor="device">Microphone</label>
    <select id="device" value={values.input} onChange={e=>apply({input:e.target.value})}>
      <option value="">System default</option>
      {devices.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||'Input '+(i+1)}</option>)}
    </select>
    {!devices.length&&<small>More inputs may appear after you unmute.</small>}
    {state.stage?.open?<small>Open Stage uses one shared 16 kHz mix. Playback volume controls the whole mix.</small>:<>
    <label htmlFor="quality">Voice quality</label>
    <select id="quality" value={values.bitrate} onChange={e=>apply({bitrate:Number(e.target.value)})}>
      {[16,24,32,48,64].map(k=><option key={k} value={k*1000}>Opus · {k} kbps</option>)}
    </select></>}
    {([['echo','Echo cancellation'],['noise','Noise suppression'],['auto','Automatic microphone gain']] as const).map(([field,label])=>
      <label className="toggle" key={field}><input type="checkbox" checked={values[field]} onChange={e=>apply({[field]:e.target.checked})}/>{label}</label>)}
    <small>{muted?'Microphone muted. Unmute to use your changes.':'Changing inputs, quality or processing mutes an active microphone. Settings last for this room.'}</small>
    <button className="primary" onClick={close}>Done</button>
    <button className="subtle" onClick={()=>{apply(initial);peers.forEach(p=>voice.level(p.id,100));refresh(levels+1)}}>Reset levels and processing</button>
  </div></Modal>
}
