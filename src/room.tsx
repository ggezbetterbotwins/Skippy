import {useEffect,useRef,useState} from 'react'
import {Hash,UserPlus,Images,LogOut,Mic,MicOff,Headphones,AudioLines,PhoneOff,LockKeyhole,
  SendHorizontal,ImagePlus,Users,Crown,X,Copy,Check,ShieldCheck,ArrowRight,LoaderCircle} from 'lucide-react'
import {api,Brand,Avatar,Modal,Privacy} from './common'
import {Voice} from './voice'
import {acceptMedia,Attachment,AttachButton,FilePreview,prepare,TransferNotice} from './attachments'
import {VideoPanel} from './video'
import {AudioSettings} from './sound'
import {AddressBook} from './contacts'
import {BookUser,Hand,SlidersHorizontal} from 'lucide-react'
import {ProfileCard} from './profile'

function Invite({state,close}:{state:State,close:()=>void}){
  const [key,setKey]=useState('')
  const [code,setCode]=useState('')
  const [copied,setCopied]=useState(false)
  const [error,setError]=useState('')
  const [revoked,setRevoked]=useState(false)
  const [book,setBook]=useState(false)
  const [busy,setBusy]=useState(false)
  const tor=state.scope==='tor'
  function reset(){
    setCode(''); setCopied(false); setError(''); setRevoked(false)
  }
  async function generate(){
    reset();setBusy(true)
    try { setCode(await api.invite(key.trim())) }
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  if(book)return <AddressBook close={()=>setBook(false)} pick={value=>{reset();setBook(false);setKey(value)}}/>
  return <Modal title="Invite to your room" close={close}>
    <p>Ask your friend to choose <b>Join a room</b> and send their guest key privately. {tor?'Choose Private internet on both devices.':state.scope==='direct'?'Choose Direct internet on both devices. Guests can see peer IP addresses.':'Choose This computer only in both windows.'}</p>
    <div className="keyline"><label htmlFor="guest">Guest or contact key</label>
      <button disabled={busy} onClick={()=>setBook(true)}><BookUser/>Contacts</button>
    </div>
    <input disabled={busy} className="field" placeholder="skippy-key.…" id="guest" value={key} onChange={e=>{reset();setKey(e.target.value)}}/>
    {state.stage&&<small>Audience members can relay invitations and audio. The connected audience count updates periodically.</small>}
    {!code&&<><p>Only this guest can decrypt the invite. They will receive recent messages and attachments, including videos. {tor?'The invite contains a temporary onion address.':''}</p>
    <button className="primary" disabled={busy||!key.trim()} onClick={generate}>{busy?'Finding a seat…':'Create one-time invite'}</button></>}
    {code&&<><label htmlFor="invite">Encrypted invite · expires in 10 minutes</label>
    <textarea id="invite" readOnly value={code} onFocus={e=>e.target.select()}/>
    <button className="primary" onClick={()=>api.copy(code).then(()=>setCopied(true)).catch(e=>setError(e.message))}>
      {copied?<><Check/>Copied</>:<><Copy/>Copy invite</>}
    </button></>}
    {error&&<p role="alert">{error}</p>}
    <button className="subtle" disabled={busy||revoked} onClick={()=>api.revoke().then(()=>{reset();setRevoked(true)}).catch(e=>setError(e.message))}>
      {revoked?'Revocation sent':'Revoke all unused invites'}
    </button>
  </Modal>
}

const time=(at:number)=>new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
export function RoomView({state:s,posts,leave}:{state:State,posts:Post[],leave:()=>void}) {
  const [dialog,setDialog]=useState('')
  const [tab,setTab]=useState('General')
  const [draft,setDraft]=useState('')
  const [photo,setPhoto]=useState('')
  const [loading,setLoading]=useState(false)
  const [sending,setSending]=useState(false)
  const [dragging,setDragging]=useState(false)
  const [error,setError]=useState('')
  const [note,setNote]=useState('')
  const [speakers,setSpeakers]=useState<string[]>([])
  const timers=useRef(new Map<string,number>())
  const lastHost=useRef(s.host)
  const [voice]=useState(()=>new Voice(setError,id=>{
    if(id==='self') id=s.id
    const map=timers.current
    if(!map.has(id)) setSpeakers(ids=>[...ids,id])
    window.clearTimeout(map.get(id))
    map.set(id,window.setTimeout(()=>{map.delete(id);setSpeakers(ids=>ids.filter(i=>i!==id))},350))
  },s.stage?.open))
  const file=useRef<HTMLInputElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const me=s.people[0], host=s.host===s.id, photos=tab==='Media'
  const stage=s.stage
  const canTalk=!stage||stage.allowed
  const talking=(p:Person)=>me.voice&&speakers.includes(p.id)&&!p.muted&&(p.voice||!!stage?.open)
  const canPost=!stage||host
  const stageAction=(id?:string)=>api.stageAction(id).catch(e=>setError(e.message))
  const inVoice=s.people.filter(p=>p.voice)
  const missing=s.people.some(p=>!p.connected)
  useEffect(()=>{
    if(stage&&!stage.allowed)voice.stopCapture()
  },[stage?.allowed])
  useEffect(()=>{
    if(lastHost.current!==s.host){
      lastHost.current=s.host
      setNote(host?'You’re the new host. Use a fresh invite for new arrivals.':
        (s.people.find(p=>p.id===s.host)?.name||'Another peer')+' is the new host.')
    }
    voice.prune(s.people)
  },[s])
  useEffect(()=>()=>{voice.leave();timers.current.forEach(id=>clearTimeout(id))},[])
  useEffect(()=>{const el=list.current;if(el)el.scrollTop=el.scrollHeight},[posts,tab])
  async function attach(f?:File){
    if(!canPost||!f||loading||sending)return
    setLoading(true);setError('');setPhoto('')
    try{setPhoto(await prepare(f));setTab('General')}
    catch(e){setError((e as Error).message)}finally{setLoading(false)}
  }
  function attachFiles(files:FileList){
    if(files.length>1){setError('Attach one file per message.');return}
    void attach(files[0])
  }
  async function send(){
    if(!canPost||!draft.trim()&&!photo||loading||sending)return
    setSending(true)
    try{await api.post(draft.trim(),photo);setDraft('');setPhoto('');setError('')}
    catch(e){setError((e as Error).message)}finally{setSending(false)}
  }
  const invite=()=>setDialog('invite')
  const changeVoice=async()=>{
    setError('')
    try{
      if(!me.voice)await voice.join()
      else if(me.muted) await voice.unmute()
      else voice.mute()
    }catch{setError('Voice could not start. Check your audio device.')}
  }
  const gallery=posts.filter(p=>p.photo)
  const picture=(p:Post)=><Attachment key={p.sig} post={p} open={setDialog} ready={()=>{
    const el=list.current
    if(!photos&&el&&posts.at(-1)===p)el.scrollTop=el.scrollHeight
  }}/>
  return <main className="room">
    <aside className="sidebar">
      <Brand/>
      <section className="roomArt"><div>{s.room}</div><span><Users/>{(stage?.count??s.people.length).toLocaleString()} / {s.capacity.toLocaleString()} {stage?'seats':'members'}</span></section>
      {host&&<button className="primary" onClick={invite}><UserPlus/>Invite people</button>}
      <h4>Text channels</h4>
      {['General','Media'].map(t=><button key={t} className={'nav '+(tab===t?'active':'')} onClick={()=>setTab(t)}>
        {t==='General'?<Hash/>:<Images/>}{t==='General'&&stage?'Announcements':t}</button>)}
      <h4>Voice channel</h4>
      <button className={'nav '+(me.voice?'joined':'')} onClick={()=>{if(!me.voice)void changeVoice();else voice.leave()}}>
        <AudioLines/>{stage?.open?'Open Stage':stage?'Stage':'Lounge'}<span>{stage?.open?'Live':stage?'1 mic':inVoice.length}</span></button>
      {me.voice?<div className="voicepanel">
        <small><i/> {me.muted?'Listening':'Mic on'}</small>
        {canTalk&&<button className="icon" title={me.muted?'Unmute microphone':'Mute microphone'} onClick={changeVoice}>{me.muted?<MicOff/>:<Mic/>}</button>}
        <button className="icon red" title="Disconnect voice" onClick={()=>voice.leave()}><PhoneOff/></button>
      </div>:<button className="joinvoice" onClick={changeVoice}><Headphones/>Join voice</button>}
      {stage&&me.voice&&!canTalk&&<button className="action" disabled={stage.raised} onClick={()=>stageAction(host?s.id:undefined)}><Hand/>{host?'Take mic back':stage.raised?'Hand raised':'Raise hand'}</button>}
      <button className="nav utility" onClick={()=>setDialog('audio')}><SlidersHorizontal/>Voice settings</button>
      <button className="nav utility" onClick={()=>setDialog('contacts')}><BookUser/>Contacts</button>
      <div className="profile"><Avatar n={me.avatar} picture={me.picture} motion={me.motion} speaking={talking(me)}/><div><b>{me.name}</b><small>{host?'Host':'Member'}</small></div>
        <button className="icon red" title="Leave room" onClick={()=>setDialog('leave')}><LogOut/></button>
      </div>
    </aside>
    <section className={'chat'+(dragging?' fileDrag':'')}
      onDragOver={e=>{e.preventDefault();if(canPost&&e.dataTransfer.types.includes('Files'))setDragging(true)}}
      onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setDragging(false)}}
      onDrop={e=>{e.preventDefault();setDragging(false);if(canPost)attachFiles(e.dataTransfer.files)}}>
      <header><h2>{photos?<Images/>:<Hash/>}{stage&&!photos?'Announcements':tab}</h2><button className="secure" onClick={()=>setDialog('security')}><LockKeyhole/>Encrypted</button></header>
      <VideoPanel state={s} problem={setError}/>
      <TransferNotice/>
      {stage?.open?<div className="stagebar"><AudioLines/><div><b>Open Stage · {stage.live.toLocaleString()} open mics</b>
        <small>{!me.voice?'Join voice to listen. Room members relay and mix audio.':me.muted?'Unmute to speak with everyone.':'Your mic is live. Everyone can speak together.'}</small></div>
        <span>Experimental</span></div>:stage&&<div className="stagebar"><AudioLines/><div><b>{stage.allowed?'You have the mic':stage.speaker.name+' has the mic'}</b>
        <small>{!me.voice?'Join voice to listen.':stage.allowed&&me.muted?'Unmute when you’re ready.':stage.allowed?'Your voice is broadcast to everyone.':host?'You can take the mic back at any time.':'Raise your hand to request the mic.'}</small></div>
        <span>Stage · Beta</span></div>}
      {(error||note)&&<div className="notice" role="status">{error||note}<button title="Dismiss" onClick={()=>{setError('');setNote('')}}><X/></button></div>}
      {missing&&<div className="notice warn">Waiting for peer connections. Only connected members can exchange messages and voice.</div>}
      {stage?.recovering&&<div className="notice warn">{stage.stranded?'No verified backup route. Your local history is still here. A fresh invite may be needed.':'Restoring encrypted links. Keep this window open. Some voices may pause.'}</div>}
      {s.incomplete&&<div className="notice warn">Some guests have yet to connect to each other. Leaving now could split the room.</div>}
      <div className="scroll" ref={list}>
        {!(photos?gallery:posts).length?<div className="empty">
          <div className="emptyLogo">{photos?<Images/>:<img src="/bunny.svg" alt=""/>}</div>
          <h2>{photos?'No media yet':'Welcome to '+s.room}</h2>
          <p>{stage?(host?'Invite listeners and post updates for the audience.':'The host’s updates will appear here. Join voice to listen.'):photos?'Photos, GIFs and videos shared in General will appear here.':s.people.length===1?'Invite a friend to start chatting, or share a message for the next person who joins.':'Send the first message or join the Lounge to talk.'}</p>
          {photos?canPost&&<button className="action" onClick={()=>file.current?.click()}><ImagePlus/>Share a file</button>:
          host&&<button className="action" onClick={invite}>Invite people<ArrowRight/></button>}
        </div>:photos?<div className="gallery">{gallery.map(picture)}</div>:
        <div className="messages">
          <div className="history"><LockKeyhole/>New members receive recent messages and media.</div>
          {posts.map(p=><article key={p.sig} className="message">
            <Avatar n={p.avatar} picture={p.picture} motion={p.motion}/><div><b title={p.bio||p.author}>{p.name}</b>{p.author===s.id&&<em>you</em>}<time>{time(p.at)}</time>
              {p.text&&<p>{p.text}</p>}{p.photo&&picture(p)}
            </div>
          </article>)}
        </div>}
      </div>
      <input hidden ref={file} type="file" accept={acceptMedia} onChange={e=>{void attach(e.target.files?.[0]);e.target.value=''}}/>
      {!photos&&canPost&&<div className="composer">
        {photo&&<FilePreview value={photo} remove={()=>{if(!sending)setPhoto('')}}/>}
        <div className="composeRow"><AttachButton busy={loading||sending} choose={()=>file.current?.click()}/>
          <textarea disabled={sending} aria-label="Message" rows={1} placeholder={stage?'Post an announcement':'Message #General'} maxLength={3000} value={draft} onChange={e=>setDraft(e.target.value)}
            onPaste={e=>{if(e.clipboardData.files[0]){e.preventDefault();attachFiles(e.clipboardData.files)}}}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send()}}}/>
          <button disabled={sending||loading||(!draft.trim()&&!photo)} onClick={send} className="send" title="Send message"><SendHorizontal/></button>
        </div>
      </div>}
    </section>
    <aside className="people">
      <h4>{stage?'On stage':'Members · '+s.people.length}</h4>
      {s.people.map(p=><div className="person" key={p.id} title={p.id} role="button" tabIndex={0} aria-label={'View '+p.name+' profile'}
        onClick={()=>setDialog(p.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setDialog(p.id)}}}>
        <div className={talking(p)?'speaking':''}><Avatar n={p.avatar} picture={p.picture} motion={p.motion} speaking={talking(p)}/></div>
        <div><b>{p.name}</b><small>{!p.connected?'Connecting…':p.voice?(p.muted?'Listening':'In voice'):p.id===s.id?'You':'Connected'}</small></div>
        {p.voice&&(p.muted?<MicOff/>:<Mic/>)}
        {p.id===s.host&&<span title="Host"><Crown/></span>}
      </div>)}
      {stage&&<>
        <small>Connected · {stage.count.toLocaleString()} including host</small>
        {stage.stats&&<div className="mixStats" title="Local playback over the last five seconds. Input counts are reported by peers. Silence can reduce the block count.">
          <strong>Incoming audio · 5s</strong>
          <span>Peak inputs <b>{stage.stats.peak.toLocaleString()}</b></span>
          <span>Audio blocks <b>{stage.stats.blocks}</b></span>
        </div>}
        {host&&!stage.open&&<><h4 className="handTitle">Hands · {stage.requests.length}</h4>
          {stage.requests.length===0&&<small>Requests appear here for one minute.</small>}
          {stage.requests.map(p=><button className="giveMic" key={p.id} title={p.id} onClick={()=>stageAction(p.id)}><Mic/><span>Pass to {p.name}</span></button>)}</>}
        <small className="relayNote">{host?(stage.count===1?'Invite a guest to prepare host handoff.':stage.ready?'Standby connected. Host handoff ready.':'Preparing host handoff and syncing history. Keep this window open.'):stage.downstream?'Relaying to '+stage.downstream+' seats. '+(stage.protected?'Recovery routes ready.':'Preparing recovery routes.'):stage.open?'Everyone can unmute. The count updates periodically.':'The host controls the microphone.'}</small>
      </>}
      <button className="netinfo" onClick={()=>setDialog('security')}><ShieldCheck/><div>{s.scope==='tor'?'Tor connected':s.scope==='direct'?'Direct internet':'This PC only'}<small>{s.scope==='tor'?'Onion service':s.scope==='direct'?'IP visible · UDP '+s.port:'Loopback'}</small></div></button>
    </aside>
    {dialog==='invite'&&<Invite state={s} close={()=>setDialog('')}/>}
    {s.people.map(p=>dialog===p.id&&<ProfileCard key={p.id} person={p} speaking={talking(p)} close={()=>setDialog('')}/>)}
    {dialog==='audio'&&<AudioSettings voice={voice} state={s} close={()=>setDialog('')}/>}
    {dialog==='contacts'&&<AddressBook close={()=>setDialog('')}/>}
    {dialog==='security'&&<Privacy close={()=>setDialog('')}/>}
    {dialog==='leave'&&<Modal title="Leave room?" close={()=>setDialog('')}>
      <p>Your local chat and attachments will be cleared. {stage?(host?(stage.count===1?'The empty Stage will close.':stage.ready?'The standby host will take over. Connected peers keep their attachments.':'Handoff is still preparing. Leaving now may split the Stage.'):stage.downstream?(stage.protected?'Your branch will switch relays. Audio may pause.':'Routes are still preparing. Leaving now may split your branch.'):'Others will keep their copies.'):s.people.length===1?'You’re the last one here, so the room will close.':s.incomplete?'Some direct connections are missing. Leaving now could split the room.':host?'Connected members keep their copies and elect a new host.':'Others will keep their copies.'}</p>
      <button className="primary danger" onClick={()=>{voice.leave();leave()}}>Leave room</button>
    </Modal>}
    {dialog.startsWith('data:')&&<button className="lightbox" aria-label="Close photo" onClick={()=>setDialog('')} onKeyDown={e=>{if(e.key==='Escape')setDialog('')}} autoFocus><img src={dialog} alt="Full photo"/><X/></button>}
  </main>
}
