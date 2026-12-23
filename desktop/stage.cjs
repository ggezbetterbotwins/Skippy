'use strict'
const crypto=require('hypercore-crypto')
const {randomBytes}=require('node:crypto')
const {Continuity}=require('./continuity.cjs')
const {Repair}=require('./repair.cjs')
const {Mixer}=require('./mix.cjs')
const profiles=require('./profile.cjs')
const {Bucket}=require('./limits.cjs')

const branches=6, maxSeats=20000
const key=id=>typeof id==='string' && /^[a-f0-9]{64}$/.test(id)
const valid=p=>profiles.valid(p)&&key(p.id)
const identity=p=>({id:p.id,...profiles.clean(p)})
const serialized=parts=>Buffer.from(JSON.stringify(parts))
const sign=(r,bytes)=>crypto.sign(bytes,r.net.keys.secretKey)
const check=(id,bytes,sig)=>key(id)&&typeof sig==='string'&&/^[a-f0-9]{128}$/.test(sig)&&
  crypto.verify(bytes,Buffer.from(sig,'hex'),Buffer.from(id,'hex'))
const ticketId=()=>randomBytes(16).toString('hex')
const validTicket=id=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id)
const grantData=g=>serialized(['skippy/stage/2',g.roomId,g.title,g.capacity,g.rev,g.open,g.previous,
  identity(g.owner),identity(g.speaker)])
const requestData=(roomId,p)=>serialized(['skippy/hand/2',roomId,identity(p)])
const framePrefix=g=>Buffer.from('skippy/voice/1/'+g.roomId+'/'+g.rev+'/')

// Disjoint subtree budgets. The local seat plus all child quotas sum exactly
// to the assigned capacity. Joining or leaving never renumbers another link.
function quota(total,slot){
  return Math.floor((total-1)/branches)+(slot<(total-1)%branches?1:0)
}
function capacity(n){
  if(!Number.isInteger(n)||n<2||n>maxSeats)throw Error('Stage capacity must be between 2 and 20,000.')
  return n
}

