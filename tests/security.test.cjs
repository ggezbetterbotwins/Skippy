const test=require('node:test')
const assert=require('node:assert/strict')
const {EventEmitter,once}=require('node:events')
const {setTimeout:sleep}=require('node:timers/promises')
const path=require('node:path')
const {SocksClient}=require('socks')
const net=require('node:net')
const {BoundedStream,Bucket}=require('../desktop/limits.cjs')
const {Room}=require('../desktop/room.cjs')
const {TorService}=require('../desktop/tor.cjs')
const {Receiver,Tickets}=require('../desktop/invites.cjs')
const {Transport}=require('../desktop/transport.cjs')
const {selectNetwork}=require('../desktop/network.cjs')

test('fragmented oversized headers rejected before payload allocation',()=>{
 for(const [ready,len] of [[false,8193],[true,1500101],[true,0xffffff],[false,0]]){
   const raw=new EventEmitter()
   raw.destroy=()=>{raw.closed=true}
   const guard=new BoundedStream(raw)
   guard.link={ready}
   let forwarded=0
   guard.on('data',data=>forwarded+=data.length)
   const hdr=Buffer.alloc(3)
   hdr.writeUIntLE(len,0,3)
   for(const byte of hdr)raw.emit('data',Buffer.from([byte]))
   assert.equal(forwarded,0)
   assert.equal(raw.closed,true)
 }
})
test('rate and byte budgets bound bursts and reject excess',()=>{
 const b=new Bucket(10,0)
 assert.ok(b.take(9))
 assert.ok(!b.take(2))
 assert.ok(b.take())
 assert.ok(!b.take())
 const raw=new EventEmitter()
 raw.destroy=()=>{raw.closed=true}
 const guard=new BoundedStream(raw)
 const frame=Buffer.from([1,0,0,1])
 raw.emit('data',Buffer.concat(Array(500).fill(frame)))
 assert.ok(guard.closed)
})
test('private rooms reject raw destinations, UDP construction and localhost invites',()=>{
 const policy=selectNetwork('tor')
 assert.throws(()=>new Transport(0,policy),/UDP is disabled/)
 const t=new Tickets(), r=new Receiver()
 for(const host of ['127.0.0.1','1.1.1.1','example.org','bad.onion','192.168.3.8']){
   const code=t.issue(r.request,'tor',host,45454,'a'.repeat(64))
   assert.throws(()=>r.open(code,policy))
 }
})
test('bundled Tor creates an ephemeral v3 service with networking disabled',async t=>{
 const tor=new TorService(path.resolve('.checks','tor-disabled'),()=>{},()=>{})
 t.after(()=>tor.close())
 await tor.start(45000,true)
 assert.ok(selectNetwork('tor').allows(tor.host))
 assert.equal(tor.proxy,undefined)
 const done=once(tor.proc,'exit')
 tor.close()
 await done
})
test('failed Tor startup closes the listener without joining or falling back',async t=>{
 t.mock.method(TorService.prototype,'start',async()=>{throw Error('offline')})
 const room=new Room({name:'Tester',avatar:1,network:'tor',room:'Offline'})
 t.after(()=>room.close())
 let states=0
 room.on('state',()=>states++)
 room.changed()
 await once(room,'failure')
 assert.equal(room.closed,true)
 assert.equal(states,0)
 assert.equal(room.net.server.listening,false)
 assert.equal(room.net.socket,undefined)
})
function localOnionTest(t){
 const services=new Map()
 const rooms=[]
 const wait=async(f)=>{
   for(let i=0;i<200;i++){if(f())return;await sleep(25)}
   assert.fail('timeout '+f)
 }
 t.after(()=>rooms.forEach(r=>r.close()))
 t.mock.method(TorService.prototype,'start',async function(port){
   this.host=require('node:crypto').randomBytes(28).toString('hex').replace(/[0189]/g,'z')+'.onion'
   this.proxy=9876
   services.set(this.host,port)
 })
 t.mock.method(SocksClient,'createConnection',async function(opts){
   assert.equal(opts.proxy.host,'127.0.0.1')
   assert.equal(opts.proxy.port,9876)
   assert.equal(opts.destination.port,45454)
   assert.ok(services.has(opts.destination.host))
   const socket=net.connect({host:'127.0.0.1',port:services.get(opts.destination.host)})
   await once(socket,'connect')
   return {socket}
 })
 const create=async(name,host,options={})=>{
   const r=new Receiver()
   const room=new Room({name,avatar:1,network:'tor',room:'Mesh',...options,code:await host?.invite(r.request)},r)
   rooms.push(room)
   await once(room,'state',{signal:AbortSignal.timeout(7000)})
   return room
 }
 return {create,rooms,wait}
}
test('three onion peers over simulated local SOCKS links recover from host loss, fail closed on Tor loss',async t=>{
 const {rooms,create,wait}=localOnionTest(t)
 const a=await create('A')
 a.post('retained')
 const b=await create('B',a),c=await create('C',a)
 await wait(()=>rooms.every(r=>r.links.size===2 && r.history.length===1))
 const roster=b.links.get(a.id)
 b.receive(roster,{type:'roster',peers:[{id:'a'.repeat(64),host:'8.8.8.8',port:45454,name:'Bad',avatar:1}]})
 assert.equal(b.roster.size,0)
 a.close()
 await wait(()=>b.host===c.host && b.host!==a.id)
 b.post('after')
 await wait(()=>c.history.length===2)
 b.net.service.failed('Tor stopped')
 assert.ok(b.closed)
 assert.equal(b.net.server.listening,false)
 assert.equal(b.net.socket,undefined)
})

