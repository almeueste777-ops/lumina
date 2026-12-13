// Studio: lanțul de efecte (Web Audio) și comutarea între sunetul simplu și cel cu efecte.
// Pe iPhone efectele trec prin Web Audio, pe care iOS îl oprește când se blochează ecranul;
// de aceea, la blocare, muzica trece singură pe elementul audio simplu, iar la deblocare revine.

export const BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const BAND_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
export const PRESETS = [
  { id: 'plat', name: 'Plat', g: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bas', name: 'Bas puternic', g: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  { id: 'voce', name: 'Voce clară', g: [-2, -2, -1, 1, 3, 3.5, 3, 2, 1, 0] },
  { id: 'cor', name: 'Cor și psaltică', g: [-2, -1, 1, 2, 2.5, 1.5, 0, -1, 1, 2] },
  { id: 'clasic', name: 'Clasică', g: [4, 3, 2, 1, 0, 0, 0, 1, 2, 3] },
  { id: 'pop', name: 'Pop', g: [-1, 1, 3, 4, 3, 0, -1, -1, 1, 2] },
  { id: 'rock', name: 'Rock', g: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4] },
  { id: 'jazz', name: 'Jazz', g: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3] },
  { id: 'electronic', name: 'Electronică', g: [5, 4, 1, 0, -2, 1, 0, 1, 4, 5] },
  { id: 'acustic', name: 'Acustică', g: [3, 3, 2, 1, 1, 1, 2, 2, 2, 1] },
  { id: 'vorbit', name: 'Vorbit / podcast', g: [-4, -3, -2, 0, 2, 3, 3, 2, 0, -2] },
  { id: 'difuzor', name: 'Difuzorul telefonului', g: [-6, -4, -1, 2, 2, 1, 1, 2, 1, 0] },
  { id: 'seara', name: 'Seara, încet', g: [-2, -1, 0, 1, 1, 1, 1, 0, -2, -3] },
];
export const ROOMS = {
  off: { name: 'Fără' },
  camera: { name: 'Cameră', dur: 0.55, pre: 0.004, damp: 0.6 },
  studio: { name: 'Studio', dur: 1.1, pre: 0.01, damp: 0.5 },
  sala: { name: 'Sală', dur: 2.3, pre: 0.022, damp: 0.45 },
  biserica: { name: 'Biserică', dur: 4.6, pre: 0.035, damp: 0.35 },
};
export const DEFAULTS = {
  on: true, eqOn: false, preset: 'plat', eq: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], custom: null, preamp: 0,
  bass: 0, treble: 0, width: 100, room: 'off', roomMix: 30, crossfeed: false, balance: 0, mono: false,
  karaoke: false, night: false, normalize: false, pitch: 0, speed: 1, keepPitch: true, crossfade: 0,
  viz: 'off', wave: true, sleepFade: true,
};
export const KEY = 'lumina.studio';
const lin = db => Math.pow(10, db / 20);
export const NORM_TARGET = -14; // LUFS, ca la serviciile mari de muzică

/** Câștigul de nivelare pentru o melodie (dB): din analiza noastră, altfel din eticheta ReplayGain. */
export function normGain(s) {
  if (!s) return 0;
  let g = null;
  if (s.an && isFinite(s.an.lufs)) g = NORM_TARGET - s.an.lufs;
  else if (isFinite(s.rg)) g = s.rg + 4; // ReplayGain e raportat la −18 LUFS
  if (g == null) return 0;
  return Math.max(-12, Math.min(9, g));
}

/** Ce efecte cer drumul prin Web Audio. */
export function needsFx(st) {
  return !!(st.on && (st.eqOn || st.bass || st.treble || st.karaoke || st.mono || st.width !== 100 || st.crossfeed ||
    st.balance || st.room !== 'off' || st.night || st.normalize || st.pitch || st.crossfade > 0 || st.viz !== 'off'));
}

