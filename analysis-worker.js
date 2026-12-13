// Analiza unei melodii, în fundal: loudness (LUFS, ca EBU R128), vârf, undă, tempo (BPM), tonalitate.
// Primește canalele deja decodate (eșantionate la 16 kHz).
// Canalele vin câte unul (ca să nu stea de două ori în memorie); calculul pornește când sunt toate.
const parts = new Map();
self.onmessage = e => {
  const { id, c, n, ch, sr } = e.data;
  const p = parts.get(id) || []; p[c] = ch; parts.set(id, p);
  if (p.filter(Boolean).length < n) return;
  parts.delete(id);
  try { self.postMessage({ id, r: analyze(p, sr) }); }
  catch (err) { self.postMessage({ id, error: String(err && err.message || err) }); }
};

function analyze(chs, sr) {
  const n = chs[0].length;
  if (n < sr * 2) throw new Error('prea scurtă');
  let peak = 0;
  for (const ch of chs) for (let i = 0; i < n; i++) { const v = ch[i]; const a = v < 0 ? -v : v; if (a > peak) peak = a; }
  const lufs = loudness(chs, sr);
  // mono pe loc, în primul canal (fără încă o copie)
  const mono = chs[0];
  if (chs.length > 1) { const r = chs[1]; for (let i = 0; i < n; i++) mono[i] = (mono[i] + r[i]) / 2; chs.length = 1; }
  const t = tempo(mono, sr);
  const k = keyOf(mono, sr);
  return {
    v: 1, lufs: round1(lufs), peak: round1(20 * Math.log10(peak || 1e-9)), wave: waveform(mono, 160),
    bpm: t.bpm, bpmConf: round1(t.conf), key: k.key, keyConf: Math.round(k.conf * 100) / 100, dur: round1(n / sr),
  };
}
const round1 = x => Math.round(x * 10) / 10;

/* ---------- Loudness integrat (ITU-R BS.1770 / EBU R128) ---------- */
function kFilters(fs) {
  // filtrele „K” recalculate pentru orice frecvență de eșantionare (ca în libebur128)
  let f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / fs);
  const Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / fs);
  a0 = 1 + K / Q + K * K;
  const hp = { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  return [shelf, hp];
}
function biquad(x, { b, a }, y = new Float32Array(x.length)) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], o = b[0] * v + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = o; y[i] = o;
  }
  return y;
}
function loudness(chs, sr) {
  const [shelf, hp] = kFilters(sr);
  const seg = Math.round(sr * 0.1); // bucăți de 100 ms; un bloc = 4 bucăți (400 ms, suprapunere 75%)
  const nseg = Math.floor(chs[0].length / seg);
  const e = new Float64Array(nseg);
  const y = new Float32Array(chs[0].length); // o singură zonă de lucru, refolosită
  for (const ch of chs) {
    biquad(ch, shelf, y); biquad(y, hp, y); // al doilea filtru merge pe loc
    for (let s = 0; s < nseg; s++) { let acc = 0; for (let i = s * seg, end = i + seg; i < end; i++) acc += y[i] * y[i]; e[s] += acc; }
  }
  const blocks = [];
  for (let s = 0; s + 4 <= nseg; s++) blocks.push((e[s] + e[s + 1] + e[s + 2] + e[s + 3]) / (4 * seg));
  const L = z => -0.691 + 10 * Math.log10(z);
  const abs = blocks.filter(z => z > 0 && L(z) > -70);
  if (!abs.length) return -70;
  const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const fin = abs.filter(z => L(z) > rel);
  return L(fin.reduce((a, b) => a + b, 0) / fin.length);
}

/* ---------- Undă pentru bara de timp ---------- */
function waveform(x, bars) {
  const out = new Array(bars), step = x.length / bars;
  let mx = 1e-9;
  for (let b = 0; b < bars; b++) {
    let acc = 0; const s = Math.floor(b * step), e = Math.floor((b + 1) * step);
    for (let i = s; i < e; i++) acc += x[i] * x[i];
    out[b] = Math.sqrt(acc / Math.max(1, e - s)); if (out[b] > mx) mx = out[b];
  }
  return out.map(v => Math.round(100 * Math.pow(v / mx, 0.7)));
}

