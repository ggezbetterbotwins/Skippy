'use strict'
// Before loss, distribute the authorized replacement routes over existing
// authenticated links. A lower relay is replaced in-place by one of its
// descendant leaves. Budgets stay disjoint and no global roster is needed.
const crypto=require('hypercore-crypto')
const {addr}=require('./transport.cjs')
const key=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const route=x=>({id:x.id,host:x.host,port:x.port})
const address=l=>route({id:l.id,...l.to})
const arm=x=>({...route(x),slot:x.slot,budget:x.budget})
const data=p=>Buffer.from(JSON.stringify(['skippy/repair/1',p.room,p.root,p.relay,p.rev,p.budget,route(p.up),route(p.next),p.arms.map(arm)]))
const quota=(n,i)=>Math.floor((n-1)/6)+(i<(n-1)%6?1:0)
class Repair {
  constructor(s){
    this.s=s
    this.r=s.r
    this.wait=new Map()
    this.retries=new Map()
    this.offers=new Map()
    this.rev=0
  }
  get tip(){
    const children=this.s.children()
    if(!children.length)return this.s.continuity.leaf
    return children.map(l=>l.tip).filter(Boolean).sort((a,b)=>b.id.localeCompare(a.id))[0]
  }
  get pending(){return this.wait.size>0||this.retries.size>0}
  get prepared(){
    if(!this.s.children().length)return true
    if(this.s.isHost)return this.s.continuity.ready
    return !!this.sent&&this.approved===this.sent.sig&&this.receipt===this.sent.sig&&
      this.s.children().every(l=>l.covered===this.sent.sig)
  }
  update(){
    for(const entry of this.wait.values())this.call(entry)
    const s=this.s,r=this.r
    const parent=r.links.get(s.parent)
    if(!parent||this.pending)return
    const children=s.children()
    const next=this.tip
    if(!children.length){
      if(this.sent)parent.write({type:'clearBranch'})
      this.sent=null
      return
    }
    if(!next||next.id===r.id)return
    const p={rev:this.rev,room:r.roomId,root:s.root,relay:r.id,budget:s.budget,up:address(parent),next,
      arms:children.map(l=>({...address(l),slot:l.slot,budget:l.budget}))}
    if(this.sent&&data(this.sent).equals(data(p)))return
    p.rev=++this.rev
    p.sig=crypto.sign(data(p),r.net.keys.secretKey).toString('hex')
    this.sent=p
    parent.write({type:'branch',p})
    s.childSend({type:'branch',p})
  }
  valid(p){
    if(!p||p.room!==this.r.roomId||p.root!==this.s.root||!key(p.relay)||!Number.isSafeInteger(p.rev)||p.rev<1||
      !Number.isInteger(p.budget)||p.budget<2||p.budget>=this.s.grant.capacity||
      !this.s.continuity.validRoute(p.next)||!this.s.continuity.validRoute(p.up)||
      !Array.isArray(p.arms)||!p.arms.length||p.arms.length>6||
      p.arms.some(a=>!this.s.continuity.validRoute(a)||!Number.isInteger(a.slot)||a.slot<0||a.slot>=6||
        a.budget<1||a.budget!==quota(p.budget,a.slot))||
      new Set(p.arms.map(a=>a.slot)).size!==p.arms.length||
      new Set([p.up.id,p.relay,...p.arms.map(a=>a.id)]).size!==2+p.arms.length||
      p.next.id===p.up.id||p.next.id===p.relay||typeof p.sig!=='string'||!/^[a-f0-9]{128}$/.test(p.sig))return false
    return crypto.verify(data(p),Buffer.from(p.sig,'hex'),Buffer.from(p.relay,'hex'))
  }
  plan(l,p){
    if(l.spare||!this.valid(p))return
    const fromParent=l.id===this.s.parent
    if(!fromParent){
      if(l.id!==p.relay||p.up.id!==this.r.id||p.budget!==l.budget||p.rev<=(l.cover?.rev||0))return
      l.cover=p
      l.write({type:'covered',sig:p.sig})
      return
    }
    if(p.relay===l.id){
      if(!p.arms.some(a=>a.id===this.r.id&&a.budget===this.s.budget)||p.rev<=(l.cover?.rev||0))return
      l.cover=p
      l.write({type:'covered',sig:p.sig})
    }
    if(p.next.id===this.r.id){
      if(!this.offers.has(p.relay)&&this.offers.size>=16)this.offers.delete(this.offers.keys().next().value)
      this.offers.set(p.relay,{p,requests:new Set()})
      const proof=crypto.sign(Buffer.from(p.sig,'hex'),this.r.net.keys.secretKey).toString('hex')
      this.s.up({type:'routeReceipt',to:p.relay,sig:p.sig,proof})
    }else{
      const path=this.s.children().find(child=>child.tip?.id===p.next.id)
      if(path)path.write({type:'branch',p})
    }
  }
  accept(from){
    for(const {old} of this.retries.values()){
      if(old.id!==this.s.parent&&addr(old.to)===addr(from))return {intent:'resume',expected:old.id}
    }
    for(const {p} of this.offers.values()){
      const match=[p.up,...p.arms].find(a=>addr(a)===addr(from))
      if(match)return {intent:'repair',expected:match.id}
    }
  }
  // Distinguish a broken circuit from a departing participant. Only the
  // previous Noise key at its known private endpoint can reclaim this edge.
  retry(old){
    if(old.spare||old.departed||this.retries.has(old.id)||Date.now()<(old.retryAfter||0))return false
    const timer=setTimeout(()=>{
      this.retries.delete(old.id)
      if(!this.r.closed)this.s.departed(old)
    },this.r.private?4000:550)
    this.retries.set(old.id,{old,timer})
    if(this.s.parent===old.id){
      this.r.net.dial(old.to,old.id,'resume')
      if(this.r.private)setTimeout(()=>{
        if(!this.r.closed&&this.retries.get(old.id)?.old===old)this.r.net.dial(old.to,old.id,'resume')
      },1200).unref()
    }
    this.r.changed()
    return true
  }
  resume(l,p){
    const e=this.retries.get(l.id)
    if(!e||p.roomId!==this.r.roomId||p.type!==(l.initiator?'resumed':'resume')||
      l.initiator!==(this.s.parent===l.id)||addr(e.old.to)!==addr(l.to))return l.close()
    if(!l.initiator)l.write({type:'resumed',scope:this.r.network.scope,roomId:this.r.roomId,profile:this.r.me})
    clearTimeout(e.timer)
    this.retries.delete(l.id)
    for(const k of ['slot','budget','count','occupied','active','leaf','tip','cover','profile','mixLast'])l[k]=e.old[k]
    Object.assign(l,{ready:true,retryAfter:Date.now()+10000,pending:0})
    this.r.links.set(l.id,l)
    if(l.initiator){this.sent=null;this.sync()}
    if(this.s.continuity.wanted(l.id))this.s.continuity.mark(l)
    this.s.tick()
  }
  close(){
    for(const e of this.retries.values())clearTimeout(e.timer)
    this.retries.clear()
    for(const l of this.r.links.values())clearTimeout(l.expiry)
  }
  disconnected(l){
    if(l.spare)return false
    const outer=l.id===this.s.parent
    if(outer&&l.id===this.s.root){
      this.stranded=true
      this.r.changed()
      return true
    }
    const p=l.cover
    if(!p||p.root!==this.s.root||p.relay!==l.id){
      if(outer){this.stranded=true;this.r.changed();return true}
      return false
    }
    const entry={p,outer,slot:l.slot,budget:l.budget}
    this.wait.set(l.id,entry)
    this.s.mixer?.reset()
    this.call(entry)
    this.r.changed()
    return true
  }
  call(entry){
    const p=entry.p
    if(p.next.id===this.r.id)return this.promote(p.relay)
    const l=this.r.links.get(p.next.id)
    if(!l)this.r.net.dial(p.next,p.next.id,'repair')
    else l.write({type:'replace',relay:p.relay,sig:p.sig})
  }
  link(l,p){
    const r=this.r
    const target=[...this.wait.values()].find(e=>e.p.next.id===l.id)
    const expected=l.initiator?target:[...this.offers.values()].some(e=>[e.p.up,...e.p.arms].some(a=>a.id===l.id))
    if(!expected||p.roomId!==r.roomId||p.type!==(l.initiator?'repaired':'repair'))return l.close()
    if(!l.initiator)l.write({type:'repaired',roomId:r.roomId,scope:r.network.scope,profile:{name:r.me.name,avatar:r.me.avatar}})
    l.spare=true
    l.repair=true
    l.ready=true
    r.links.set(l.id,l)
    l.expiry=setTimeout(()=>{if(l.repair&&l.spare)l.close()},90000)
    l.expiry.unref?.()
    if(target)this.call(target)
  }
  promote(id){
    const offer=this.offers.get(id)
    if(!offer||this.s.children().length)return
    const {p,requests}=offer,r=this.r,s=this.s
    if(p.root!==s.root||p.next.id!==r.id||s.isHost)return
    if(p.arms.some(a=>a.id===r.id)&&!this.wait.has(id))return
    const peers=[p.up,...p.arms].filter(a=>a.id!==r.id)
    if(peers.some(a=>!requests.has(a.id)||!r.links.has(a.id)))return
    const prior=r.links.get(s.parent)
    if(prior&&!peers.some(a=>a.id===prior.id)){
      r.links.delete(prior.id)
      prior.close()
    }
    this.wait.delete(id)
    this.offers.clear()
    this.sent=null
    s.parent=p.up.id
    s.budget=p.budget
    s.mixer?.reset()
    for(const a of peers){
      const l=r.links.get(a.id)
      this.activate(l,a)
      l.write({type:'replaced',relay:id,sig:p.sig})
    }
    s.tick()
    this.sync()
  }
  activate(l,a){
    clearTimeout(l.expiry)
    Object.assign(l,{spare:false,repair:false,cover:null,covered:null,slot:a.slot,budget:a.budget,
      count:1,occupied:1,pending:0,tip:null,leaf:null,active:0})
  }
  sync(){
    const l=this.r.links.get(this.s.parent)
    if(l)l.write({type:'catchUp',have:this.r.history.map(x=>x.nonce)})
  }
  receive(l,p){
    switch(p.type){
      case 'routeReceipt':
        if(l.id===this.s.parent||l.spare||!key(p.to)||typeof p.sig!=='string'||!/^[a-f0-9]{128}$/.test(p.sig)||
          typeof p.proof!=='string'||!/^[a-f0-9]{128}$/.test(p.proof))return
        if(p.to!==this.r.id)this.s.up({type:'routeReceipt',to:p.to,sig:p.sig,proof:p.proof})
        else if(p.sig===this.sent?.sig&&crypto.verify(Buffer.from(p.sig,'hex'),Buffer.from(p.proof,'hex'),Buffer.from(this.sent.next.id,'hex'))){
          this.receipt=p.sig
          this.r.changed()
        }
        break
      case 'branch':this.plan(l,p.p);break
      case 'clearBranch':if(!l.spare&&l.id!==this.s.parent)l.cover=null;break
      case 'covered':
        if(!l.spare&&this.sent&&p.sig===this.sent.sig){
          if(l.id===this.s.parent)this.approved=p.sig
          else l.covered=p.sig
          this.r.changed()
        }
        break
      case 'replace':{
        const o=this.offers.get(p.relay)
        if(o&&o.p.sig===p.sig&&[o.p.up,...o.p.arms].some(a=>a.id===l.id)){
          o.requests.add(l.id)
          this.promote(p.relay)
        }
        break
      }
      case 'replaced':{
        const e=this.wait.get(p.relay)
        if(!e||l.id!==e.p.next.id||p.sig!==e.p.sig)return
        this.wait.delete(p.relay)
        this.activate(l,e.outer?{}:e)
        if(e.outer){
          this.s.parent=l.id
          this.sent=null
          this.sync()
        }
        this.s.mixer?.reset()
        this.s.tick()
        break
      }
      case 'catchUp':
        if(l.spare||l.id===this.s.parent||!Array.isArray(p.have)||p.have.length>100||!p.have.every(key)||l.caught)return
        l.caught=true
        l.write({type:'floor',grant:this.s.grant})
        if(this.s.continuity.plan)l.write({type:'standby',plan:this.s.continuity.plan})
        for(const item of this.r.history)if(!p.have.includes(item.nonce))l.write({type:'history',item})
        break
    }
  }
}
module.exports={Repair}
