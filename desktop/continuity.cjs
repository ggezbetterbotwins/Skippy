'use strict'
const crypto=require('hypercore-crypto')
const {createHash}=require('node:crypto')
const {endpoint,addr}=require('./transport.cjs')
const key=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
const integer=Number.isSafeInteger
const route=x=>({id:x.id,host:x.host,port:x.port})
const body=p=>Buffer.from(JSON.stringify(['skippy/standby/1',p.room,p.rev,route(p.next),
  p.arms.map(a=>[route(a),a.slot,a.budget])]))
const arm=l=>({id:l.id,host:l.to.host,port:l.to.port,slot:l.slot,budget:l.budget})
// The current host authorizes one successor from the leaves of the tree.
// A fresh random session key is the lottery number. Prepare the replacement
// edges while the host is still alive. Standby edges never carry audio.
class Continuity {
  constructor(stage){
    this.s=stage
    this.r=stage.r
    this.rev=0
    this.votes=new Set()
    this.previous=[]
  }
  validRoute(a){
    return a&&key(a.id)&&endpoint(a)&&this.r.network.allows(a.host)
  }
  get leaf(){
    const children=this.s.children()
    if(!children.length)return {id:this.r.id,...this.r.address}
    return children.map(l=>l.leaf).filter(Boolean).sort((a,b)=>a.id.localeCompare(b.id))[0]
  }
  get first(){return this.s.parent===this.s.root}
  get chosen(){return this.plan?.next.id===this.r.id}
  get armed(){
    const p=this.plan
    return !!p && (this.chosen?this.s.children().length===0&&p.arms.every(a=>a.id===this.r.id||this.r.links.get(a.id)?.standby===p.rev):
      this.r.links.get(p.next.id)?.standby===p.rev)
  }
  get ready(){
    return !!this.plan&&this.confirmed===this.digest()&&this.s.children().every(l=>l.armed===this.plan.rev&&!l.switching)
  }
  // A prepared connection alone cannot prove that the replica has caught up.
  // Bind the receipt to this exact plan, floor grant and retained signed posts.
  digest(){
    return createHash('sha256').update('skippy/replica/1/').update(this.plan.sig)
      .update(this.s.grant.sig).update(this.r.history.map(p=>p.sig).sort().join('')).digest('hex')
  }
  sync(){
    if(!this.chosen||this.timer)return
    this.timer=setTimeout(()=>{
      this.timer=null
      if(this.r.closed||!this.chosen||!this.armed)return
      const digest=this.digest()
      const sig=crypto.sign(Buffer.from(digest,'hex'),this.r.net.keys.secretKey).toString('hex')
      this.s.up({type:'replica',rev:this.rev,digest,sig})
    },75)
  }
  receipt(p){
    if(!this.plan||p.rev!==this.rev||!key(p.digest)||typeof p.sig!=='string'||
      !/^[a-f0-9]{128}$/.test(p.sig)||!crypto.verify(Buffer.from(p.digest,'hex'),
        Buffer.from(p.sig,'hex'),Buffer.from(this.plan.next.id,'hex')))return
    if(!this.s.isHost)this.s.up({type:'replica',rev:p.rev,digest:p.digest,sig:p.sig})
    else if(p.digest===this.digest()){
      this.confirmed=p.digest
      this.r.changed()
    }
  }
  refresh(){
    if(this.s.repair.pending)return
    if(!this.s.isHost)return this.connect()
    const children=this.s.children()
    const next=this.leaf
    if(!children.length||!next||next.id===this.r.id){this.plan=null;return}
    const p={rev:this.rev,room:this.r.roomId,next,arms:children.map(arm)}
    if(this.plan&&body(this.plan).equals(body(p)))return
    p.rev=++this.rev
    p.sig=crypto.sign(body(p),this.r.net.keys.secretKey).toString('hex')
    this.plan=p
    this.s.childSend({type:'standby',plan:p})
  }
  install(p){
    if(!p||p.room!==this.r.roomId||!integer(p.rev)||p.rev<=this.rev||!this.validRoute(p.next)||
      !Array.isArray(p.arms)||p.arms.length<1||p.arms.length>6||
      !p.arms.every(a=>this.validRoute(a)&&integer(a.slot)&&a.slot>=0&&a.slot<6&&integer(a.budget)&&a.budget>0&&a.budget<this.s.grant.capacity)||
      typeof p.sig!=='string'||!/^[a-f0-9]{128}$/.test(p.sig)||
      !crypto.verify(body(p),Buffer.from(p.sig,'hex'),Buffer.from(this.s.root,'hex')))return
    this.rev=p.rev
    this.pending=null
    this.plan={room:p.room,rev:p.rev,next:route(p.next),arms:p.arms.map(a=>({...route(a),slot:a.slot,budget:a.budget})),sig:p.sig}
    this.votes.clear()
    this.s.childSend({type:'standby',plan:this.plan})
    for(const l of [...this.r.links.values()]){
      if(l.spare&&!l.repair&&!this.wanted(l.id)){
        this.r.links.delete(l.id)
        l.close()
      }
      if(this.wanted(l.id))this.mark(l)
    }
    this.connect()
    this.sync()
    if(this.first&&this.chosen&&this.armed)this.ack()
  }
  wanted(id){
    if(!this.plan)return false
    return this.chosen?this.plan.arms.some(a=>a.id===id):
      this.first&&id===this.plan.next.id
  }
  connect(){
    if(!this.plan||this.r.closed)return
    if(this.chosen){
      for(const a of this.plan.arms)if(a.id!==this.r.id&&!this.r.links.has(a.id))
        this.r.net.dial(a,a.id,'reserve')
    }
    if(this.vacant)this.notify()
  }
  accept(from){
    if(this.first&&this.plan&&!this.chosen&&addr(this.plan.next)===addr(from))
      return {intent:'reserve',expected:this.plan.next.id}
  }
  link(l,p){
    if(!this.wanted(l.id)||p.roomId!==this.r.roomId||
      (l.initiator?p.type!=='reserved':p.type!=='reserve'))return l.close()
    if(!l.initiator)l.write({type:'reserved',scope:this.r.network.scope,roomId:this.r.roomId,profile:this.r.me})
    l.ready=true
    l.spare=true
    this.r.links.set(l.id,l)
    this.mark(l)
    if(this.vacant)this.notify()
  }
  mark(l){
    l.write({type:'prepared',rev:this.rev})
    if(l.early===this.rev)this.confirm(l,this.rev)
  }
  confirm(l,rev){
    if(!integer(rev))return
    if(rev>this.rev){l.early=rev;return}
    if(!this.wanted(l.id)||this.rev!==rev||l.standby===rev)return
    l.standby=rev
    this.sync()
    if(this.chosen&&this.votes.size)this.elect()
    if(this.first&&this.armed)this.ack()
  }
  ack(){this.s.up({type:'armed',rev:this.rev})}
  disconnected(l){
    if(l.spare){
      if(this.first)this.s.up({type:'armed',rev:0})
      return true
    }
    if(l.id!==this.s.root||!this.first||!this.plan)return false
    this.vacant=true
    if(this.pending){
      const [link,p]=this.pending
      this.pending=null
      if(this.r.links.get(link.id)===link){this.transfer(link,p);return true}
    }
    this.notify()
    this.r.changed()
    return true
  }
  notify(){
    if(this.chosen)this.elect()
    else this.r.links.get(this.plan.next.id)?.write({type:'vacant',rev:this.rev})
  }
  vote(l,rev){
    if(this.chosen&&rev===this.rev&&this.wanted(l.id)){
      this.votes.add(l.id)
      this.elect()
    }
  }
  elect(){
    if(!this.chosen||this.s.children().length)return
    if(this.first?!this.vacant:this.votes.size<=this.plan.arms.length/2)return
    if(this.plan.arms.some(a=>a.id!==this.r.id&&!this.r.links.has(a.id)))return
    const s=this.s,r=this.r,p=this.plan
    const old=s.root
    const held=s.grant
    const former=s.parent
    if(former!==old&&!p.arms.some(a=>a.id===former)){
      const l=r.links.get(former)
      r.links.delete(former)
      l?.close()
    }
    this.reset()
    s.isHost=true
    s.parent=undefined
    s.root=r.host=r.id
    s.budget=held.capacity
    for(const a of p.arms){
      if(a.id===r.id)continue
      const l=r.links.get(a.id)
      Object.assign(l,{spare:false,slot:a.slot,budget:a.budget,count:1,occupied:1,pending:0,armed:0,leaf:null,switching:true})
    }
    const speaker=held.speaker.id===old?s.me:held.speaker
    s.grantTo(speaker,false)
    s.childSend({type:'transfer',plan:p,grant:s.grant})
    this.reconcile()
    s.tick()
  }
  transfer(l,p){
    const s=this.s,r=this.r
    if(!this.plan||p.plan?.rev!==this.rev||p.plan.sig!==this.plan.sig||this.chosen)return
    const next=this.plan.next.id,front=this.first
    if(l.id!==(front?next:s.parent)||!s.authentic(p.grant,next)||p.grant.roomId!==r.roomId||
      p.grant.capacity!==s.grant.capacity||p.grant.open!==s.open||p.grant.rev<=s.grant.rev)return
    if(front){
      // The elected relay cannot force a healthy branch off its host.
      if(!this.vacant){this.pending=[l,p];return}
      s.parent=next
      l.spare=false
    }else{
      // The elected leaf has moved to the root. Its former parent may
      // have started a reconnect timer before the signed transfer arrived.
      // Its seat is now free, regardless of the order of those events.
      const retry=s.repair.retries.get(next)
      if(retry){
        clearTimeout(retry.timer)
        s.repair.retries.delete(next)
      }
      const oldEdge=r.links.get(next)
      if(oldEdge){
        r.links.delete(next)
        oldEdge.close()
      }
    }
    const plan=this.plan
    this.reset()
    s.root=r.host=next
    s.apply(p.grant,true)
    if(front)s.up({type:'moved',root:next})
    s.childSend({type:'transfer',plan,grant:s.grant})
    this.reconcile()
    s.tick()
  }
  reconcile(){
    const inventory={type:'retained',root:this.s.root,have:this.r.history.map(x=>x.nonce)}
    for(const l of this.r.links.values())if(!l.spare)l.write(inventory)
  }
  moved(l,p){
    if(!this.s.isHost||!l.switching||p.root!==this.s.root)return
    l.switching=false
    // A branch may still have been waiting for its old link to go down
    // while other branches had already switched.
    if(this.plan)l.write({type:'standby',plan:this.plan})
    l.write({type:'retained',root:this.s.root,have:this.r.history.map(x=>x.nonce)})
  }
  retained(l,p){
    if(p.root!==this.s.root||l.reconciled===p.root||!this.previous.length||
      !Array.isArray(p.have)||p.have.length>100||!p.have.every(key))return
    l.reconciled=p.root
    for(const item of this.r.history)if(!p.have.includes(item.nonce)){
      if(this.previous.includes(item.author))l.write({type:'replay',item})
      else if(this.s.isHost&&item.author===this.r.id)l.write({type:'history',item})
    }
  }
  recover(l,item){
    const r=this.r
    if(!item||Date.now()>this.repairUntil||!this.previous.includes(item.author)||r.history.some(x=>x.nonce===item.nonce)||
      (r.history.length>=100&&item.at<r.history[0].at)||!r.store(item))return
    for(const link of r.links.values())if(link!==l&&!link.spare)link.write({type:'replay',item:r.history.at(-1)})
    this.sync()
    r.changed()
  }
  reset(){
    const retained=new Set(this.r.history.map(item=>item.author))
    this.previous=[...new Set([...retained,this.s.root])].slice(0,100)
    this.s.mixer?.reset()
    this.votes.clear()
    this.plan=null
    this.rev=0
    this.vacant=false
    // A maximum attachment needs about 96 seconds at Tor pacing per hop.
    // Keep recovery bounded but allow for propagation across multiple relays.
    this.repairUntil=Date.now()+10*60*1000
    this.confirmed=null
    this.pending=null
    for(const l of this.r.links.values()){
      l.standby=null
      l.early=null
      l.reconciled=null
    }
    this.r.tickets.clear()
    this.s.repair.sent=null
    this.s.repair.offers.clear()
    this.s.closeRequests()
    this.s.hands.clear()
    this.s.raised=false
  }
}
module.exports={Continuity}
