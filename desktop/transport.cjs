'use strict'
const UDX = require('udx-native')
const Noise = require('@hyperswarm/secret-stream')
const { randomBytes, randomInt } = require('node:crypto')
const {onion,virtualPort,publicIPv4}=require('./network.cjs')
const {Bucket,BoundedStream}=require('./limits.cjs')
const {Transfers,postType}=require('./transfers.cjs')

function endpoint(e) {
  if(e && onion(e.host))return e.port===virtualPort
  return e && (e.host==='127.0.0.1'||publicIPv4(e.host)) &&
    Number.isInteger(e.port) && e.port >= 1024 && e.port < 65536
}
const addr = e => e.host + ':' + e.port

// Only a nonce and stream numbers cross the wire before Noise XX.
// No room name, alias, invite secret or persistent node identifier in discovery.
class Transport {
  constructor(port, network, accept, receive, disconnected) {
    this.network = network
    if(!(network.scope==='local' && network.bind==='127.0.0.1') &&
       !(network.scope==='direct' && network.bind==='0.0.0.0' && network.consent===true))
      throw Error('UDP is disabled for private rooms')
    this.attempts=new Bucket(24,5)
    this.keys = Noise.keyPair()
    this.id = this.keys.publicKey.toString('hex')
    this.udx = new UDX()
    this.socket = this.udx.createSocket()
    this.live = new Set()
    this.pending = new Map()
    this.incoming = new Map()
    this.ids = new Set()
    this.accept = accept
    this.receive = receive
    this.disconnected = disconnected
    this.socket.on('message', (msg, from) => this.discover(msg, from))
    this.socket.on('error',()=>this.failed?.('UDP connection stopped. Check your firewall and network.'))
    this.socket.bind(port, network.bind)
    this.port = this.socket.address().port
    this.timer = setInterval(() => this.tick(), 350)
  }

  nextId() {
    let n
    do { n = randomInt(1, 0x7fffffff) } while (this.ids.has(n))
    this.ids.add(n)
    return n
  }

  send(bytes, to) {
    if (!this.closed && endpoint(to) && this.network.allows(to.host)) this.socket.trySend(bytes, to.port, to.host)
  }

  dial(to, expected, intent) {
    if (this.closed || !endpoint(to) || !this.network.allows(to.host) || this.pending.has(expected) || this.pending.size>=12 ||
        [...this.live].some(l => l.expected === expected || l.id === expected)) return
    const n = this.nextId()
    const msg = Buffer.concat([Buffer.from('SKP1'), randomBytes(16), Buffer.alloc(4)])
    msg.writeUInt32BE(n, 20)
    this.pending.set(expected, { to, n, msg, intent, until: Date.now() + 8500 })
    this.send(msg, to)
  }

  tick() {
    const now = Date.now()
    for (const [id, d] of this.pending) {
      if (now < d.until) this.send(d.msg, d.to)
      else {
        this.ids.delete(d.n)
        this.pending.delete(id)
      }
    }
    for (const l of this.live) if (!l.ready && now > l.until) l.close()
  }

  discover(msg, from) {
    if (this.closed || msg.length !== 24 || !endpoint(from) || !this.network.allows(from.host)) return
    const type = msg.toString('latin1', 0, 4)
    const remote = msg.readUInt32BE(20)
    if (!remote || remote > 0x7fffffff) return
    if (type === 'SKA1') {
      for (const [key, d] of this.pending) {
        if (addr(d.to) !== addr(from) || !msg.subarray(4,20).equals(d.msg.subarray(4,20))) continue
        this.pending.delete(key)
        this.open(d.n, remote, from, true, key, d.intent)
        break
      }
    } else if (type === 'SKP1') {
      const tag = addr(from) + '/' + msg.toString('hex', 4)
      let link = this.incoming.get(tag)
      if (!link) {
        if (this.live.size >= 12 || !this.attempts.take()) return
        const rule = this.accept(from)
        if (!rule) return
        link = this.open(this.nextId(), remote, from, false, rule.expected, rule.intent, tag)
        this.incoming.set(tag, link)
      }
      const ack = Buffer.from(msg)
      ack.write('SKA1')
      ack.writeUInt32BE(link.n, 20)
      this.send(ack, from)
    }
  }