function impulse(ctx, { dur, pre, damp }) {
  const sr = ctx.sampleRate, p0 = Math.floor(pre * sr), len = p0 + Math.floor(dur * sr);
  const buf = ctx.createBuffer(2, len, sr);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296) * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c); let lp = 0;
    for (let i = p0; i < len; i++) {
      const t = (i - p0) / sr, x = t / dur;
      const a = 1 - damp * Math.min(1, x * 1.5) * 0.9; // coada devine mai întunecată
      lp += (rnd() - lp) * a;
      d[i] = lp * Math.pow(1 - x, 1.5) * Math.exp(-x * 4);
    }
    // câteva reflexii timpurii
    for (let k = 1; k <= 6; k++) { const i = p0 + Math.floor(sr * (0.007 * k + 0.003 * c) * (1 + dur / 4)); if (i < len) d[i] += (0.5 / k) * (k % 2 ? 1 : -1); }
  }
  return buf;
}

/** Lanțul de efecte; merge și în OfflineAudioContext (pentru probe). */
export class Graph {
  constructor(ctx, { pitch = false } = {}) {
    this.ctx = ctx;
    const G = (v = 1) => { const x = ctx.createGain(); x.gain.value = v; return x; };
    const stereo = () => { const x = G(1); x.channelCount = 2; x.channelCountMode = 'explicit'; x.channelInterpretation = 'speakers'; return x; };
    const S = (name, input, output = input) => ({ name, input, output });
    this.input = G(1);
    this.swap = G(1);
    this.input.connect(this.swap);
    const st = {};

    if (pitch) {
      try { const p = new AudioWorkletNode(ctx, 'lumina-pitch', { outputChannelCount: [2] }); st.pitch = S('pitch', p); this.pitchNode = p; } catch (e) { console.warn('pitch', e); }
    }
    // egalizator
    const pre = G(1);
    this.bands = BANDS.map((f, i) => { const b = ctx.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.2; b.gain.value = 0; return b; });
    [pre, ...this.bands].reduce((a, b) => (a.connect(b), b));
    this.pre = pre; st.eq = S('eq', pre, this.bands.at(-1));
    // bas și înalte
    const bass = ctx.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 110;
    const tre = ctx.createBiquadFilter(); tre.type = 'highshelf'; tre.frequency.value = 6500;
    bass.connect(tre); this.bassF = bass; this.trebleF = tre; st.tone = S('tone', bass, tre);
    // karaoke: L−R anulează ce e în centru (de obicei vocea); basul se păstrează
    {
      const up = stereo(), sp = ctx.createChannelSplitter(2), a = G(0.9), b = G(-0.9), side = G(1), out = G(1);
      side.channelCount = 1; side.channelCountMode = 'explicit';
      up.connect(sp); sp.connect(a, 0); sp.connect(b, 1); a.connect(side); b.connect(side); side.connect(out);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;
      const mono = G(1); mono.channelCount = 1; mono.channelCountMode = 'explicit';
      up.connect(lp); lp.connect(mono); mono.connect(out);
      st.karaoke = S('karaoke', up, out);
    }
    // lărgime stereo (mijloc/laterale)
    {
      const up = stereo(), sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2);
      const ll = G(1), rl = G(0), rr = G(1), lr = G(0);
      up.connect(sp);
      sp.connect(ll, 0); ll.connect(mg, 0, 0); sp.connect(rl, 1); rl.connect(mg, 0, 0);
      sp.connect(rr, 1); rr.connect(mg, 0, 1); sp.connect(lr, 0); lr.connect(mg, 0, 1);
      this.wid = { ll, rl, rr, lr }; st.width = S('width', up, mg);
    }
    // mono
    { const m = G(1); m.channelCount = 1; m.channelCountMode = 'explicit'; m.channelInterpretation = 'speakers'; st.mono = S('mono', m); }
    // căști: un pic din fiecare canal, întârziat și înmuiat, în celălalt (ca în fața boxelor)
    {
      const up = stereo(), sp = ctx.createChannelSplitter(2), mg = ctx.createChannelMerger(2);
      const dL = G(0.82), dR = G(0.82);
      sp.connect(dL, 0); dL.connect(mg, 0, 0); sp.connect(dR, 1); dR.connect(mg, 0, 1);
      for (const [from, to] of [[0, 1], [1, 0]]) {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
        const dl = ctx.createDelay(0.01); dl.delayTime.value = 0.00028;
        const g = G(0.34);
        sp.connect(lp, from); lp.connect(dl); dl.connect(g); g.connect(mg, 0, to);
      }
      up.connect(sp); st.crossfeed = S('crossfeed', up, mg);
    }
    // balans
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); this.pan = p; st.balance = S('balance', p); }
    // acustica încăperii
    {
      const inp = G(1), dry = G(1), wet = G(0.3), out = G(1), conv = ctx.createConvolver();
      inp.connect(dry); dry.connect(out); inp.connect(conv); conv.connect(wet); wet.connect(out);
      this.room = { dry, wet, conv, cur: null }; st.room = S('room', inp, out);
    }
    // modul de noapte: sunetele mari mai încet, cele mici mai tare
    {
      const c = ctx.createDynamicsCompressor();
      c.threshold.value = -30; c.knee.value = 12; c.ratio.value = 3.5; c.attack.value = 0.005; c.release.value = 0.25;
      const mk = G(lin(7)); c.connect(mk); st.night = S('night', c, mk);
    }
    // volum, stingere, limitator (mereu)
    this.vol = G(1); this.fade = G(1); this.vol.connect(this.fade);
    st.vol = S('vol', this.vol, this.fade);
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -1; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
    st.limiter = S('limiter', lim);
    this.tail = G(1);
    this.analyser = ctx.createAnalyser(); this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0.78;
    this.tail.connect(ctx.destination); this.tail.connect(this.analyser);
    this.stages = st; this.key = '';
  }

  /** Pune valorile și leagă doar treptele folosite. */
  apply(s, smooth = false) {
    const t = this.ctx.currentTime, set = (p, v) => { if (smooth) p.setTargetAtTime(v, t, 0.03); else p.value = v; };
    s.eq.forEach((g, i) => set(this.bands[i].gain, g));
    set(this.pre.gain, lin(s.preamp - Math.max(0, ...s.eq) * 0.5));
    set(this.bassF.gain, s.bass); set(this.trebleF.gain, s.treble);
    const w = Math.max(0, Math.min(2, s.width / 100));
    set(this.wid.ll.gain, (1 + w) / 2); set(this.wid.rr.gain, (1 + w) / 2); set(this.wid.rl.gain, (1 - w) / 2); set(this.wid.lr.gain, (1 - w) / 2);
    if (this.pan) set(this.pan.pan, s.balance);
    if (this.pitchNode) set(this.pitchNode.parameters.get('ratio'), Math.pow(2, s.pitch / 12));
    const r = ROOMS[s.room];
    if (r && r.dur && this.room.cur !== s.room) { this.room.conv.buffer = impulse(this.ctx, r); this.room.cur = s.room; }
    const m = s.roomMix / 100;
    set(this.room.dry.gain, 1 - m * 0.45); set(this.room.wet.gain, m * 1.3);
    const st = this.stages, list = [];
    if (s.pitch && st.pitch) list.push(st.pitch);
    if (s.eqOn) list.push(st.eq);
    if (s.bass || s.treble) list.push(st.tone);
    if (s.karaoke) list.push(st.karaoke);
    if (s.mono) list.push(st.mono); else if (s.width !== 100) list.push(st.width);
    if (s.crossfeed && !s.mono) list.push(st.crossfeed);
    if (s.balance && st.balance) list.push(st.balance);
    if (s.room !== 'off' && r?.dur) list.push(st.room);
    if (s.night) list.push(st.night);
    list.push(st.vol, st.limiter);
    const key = list.map(x => x.name).join(',');
    this.list = list;
    if (key === this.key) return;
    this.key = key; // imediat: o schimbare rapidă înapoi nu se pierde
    const relink = () => {
      this.swap.disconnect();
      for (const x of Object.values(st)) try { x.output.disconnect(); } catch {}
      let prev = this.swap;
      for (const x of this.list) { prev.connect(x.input); prev = x.output; }
      prev.connect(this.tail);
    };
    if (!smooth) { clearTimeout(this.relinkT); this.relinkT = 0; return relink(); }
    if (this.relinkT) return; // se reface oricum peste o clipă, cu lista cea mai nouă
    // o clipă de liniște, ca schimbarea să nu pocnească
    this.input.gain.setTargetAtTime(0, t, 0.008);
    this.relinkT = setTimeout(() => { this.relinkT = 0; relink(); this.input.gain.setTargetAtTime(1, this.ctx.currentTime, 0.01); }, 40);
  }
}

