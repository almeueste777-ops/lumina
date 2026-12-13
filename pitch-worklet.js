// Transpunere fără schimbarea vitezei: linie de întârziere cu două capete de citire
// care alunecă și se îmbină pe rând (sin² + cos² = 1, deci volumul rămâne egal).
class LuminaPitch extends AudioWorkletProcessor {
  static get parameterDescriptors() { return [{ name: 'ratio', defaultValue: 1, minValue: 0.25, maxValue: 4, automationRate: 'k-rate' }]; }
  constructor() {
    super();
    this.N = 16384; this.mask = this.N - 1;
    this.W = Math.max(512, Math.round(sampleRate * 0.06)); // fereastra ≈ 60 ms
    this.buf = [new Float32Array(this.N), new Float32Array(this.N)];
    this.w = 0; this.ph = 0;
  }
  read(b, pos) {
    const i = Math.floor(pos), f = pos - i;
    return b[i & this.mask] * (1 - f) + b[(i + 1) & this.mask] * f;
  }
  process(inputs, outputs, params) {
    const inp = inputs[0], out = outputs[0];
    const r = params.ratio[0], W = this.W, half = W / 2, step = 1 - r;
    const n = out[0].length, chans = out.length;
    for (let k = 0; k < n; k++) {
      for (let c = 0; c < 2; c++) {
        const src = inp[c] || inp[0];
        this.buf[c][this.w] = src ? src[k] : 0;
      }
      const d1 = this.ph, d2 = (this.ph + half) % W;
      const g1 = Math.sin(Math.PI * d1 / W) ** 2, g2 = Math.sin(Math.PI * d2 / W) ** 2;
      const p1 = this.w - d1 - 2 + this.N, p2 = this.w - d2 - 2 + this.N;
      for (let c = 0; c < chans; c++) {
        const b = this.buf[Math.min(c, 1)];
        out[c][k] = this.read(b, p1) * g1 + this.read(b, p2) * g2;
      }
      this.ph += step;
      if (this.ph >= W) this.ph -= W; else if (this.ph < 0) this.ph += W;
      this.w = (this.w + 1) & this.mask;
    }
    return true;
  }
}
registerProcessor('lumina-pitch', LuminaPitch);
