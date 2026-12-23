'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {Receiver}=require('./invites.cjs')
const {requireSecureStorage}=require('./secure-storage.cjs')
const limit=50000
const validKey=s=>typeof s==='string' && /^skippy-key\.[\w-]{43}$/.test(s) &&
  Buffer.from(s.slice(11),'base64url').toString('base64url')===s.slice(11)
function validate(name,key){
  if(typeof name!=='string' || !name.trim() || name.length>64 || /[\p{Cc}\p{Cf}]/u.test(name) || !validKey(key))
    throw Error('Use a name of 1–64 characters and a valid Skippy contact key.')
}

// Electron safeStorage protects the whole record with OS-backed encryption.
// No plaintext file, cloud sync, default identity or room logs.
class Contacts {
  constructor(dir,storage){
    this.dir=dir
    this.file=path.join(dir,'contacts.v1')
    this.storage=storage
  }
  load(){
    requireSecureStorage(this.storage)
    if(!fs.existsSync(this.file))return {entries:[],secret:null}
    try{
      const data=JSON.parse(this.storage.decryptString(fs.readFileSync(this.file)))
      if(!Array.isArray(data.entries)||data.entries.length>limit)throw Error()
      for(const row of data.entries)validate(row.name,row.key)
      return data
    }catch{throw Error('The address book could not be decrypted. The existing file is unchanged.')}
  }
  save(data){
    if(data.entries.length>limit)throw Error('Your address book can store up to 50,000 contacts.')
    requireSecureStorage(this.storage)
    fs.mkdirSync(this.dir,{recursive:true,mode:0o700})
    const dest=this.file+'.'+randomUUID()+'.tmp'
    const bytes=this.storage.encryptString(JSON.stringify(data))
    fs.writeFileSync(dest,bytes,{flag:'wx',flush:true,mode:0o600})
    fs.renameSync(dest,this.file)
  }
  receiver(){
    const data=this.load()
    const r=new Receiver(data.secret)
    if(!data.secret){
      data.secret=r.sk.toString('hex')
      this.save(data)
    }
    return r
  }
  list(){return this.load().entries}
  update(action,input){
    const data=this.load()
    const rows=new Map(data.entries.map(row=>[row.key,row]))
    if(action==='forget'){
      if(!data.secret)throw Error('There is no saved personal key.')
      const current=new Receiver(data.secret)
      current.destroy()
      if(current.request!==input)throw Error('Your saved key has changed. Reopen Contacts.')
      data.secret=null
    }else if(action==='remove'){
      if(!rows.delete(input))throw Error('Contact not found.')
    }else if(action==='save'){
      const name=input?.name?.trim(),key=input?.key?.trim()
      validate(name,key)
      rows.set(key,{name,key})
    }else if(action==='import'){
      if(typeof input!=='string'||input.length>8000000)throw Error('Import limit is 8 million characters.')
      let i=0
      for(const line of input.split(/\r?\n/)){
        i++
        if(!line.trim())continue
        const separator=Math.max(line.lastIndexOf(','),line.lastIndexOf('\t'))
        if(separator<1)throw Error('Check line '+i+'. Use name,skippy-key.…')
        const name=line.slice(0,separator).trim(),key=line.slice(separator+1).trim()
        validate(name,key)
        if(!rows.has(key))rows.set(key,{name,key})
        if(rows.size>limit)throw Error('Import exceeds 50,000 contacts.')
      }
    }else throw Error('Unknown contact action.')
    data.entries=Array.from(rows.values())
    this.save(data)
    return data.entries
  }
}
module.exports={Contacts}