export class Studio {
  constructor(player, { isIOS = false, volumeWorks = true } = {}) {
    this.p = player; this.isIOS = isIOS; this.volumeWorks = volumeWorks;
    this.plain = player.au;
    let saved = {}; try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch {}
    this.st = { ...DEFAULTS, ...saved };
    this.AC = window.AudioContext || window.webkitAudioContext;
    this.ok = !!this.AC;
    this.ctx = null; this.g = null; this.decks = []; this.ls = [];
    if (this.ok) {
      for (let i = 0; i < 2; i++) {
        const a = document.createElement('audio');
        a.setAttribute('playsinline', ''); a.preload = 'auto'; a.id = 'au-fx' + i;
        document.body.appendChild(a);
        this.decks.push(a); player.attach(a);
      }
    }
    this.applyRate();
    player.studio = this;
    document.addEventListener('visibilitychange', () => this._vis());
    // o atingere poate reporni sunetul cu efecte dacă iOS l-a oprit — dar numai când muzica Lumina chiar cântă,
    // altfel am opri degeaba muzica din alte aplicații
    const wake = () => { if (this.p.playing) this._resume(); };
    document.addEventListener('touchend', wake, { passive: true, capture: true });
    document.addEventListener('click', wake, { capture: true });
    player.on('state', () => { if (this.p.playing) this._resume(); this._idle(); });
  }
  _resume() {
    const ctx = this.ctx;
    if (!this.active || !ctx || ctx.state === 'running' || document.hidden || ctx.state === 'closed') return;
    ctx.resume().then(() => this.sync()).catch(() => {});
  }
  /** Fără muzică pe efecte, contextul se oprește (baterie; iOS l-ar ține degeaba). */
  _idle() {
    clearTimeout(this.idleT);
    this.idleT = setTimeout(() => {
      const ctx = this.ctx;
      if (ctx && ctx.state === 'running' && !(this.live && this.p.playing) && !this.p.xf) ctx.suspend().catch(() => {});
    }, 2500);
  }

