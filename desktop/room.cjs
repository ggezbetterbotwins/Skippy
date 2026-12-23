'use strict'
const { EventEmitter } = require('node:events')
const { randomBytes } = require('node:crypto')
const { selectNetwork } = require('./network.cjs')
const { Tickets,stageEnvelope } = require('./invites.cjs')
const crypto = require('hypercore-crypto')
const { Transport, addr, endpoint } = require('./transport.cjs')
const { OnionTransport } = require('./onion.cjs')
const profiles=require('./profile.cjs')
const {Stage,capacity}=require('./stage.cjs')
const {Video}=require('./video.cjs')
const {parseMedia}=require('./attachments.cjs')

const token = () => randomBytes(32).toString('hex')
const key = k => typeof k === 'string' && /^[a-f0-9]{64}$/.test(k)
const label = (v, max) => typeof v === 'string' && v.length <= max && v.trim().length &&
  !/[\p{Cc}\p{Cf}]/u.test(v)
const validProfile=profiles.valid
const profile = p => ({...profiles.clean(p),voice:!!p.voice,muted:!!p.muted})
const MAX = 8

function content(text, photo) {
  return typeof text === 'string' && text.length <= 3000 && (text.trim() || photo) &&
    (photo===''||!!parseMedia(photo))
}
const signed = (room, m) => Buffer.from(JSON.stringify(
  ['skippy/post/1',room,m.author,m.name,m.avatar,m.at,m.nonce,m.text,m.photo,...(m.picture||m.bio?[m.picture||'',m.bio||'']:[]),...(m.motion?[m.motion]:[])]
))

class Room extends EventEmitter {
  constructor({name,avatar,picture,bio,motion,port,room,code,network,mode='call',seats,publicIP,directConsent},receiver,torDirectory) {
    super()
    if (!validProfile({name,avatar,picture,bio,motion})) throw Error('Choose a nickname of up to 24 characters.')
    this.network = selectNetwork(network)
    this.private = this.network.scope==='tor'
    if (code != null && !receiver) throw Error('Missing guest key.')
    const target = code != null ? receiver.open(code,this.network) : null
    this.direct=this.network.scope==='direct'
    if(this.direct){
      if(directConsent!==true)throw Error('Direct internet reveals your IP to other peers. Confirm before connecting.')
      if(!target&&!this.network.allows(publicIP))throw Error('Enter your public IPv4 address. Private or shared addresses cannot host a direct room.')
      this.network.consent=true
      if(!target)this.advertised={host:publicIP,port}
    }
    const stage=target?!!target.stage:(mode==='stage'||mode==='open')
    this.capacity=!target && !stage?capacity(seats??MAX):MAX
    if(this.capacity>MAX)throw Error('Use Stage for more than eight seats.')
    if(!target && stage)capacity(seats)
    if (!target && !label(room,36)) throw Error('Enter a room name of up to 36 characters.')
    if (!this.private && !(Number.isInteger(port) && ((target && port === 0) || port >= 1024 && port <= 65535)))
      throw Error('Use a UDP port between 1024 and 65535.')
    this.me = {...profiles.clean({name,avatar,picture,bio,motion}), voice:false, muted:true}
    this.links = new Map()
    this.roster = new Map()
    this.history = []
    this.size = 0
    this.tickets = new Tickets()
    this.video=new Video(this)
    const callbacks=[this.network,from=>this.accept(from),(l,p)=>this.receive(l,p),l=>this.lost(l)]
    this.net = this.private ? new OnionTransport(...callbacks,torDirectory,
      status=>this.emit('progress',status),why=>this.abort(why)) : new Transport(port,...callbacks)
    if(!this.private)this.net.failed=why=>this.abort(why)
    this.id = this.net.id
    this.host = target?.id || this.id
    this.room = target ? '' : room.trim()
    this.roomId = target ? null : token()
    this.joinSecret = target?.secret
    if(stage)this.stage=new Stage(this,target,seats,!target&&mode==='open')
    if(this.private){
      this.net.start().then(()=>{
        if(this.closed)return
        if(!target)return this.changed()
        this.emit('progress','Reaching the private room…')
        this.timeout=setTimeout(()=>this.fail(),120000)
        const dial=()=>{
          if(!this.roomId && !this.closed)this.net.dial(target,target.id,'join')
          else clearInterval(this.retry)
        }
        this.retry=setInterval(dial,6000)
        dial()
      }).catch(()=>this.abort('Tor could not start or connect. No direct fallback was used.'))
    }else if (target) {
      this.net.dial(target, target.id, 'join')
      this.timeout = setTimeout(() => this.fail(), 12000)
    }
    this.timer = setInterval(() => {
      if(this.private && !this.net.ready)return
      if(this.stage)return this.stage.tick()
      if (this.host === this.id) this.publish()
      else this.connectPeers()
    }, 2500)
  }

