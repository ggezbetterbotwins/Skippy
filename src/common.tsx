import {useEffect,useRef,useState,type ReactNode} from 'react'
import {X,ShieldCheck,Users,History,Radio,LockKeyhole} from 'lucide-react'

export const api=window.skippy
export function Brand(){
  return <div className="brand"><img src="/bunny.svg" alt="" />Skippy</div>
}
function Sprite({picture,motion,speaking}:{picture:string,motion:number[],speaking:boolean}){
  const [frame,setFrame]=useState(0)
  const durations=motion.join(',')
  useEffect(()=>{
    setFrame(0)
    if(!speaking||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const times=durations.split(',').map(Number)
    let i=0
    function advance(){
      i=(i+1)%times.length
      setFrame(i)
      timer=window.setTimeout(advance,times[i])
    }
    let timer=window.setTimeout(advance,times[0])
    return ()=>window.clearTimeout(timer)
  },[picture,speaking,durations])
  const f=speaking?frame:0
  return <svg className="avatar portrait" data-frame={f} viewBox={f%4+' '+Math.floor(f/4)+' 1 1'} aria-hidden="true">
    <image href={picture} width="4" height="4"/>
  </svg>
}
export function Avatar({n,picture,motion,speaking=false}:{n:number,picture?:string,motion?:number[],speaking?:boolean}){
  if(picture&&motion)return <Sprite picture={picture} motion={motion} speaking={speaking}/>
  if(picture)return <img className="avatar portrait" src={picture} alt=""/>
  const [bg,fur,inner]=[
    ['#e9dfff','#fefaff','#e9bcea'],['#ffe2cb','#ffb667','#f68b60'],
    ['#c5f2e7','#f7faff','#b5bfe2'],['#ffdeec','#fff5ef','#f6afbf'],
    ['#dbe6ff','#a2abd9','#8991c1'],['#ffedbe','#f5cd7c','#db9455']
  ][n]
  return <svg className="avatar" viewBox="0 0 48 48" aria-hidden="true">
    <circle cx="24" cy="24" r="24" fill={bg}/>
    {[1,-1].map(s=><g key={s} transform={'translate(24 0) scale('+s+' 1)'}>
      {n%3===0?<><ellipse cx="-8" cy="16" rx="5" ry="12" transform="rotate(-17 -8 16)" fill={fur}/><ellipse cx="-8" cy="16" rx="2.3" ry="8" transform="rotate(-17 -8 16)" fill={inner}/></>:
      n%3===1?<path d="M-16 27Q-19 6-14 10L0 21Z" fill={fur}/>:<><circle cx="-11" cy="17" r="6.8" fill={fur}/><circle cx="-11" cy="17" r="4" fill={inner}/></>}
    </g>)}
    <path d="M7 30Q7 16 24 16T41 30Q41 41 24 41T7 30" fill={fur}/>
    {[17,31].map(x=><rect key={x} x={x-1.6} y="25" width="3.2" height="5" rx="1.6" fill="#352a52"/>)}
    <path d="M21 31q2 3 3 0q1 3 3 0" fill="none" stroke="#483754" strokeWidth="1.45" strokeLinecap="round"/>
    {[13,35].map(x=><ellipse key={x} cx={x} cy="32" rx="3" ry="1.8" fill="#ff9da7" opacity=".8"/>)}
  </svg>
}
export function Modal({title,close,children}:{title:string,close:()=>void,children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{ref.current?.showModal()},[])
  return <dialog aria-label={title} ref={ref} onCancel={close} onClick={e=>{if(e.target===ref.current) close()}}>
    <div className="modal"><header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={close}><X/></button></header>{children}</div>
  </dialog>
}
export function Privacy({close}:{close:()=>void}){
  return <Modal title="Privacy in Skippy" close={close}>
    <article><ShieldCheck/><div><b>Encrypted between peers</b><p>Group calls use pairwise encrypted links. Open Stage relays hear, mix and sign audio for each connection. A relay can change the mix. Moderated Stage preserves the speaker’s signature. Members can record calls and recognize saved profiles.</p></div></article>
    <article><Users/><div><b>Private internet</b><p>Tor relays connect temporary onion addresses. Room members don’t receive your IP. Your provider may see Tor use, and your entry relay can see your IP. Traffic patterns may identify you.</p></div></article>
    <article><LockKeyhole/><div><b>Direct internet reveals IP addresses</b><p>Direct uses encrypted UDP without Tor. Peers can see your IP and send traffic to it. Only use trusted invites. Camera and screen broadcasts are visible to everyone in the room, including new arrivals.</p></div></article>
    <article><History/><div><b>Short-term history</b><p>Peers retain up to 100 posts and 12 MB of encoded media in memory. New members receive this history. GIFs and videos may contain metadata. Saved copies survive leaving.</p></div></article>
    <article><Radio/><div><b>No direct internet fallback</b><p>Group calls elect a new host. Stage prepares encrypted standby links for handoff. A failed relay, unfinished handoff, network split or flood may interrupt the room.</p></div></article>
    <button className="primary" onClick={close}>Got it</button>
  </Modal>
}
