import {useRef,useState} from 'react'
import {Camera,Check,Trash2} from 'lucide-react'
import {api,Avatar,Modal} from './common'
import {gif} from './gif'

// Uploads stay on the device. Only a small centre crop is included in a room.
async function thumbnail(file:File){
  if(!['image/png','image/webp','image/jpeg'].includes(file.type)||file.size>8000000)
    throw Error('Choose a JPG, PNG or WebP under 8 MB.')
  const bitmap=await createImageBitmap(file)
  try{
    const canvas=document.createElement('canvas')
    const edge=Math.min(bitmap.width,bitmap.height)
    for(const size of [96,80,64,48]){
      canvas.width=canvas.height=size
      const context=canvas.getContext('2d')!
      context.fillStyle='#eeeaff'
      context.fillRect(0,0,size,size)
      context.drawImage(bitmap,(bitmap.width-edge)/2,(bitmap.height-edge)/2,edge,edge,0,0,size,size)
      for(const q of [.82,.68,.5,.38]){
        const data=canvas.toDataURL('image/jpeg',q)
        if(data.length<=2800)return data
      }
    }
    throw Error('Choose a simpler picture.')
  }finally{bitmap.close()}
}

export function ProfileEditor({initial,saved,done,close}:{
  initial:UserProfile,saved:UserProfile|null,done:(p:UserProfile|null)=>void,close:()=>void
}){
  const [p,set]=useState(initial)
  const [remove,confirm]=useState(false)
  const [busy,wait]=useState(false)
  const [error,fail]=useState('')
  const [preview,play]=useState(false)
  const file=useRef<HTMLInputElement>(null)
  async function photo(f?:File){
    if(!f)return
    wait(true);fail('');play(false)
    try{
      const crop=f.type==='image/gif'?await gif(f):{picture:await thumbnail(f),motion:undefined}
      set(old=>({...old,...crop}))
    }
    catch(e){fail(e instanceof Error&&!(e instanceof DOMException)?e.message:'Could not read that picture. Choose a valid JPG, PNG, GIF or WebP under 8 MB.')}
    finally{wait(false)}
  }
  async function submit(){
    wait(true);fail('')
    try{done(await api.saveProfile(remove?null:p))}
    catch(e){fail((e as Error).message);wait(false)}
  }
  return <Modal title={remove?'Remove saved profile?':'Your profile'} close={close}>
    <div className="editor">
    {remove?<p>Skippy will remove this profile from this PC. Contacts and keys stay unchanged. People in previous rooms may still have copies.</p>:<>
      <div className="profilePreview">
        <Avatar n={p.avatar} picture={p.picture} motion={p.motion} speaking={preview}/>
        <div><b>{p.name||'Your nickname'}</b><span>{p.bio||'Add a short bio'}</span></div>
      </div>
      <input hidden ref={file} type="file" aria-label="Profile photo" accept="image/png,image/webp,image/jpeg,image/gif"
        onChange={e=>{void photo(e.target.files?.[0]);e.target.value=''}}/>
      <button className="action" disabled={busy} onClick={()=>file.current?.click()}><Camera/>{p.picture?'Replace photo':'Choose photo'}</button>
      {p.motion?<button className="subtle" onClick={()=>play(!preview)}>{preview?'Stop preview':'Preview speaking animation'}</button>:
       <small className="gifhint">Choose a GIF to animate your photo while speaking.</small>}
      <div className="presets">{Array.from({length:6},(_,n)=><button key={n} disabled={busy}
        aria-label={'Avatar '+(n+1)} aria-pressed={p.avatar===n&&!p.picture} onClick={()=>{play(false);set({...p,avatar:n,picture:'',motion:undefined})}}>
          <Avatar n={n}/></button>)}</div>
      <label htmlFor="pname">Display name</label>
      <input id="pname" className="field" value={p.name} onChange={e=>set({...p,name:e.target.value})} maxLength={24}/>
      <label htmlFor="bio">Bio · optional</label>
      <input className="field" id="bio" maxLength={96} value={p.bio} placeholder="What are you up to?" onChange={e=>set({...p,bio:e.target.value})}/>
      <p>Save an encrypted profile on this device for next time. Room members may recognize your name, photo and bio. Use the dice for a temporary identity.</p>
    </>}
    {error&&<p role="alert">{error}</p>}
    <button className={'primary'+(remove?' danger':'')} disabled={busy||!remove&&!p.name.trim()} onClick={submit}>
      {remove?<><Trash2/>Remove profile</>:<><Check/>Save profile</>}
    </button>
    {saved&&!remove&&<div className="profileActions"><button className="subtle" disabled={busy} onClick={()=>set(saved)}>Load saved profile</button>
      <button className="subtle red" disabled={busy} onClick={()=>confirm(true)}>Delete saved profile</button></div>}
    {remove&&<button className="subtle" disabled={busy} onClick={()=>confirm(false)}>Cancel</button>}
    </div>
  </Modal>
}

export function ProfileCard({person,close,speaking}:{person:Person,close:()=>void,speaking:boolean}){
  return <Modal title="Room profile" close={close}>
    <div className="profilePreview">
      <Avatar n={person.avatar} picture={person.picture} motion={person.motion} speaking={speaking}/>
      <div><b>{person.name}</b><span>{person.bio||'No bio'}</span></div>
    </div>
    <p>Names and photos can be copied. Compare this session key through a trusted channel.</p>
    <code className="fingerprint">{person.id}</code>
  </Modal>
}