  on(f) { this.ls.push(f); }
  _emit() { for (const f of this.ls) try { f(); } catch (e) { console.error(e); } }

  get active() { return this.ok && needsFx(this.st); }
  get running() { return !!this.ctx && this.ctx.state === 'running'; }
  /** Sunetul trece acum prin efecte? */
  get live() { return this.decks.includes(this.p.au); }
  get analyser() { return this.live && this.running ? this.g.analyser : null; }

  set(patch) {
    Object.assign(this.st, patch);
    try { localStorage.setItem(KEY, JSON.stringify(this.st)); } catch {}
    if ('speed' in patch || 'keepPitch' in patch) this.applyRate();
    if (this.g) this.g.apply(this.st, true);
    if ('normalize' in patch) this._normAll();
    this._ensureCtx();
    // contextul poate fi oprit (de noi sau de iOS): îl repornesc din gestul acesta, dar doar dacă muzica cântă
    if (this.p.playing) this._resume();
    this.sync();
    this._idle();
    this._emit();
  }

  applyRate() {
    for (const el of [this.plain, ...this.decks]) {
      try { el.defaultPlaybackRate = this.st.speed; el.playbackRate = this.st.speed; } catch {}
      el.preservesPitch = el.webkitPreservesPitch = el.mozPreservesPitch = !!this.st.keepPitch;
    }
    this.p._pos?.();
  }

  /** Din atingerea care pornește muzica (iOS cere gest pentru AudioContext). */
  unlock() {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch {}
    this._ensureCtx();
    if (this.ctx && this.active && this.ctx.state !== 'running') this.ctx.resume().then(() => this.sync()).catch(() => {});
    else this.sync();
  }

