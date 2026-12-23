import {useEffect,useState} from 'react'
import {Radio,LogIn,Dices,Hash,Network as NetworkIcon,ArrowRight,ShieldCheck,LockKeyhole,CircleHelp,LoaderCircle,Copy,Check} from 'lucide-react'
import {api,Brand,Avatar,Modal,Privacy} from './common'
import {AddressBook} from './contacts'
import {BookUser} from 'lucide-react'
import {ProfileEditor} from './profile'

const names=['Lunar Bunny','Amber Fox','Polar Bear','Mochi Bunny','Indigo Cat','Honey Bear']
const roll=()=>crypto.getRandomValues(new Uint32Array(1))[0]
export function Home({failure,reset}:{failure:string,reset:()=>void}) {
  const [avatar,setAvatar]=useState(()=>roll()%names.length)
  const [name,setName]=useState(()=>names[avatar]+' '+(10+roll()%90))
  const [room,setRoom]=useState('Moonlight Lounge')
  const [port,setPort]=useState('45454')
  const [localPort,setLocalPort]=useState('')
  const [publicIP,setPublicIP]=useState('')
  const [consent,setConsent]=useState(false)
  const [join,setJoin]=useState(false)
  const [mode,setMode]=useState<'call'|'stage'|'open'>('call')
  const [saved,setSaved]=useState<UserProfile|null>(null)
  const [picture,setPicture]=useState('')
  const [motion,setMotion]=useState<number[]>()
  const [bio,setBio]=useState('')
  const [loadingProfile,loading]=useState(true)
  function apply(p:UserProfile|null){
    setSaved(p)
    if(p){setName(p.name);setAvatar(p.avatar);setBio(p.bio);setPicture(p.picture);setMotion(p.motion)}
  }
  const [seats,setSeats]=useState('8')
  const [personal,setPersonal]=useState('')
  const [useContact,setUseContact]=useState(false)
  const [code,setCode]=useState('')
  const [help,setHelp]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [networks,setNetworks]=useState<Network[]>([])
  const [network,setNetwork]=useState('')
  const [progress,setProgress]=useState('')
  const [request,setRequest]=useState('')
  const [copied,setCopied]=useState(false)
  useEffect(()=>{
    api.networks().then(list=>{setNetworks(list);setNetwork(list[0].id)})
    api.request().then(setRequest)
    api.profile().then(apply).catch(e=>setError(e.message)).finally(()=>loading(false))
    return api.onProgress(setProgress)
  },[])
  const tor=network==='tor'
  const direct=network==='direct'
  function shuffle(){
    setPicture('');setBio('');setMotion(undefined)
    const n=(avatar+1+roll()%5)%6
    setAvatar(n)
    setName(['Quiet','Velvet','Wild','Cloud','Dusk','Cosmic','Misty','Silver','Starlit'][roll()%9]+' '+names[n].split(' ')[1])
  }
  async function submit(){
    setBusy(true);reset();setError('');setProgress(tor?'Starting Tor…':'Connecting…')
    try {
      await api.start({avatar,name,room,bio,picture,motion,code:join?code.trim():undefined,port:Number(join?localPort:port),network,mode,seats:Number(seats),useContact:join&&useContact,
        ...(direct?{directConsent:consent,publicIP:join?undefined:publicIP.trim()}:{})})
    }catch(e){setError((e as Error).message);setBusy(false)}
  }
  const waiting=busy&&!failure
  const activeKey=useContact?personal:request
  return <main className="home">
    <aside className="scene"><Brand/><div className="sceneCaption"><LockKeyhole/>Encrypted connections<i/>Peer-to-peer</div></aside>
    <div className="setup">
      <form onSubmit={e=>{e.preventDefault();if(!waiting) void submit()}}>
        <h1>Welcome to Skippy</h1>
        <p>Private voice and chat. No account needed.</p>
        <div className="tabs">
          {[false,true].map(j=><button type="button" key={String(j)} disabled={waiting} aria-pressed={join===j} onClick={()=>{setJoin(j);setBusy(false);reset();setError('');setConsent(false)}}>
            {j?<><LogIn/>Join a room</>:<><Radio/>Host a room</>}
          </button>)}
        </div>
        <fieldset disabled={waiting||loadingProfile}>
          <div className="keyline"><label htmlFor="alias">Your nickname</label>
            <button type="button" onClick={()=>setHelp('profile')}>Edit profile</button></div>
          <div className="field nickname"><Avatar n={avatar} picture={picture} motion={motion}/><input id="alias" required maxLength={24} value={name} onChange={e=>setName(e.target.value)}/>
            <button type="button" className="icon" title="Random nickname and avatar" onClick={shuffle}><Dices/></button>
          </div>
          {join?<><div className="keyline"><label htmlFor="request">{useContact?'1. Your reusable contact key':'1. Send your guest key to the host'}</label>
            <button type="button" disabled={!activeKey} onClick={()=>api.copy(activeKey).then(()=>setCopied(true)).catch(e=>setError(e.message))}>
              {copied?<><Check/>Copied</>:<><Copy/>Copy key</>}
            </button></div>
            <input id="request" className="request" value={activeKey} readOnly onFocus={e=>e.target.select()}/>
            <label className="toggle"><input type="checkbox" checked={useContact} onChange={async e=>{
              const checked=e.target.checked
              setCopied(false)
              try{if(checked)setPersonal(await api.personalKey());setUseContact(checked)}
              catch(err){setError((err as Error).message)}
            }}/>Use my saved contact key across sessions</label>
            {useContact&&<small>Friends who know this key can link your sessions.</small>}
            <label htmlFor="code">2. Paste the host’s encrypted invite</label>
            <input required className="field" id="code" value={code} placeholder="Paste invite here" maxLength={860} onChange={e=>{setCode(e.target.value)}}/>
            {code.trim().startsWith('skippy3.')&&<small className="hint">Experimental Stage. This PC may mix and relay voice or become host. Audio can pause during recovery.</small>}
            </>:<>
            <label htmlFor="room">Room name</label>
            <div className="field"><Hash/><input id="room" required maxLength={36} value={room} onChange={e=>setRoom(e.target.value)}/></div>
            <div className="route">
              <div><label htmlFor="mode">Room type</label>
                <select id="mode" value={mode} onChange={e=>{setMode(e.target.value as typeof mode);setSeats(e.target.value==='call'?'8':'12001')}}>
                  <option value="call">Group call</option><option value="open">Open Stage</option><option value="stage">Moderated Stage</option>
                </select>
              </div>
              <div><label htmlFor="seats">Seats</label>
                <input className="field" type="number" min={2} max={mode==='call'?8:20000} required id="seats" value={seats} onChange={e=>setSeats(e.target.value)}/>
              </div>
            </div>
            <small className="hint">{mode==='open'?'Experimental · 2–20,000 seats. Everyone can speak. Peers mix audio. Live capacity unverified.':mode==='stage'?'Experimental · 2–20,000 seats. One mic at a time. Live capacity unverified.':'2–8 seats. Everyone can speak. Automatic host handoff.'}</small>
          </>}
          <div className={'route '+(tor?'private':'')}>
            <div><label htmlFor="network">Network</label>
              <select id="network" value={network} onChange={e=>{setNetwork(e.target.value);reset();setBusy(false);setError('');setConsent(false);setPublicIP('')}}>
                {networks.map(n=><option key={n.id} value={n.id}>{n.label}</option>)}
              </select>
            </div>
            {!tor&&<div><div className="portLabel"><label htmlFor="port">UDP port</label><button type="button" title="Port setup" onClick={()=>setHelp('port')}><CircleHelp/></button></div>
              <div className="field"><NetworkIcon/><input id="port" inputMode="numeric" required={!join} placeholder="Auto" maxLength={5} value={join?localPort:port} onChange={e=>(join?setLocalPort:setPort)(e.target.value.replace(/\D/g,''))}/></div>
            </div>}
          </div>
          {direct?<div className="directSetup">
            {!join&&<><label htmlFor="publicIP">Your public IPv4 address</label>
              <input className="field" id="publicIP" autoComplete="off" maxLength={15} required placeholder="From your router’s internet settings" value={publicIP} onChange={e=>setPublicIP(e.target.value)}/></>}
            <small className="hint">Encrypted without Tor. {join?'Use a trusted invite. Leave the guest port blank for automatic selection.':'Forward only this UDP port to this device if needed. Close it after hosting.'}</small>
            <label className="toggle"><input type="checkbox" required checked={consent} onChange={e=>setConsent(e.target.checked)}/>I understand peers can see my IP address.</label>
          </div>:<small className="hint">{tor?'Tor hides your IP from room members. Your provider may see Tor use. Calls may have more delay.':'Only other Skippy windows on this PC can connect.'}</small>}
        </fieldset>
        {(failure||error)&&<p role="alert">{failure||error}</p>}
        <button className="primary start" type="submit" disabled={waiting||loadingProfile||!network||direct&&!consent}>{waiting?<><LoaderCircle className="spin"/>{progress}</>:<>{join?'Join room':'Create room'}<ArrowRight/></>}</button>
        {waiting?<button type="button" className="subtle" onClick={async()=>{await api.leave();setBusy(false);setCode('');setCopied(false);setRequest(await api.request())}}>Cancel</button>:
        <div className="footerLinks"><button type="button" className="subtle" onClick={()=>setHelp('book')}><BookUser/>Contacts</button>
        <button type="button" className="subtle" onClick={()=>setHelp('privacy')}><ShieldCheck/>How privacy works</button></div>}
      </form>
    </div>
    {help==='privacy'&&<Privacy close={()=>setHelp('')}/>}
    {help==='profile'&&<ProfileEditor initial={{name,avatar,bio,picture,motion}} saved={saved} close={()=>setHelp('')}
      done={p=>{apply(p);if(!p)shuffle();setHelp('');setError('')}}/>}
    {help==='book'&&<AddressBook close={()=>setHelp('')} onForget={()=>{setPersonal('');setUseContact(false);setCopied(false);setCode('')}}/>}
    {help==='port'&&direct&&<Modal title="Direct internet" close={()=>setHelp('')}>
      <p>Use this mode only with people you trust. Direct connections expose your IP and can attract unwanted traffic. Encryption protects the content.</p>
      <p>The host needs a reachable public IPv4 address and UDP port. Check your router’s internet settings and use the same external and internal port. Guests behind restrictive networks may miss peer links or be unable to take over hosting.</p>
      <p>For carrier-grade NAT or IP privacy, choose Tor on both devices.</p>
      <button className="primary" onClick={()=>setHelp('')}>Got it</button>
    </Modal>}
    {help==='port'&&!direct&&<Modal title="This computer only" close={()=>setHelp('')}>
      <p>This mode connects two or more windows on the same PC. Each uses its own loopback port. Leave the guest port blank for automatic selection.</p>
      <p>For separate computers use Private internet. No port forwarding is needed.</p>
      <button className="primary" onClick={()=>setHelp('')}>Got it</button>
    </Modal>}
  </main>
}