  fail() {
    if (this.closed || this.roomId) return
    this.abort(this.private?'Private connection failed. Check Tor connectivity and request a fresh invite.':'Could not join. Check the invite, room capacity and UDP reachability.')
  }
  abort(why){
    if(this.closed)return
    this.emit('failure',why)
    this.close()
  }

  get address(){
    return this.direct?this.advertised:{host:this.private?this.net.host:this.network.bind,port:this.net.port}
  }
  invite(request) {
    if (this.host !== this.id || this.closed) throw Error('Only the current host can invite people.')
    if(this.stage)return this.stage.invite(request).then(code=>stageEnvelope(request,this.id,code))
    const {host,port}=this.address
    if (!this.network.allows(host)) throw Error('Private service is not ready.')
    return this.tickets.issue(request,this.network.scope,host,port,this.id)
  }

  accept(from) {
    if (!this.roomId) return
    if(this.stage)return this.stage.repair.accept(from)||this.stage.continuity.accept(from)||(this.stage.nextSlot()>=0?{intent:'join'}:undefined)
    if(this.links.size>=this.capacity-1)return
    if (this.host === this.id) return {intent:'join'}
    for (const [id,p] of this.roster) {
      if (id < this.id && !this.links.has(id) && addr(p) === addr(from))
        return {intent:'peer',expected:id}
    }
  }

  receive(l,p) {
    if (p === null) {
      // The transport checks the expected Noise key before releasing any invite.
      l.write({type:l.intent, scope:this.network.scope, service:this.net.host, profile:this.me,roomId:['reserve','repair','resume'].includes(l.intent)?this.roomId:undefined,secret:l.intent === 'join' ? this.joinSecret : undefined})
      return
    }
    if (!l.ready) return this.admit(l,p)
    if (this.links.get(l.id) !== l) return
    if(Buffer.isBuffer(p.videoFrame))return this.video.receive(l,p.videoFrame)
    if(this.stage)return this.stage.receive(l,p)
    if (Buffer.isBuffer(p)) {
      if (this.me.voice && l.profile.voice && !l.profile.muted && p.length)
        this.emit('audio',l.id,p)
      return
    }
    switch (p.type) {
      case 'roster':
        if (l.id !== this.host || !Array.isArray(p.peers) || p.peers.length >= MAX) return
        this.roster.clear()
        for (const q of p.peers) {
          if (key(q?.id) && q.id !== this.id && q.id !== this.host && endpoint(q) && this.network.allows(q.host) && validProfile(q))
            this.roster.set(q.id, {...profile(q), host:q.host,port:q.port})
        }
        this.connectPeers()
        this.report()
        this.changed()
        break
      case 'links':
        if (this.host !== this.id || !Array.isArray(p.ids) || p.ids.length >= MAX || !p.ids.every(key)) return
        l.direct = new Set(p.ids)
        this.changed()
        break
      case 'voice':
        l.profile.voice = !!p.voice
        l.profile.muted = !!p.muted
        this.changed()
        break
      case 'replay':
      case 'post':
        if (p.item?.author === l.id && p.item.name === l.profile.name && p.item.avatar === l.profile.avatar)
          this.store(p.item)
        break
      case 'history':
        if (l.id === this.host) this.store(p.item)
        break
      case 'inventory':
        // A post created while two guests were connecting can miss the first send.
        // Reconcile only the local author's posts, once per authenticated link.
        if (l.synced || !Array.isArray(p.have) || p.have.length > 100 || !p.have.every(key)) return
        l.synced = true
        for (const item of this.history) {
          if (item.author === this.id && !p.have.includes(item.nonce)) l.write({type:'replay',item})
        }
        break
      case 'bye':
        l.close()
        break
    }
  }

