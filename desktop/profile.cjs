'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {requireSecureStorage}=require('./secure-storage.cjs')
const label=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\p{Cc}\p{Cf}]/u.test(s)
const valid=p=>!!p&&label(p.name,24)&&!!p.name.trim()&&Number.isInteger(p.avatar)&&p.avatar>=0&&p.avatar<6&&
  (p.bio===undefined||label(p.bio,96))&&
  (p.motion===undefined||!!p.picture&&Array.isArray(p.motion)&&p.motion.length>=2&&p.motion.length<=16&&
    p.motion.every(ms=>Number.isInteger(ms)&&ms>=60&&ms<=3000))&&
  (p.picture===undefined||p.picture===''||(typeof p.picture==='string'&&p.picture.length<=2800&&
  /^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(p.picture)))
function clean(p){
  if(!valid(p))throw Error('Use a name of 1–24 characters, a short bio and a Skippy avatar.')
  return {name:p.name.trim(),avatar:p.avatar,bio:p.bio?.trim()||'',picture:p.picture||'',...(p.motion?{motion:[...p.motion]}:{})}
}
class Profile {
  constructor(dir,storage){
    this.file=path.join(dir,'profile.v1')
    this.storage=storage
  }
  load(){
    if(!fs.existsSync(this.file))return null
    requireSecureStorage(this.storage)
    try{
      return clean(JSON.parse(this.storage.decryptString(fs.readFileSync(this.file))))
    }catch{throw Error('This saved profile could not be opened. You can still use a temporary nickname.')}
  }
  save(p){
    if(p===null){
      fs.rmSync(this.file,{force:true})
      return null
    }
    const data=clean(p)
    requireSecureStorage(this.storage)
    const bytes=this.storage.encryptString(JSON.stringify(data))
    const tmp=this.file+'.'+randomUUID()+'.tmp'
    fs.mkdirSync(path.dirname(tmp),{recursive:true,mode:0o700})
    fs.writeFileSync(tmp,bytes,{flush:true,flag:'wx',mode:0o600})
    fs.renameSync(tmp,this.file)
    return data
  }
}
module.exports={Profile,clean,valid}