  _ensureCtx() {
    if (!this.active || this.ctx || !this.ok) return;
    try {
      this.ctx = new this.AC({ latencyHint: 'playback' });
    } catch { try { this.ctx = new this.AC(); } catch (e) { console.warn(e); this.ok = false; return; } }
    this.deckNodes = new Map();
    const build = pitch => {
      this.g = new Graph(this.ctx, { pitch });
      for (const el of this.decks) {
        const src = this.ctx.createMediaElementSource(el);
        const norm = this.ctx.createGain(), fade = this.ctx.createGain();
        src.connect(norm); norm.connect(fade); fade.connect(this.g.input);
        this.deckNodes.set(el, { norm, fade });
      }
      this.g.apply(this.st);
      this._normAll();
    };
    const ctx = this.ctx;
    if (ctx.audioWorklet) {
      // fără transpunere până se încarcă procesorul; apoi lanțul se reface o singură dată
      build(false);
      ctx.audioWorklet.addModule(new URL('pitch-worklet.js', import.meta.url)).then(() => {
        if (ctx !== this.ctx) return;
        try {
          const p = new AudioWorkletNode(ctx, 'lumina-pitch', { outputChannelCount: [2] });
          this.g.stages.pitch = { name: 'pitch', input: p, output: p }; this.g.pitchNode = p;
          this.g.key = ''; this.g.apply(this.st, true);
          this.pitchReady = true; this._emit();
        } catch (e) { console.warn(e); }
      }).catch(e => console.warn('worklet', e));
    } else build(false);
    ctx.onstatechange = () => { if (!document.hidden && ctx.state === 'running') this.sync(); this._emit(); };
  }

  /** Alege elementul potrivit: cu efecte (când se poate) sau simplu. */
  desired() {
    if (!this.active || !this.ctx) return this.plain;
    if (this.isIOS && document.hidden) return this.plain;
    return this.live ? this.p.au : this.decks[0];
  }
  sync() {
    let want = this.desired();
    // efectele se cer, dar contextul e oprit: rămân pe ce cântă acum (un element cu efecte oprit ar fi mut)
    if (want !== this.plain && !this.live && !this.running) want = this.plain;
    if (want !== this.p.au) this.p.switchTo(want);
    this._idle();
  }
  _vis() {
    if (!this.ctx) return;
    if (document.hidden) { if (this.isIOS) this.sync(); return; }
    if (this.p.playing && this.ctx.state !== 'running') this._resume();
    else this.sync();
  }

  /* ---- pentru motorul de redare ---- */
  other(el) { return el === this.decks[0] ? this.decks[1] : this.decks[0]; }
  /** Secundele de trecere lină, dacă se poate acum. */
  crossSecs() { return this.live && this.running && this.st.crossfade > 0 && !(this.isIOS && document.hidden) ? this.st.crossfade : 0; }
  deckFade(el, from, to, sec) {
    const n = this.deckNodes?.get(el); if (!n) return;
    const g = n.fade.gain, now = this.ctx.currentTime, N = 64, c = new Float32Array(N);
    // putere egală: sin la intrare, cos la ieșire — suma de energie rămâne constantă
    for (let i = 0; i < N; i++) { const a = from + (to - from) * (i / (N - 1)); c[i] = Math.sin(a * Math.PI / 2); }
    try { g.cancelScheduledValues(now); g.setValueCurveAtTime(c, now, Math.max(0.05, sec)); }
    catch { try { g.cancelScheduledValues(now); g.setValueAtTime(to, now); } catch {} }
  }
  deckSet(el, v) {
    const n = this.deckNodes?.get(el); if (!n) return;
    const g = n.fade.gain, now = this.ctx.currentTime;
    // pe calea de redare nimic nu are voie să arunce o eroare (ar bloca „Următoarea”)
    try { g.cancelScheduledValues(now); g.setValueAtTime(v, now); } catch { try { g.value = v; } catch {} }
  }
  /** Nivelarea volumului pentru melodia care pornește pe elementul dat. */
  loaded(el, s) {
    el._song = s;
    const n = this.deckNodes?.get(el); if (!n) return;
    const v = this.st.normalize ? lin(normGain(s)) : 1;
    n.norm.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }
  _normAll() { for (const el of this.decks) if (el._song) this.loaded(el, el._song); }
  /** Stingerea lină înainte de oprirea temporizatorului: x de la 1 la 0. */
  fadeLevel(x) {
    if (!this.st.sleepFade) x = 1;
    if (this.g) this.g.fade.gain.setTargetAtTime(x, this.ctx.currentTime, 0.2);
    if (this.volumeWorks) for (const el of [this.plain, ...this.decks]) el.volume = Math.max(0, Math.min(1, (el._vol ?? 1) * x));
  }
}