  admit(l,p) {
    if(p.attachmentVersion!==1){
      if(l.initiator&&l.intent==='join')this.abort('Incompatible room. Everyone needs Skippy 0.8.0 and a fresh invite.')
      return l.close()
    }
    l.video=p.videoVersion===1
    if(this.direct&&l.initiator&&l.intent==='join'&&!this.roomId){
      if(!endpoint(p.observed)||!this.network.allows(p.observed.host))return l.close()
      this.advertised={host:p.observed.host,port:p.observed.port}
    }
    l.batch=p.mediaVersion===2
    if(this.stage&&!l.batch)return l.close()
    if (p.scope !== this.network.scope || !validProfile(p.profile) || this.links.has(l.id) || (!this.stage&&this.links.size >= this.capacity-1)) return l.close()
    if(this.stage)return this.stage.admit(l,p)
    const joining = l.intent === 'join'
    if (l.initiator) {
      if (p.type !== 'welcome') return l.close()
      if (joining) {
        if (this.roomId || l.id !== this.host || !label(p.room,36) || !key(p.roomId)) return l.close()
        this.room = p.room
        if(!Number.isInteger(p.capacity??MAX)||(p.capacity??MAX)<2||(p.capacity??MAX)>MAX)return l.close()
        this.capacity=p.capacity??MAX
        this.roomId = p.roomId
        this.joinSecret = null
        clearTimeout(this.timeout)
        clearInterval(this.retry)
      } else if (!this.roster.has(l.id) || this.roomId !== p.roomId) return l.close()
    } else {
      if (p.type !== l.intent) return l.close()
      if (joining) {
        if (this.host !== this.id || !this.tickets.redeem(p.secret)) return l.close()
      } else if (!this.roster.has(l.id)) return l.close()
      l.write({type:'welcome',scope:this.network.scope,profile:this.me,room:this.room,roomId:this.roomId,capacity:this.capacity})
    }
    l.ready = true
    l.profile = profile(p.profile)
    this.links.set(l.id,l)
    if (this.host === this.id) this.publish()
    else this.report()
    this.changed()
    if (!l.initiator && joining) for (const item of this.history) l.write({type:'history',item})
    if (!joining) l.write({type:'inventory',have:this.history.filter(m=>m.author===l.id).map(m=>m.nonce)})
  }

  // In Tor rooms the only endpoints exchanged are ephemeral onion names.
  publish() {
    const peers = [...this.links.values()].map(l => ({id:l.id,...l.to,...l.profile,picture:'',bio:'',motion:undefined}))
    for (const l of this.links.values()) l.write({type:'roster',peers:peers.filter(p=>p.id!==l.id)})
  }
  report() {
    const host = this.links.get(this.host)
    if (host) host.write({type:'links',ids:[...this.links.keys()]})
  }
  connectPeers() {
    for (const [id,p] of this.roster) {
      if (this.links.has(id)) continue
      if (this.id < id) this.net.dial(p,id,'peer')
      else if(!this.private)this.net.send(Buffer.from('SKIP'),p)
    }
  }

  lost(l) {
    if (!l.ready || this.links.get(l.id) !== l) {
      if (l.initiator && l.intent === 'join' && !this.roomId) this.fail()
      return
    }
    this.links.delete(l.id)
    if(this.stage)return this.stage.lost(l)
    if (this.host === l.id) {
      // Fresh independent random public keys give every survivor the same lottery.
      this.host = [this.id,...this.links.keys()].sort()[0]
      this.roster.clear()
      this.tickets.clear()
    }
    if (this.host === this.id) this.publish()
    else this.report()
    this.changed()
  }

