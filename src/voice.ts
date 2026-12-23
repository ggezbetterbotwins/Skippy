const api = window.skippy
const config = {codec:'opus',sampleRate:48000,numberOfChannels:1}
type Receiver = {decoder:AudioDecoder, next:number, timestamp:number,gain:GainNode}
export type Sound={master:number,mic:number,bitrate:number,echo:boolean,noise:boolean,auto:boolean,input:string}
export const initial:Sound={master:80,mic:100,bitrate:32000,echo:true,noise:true,auto:true,input:''}

export class Voice {
  private ctx?:AudioContext
  private master?:GainNode
  private gains=new Map<string,number>()
  settings={...initial}
  getLevel(id:string){return this.gains.get(id)??100}
  level(id:string,n:number){
    const level=Math.min(200,Math.max(0,n))
    this.gains.set(id,level)
    if(this.ctx)this.streams.get(id)?.gain.gain.setTargetAtTime(level/100,this.ctx.currentTime,.015)
  }
  configure(next:Sound){
    const prior=this.settings
    this.settings=next
    if(this.ctx)this.master?.gain.setTargetAtTime(next.master/100,this.ctx.currentTime,.015)
    if(this.media && (prior.echo!==next.echo||prior.noise!==next.noise||prior.auto!==next.auto||prior.input!==next.input||prior.bitrate!==next.bitrate)){
      this.mute()
      return true
    }
    return false
  }
  private media?:MediaStream
  private mic?:AudioWorkletNode
  private enc?:AudioEncoder
  private streams = new Map<string,Receiver>()
  private unsubscribe?:Stop
  private version = 0
  private loaded = false
  private timestamp = 0

  private nextMix=0
  constructor(private problem:(why:string)=>void,private speaking:(id:string)=>void,private mixed=false) {}

  async join() {
    if(this.ctx) return
    const ctx = this.ctx = new AudioContext({sampleRate:48000,latencyHint:'interactive'})
    this.master=ctx.createGain()
    this.master.gain.value=this.settings.master/100
    const compressor=ctx.createDynamicsCompressor()
    compressor.threshold.value=-6
    compressor.knee.value=3
    compressor.ratio.value=16
    compressor.attack.value=.002
    compressor.release.value=.15
    this.master.connect(compressor).connect(ctx.destination)
    await ctx.resume()
    if(this.ctx!==ctx) return
    this.unsubscribe = api.onAudio((id,data,active)=>{
      if(active&&this.mixed&&this.ctx===ctx)this.speaking(active)
      this.play(ctx,id,data)
    })
    await api.voice(true,true)
  }

  private play(ctx:AudioContext,id:string,data:Uint8Array) {
    if(this.ctx!==ctx) return
    if(this.mixed){
      if(id!=='mix'||data.byteLength!==640||this.nextMix>ctx.currentTime+0.3)return
      const buffer=ctx.createBuffer(1,320,16000)
      const channel=buffer.getChannelData(0)
      const view=new DataView(data.buffer,data.byteOffset,data.byteLength)
      for(let i=0;i<320;i++)channel[i]=view.getInt16(i*2,true)/32768
      const source=ctx.createBufferSource()
      source.buffer=buffer
      source.connect(this.master!)
      if(this.nextMix<ctx.currentTime+.004)this.nextMix=ctx.currentTime+.065
      source.start(this.nextMix)
      this.nextMix+=buffer.duration
      return
    }
    let receiver = this.streams.get(id)
    if(!receiver) {
      const decoder = new AudioDecoder({
        error:()=>{this.streams.delete(id)},
        output:frame=>{
          try {
            const channel = this.streams.get(id)
            if(!channel || ctx.state==='closed' || channel.next > ctx.currentTime+0.3) return
            const samples = new Float32Array(frame.numberOfFrames)
            frame.copyTo(samples,{planeIndex:0,format:'f32-planar'})
            if(samples.some(n=>Math.abs(n)>0.025)) this.speaking(id)
            const buffer = ctx.createBuffer(1,samples.length,frame.sampleRate)
            buffer.copyToChannel(samples,0)
            const source = ctx.createBufferSource()
            source.buffer = buffer
            source.connect(channel.gain)
            if(channel.next < ctx.currentTime+0.004) channel.next=ctx.currentTime+0.065
            source.start(channel.next)
            channel.next+=buffer.duration
          } finally {frame.close()}
        }
      })
      decoder.configure(config)
      const gain=ctx.createGain()
      gain.gain.value=this.getLevel(id)/100
      gain.connect(this.master!)
      receiver={decoder,next:0,timestamp:0,gain}
      this.streams.set(id,receiver)
    }
    if(receiver.decoder.decodeQueueSize<12) {
      receiver.decoder.decode(new EncodedAudioChunk({type:'key',timestamp:receiver.timestamp,data:new Uint8Array(data)}))
      receiver.timestamp+=20000
    }
  }