test('encrypted Stage over simulated onion routes with real local TCP sockets',async t=>{
 const {rooms,create,wait}=localOnionTest(t)
 const extended=process.env.SKIPPY_SCALE_TEST==='yes'
 const seats=extended?101:9,frames=extended?250:8
 const a=await create('Host',null,{mode:'stage',seats})
 const received=new Map()
 a.post('Announcement')
 for(let i=1;i<seats;i++){
   if(i>10)await sleep(550)
   const guest=await create('Listener '+i,a)
   guest.setVoice(true,true)
   received.set(guest.id,0)
   guest.on('audio',(id,frame)=>{
     if(id===a.id&&frame.length===3&&frame[0]===0xf8)received.set(guest.id,received.get(guest.id)+1)
   })
 }
 await wait(()=>rooms.every(r=>r.history.length===1 && !r.closed))
 assert.ok(rooms.every(r=>r.links.size<=8))
 assert.ok(rooms.some(r=>r!==a&&r.stage.parent!==a.id))
 a.setVoice(true,false)
 for(let n=0;n<frames;n++){
   a.audio(Buffer.from([0xf8,0xff,0xfe]))
   await sleep(20)
 }
 await wait(()=>[...received.values()].every(count=>count===frames))
 console.log('Local TCP listeners',received.size,'signed frames per listener',frames)
 await wait(()=>a.stage.continuity.ready)
 const target=a.stage.continuity.plan.next.id
 a.close()
 await wait(()=>rooms.slice(1).every(r=>!r.closed&&r.host===target))
})

test('open mics mix bidirectionally with encrypted local TCP, elect a leaf and keep photos',async t=>{
 const {rooms,create,wait}=localOnionTest(t)
 const extended=process.env.SKIPPY_SCALE_TEST==='yes'
 const seats=extended?101:14
 const a=await create('Host',null,{mode:'open',seats})
 const picture='data:image/jpeg;base64,/9j/AAAA'
 a.post('Photo',picture)
 for(let i=1;i<seats;i++){
   if(i>10)await sleep(550)
   await create('Guest '+i,a)
 }
 await wait(()=>rooms.every(r=>!r.closed&&r.history[0]?.photo===picture))
 await wait(()=>a.stage.continuity.ready)
 const received=new Map()
 for(const r of rooms){
   r.setVoice(true,false)
   received.set(r,0)
   r.on('audio',(id,pkt)=>{
     if(id==='mix'&&pkt.length===640&&pkt.readInt16LE(0)>0)received.set(r,received.get(r)+1)
   })
 }
 const send=async(count)=>{
   for(let i=0;i<count;i++){
     for(const r of rooms)if(!r.closed)r.audio(Buffer.alloc(640,1))
     await sleep(20)
   }
 }
 await send(extended?100:12)
 await wait(()=>rooms.every(r=>received.get(r)>=5))
 await wait(()=>a.stage.continuity.ready)
 const next=a.stage.continuity.plan.next.id
 const candidate=rooms.find(r=>r.id===next)
 const oldParent=rooms.find(r=>r.id===candidate.stage.parent)
 const depth=candidate.stage.parent===a.id?'direct':'deep'
 a.net.close()
 a.close()
 await wait(()=>rooms.slice(1).every(r=>!r.closed&&r.host===next))
 assert.ok(!oldParent.stage.repair.retries.has(next),'promoted peer must not reserve its former seat')
 for(const r of rooms.slice(1)){
   assert.equal(r.history[0].photo,picture)
   assert.ok(r.me.voice&&!r.me.muted)
   received.set(r,0)
 }
 candidate.post('after')
 await send(12)
 await wait(()=>rooms.slice(1).every(r=>r.history.length===2&&received.get(r)>=5))
 console.log('Concurrent synthetic mics',seats,'successor',depth,'surviving callers',seats-1)
 await wait(()=>candidate.stage.count===seats-1)
 const fresh=await create('Fresh',candidate)
 await wait(()=>fresh.history.length===2)
 assert.equal(fresh.history[0].photo,picture)
})
