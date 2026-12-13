// Analiza melodiilor: decodare (pe firul principal, singurul loc unde se poate) la 16 kHz,
// apoi calculele în analysis-worker.js. Câte o melodie pe rând, ca telefonul să nu rămână fără memorie.
export const AN_VERSION = 1;
const SR = 16000;
// limitele de memorie: singură (în timp ce cântă muzica) mai strâns; la cererea ei, mai larg
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const LIMITS = { auto: isIOS ? { sec: 12 * 60, bytes: 40e6 } : { sec: 25 * 60, bytes: 120e6 }, manual: { sec: 25 * 60, bytes: 120e6 } };
const MAX_SECONDS = LIMITS.manual.sec, MAX_BYTES = LIMITS.manual.bytes;

let worker = null, seq = 0;
const jobs = new Map();
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('analysis-worker.js', import.meta.url));
  worker.onmessage = e => { const j = jobs.get(e.data.id); if (!j) return; jobs.delete(e.data.id); e.data.error ? j.rej(new Error(e.data.error)) : j.res(e.data.r); };
  worker.onerror = e => { for (const j of jobs.values()) j.rej(new Error(e.message || 'worker')); jobs.clear(); worker = null; };
  return worker;
}

export async function analyzeBlob(blob) {
  if (blob.size > MAX_BYTES) throw new Error('fișier prea mare');
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!OAC) throw new Error('fără Web Audio');
  let ab = await blob.arrayBuffer();
  const ctx = new OAC(2, SR, SR);
  let buf = await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p && p.then) p.then(res, rej); });
  ab = null;
  if (buf.duration > MAX_SECONDS) throw new Error('prea lungă');
  const n = Math.min(2, buf.numberOfChannels), id = ++seq, w = getWorker();
  const done = new Promise((res, rej) => jobs.set(id, { res, rej }));
  // câte un canal pe rând, mutat (nu copiat) în worker: în memorie stă cel mult o copie în plus
  for (let c = 0; c < n; c++) { const ch = new Float32Array(buf.getChannelData(c)); w.postMessage({ id, c, n, ch, sr: SR }, [ch.buffer]); }
  buf = null;
  return done;
}

/** Coada de analiză: întâi ce se cere (melodia curentă), apoi restul. */
export class Analyzer {
  constructor({ song, file, save, done }) {
    this.api = { song, file, save, done };
    this.q = []; this.busy = false; this.cur = null; this.paused = false;
  }
  need(s, manual = false) {
    const L = manual ? LIMITS.manual : LIMITS.auto;
    return !!s && !(s.an && s.an.v === AN_VERSION) && s.anFail !== AN_VERSION && (s.size || 0) <= L.bytes && !(s.duration > L.sec);
  }
  /** manual = cerută de ea (butonul „Analizează”), cu limite mai largi */
  want(s, first = false, manual = false) {
    if (!this.need(s, manual) || this.cur === s.id) return;
    if (manual) (this.manual ||= new Set()).add(s.id);
    const i = this.q.indexOf(s.id);
    if (i >= 0) { if (!first) return; this.q.splice(i, 1); }
    first ? this.q.unshift(s.id) : this.q.push(s.id);
    this.run();
  }
  get pending() { return this.q.length + (this.busy ? 1 : 0); }
  async run() {
    if (this.busy || this.paused || !this.q.length) return;
    // cu ecranul stins nu analizez (iOS oprește oricum calculele și ar consuma bateria)
    if (document.hidden) { if (!this.waitVis) { this.waitVis = true; document.addEventListener('visibilitychange', () => { this.waitVis = false; this.run(); }, { once: true }); } return; }
    const id = this.q.shift(); if (!id) return;
    const manual = !!this.manual?.delete(id);
    const s = this.api.song(id); if (!this.need(s, manual)) return this.run();
    this.busy = true; this.cur = id;
    try {
      const blob = await this.api.file(id);
      if (!blob) throw new Error('fișier lipsă');
      const r = await analyzeBlob(blob);
      s.an = r; delete s.anFail;
      await this.api.save(s);
    } catch (e) {
      console.warn('analiză', s?.title, e);
      if (s) { s.anFail = AN_VERSION; try { await this.api.save(s); } catch {} }
    } finally {
      this.busy = false; this.cur = null;
      this.api.done?.(s);
      setTimeout(() => this.run(), 250);
    }
  }
}

export const isLossless = s => /flac|wav|wave|aiff|x-aiff|alac/i.test(s?.type || '') || /\.(flac|wav|aiff?|alac)$/i.test(s?.name || '');
export function quality(s) {
  if (!s) return '';
  const ext = ((s.name || '').match(/\.([a-z0-9]+)$/i)?.[1] || '').toUpperCase();
  if (isLossless(s)) return `${ext || 'Lossless'} · Lossless`;
  const kbps = s.duration > 0 && s.size ? Math.round((s.size * 8) / s.duration / 1000) : 0;
  const nice = [64, 96, 128, 160, 192, 224, 256, 320].reduce((a, b) => (Math.abs(b - kbps) < Math.abs(a - kbps) ? b : a), 128);
  return `${ext || 'Audio'}${kbps ? ' · ≈' + (Math.abs(nice - kbps) / kbps < 0.06 ? nice : kbps) + ' kbps' : ''}`;
}