/* ---------- Tempo: atacurile din trei benzi, apoi autocorelație ---------- */
function tempo(x, sr) {
  const hop = Math.round(sr / 100), fps = sr / hop; // 100 de cadre pe secundă
  const nf = Math.floor(x.length / hop);
  const cL = 1 - Math.exp(-2 * Math.PI * 200 / sr), cH = 1 - Math.exp(-2 * Math.PI * 2000 / sr);
  let lo = 0, lo2 = 0;
  const bands = [new Float32Array(nf), new Float32Array(nf), new Float32Array(nf)];
  for (let f = 0; f < nf; f++) {
    let eL = 0, eM = 0, eH = 0;
    for (let i = f * hop, end = i + hop; i < end; i++) {
      const v = x[i];
      lo += cL * (v - lo); lo2 += cH * (v - lo2);
      const l = lo, m = lo2 - lo, h = v - lo2;
      eL += l * l; eM += m * m; eH += h * h;
    }
    bands[0][f] = Math.log(1 + 1e4 * eL / hop); bands[1][f] = Math.log(1 + 1e4 * eM / hop); bands[2][f] = Math.log(1 + 1e4 * eH / hop);
  }
  const on = new Float32Array(nf);
  for (const b of bands) for (let f = 1; f < nf; f++) { const d = b[f] - b[f - 1]; if (d > 0) on[f] += d; }
  // scade media locală (≈ 0,5 s) și păstrează doar ce e peste
  const w = Math.round(fps * 0.25);
  const cs = new Float64Array(nf + 1); for (let f = 0; f < nf; f++) cs[f + 1] = cs[f] + on[f];
  const o = new Float32Array(nf);
  for (let f = 0; f < nf; f++) { const a = Math.max(0, f - w), b = Math.min(nf, f + w + 1); const m = (cs[b] - cs[a]) / (b - a); o[f] = Math.max(0, on[f] - m); }
  const minL = Math.floor(60 * fps / 220), maxL = Math.ceil(60 * fps / 50);
  const ac = new Float64Array(2 * maxL + 2);
  for (let l = minL; l <= 2 * maxL + 1 && l < nf; l++) { let s = 0; for (let f = 0; f + l < nf; f++) s += o[f] * o[f + l]; ac[l] = s / (nf - l); }
  const prior = l => { const bpm = 60 * fps / l; const z = Math.log2(bpm / 120) / 0.9; return Math.exp(-0.5 * z * z); };
  let best = -1, bl = 0; const sc = new Float64Array(maxL + 2);
  for (let l = minL; l <= maxL; l++) { sc[l] = prior(l) * (ac[l] + 0.5 * (ac[2 * l] || 0)); if (sc[l] > best) { best = sc[l]; bl = l; } }
  // vârf fracționar (interpolare parabolică)
  let lag = bl;
  if (bl > minL && bl < maxL) { const a = sc[bl - 1], b = sc[bl], c = sc[bl + 1], den = a - 2 * b + c; if (den < 0) lag = bl + 0.5 * (a - c) / den; }
  let mean = 0, cnt = 0; for (let l = minL; l <= maxL; l++) { mean += sc[l]; cnt++; } mean /= cnt || 1;
  let bpm = 60 * fps / lag;
  while (bpm < 70) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return { bpm: Math.round(bpm), conf: mean ? best / mean : 0 };
}

/* ---------- Tonalitate: cromă din FFT + profilurile Krumhansl ---------- */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
const NOTE = ['Do', 'Do♯', 'Re', 'Mi♭', 'Mi', 'Fa', 'Fa♯', 'Sol', 'La♭', 'La', 'Si♭', 'Si'];
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
function keyOf(x, sr) {
  const N = 8192, hop = Math.round(sr * 0.75);
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const pcOf = new Int8Array(N / 2).fill(-1);
  for (let k = 1; k < N / 2; k++) { const f = k * sr / N; if (f < 70 || f > 2100) continue; pcOf[k] = ((Math.round(12 * Math.log2(f / 440)) % 12) + 12 + 9) % 12; }
  const chroma = new Float64Array(12);
  const re = new Float32Array(N), im = new Float32Array(N);
  for (let s = 0; s + N <= x.length; s += hop) {
    for (let i = 0; i < N; i++) { re[i] = x[s + i] * win[i]; im[i] = 0; }
    fft(re, im);
    const fr = new Float64Array(12); let tot = 0;
    for (let k = 1; k < N / 2; k++) { const pc = pcOf[k]; if (pc < 0) continue; const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]); fr[pc] += m; tot += m; }
    if (tot > 1e-6) for (let c = 0; c < 12; c++) chroma[c] += fr[c] / tot; // fiecare cadru cântărește la fel
  }
  const corr = (p, r) => {
    let ma = 0, mb = 0; for (let i = 0; i < 12; i++) { ma += chroma[i]; mb += p[i]; } ma /= 12; mb /= 12;
    let num = 0, da = 0, db = 0;
    for (let i = 0; i < 12; i++) { const a = chroma[(i + r) % 12] - ma, b = p[i] - mb; num += a * b; da += a * a; db += b * b; }
    return num / Math.sqrt(da * db || 1);
  };
  const all = [];
  for (let r = 0; r < 12; r++) { all.push({ key: NOTE[r] + ' major', c: corr(MAJ, r) }); all.push({ key: NOTE[r] + ' minor', c: corr(MIN, r) }); }
  all.sort((a, b) => b.c - a.c);
  return { key: all[0].key, conf: all[0].c };
}
