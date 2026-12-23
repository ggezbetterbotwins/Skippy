import {useEffect,useMemo,useState} from 'react'
import {BookUser,Check,Copy,FileUp,KeyRound,Pencil,Plus,Search,Trash2,UserPlus} from 'lucide-react'
import {api,Modal} from './common'
const perPage=30
export function AddressBook({close,pick,onForget}:{close:()=>void,pick?:(key:string)=>void,onForget?:()=>void}){
  const [list,setList]=useState<Contact[]>([])
  const [filter,setFilter]=useState('')
  const [page,setPage]=useState(0)
  const [mode,setMode]=useState<'list'|'add'|'edit'|'delete'|'import'|'key'|'forget'>('list')
  const [name,setName]=useState('')
  const [key,setKey]=useState('')
  const [bulk,setBulk]=useState('')
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [copied,setCopied]=useState(false)
  useEffect(()=>{api.contacts().then(setList).catch(e=>setError(e.message))},[])
  const filtered=useMemo(()=>{
    const q=filter.toLowerCase().trim()
    return q?list.filter(c=>c.name.toLowerCase().includes(q)||c.key.toLowerCase().includes(q)):list
  },[filter,list])
  function edit(next:typeof mode,person?:Contact){
    setError('');setStatus('');setMode(next)
    setName(person?.name||'');setKey(person?.key||'');setCopied(false);setBulk('')
  }
  async function save(){
    if(busy)return
    setBusy(true);setError('')
    try{
      const data=mode==='forget'?await api.editContacts('forget',key):mode==='delete'?await api.editContacts('remove',key):
        mode==='import'?await api.editContacts('import',bulk):await api.editContacts('save',{name,key})
      const change=data.length-list.length
      if(mode==='forget'){setKey('');onForget?.()}
      setStatus(mode==='forget'?'Saved personal key removed.':mode==='import'?change.toLocaleString()+' added. Existing keys were skipped.':mode==='delete'?'Contact removed.':'Contact saved.')
      setList(data);setFilter('');setPage(0);setMode('list');setBulk('')
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <Modal title={mode==='list'?('Contacts · '+list.length.toLocaleString()):mode==='key'?'Your contact key':mode==='forget'?'Remove personal key?':mode==='import'?'Import contacts':mode==='delete'?'Remove contact?':mode==='edit'?'Rename contact':'Add contact'} close={close}>
    <div className="book">
    {mode==='list'?<>
      <div className="contactTools">
        <button onClick={()=>edit('add')}><Plus/>Add</button>
        <button onClick={()=>edit('import')}><FileUp/>Import</button>
        <button onClick={()=>edit('key')}><KeyRound/>My key</button>
      </div>
      <div className="field"><Search/><input placeholder="Search contacts" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}/></div>
      {status&&<p role="status">{status}</p>}
      <div className="contacts">
        {!filtered.length?<p>{list.length?'No matching contacts.':'Save a friend’s reusable contact key here, or import a list of up to 50,000 contacts.'}</p>:
          filtered.slice(page*perPage,(page+1)*perPage).map(c=><div key={c.key} className="contactRow">
            <BookUser/><div title={c.key}><b>{c.name}</b><small>{c.key.slice(-14)}</small></div>
            {pick&&<button title={'Invite '+c.name} className="icon" onClick={()=>pick(c.key)}><UserPlus/></button>}
            <button title={'Rename '+c.name} className="icon" onClick={()=>edit('edit',c)}><Pencil/></button>
            <button title={'Remove '+c.name} className="icon" onClick={()=>edit('delete',c)}><Trash2/></button>
          </div>)}
      </div>
      {filtered.length>perPage&&<div className="pages"><button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button>
        {page+1} / {Math.ceil(filtered.length/perPage)}<button disabled={(page+1)*perPage>=filtered.length} onClick={()=>setPage(page+1)}>Next</button></div>}
      <small>Encrypted locally with your operating system. No cloud sync. Only share reusable keys with people you trust.</small>
    </>:mode==='forget'?<>
      <p>Remove your reusable key from Skippy? Invitations made for this key will stop working here. You’ll keep your contacts and any active call.</p>
      <button className="primary danger" disabled={busy} onClick={save}>Confirm removal</button>
    </>:mode==='key'?<>
      <p>Your optional contact key lets friends invite you across sessions. Anyone who sees the same key can link those sessions. One-time guest keys remain the default.</p>
      {key?<><input className="request" aria-label="Personal contact key" readOnly value={key} onFocus={e=>e.target.select()}/>
        <button className="primary" onClick={()=>api.copy(key).then(()=>setCopied(true)).catch(e=>setError(e.message))}>
          {copied?<><Check/>Copied</>:<><Copy/>Copy contact key</>}
        </button><button className="subtle red" onClick={()=>setMode('forget')}>Remove my saved key</button></>:<button className="primary" onClick={()=>api.personalKey().then(setKey).catch(e=>setError(e.message))}>Create or show my key</button>}
    </>:<>
      {mode==='delete'?<p>Remove {name} from this computer? This leaves any current call unchanged.</p>:mode==='import'?<>
        <p>Choose a text file or paste one contact per line. Separate the name and reusable key with a comma or tab. Duplicate keys are skipped.</p>
        <input aria-label="Contact file" type="file" accept=".csv,.tsv,.txt,text/plain" onChange={async e=>{
          const file=e.target.files?.[0]
          if(!file)return
          setBulk('');setError('')
          if(file.size>8000000){setError('Choose a file under 8 MB.');return}
          try{setBulk(await file.text())}catch{setError('This file could not be read.')}
        }}/>
        {bulk.length>12000?<p>{bulk.split(/\r?\n/).filter(s=>s.trim()).length.toLocaleString()} rows ready. <button onClick={()=>setBulk('')}>Clear</button></p>:
        <textarea value={bulk} maxLength={8000000} className="importText" aria-label="Contacts to import" placeholder="Name,skippy-key.…" onChange={e=>setBulk(e.target.value)}
          onPaste={e=>{const text=e.clipboardData.getData('text');if(text.length>12000){e.preventDefault();setBulk(text)}}}/>}
      </>:<>
        <label htmlFor="contact-name">Name on this computer</label>
        <input className="field" id="contact-name" maxLength={64} value={name} onChange={e=>setName(e.target.value)}/>
        <label htmlFor="contact-key">Reusable contact key</label>
        <input className="field" id="contact-key" readOnly={mode==='edit'} maxLength={54} value={key} onChange={e=>setKey(e.target.value)} placeholder="skippy-key.…"/>
        <p>Ask your friend to share their key from Contacts → My key. A temporary guest key stops working after their session.</p>
      </>}
      <button className={'primary '+(mode==='delete'?'danger':'')} disabled={busy||mode==='import'&&!bulk.trim()} onClick={save}>{mode==='delete'?'Remove contact':mode==='import'?'Import contacts':'Save contact'}</button>
    </>}
    {error&&<p role="alert">{error}</p>}
    {mode!=='list'&&<button className="subtle" disabled={busy} onClick={()=>edit('list')}>Back to contacts</button>}
    </div>
  </Modal>
}
