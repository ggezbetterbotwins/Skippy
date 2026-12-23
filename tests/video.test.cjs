'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {Video,validVP8}=require('../desktop/video.cjs')
const crypto=require('hypercore-crypto')
const keyframe=Buffer.from([16,0,0,157,1,42,128,2,104,1,0])
test('VP8 size limits cover keyframe dimensions, delta frames and explicit stop',()=>{
  assert.equal(validVP8(keyframe),true)
  assert.equal(validVP8(Buffer.alloc(0)),true)
  assert.equal(validVP8(Buffer.alloc(98305,1)),false)
  assert.equal(validVP8(Buffer.alloc(2,1)),false)
  assert.equal(validVP8(Buffer.alloc(10)),false)
  const oversized=Buffer.from(keyframe)
  oversized.writeUInt16LE(4096,6)
  assert.equal(validVP8(oversized),false)
})
test('Stage video requires the signed host stream on the parent link, without replay or history',()=>{
  const keys=crypto.keyPair(),root=keys.publicKey.toString('hex')
  const packets=[],forwarded=[],seen=[]
  const owner=new Video({roomId:'a',net:{keys},stage:{isHost:true},links:new Map([
    ['ready',{video:true,voice:frame=>packets.push(frame)}],
    ['standby',{video:true,spare:true,voice:()=>assert.fail('standby media')}],
    ['old',{voice:()=>assert.fail('unsupported media')}]
  ])})
  owner.send('screen',keyframe)
  owner.send('camera',keyframe)
  owner.send('screen',Buffer.alloc(0))
  assert.equal(packets.length,3)
  const relay=new Video({roomId:'a',emit:(...args)=>seen.push(args),
    stage:{root,parent:'parent',children:()=>[{video:true,voice:frame=>forwarded.push(frame)}]}})
  const parent={id:'parent',video:true}
  relay.send('camera',keyframe)
  relay.receive({...parent,id:'child'},packets[0])
  relay.receive({...parent,spare:true},packets[0])
  relay.receive({...parent,video:false},packets[0])
  const modified=Buffer.from(packets[0])
  modified[1]^=1
  relay.receive(parent,modified)
  assert.equal(seen.length,0)
  for(const p of packets){relay.receive(parent,p);relay.receive(parent,p)}
  assert.deepEqual(forwarded,packets)
  assert.deepEqual(seen,[['video',root,'screen',keyframe],['video',root,'camera',keyframe],['video',root,'screen',Buffer.alloc(0)]])
})