class Stage {
  constructor(r,target,seats,open=false){
    this.r=r
    this.root=target?.stage || r.id
    this.isHost=!target
    this.parent=target?.id
    this.budget=target?1:capacity(seats)
    this.total=1
    this.hands=new Map()
    this.requests=new Map()
    this.limit=new Bucket(16,2)
    this.audioLimit=new Bucket(120,65)
    this.last=0
    this.sending=0
    this.continuity=new Continuity(this)
    this.repair=new Repair(this)
    this.open=open
    this.me=identity({id:r.id,...r.me})
    if(this.isHost)this.grantTo(this.me)
  }
  children(){return [...this.r.links.values()].filter(l=>!l.spare&&l.id!==this.parent)}
  childSend(p){for(const l of this.children())l.write(p)}
  up(p){this.r.links.get(this.parent)?.write(p)}
  nextSlot(){
    const occupied=new Set(this.children().map(l=>l.slot))
    for(const entry of this.repair.wait.values())if(!entry.outer)occupied.add(entry.slot)
    for(const {old} of this.repair.retries.values())occupied.add(old.slot)
    for(let i=0;i<branches;i++)if(!occupied.has(i)&&quota(this.budget,i)>0)return i
    return -1
  }
  grantTo(who,announce=true){
    if(!this.isHost || !valid(who))throw Error('Only the stage host can assign the microphone.')
    const r=this.r
    const g={roomId:r.roomId,title:r.room,capacity:this.budget,rev:(this.grant?.rev||0)+1,
      open:this.open,previous:this.continuity.previous,owner:this.me,speaker:identity(who)}
    g.sig=sign(r,grantData(g)).toString('hex')
    this.apply(g,!announce)
    if(announce)this.childSend({type:'floor',grant:g})
  }
  authentic(g,root=this.root){
    return g && key(g.roomId) && valid(g.owner) && g.owner.id===root && valid(g.speaker) &&
      typeof g.title==='string' && g.title.length<=36 && Number.isSafeInteger(g.rev) && g.rev>0 &&
      Number.isInteger(g.capacity) && g.capacity>=2 && g.capacity<=maxSeats &&
      typeof g.open==='boolean'&&Array.isArray(g.previous)&&g.previous.length<=100&&g.previous.every(key)&&
      check(root,grantData(g),g.sig)
  }
  apply(g,transfer=false){
    this.open=g.open
    if(this.open&&!this.mixer)this.mixer=new Mixer(this)
    this.continuity.previous=g.previous
    this.grant={open:this.open,previous:g.previous,roomId:g.roomId,title:g.title,capacity:g.capacity,rev:g.rev,owner:identity(g.owner),speaker:identity(g.speaker),sig:g.sig}
    this.continuity.sync()
    this.prefix=framePrefix(g)
    this.last=0
    this.sending=0
    this.hands.delete(g.speaker.id)
    if(g.speaker.id===this.r.id)this.raised=false
    if(!this.open&&(!transfer||!this.allowed))this.r.me.muted=true
  }
  get allowed(){return this.open||this.grant?.speaker.id===this.r.id}
  get count(){return 1+this.children().reduce((n,l)=>n+l.count,0)}
  get active(){
    return (this.r.me.voice&&!this.r.me.muted?1:0)+this.children().reduce((n,l)=>n+(l.active||0),0)
  }
  get occupied(){
    const now=Date.now()
    let n=1
    for(const t of this.r.tickets.active.values())if(t.expires>now)n++
    for(const child of this.children())n+=child.occupied
    return Math.min(this.budget,n)
  }
  tick(){
    if(!this.grant)return
    this.repair.update()
    this.continuity.refresh()
    if(this.isHost)this.total=this.count
    else this.up({type:'count',n:this.count,occupied:this.occupied,leaf:this.continuity.leaf,tip:this.repair.tip,
      armed:this.continuity.armed?this.continuity.rev:0,active:this.active})
    if(this.isHost)this.live=this.active
    this.childSend({type:'audience',n:this.total,active:this.live||0})
    const now=Date.now()
    for(const [id,p] of this.hands)if(p.until<now)this.hands.delete(id)
    if(this.raised && this.raised<now)this.raised=false
    this.r.changed()
  }
  async invite(request){
    if(this.repair.pending)throw Error('Restoring relay links. Try again shortly.')
    if(!this.grant || this.r.closed || !this.limit.take())throw Error('Wait a moment before inviting again.')
    if(typeof request!=='string'|| !/^skippy-key\.[\w-]{43}$/.test(request))throw Error('Paste a valid guest key.')
    const r=this.r
    for(const [id,t] of r.tickets.active)if(t.expires<=Date.now() || t.request===request)r.tickets.active.delete(id)
    const children=this.children()
    if(children.length+r.tickets.active.size<Math.min(this.budget-1,branches))
      return r.tickets.issue(request,r.network.scope,r.address.host,r.address.port,r.id,this.root)
    const l=children.filter(x=>x.occupied+x.pending<x.budget)
      .sort((a,b)=>(a.occupied+a.pending)/a.budget-(b.occupied+b.pending)/b.budget)[0]
    if(!l || this.requests.size>=12)throw Error('No seats available on this branch. Wait for pending invites to join or expire.')
    const id=ticketId()
    l.pending++
    return new Promise((resolve,reject)=>{
      const done=code=>{
        clearTimeout(timeout)
        this.requests.delete(id)
        l.pending--
        if(code){
          l.occupied=Math.min(l.budget,l.occupied+1)
          resolve(code)
        }
        else reject(Error('No seat was allocated. Wait for a branch to connect and try again.'))
      }
      const timeout=setTimeout(()=>done(),45000)
      this.requests.set(id,{link:l,done})
      l.write({type:'allocate',request,id})
    })
  }
  revoke(){
    this.r.tickets.clear()
    this.childSend({type:'cancelInvites'})
    for(const pending of this.requests.values())pending.done()
  }
  admit(l,p){
    const r=this.r
    if(l.intent==='resume')return this.repair.resume(l,p)
    if(!l.initiator&&['repair','reserve'].includes(l.intent)&&['repair','reserve'].includes(p.type))l.intent=p.type
    if(l.intent==='repair')return this.repair.link(l,p)
    if(l.intent==='reserve')return this.continuity.link(l,p)
    if(l.initiator){
      if(l.id!==this.parent || p.type!=='welcome' || this.grant || !this.authentic(p.grant) ||
        !Number.isInteger(p.budget) || p.budget<1 || p.budget>quota(p.grant.capacity,0))return l.close()
      this.budget=p.budget
      this.apply(p.grant)
      r.host=this.root
      r.roomId=this.grant.roomId
      r.room=this.grant.title
      r.joinSecret=null
      clearTimeout(r.timeout)
      clearInterval(r.retry)
    }else{
      const slot=this.nextSlot()
      if(!this.grant||p.type!=='join'||slot<0||!r.tickets.redeem(p.secret))return l.close()
      l.leaf={id:l.id,host:l.to.host,port:l.to.port}
      l.tip=l.leaf
      l.slot=slot
      l.count=1
      l.occupied=1
      l.pending=0
      l.budget=quota(this.budget,slot)
      l.write({type:'welcome',profile:{name:r.me.name,avatar:r.me.avatar},scope:r.network.scope,grant:this.grant,budget:l.budget})
    }
    l.ready=true
    l.profile=profiles.clean(p.profile)
    r.links.set(l.id,l)
    if(!l.initiator){
      if(this.continuity.plan)l.write({type:'standby',plan:this.continuity.plan})
      for(const item of r.history)l.write({type:'history',item})
    }
    this.tick()
  }
  receive(l,p){
    if(Buffer.isBuffer(p)){
      if(!l.spare)return this.open?this.mixer.accept(l,p):this.acceptAudio(l,p)
      return
    }
    const r=this.r
    if(p.type==='bye'){l.departed=true;return l.close()}
    if(['branch','clearBranch','covered','replace','replaced','catchUp','routeReceipt'].includes(p.type))return this.repair.receive(l,p)
    const c=this.continuity
    if(p.type==='prepared')return c.confirm(l,p.rev)
    if(p.type==='vacant')return c.vote(l,p.rev)
    if(p.type==='transfer')return c.transfer(l,p)
    if(l.spare)return
    if(p.type==='retained')return c.retained(l,p)
    if(p.type==='replay')return c.recover(l,p.item)
    if(l.id===this.parent){
      switch(p.type){
        case 'standby':c.install(p.plan);break
        case 'audience':
          if(Number.isInteger(p.n)&&p.n>0&&p.n<=this.grant.capacity)this.total=p.n
          if(Number.isInteger(p.active)&&p.active>=0&&p.active<=this.grant.capacity)this.live=p.active
          break
        case 'floor':
          if(!this.open&&this.authentic(p.grant)&&!p.grant.open&&p.grant.rev>this.grant.rev&&p.grant.roomId===r.roomId){
            this.apply(p.grant)
            this.childSend({type:'floor',grant:this.grant})
            r.changed()
          }
          break
        case 'post':
        case 'history':
          if((p.item?.author===this.root||p.type==='history'&&c.previous.includes(p.item?.author)) && r.store(p.item)){
            this.childSend({type:p.type,item:r.history.at(-1)})
            c.sync()
          }
          break
        case 'allocate':
          if(validTicket(p.id))this.invite(p.request).then(code=>l.write({type:'allocated',id:p.id,code}))
            .catch(()=>l.write({type:'allocated',id:p.id}))
          break
        case 'cancelInvites':this.revoke();break
      }
    }else{
      switch(p.type){
        case 'replica':c.receipt(p);break
        case 'moved':c.moved(l,p);break
        case 'armed':
          if(this.isHost)l.armed=p.rev===c.rev?c.rev:0
          r.changed()
          break
        case 'count':
          if(Number.isInteger(p.n)&&p.n>0&&Number.isInteger(p.occupied)&&p.occupied>=p.n&&p.occupied<=l.budget){
            l.count=p.n
            l.occupied=p.occupied
            l.active=Number.isInteger(p.active)&&p.active>=0&&p.active<=p.n?p.active:0
            l.armed=p.armed===c.rev?c.rev:0
            l.leaf=c.validRoute(p.leaf)?{id:p.leaf.id,host:p.leaf.host,port:p.leaf.port}:null
            const tip=c.validRoute(p.tip)?{id:p.tip.id,host:p.tip.host,port:p.tip.port}:null
            const changed=l.tip?.id!==tip?.id
            l.tip=tip
            if(changed)this.repair.update()
            if(this.isHost)c.refresh()
          }
          break
        case 'hand':
          if(!this.open&&valid(p.person)&&this.hands.size<24&&!this.hands.has(p.person.id)&&
             check(p.person.id,requestData(r.roomId,p.person),p.sig)){
            const person=identity(p.person)
            this.hands.set(person.id,{...person,via:l.id,until:Date.now()+60000})
            if(!this.isHost)this.up({type:'hand',person,sig:p.sig})
            else r.changed()
          }
          break
        case 'allocated':{
          const pending=this.requests.get(p.id)
          if(pending?.link===l)pending.done(typeof p.code==='string'&&/^skippy2\.[\w-]{80,490}$/.test(p.code)?p.code:null)
          break
        }
      }
    }
  }
  action(id){
    if(this.open)return
    if(!this.isHost){
      if(this.allowed || !this.r.me.voice || this.raised)return
      this.raised=Date.now()+60000
      this.up({type:'hand',person:this.me,sig:sign(this.r,requestData(this.r.roomId,this.me)).toString('hex')})
    }else{
      const person=id===this.r.id?this.me:this.hands.get(id)
      if(!person)throw Error('The microphone request expired.')
      this.grantTo(person)
    }
    this.r.changed()
  }
  audio(bytes){
    if(this.open)return this.mixer.local(bytes)
    if(!this.allowed || bytes.length>1000)return
    const message=Buffer.alloc(4+bytes.length)
    message.writeUInt32BE(++this.sending)
    message.set(bytes,4)
    const sig=sign(this.r,Buffer.concat([this.prefix,message]))
    const frame=Buffer.concat([Buffer.from([0]),sig,message])
    for(const l of this.r.links.values())if(!l.spare)l.voice(frame)
  }
  acceptAudio(from,bytes){
    if(this.allowed || bytes.length<69 || bytes.length>1068 || !this.audioLimit.take())return
    const seq=bytes.readUInt32BE(64)
    if(seq<=this.last)return
    const id=this.grant.speaker.id
    if(!crypto.verify(Buffer.concat([this.prefix,bytes.subarray(64)]),bytes.subarray(0,64),Buffer.from(id,'hex')))return
    this.last=seq
    if(this.r.me.voice)this.r.emit('audio',id,bytes.subarray(68))
    const frame=Buffer.concat([Buffer.from([0]),bytes])
    for(const l of this.r.links.values())if(!l.spare&&l!==from)l.voice(frame)
  }
  state(){
    const r=this.r,g=this.grant
    const people=[{...this.me,voice:r.me.voice,muted:r.me.muted,connected:true}]
    for(const p of this.open?[g.owner]:[g.speaker,g.owner])if(!people.some(x=>x.id===p.id))
      people.push({...p,voice:!this.open&&p.id===g.speaker.id,muted:false,connected:true})
    return {room:r.room,host:this.root,id:r.id,port:r.net.port,scope:r.network.scope,people,incomplete:false,
      capacity:g.capacity,stage:{open:this.open,live:this.isHost?this.active:this.live||0,
      ready:this.continuity.ready&&!this.repair.pending,protected:this.repair.prepared,
      stats:r.me.voice?this.mixer?.stats():undefined,stranded:!!this.repair.stranded,
      recovering:!!(this.continuity.vacant||this.repair.pending||this.repair.stranded),count:this.isHost?this.count:Math.max(this.total,this.count),speaker:g.speaker,
      allowed:this.allowed,raised:!!this.raised,requests:this.isHost?[...this.hands.values()].map(identity):[],
      downstream:this.count-1}}
  }
  lost(l){
    this.mixer?.queue.delete(l.id)
    for(const p of this.requests.values())if(p.link===l)p.done()
    if(this.repair.retry(l))return
    this.departed(l)
  }
  departed(l){
    if(this.continuity.disconnected(l))return
    if(this.repair.disconnected(l))return
    for(const [id,hand] of this.hands)if(hand.via===l.id)this.hands.delete(id)
    for(const p of this.requests.values())if(p.link===l)p.done()
    this.tick()
  }
  closeRequests(){for(const p of this.requests.values())p.done()}
  close(){this.repair.close();clearTimeout(this.continuity.timer);this.mixer?.reset();this.closeRequests()}
}
module.exports={Stage,capacity,quota,branches,maxSeats}
