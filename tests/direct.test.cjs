'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {selectNetwork,publicIPv4}=require('../desktop/network.cjs')
const {Room}=require('../desktop/room.cjs')
const {Receiver,Tickets}=require('../desktop/invites.cjs')
test('Direct requires consent and a numeric public host, and cannot cross network boundaries',()=>{
  const direct=selectNetwork('direct')
  const opts={name:'Host',avatar:1,room:'Lab',network:'direct',port:45454}
  for(const name of ['0.0.0.0','127.0.0.1','10.0.0.1','192.168.10.2','169.254.169.254','100.64.1.1','172.31.0.1',
    '198.18.1.1','203.0.113.1','239.1.2.3','255.255.255.255','localhost','::1','1.2.3.4:80','fake.onion','0x08080808',null]){
    assert.equal(publicIPv4(name),false)
    assert.throws(()=>new Room({...opts,publicIP:name,directConsent:true}),/IPv4/)
  }
  assert.throws(()=>new Room({...opts,publicIP:'11.0.0.1'}),/Confirm/)
  const guest=new Receiver()
  const code=new Tickets().issue(guest.request,'direct','11.0.0.1',45454,'a'.repeat(64))
  assert.equal(guest.open(code,direct).scope,'direct')
  for(const n of ['local','tor'])assert.throws(()=>guest.open(code,selectNetwork(n)),/outside/)
  assert.throws(()=>new Room({...opts,code},guest),/Confirm/)
})