  prune(people:Person[]) {
    for(const [id,r] of this.streams) if(!people.some(p=>p.id===id && p.voice && p.connected)) {
      if(r.decoder.state!=='closed') r.decoder.close()
      r.gain.disconnect()
      this.streams.delete(id)
    }
  }

  async unmute() {
    const ctx = this.ctx
    if(!ctx || this.media) return
    const version = ++this.version
    try {
      if(!this.loaded) await ctx.audioWorklet.addModule('/capture.js')
      if(version!==this.version) return
      this.loaded = true
      const media = await navigator.mediaDevices.getUserMedia({audio:{
        echoCancellation:this.settings.echo,noiseSuppression:this.settings.noise,
        autoGainControl:this.settings.auto,channelCount:1,
        ...(this.settings.input?{deviceId:{exact:this.settings.input}}:{})
      }})
      if(version!==this.version) {media.getTracks().forEach(t=>t.stop());return}
      this.media = media
      const fail=()=>{
        if(version===this.version) {
          this.mute()
          this.problem('Microphone stopped. Check the input device and try again.')
        }
      }
      media.getAudioTracks()[0].onended=fail
      const enc = this.enc = this.mixed?undefined:new AudioEncoder({
        error:fail,
        output:chunk=>{
          if(this.enc!==enc) return
          const bytes = new Uint8Array(chunk.byteLength)
          chunk.copyTo(bytes)
          api.audio(bytes)
        }
      })
      enc?.configure({...config,bitrate:this.settings.bitrate})
      const mic = this.mic = new AudioWorkletNode(ctx,'capture',{channelCount:1,channelCountMode:'explicit'})
      mic.port.onmessage = ({data})=>{
        if(version!==this.version || this.enc!==enc || enc&&(enc.state!=='configured' || enc.encodeQueueSize>4)) return
        const gain=this.settings.mic/100
        if(gain!==1)for(let i=0;i<data.length;i++)data[i]=Math.max(-1,Math.min(1,data[i]*gain))
        if(data.some((x:number)=>Math.abs(x)>0.025)) this.speaking('self')
        if(!enc){
          const out=new Int16Array(320)
          for(let i=0;i<320;i++)out[i]=Math.round(32767*(data[3*i]+data[3*i+1]+data[3*i+2])/3)
          api.audio(new Uint8Array(out.buffer))
          return
        }
        const packet = new AudioData({format:'f32',sampleRate:48000,numberOfChannels:1,
          timestamp:this.timestamp,data,numberOfFrames:960})
        this.timestamp+=20000
        enc.encode(packet)
        packet.close()
      }
      await api.voice(true,false)
      if(version!==this.version) return
      let input:AudioNode=ctx.createMediaStreamSource(media)
      if(this.mixed){
        for(const q of [.5412,1.3066]){
          const filter=ctx.createBiquadFilter()
          filter.type='lowpass'
          filter.frequency.value=6550
          filter.Q.value=20*Math.log10(q)
          input=input.connect(filter)
        }
      }
      input.connect(mic)
      mic.connect(ctx.destination) // worklet outputs silence
    } catch {
      if(version!==this.version) return
      this.mute()
      this.problem('Could not start audio. Check your microphone and system privacy settings.')
    }
  }
  mute(leaving=false) {
    this.version++
    this.mic?.disconnect()
    this.mic?.port.close()
    this.mic=undefined
    this.media?.getTracks().forEach(t=>t.stop())
    this.media=undefined
    if(this.enc && this.enc.state!=='closed') this.enc.close()
    this.enc=undefined
    if(this.ctx) void api.voice(!leaving,true).catch(()=>{})
  }
  stopCapture(){
    if(this.ctx)this.mute()
  }
  leave() {
    this.mute(true)
    this.unsubscribe?.()
    this.prune([])
    this.ctx?.close()
    this.ctx=undefined
    this.nextMix=0
    this.master=undefined
    this.loaded=false
  }
}