  open(n, remote, to, initiator, expected, intent, tag) {
    if (!endpoint(to) || !this.network.allows(to.host)) throw Error('Address outside room network')
    const raw = this.udx.createStream(n)
    raw.connect(this.socket, remote, to.port, to.host)
    return secureLink.call(this,raw,n,to,initiator,expected,intent,()=>{
      this.ids.delete(n)
      if(tag)this.incoming.delete(tag)
    })
  }

  close() {
    if (this.closed) return
    this.closed = true
    clearInterval(this.timer)
    for (const l of this.live) l.close()
    this.pending.clear()
    this.socket.close()
  }
}
function secureLink(raw,n,to,initiator,expected,intent,release) {
    const guard = new BoundedStream(raw)
    const stream = new Noise(initiator, guard, {keyPair: this.keys, enableSend: false, keepAlive: 1800})
    const tor = this.network.scope==='tor'
    stream.setTimeout(tor ? 45000 : 8000)
    const packets = new Bucket(200,100)
    const control = new Bucket(28,8)
    const posts = new Bucket(12,2)
    const bytesIn = new Bucket(16000000,1200000)
    const history = new Bucket(105,0.2)
    let blocked = false
    let queued = 0
    const queue = []
    stream.on('drain', () => {
      blocked = false
      while (queue.length && !blocked && !stream.destroying) {
        const bytes = queue.shift()
        queued -= bytes.length
        blocked = !stream.write(bytes)
      }
    })
    const files=new Transfers(tor,bytes=>{blocked=!stream.write(bytes)},()=>blocked||stream.destroying,()=>stream.destroy())
    const link = {
      files,
      n, to: { host: to.host, port: to.port }, expected, intent, initiator,
      ready: false, until: Date.now() + (tor ? 30000 : 8500),
      close: () => stream.destroy(),
      write: obj => {
        if (stream.destroying) return
        if(link.ready&&postType(obj.type))return files.enqueue(obj)
        const bytes = Buffer.from(JSON.stringify(link.ready?obj:{...obj,mediaVersion:2,videoVersion:1,attachmentVersion:1,
          observed:this.network.scope==='direct'&&!initiator&&obj.type==='welcome'?link.to:undefined}))
        if (!blocked) blocked = !stream.write(bytes)
        else {
          queued += bytes.length
          if (queued > 16 * 1024 * 1024) return stream.destroy()
          queue.push(bytes)
        }
      },
      voice: frame => {
        if (!stream.destroying && !blocked) blocked = !stream.write(frame)
      }
    }
    guard.link=link
    this.live.add(link)
    stream.on('error', () => {}) // close handles all failed handshakes and timeouts
    stream.on('end', link.close)
    stream.on('close', () => {
      files.dispose()
      release()
      this.live.delete(link)
      if (!this.closed) this.disconnected(link)
    })
    stream.on('connect', () => {
      link.id = stream.remotePublicKey.toString('hex')
      if (link.id === this.id || (expected && link.id !== expected)) return link.close()
      link.verified = true
      if (initiator) this.receive(link, null)
    })
    stream.on('data', data => {
      if (!link.verified || stream.destroying || data.length > 1500000 || !packets.take() || !bytesIn.take(data.length)) return link.close()
      try {
        if (data[0] === 0 && data.length <= 1100 && link.ready) {
          this.receive(link, data.subarray(1))
        } else if(data[0]===1 && link.ready && link.video && data.length<=98374) {
          this.receive(link,{videoFrame:data})
        } else if(data[0]===2&&link.ready) {
          const packet=files.part(data)
          if(packet)this.receive(link,packet)
        } else {
          if(data.length>60000||data[0]!==123)return link.close()
          const packet = JSON.parse(data.toString('utf8'))
          if (!packet || typeof packet.type !== 'string') return link.close()
          const limit=packet.type==='post'?posts:['history','replay'].includes(packet.type)?history:control
          if(!limit.take() || (limit===control && data.length>16384)) return link.close()
          if(postType(packet.type)){
            if(!link.ready||!packet.item||typeof packet.item.photo!=='string'||packet.item.photo.length>32768)return link.close()
            if(!files.header(packet))return
          }
          this.receive(link, packet)
        }
      } catch {
        link.close()
      }
    })
    return link
  }
module.exports = { Transport, endpoint, addr, secureLink }
