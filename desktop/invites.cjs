'use strict'
const sodium = require('sodium-native')
const {randomBytes} = require('node:crypto')
const {endpoint} = require('./transport.cjs')
const key = k => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k)
const duration = 10*60*1000

function seal(request,parts){
  if(typeof request!=='string' || !/^skippy-key\.[\w-]{43}$/.test(request.trim()))
    throw Error('Paste the guest key from Join a room.')
  const recipient=Buffer.from(request.trim().slice(11),'base64url')
  if(recipient.toString('base64url')!==request.trim().slice(11))throw Error('Invalid guest key.')
  const plain=Buffer.from(JSON.stringify(parts))
  const cipher=Buffer.alloc(plain.length+sodium.crypto_box_SEALBYTES)
  try {sodium.crypto_box_seal(cipher,plain,recipient)}
  catch {throw Error('Invalid guest key.')}
  finally {sodium.sodium_memzero(plain)}
  return cipher.toString('base64url')
}

// Only the host wraps a delegated ticket. Compare the inner ticket's
// root against the host-supplied pin before contacting any relay.
function stageEnvelope(request,root,code){
  return 'skippy3.'+seal(request,[3,root,code])
}

// The renderer receives only a public request and sealed invite strings.
// A new receiver is made for each new session. Failed joins can retry.
class Receiver {
  constructor(saved) {
    this.pk = Buffer.alloc(sodium.crypto_box_PUBLICKEYBYTES)
    this.sk = Buffer.alloc(sodium.crypto_box_SECRETKEYBYTES)
    if(saved){
      if(!key(saved))throw Error('Invalid contact key.')
      this.sk.write(saved,'hex')
      sodium.crypto_scalarmult_base(this.pk,this.sk)
    }else sodium.crypto_box_keypair(this.pk,this.sk)
    this.request='skippy-key.'+this.pk.toString('base64url')
  }
  destroy() { sodium.sodium_memzero(this.sk); this.closed=true }
  unseal(code){
    const bytes=Buffer.from(code.slice(8),'base64url')
    if(bytes.toString('base64url')!==code.slice(8))throw Error()
    const plain=Buffer.alloc(bytes.length-sodium.crypto_box_SEALBYTES)
    try {
      if (!sodium.crypto_box_seal_open(plain,bytes,this.pk,this.sk)) throw Error()
      return JSON.parse(plain.toString())
    } finally {sodium.sodium_memzero(plain)}
  }
  open(code,network) {
    if (typeof code !== 'string' || !/^skippy[23]\.[\w-]{80,850}$/.test(code.trim()) || this.closed)
      throw Error('Use a new Skippy invite made for your guest key.')
    let target,root
    try {
      code=code.trim()
      if(code.startsWith('skippy3.')){
        const [v,pin,inner]=this.unseal(code)
        if(v!==3 || !key(pin) || typeof inner!=='string')throw Error()
        root=pin
        code=inner
      }
      if(!/^skippy2\.[\w-]{80,490}$/.test(code))throw Error()
      const [version,scope,host,port,id,secret,expires,stage]=this.unseal(code)
      if(stage!==root)throw Error()
      if(version!==2 || !endpoint({host,port}) || !key(id) || !key(secret) || !Number.isSafeInteger(expires)) throw Error()
      target={scope,host,port,id,secret,expires,stage}
    } catch {throw Error('This invite is damaged or was made for another guest key.')}
    if (target.expires<=Date.now()) throw Error('Invite expired. Ask the host for a new one.')
    if (target.scope!==network.scope || !network.allows(target.host))
      throw Error('This invite is outside the selected network. No connection was attempted.')
    return target
  }
}

class Tickets {
  constructor(){this.active=new Map()}
  issue(request,scope,host,port,id,stage) {
    const secret=randomBytes(32).toString('hex')
    const expires=Date.now()+duration
    const cipher=seal(request,[2,scope,host,port,id,secret,expires,...(stage?[stage]:[])])
    for (const [k,v] of this.active) if(v.expires<=Date.now() || v.request===request.trim()) this.active.delete(k)
    if(this.active.size>=32) throw Error('Revoke unused invites before creating another.')
    this.active.set(secret,{expires,request:request.trim()})
    return 'skippy2.'+cipher
  }
  redeem(secret){
    if(!key(secret)) return false
    const entry=this.active.get(secret)
    this.active.delete(secret)
    return !!entry && entry.expires>Date.now()
  }
  clear(){this.active.clear()}
}
module.exports={Receiver,Tickets,stageEnvelope}