  state() {
    if(this.stage)return this.stage.state()
    const members = new Map([[this.id,{...this.me,connected:true}]])
    for (const [id,p] of this.roster) members.set(id,{...profile(p),connected:false})
    for (const [id,l] of this.links) members.set(id,{...l.profile,connected:true})
    const incomplete = this.host === this.id && [...this.links.values()].some(l =>
      [...this.links.keys()].some(id => id !== l.id && !l.direct?.has(id)))
    return {room:this.room,host:this.host,id:this.id,port:this.net.port,incomplete,scope:this.network.scope,capacity:this.capacity,
      people:[...members].map(([id,p])=>({id,...p}))}
  }
  changed() {
    if (this.roomId && !this.closed && (!this.private || this.net.ready)) this.emit('state',this.state())
  }
  setVoice(voice,muted) {
    if(this.stage&&!this.stage.allowed&&voice&&!muted)throw Error('The host must grant you the microphone first.')
    this.me.voice = !!voice
    this.me.muted = !voice || !!muted
    if(this.stage){
      if(this.me.muted)this.stage.mixer?.queue.delete(this.id)
      return this.changed()
    }
    for (const l of this.links.values()) l.write({type:'voice',voice:this.me.voice,muted:this.me.muted})
    this.changed()
  }
  audio(data) {
    if (!this.me.voice || this.me.muted || !(data instanceof Uint8Array) || !data.length || data.length > 1099) return
    if(this.stage)return this.stage.audio(data)
    const frame = Buffer.concat([Buffer.from([0]),data])
    for (const l of this.links.values()) if (l.profile.voice) l.voice(frame)
  }

  post(text,photo='') {
    if(this.stage&&!this.stage.isHost)throw Error('Only the stage host can post announcements.')
    if (!this.roomId || this.closed || !content(text,photo)) throw Error('Invalid message or unsupported attachment.')
    if(photo&&[...this.links.values()].some(l=>!l.spare&&l.files?.queued>12000000))
      throw Error('Wait for queued files to finish before sending another attachment.')
    const item = {author:this.id,...profiles.clean(this.me),at:Date.now(),nonce:token(),text,photo}
    item.sig = crypto.sign(signed(this.roomId,item),this.net.keys.secretKey).toString('hex')
    this.store(item)
    if(this.stage)this.changed()
    for (const l of this.links.values()) if(!l.spare)l.write({type:'post',item})
  }
  store(m) {
    if (!m || !key(m.author) || !validProfile(m) || !key(m.nonce) || !Number.isSafeInteger(m.at) ||
        m.at < 0 || m.at > 8640000000000000 ||
        typeof m.sig !== 'string' || !/^[0-9a-f]{128}$/.test(m.sig) ||
        this.history.some(h=>h.sig===m.sig) || !content(m.text,m.photo) ||
        !crypto.verify(signed(this.roomId,m),Buffer.from(m.sig,'hex'),Buffer.from(m.author,'hex'))) return
    const {author,name,avatar,at,nonce,text,photo,sig} = m
    const item = {author,name,avatar,at,nonce,text,photo,sig,picture:m.picture||'',bio:m.bio||'',...(m.motion?{motion:[...m.motion]}:{})}
    this.history.push(item)
    this.size += photo.length
    const removed = []
    while (this.history.length > 100 || this.size > 12000000) {
      const old = this.history.shift()
      this.size -= old.photo.length
      removed.push(old.sig)
    }
    this.emit('post',item,removed)
    return true
  }
  close() {
    if (this.closed) return
    this.closed = true
    this.stage?.close()
    clearInterval(this.retry)
    clearTimeout(this.timeout)
    clearInterval(this.timer)
    for (const l of this.links.values()) l.write({type:'bye'})
    this.net.close()
    this.tickets.clear()
    this.history.length = 0
    this.links.clear()
    this.roster.clear()
    this.removeAllListeners()
  }
}
module.exports = {Room}
