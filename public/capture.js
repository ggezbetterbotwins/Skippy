class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Float32Array(960)
    this.cursor = 0
  }
  process(inputs) {
    const mono = inputs[0][0]
    if (mono) for (const sample of mono) {
      this.frame[this.cursor++] = sample
      if (this.cursor === 960) {
        this.port.postMessage(this.frame)
        this.cursor = 0
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
