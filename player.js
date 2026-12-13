// Motorul de redare: coadă, amestecare, repetare, controalele de pe ecranul blocat, temporizator de somn.
const KEY = 'lumina.player';

// 0,05 s de liniște: „deblochează” elementul audio la primul gest (cerință iOS)
const SILENT = (() => {
  const n = 2205, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 44100, true); v.setUint32(28, 88200, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
})();

const shuffled = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export class Player {
  /** api: { song(id), file(id) → Promise<Blob>, artData(artId) → Promise<dataURL>, saveSong(song) } */
  constructor(au, api) {
    this.au = au; this.api = api;
    this.queue = []; this.orig = []; this.idx = -1;
    this.shuffle = false; this.repeat = 'off';
    this.url = null; this.loadedId = null; this.token = 0;
    this.pendingTime = 0; this.restoreTime = 0;
    this.sleepAt = 0; this.sleepEOT = false; this.sleepTimer = 0;
    this.errors = 0; this.counted = false; this.unlocked = false; this.lastSave = 0;
    this.ls = {};
    this.plain = au; this.els = [];
    this.xf = null; this.ab = null; this.studio = null;
    this.attach(au); this._bind(); this._session();
  }

  on(ev, fn) { (this.ls[ev] ||= []).push(fn); }
  emit(ev, d) { for (const f of this.ls[ev] || []) try { f(d); } catch (e) { console.error(e); } }

  get current() { return this.idx >= 0 ? this.api.song(this.queue[this.idx]) : null; }
  get isSilent() { return this.au.src === SILENT; }
  get playing() { return !!this.loadedId && !this.isSilent && !this.au.paused; }
  get time() { return this.loadedId && !this.isSilent ? this.au.currentTime : this.restoreTime; }
  get duration() { const d = this.au.duration; return this.loadedId && !this.isSilent && isFinite(d) && d > 0 ? d : (this.current?.duration || 0); }

  /** Chemat DOAR din atingeri care vor să pornească muzica: pe iPhone elementul audio
   *  trebuie pornit o dată direct din gest, altfel play() de după o așteptare e refuzat. */
  unlock() {
    this.studio?.unlock();
    for (const el of this.els) {
      if (el._ok || el._unlocking) continue;
      if (el.getAttribute('src') && el.src !== SILENT) continue; // are deja melodie: play() se cheamă direct în gest
      el._unlocking = true;
      el.src = SILENT;
      el.play().then(() => { el._ok = true; if (el.src === SILENT) el.pause(); })
        .catch(() => {}).finally(() => { el._unlocking = false; });
    }
  }

  /** Leagă un element audio; evenimentele contează doar de la elementul care cântă acum. */
  attach(el) {
    this.els.push(el);
    const on = (ev, f) => el.addEventListener(ev, e => { if (el === this.au) f(e); });
    el.addEventListener('playing', () => { if (el.src !== SILENT) el._ok = true; });
    on('play', () => { if (!this.isSilent) this._state(); });
    on('pause', () => { if (!this.isSilent) { this._state(); this.save(); } });
    on('playing', () => { if (!this.isSilent) { this.errors = 0; this._pos(); this._preload(); } });
    on('ended', () => {
      if (this.isSilent) return;
      this._count(true);
      if (this.sleepEOT) { this.sleepEOT = false; setTimeout(() => this.studio?.fadeLevel(1), 400); this.emit('sleep'); this.emit('sleepset'); return; }
      this.next(true);
    });
    on('timeupdate', () => { if (!this.isSilent && this.loadedId) { this.emit('time'); this._tick(); } });
    on('loadedmetadata', () => {
      if (this.isSilent) return;
      const au = this.au;
      if (this.pendingTime) { try { au.currentTime = this.pendingTime; } catch {} this.pendingTime = 0; }
      const s = this.current;
      if (s && isFinite(au.duration) && au.duration > 0 && Math.abs((s.duration || 0) - au.duration) > 1.5) { s.duration = au.duration; this.api.saveSong(s); this.emit('duration', s); }
      this._pos(); this.emit('time');
    });
    on('seeked', () => this._pos());
    on('error', () => {
      if (this.isSilent || !this.loadedId) return;
      this._fail(this.current);
    });
  }
  _bind() {
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
    window.addEventListener('pagehide', () => this.save());
  }

  _state() {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = this.au.paused ? 'paused' : 'playing';
    this._pos(); this.emit('state');
  }

  _tick() {
    const now = Date.now(), au = this.au;
    if (this.sleepAt && now >= this.sleepAt) { this.sleepAt = 0; this._endXf(); au.pause(); setTimeout(() => this.studio?.fadeLevel(1), 400); this.emit('sleep'); this.emit('sleepset'); }
    // stingere lină în ultimele 30 de secunde dinaintea opririi
    const d = au.duration, rate = au.playbackRate || 1;
    const left = this.sleepAt ? this.sleepAt - now : this.sleepEOT && isFinite(d) ? ((d - au.currentTime) / rate) * 1000 : Infinity;
    if (left < 30000) { this.studio?.fadeLevel(Math.max(0, left / 30000)); this.fading = true; }
    else if (this.fading) { this.fading = false; this.studio?.fadeLevel(1); }
    this.checkAB();
    // trecere lină spre melodia următoare
    const cf = this.studio?.crossSecs() || 0;
    if (cf && !this.xf && !this.ab && !au.paused && this.repeat !== 'one' && !this.sleepEOT && isFinite(d) && d > cf * 2 + 2 && (d - au.currentTime) / rate <= cf) {
      const ni = this.idx + 1 < this.queue.length ? this.idx + 1 : (this.repeat === 'all' && !this.shuffle ? 0 : -1);
      if (ni >= 0) this._crossTo(ni, cf);
    }
    this._count(false);
    if (now - this.lastSave > 5000) this.save();
  }

  _count(ended) {
    if (this.counted) return;
    const s = this.current; if (!s) return;
    const d = this.duration;
    if (ended || this.au.currentTime >= Math.min(30, d * 0.5 || 30)) {
      this.counted = true; s.plays = (s.plays || 0) + 1; s.lastPlayed = Date.now();
      this.api.saveSong(s); this.emit('played', s);
    }
  }

  async playList(ids, start = 0, opts = {}) {
    ids = ids.filter(id => this.api.song(id));
    if (!ids.length) return;
    if ('shuffle' in opts) this.shuffle = opts.shuffle;
    this.orig = ids.slice();
    if (this.shuffle) {
      const f = start == null ? Math.floor(Math.random() * ids.length) : start;
      const rest = ids.slice(); const [firstId] = rest.splice(f, 1);
      this.queue = [firstId, ...shuffled(rest)];
      this.idx = 0;
    } else { this.queue = ids.slice(); this.idx = Math.max(0, Math.min(start ?? 0, ids.length - 1)); }
    this.emit('queue');
    await this.load(this.idx, true);
  }

  async load(i, autoplay, at = 0) {
    const tok = ++this.token;
    const id = this.queue[i]; const s = this.api.song(id);
    if (!s) return;
    this._endXf();
    if (this.ab && this.loadedId !== id) { this.ab = null; this.emit('ab'); }
    this.idx = i; this.counted = false; this.restoreTime = 0;
    this.emit('track', s); this.emit('queue');
    let url;
    if (this.pre && this.pre.id === id) {
      // pregătită din timp: fără nicio așteptare, ca să meargă și cu ecranul blocat
      url = this.pre.url; this.pre = null;
    } else {
      let blob = null;
      try { blob = await this.api.file(id); } catch (e) { console.error(e); }
      if (tok !== this.token) return;
      if (!blob) { this._fail(s); return; }
      url = URL.createObjectURL(blob);
    }
    const old = this.url;
    this.url = url; this.loadedId = id;
    this.pendingTime = at;
    this.studio?.deckSet(this.au, 1);
    this.studio?.loaded(this.au, s);
    this.au.src = url;
    if (old && old !== url) URL.revokeObjectURL(old);
    const p = autoplay ? this.au.play() : null;
    this._meta(s);
    if (p) {
      try { await p; }
      catch (e) { if (e.name === 'NotAllowedError') this.emit('blocked'); else if (e.name !== 'AbortError') console.warn(e); }
    } else this._state();
    this.save();
  }

  /** Trecere lină: următoarea pornește pe celălalt element în timp ce aceasta se stinge. */
  _crossTo(ni, cf) {
    const id = this.queue[ni], s = this.api.song(id);
    if (!s || !this.pre || this.pre.id !== id) return false;
    const old = this.au, el = this.studio.other(old);
    this._count(true);
    ++this.token;
    this.xf = { old, url: this.url, timer: setTimeout(() => this._endXf(), cf * 1000 + 400) };
    if (this.ab) { this.ab = null; this.emit('ab'); }
    this.studio.deckSet(el, 0);
    this.au = el;
    this.idx = ni; this.counted = false; this.restoreTime = 0;
    const url = this.pre.url; this.pre = null;
    this.url = url; this.loadedId = id; this.pendingTime = 0;
    this.studio.loaded(el, s);
    el.src = url;
    const tok = this.token;
    el.play().catch(e => {
      // nu a pornit: oprește trecerea și încarcă normal, ca să nu rămână liniște
      if (e?.name === 'AbortError' || tok !== this.token || this.au !== el) return;
      this.studio.deckSet(el, 1); this._endXf(); this.load(ni, true);
    });
    this.studio.deckFade(old, 1, 0, cf); this.studio.deckFade(el, 0, 1, cf);
    this.emit('track', s); this.emit('queue'); this._meta(s); this.save();
    return true;
  }
  _endXf() {
    const x = this.xf; if (!x) return;
    this.xf = null; clearTimeout(x.timer);
    x.old.pause(); x.old.removeAttribute('src'); try { x.old.load(); } catch {}
    if (x.url && x.url !== this.url) URL.revokeObjectURL(x.url);
    this.studio?.deckSet(x.old, 1);
  }

  /** Mută redarea pe alt element (simplu ↔ cu efecte) fără să piardă locul. */
  switchTo(el) {
    const old = this.au; if (el === old) return;
    this._endXf();
    const has = !!(this.loadedId && !this.isSilent && this.url);
    const wasPlaying = has && !old.paused;
    // înainte de „loadedmetadata” currentTime e 0: atunci locul e încă în pendingTime
    const t = has ? (old.readyState >= 1 ? old.currentTime : (this.pendingTime || 0)) : 0;
    this.au = el;
    this.studio?.deckSet(el, 1);
    if (has) {
      this.studio?.loaded(el, this.current);
      this.pendingTime = t;
      el.src = this.url;
      if (wasPlaying) {
        const tok = this.token, url = this.url;
        // spre sunetul simplu cu ecranul stins: cel vechi tace abia când cel nou chiar cântă
        // (dacă iOS refuză pornirea, măcar nu rămâne liniște)
        const keepOld = el === this.plain && document.hidden;
        const p = el.play();
        if (keepOld) el.addEventListener('playing', () => { if (this.au === el) old.pause(); }, { once: true });
        else old.pause();
        p?.catch?.(e => {
          // AbortError = altă melodie a pornit între timp; nu e un refuz
          if (e?.name === 'AbortError' || this.au !== el || tok !== this.token || this.url !== url) return;
          this.au = old; el.pause(); el.removeAttribute('src'); try { el.load(); } catch {}
          if (old.paused) old.play().catch(() => {});
          this._state(); this.emit('output');
        });
      } else old.pause();
      setTimeout(() => { if (this.au !== old && this.xf?.old !== old) { old.removeAttribute('src'); try { old.load(); } catch {} } }, 2500);
    }
    this._state(); this.emit('output');
  }

  /** Buclă A–B */
  setAB(ab) { this.ab = ab; this.emit('ab'); }
  checkAB() {
    const ab = this.ab; if (!ab || ab.b == null || !this.loadedId || this.isSilent) return;
    if (this.au.currentTime >= ab.b || this.au.currentTime < ab.a - 1) { try { this.au.currentTime = ab.a; } catch {} this._pos(); }
  }

  /** Fișier lipsă/stricat: oprește ce cânta (altfel melodia veche ar continua) și treci mai departe. */
  _fail(s) {
    this._endXf();
    this.au.pause(); this.au.removeAttribute('src'); try { this.au.load(); } catch {}
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null; this.loadedId = null;
    this._state();
    this.errors++;
    this.emit('error', s);
    if (this.errors < 3 && this.queue.length > 1) setTimeout(() => this.next(false, true), 500);
  }

  /** Citește din timp melodia următoare, ca trecerea să nu aștepte baza de date. */
  async _preload() {
    let ni = this.idx + 1 < this.queue.length ? this.idx + 1 : (this.repeat === 'all' ? 0 : -1);
    const id = ni >= 0 ? this.queue[ni] : null;
    if (!id || this.pre?.id === id) return;
    this._dropPre();
    const tok = this.preTok;
    let blob = null;
    try { blob = await this.api.file(id); } catch {}
    if (tok !== this.preTok || !blob) return;
    this.pre = { id, url: URL.createObjectURL(blob) };
    const s = this.api.song(id);
    if (s?.artId) this.api.artData(s.artId).catch(() => {});
  }
  _dropPre() { if (this.pre) { URL.revokeObjectURL(this.pre.url); this.pre = null; } this.preTok = (this.preTok || 0) + 1; }

  toggle() {
    if (this.idx < 0) return;
    if (!this.loadedId || this.isSilent || this.loadedId !== this.queue[this.idx]) return this.load(this.idx, true, this.restoreTime);
    if (this.au.paused) return this.au.play().catch(e => { if (e.name === 'NotAllowedError') this.emit('blocked'); });
    this._endXf(); this.au.pause();
  }
  play() { if (!this.playing) return this.toggle(); }
  pause() { this._endXf(); if (this.playing) this.au.pause(); }

  next(auto = false, skipError = false) {
    if (!this.queue.length) return;
    if (auto && this.repeat === 'one' && !skipError) { this.au.currentTime = 0; this.au.play().catch(() => {}); return; }
    if (!auto && !skipError) this._count(false);
    if (this.idx + 1 < this.queue.length) return this.load(this.idx + 1, true);
    if (this.repeat !== 'off') {
      if (this.shuffle && this.queue.length > 2) { const cur = this.queue[this.idx]; this.queue = shuffled(this.queue); if (this.queue[0] === cur) this.queue.push(this.queue.shift()); }
      return this.load(0, true);
    }
    if (auto) { this.au.currentTime = 0; this.emit('end'); this._state(); return; }
    return this.load(0, false);
  }

  prev() {
    if (this.idx < 0) return;
    if (this.time > 3 || this.idx === 0) { this.seek(0); return; }
    return this.load(this.idx - 1, true);
  }

  seek(t) {
    if (this.loadedId && !this.isSilent) { try { this.au.currentTime = Math.max(0, Math.min(t, this.duration - 0.25)); } catch {} }
    else this.restoreTime = Math.max(0, t);
    this.emit('time'); this._pos();
  }

  jump(qi) { if (qi >= 0 && qi < this.queue.length) return this.load(qi, true); }

  playNext(ids) {
    if (!this.queue.length) return this.playList(ids, 0, { shuffle: false });
    this.queue.splice(this.idx + 1, 0, ...ids);
    if (!this.shuffle) this.orig = this.queue.slice();
    else { const oi = this.orig.indexOf(this.queue[this.idx]); this.orig.splice(oi + 1, 0, ...ids); }
    this._changed();
  }
  addToQueue(ids) {
    if (!this.queue.length) return this.playList(ids, 0, { shuffle: false });
    this.queue.push(...ids); this.orig.push(...ids);
    this._changed();
  }
  removeAt(qi) {
    if (qi === this.idx || qi < 0 || qi >= this.queue.length) return;
    const [id] = this.queue.splice(qi, 1);
    if (qi < this.idx) this.idx--;
    if (!this.shuffle) this.orig = this.queue.slice();
    else { const oi = this.orig.lastIndexOf(id); if (oi >= 0) this.orig.splice(oi, 1); }
    this._changed();
  }
  move(from, to) {
    if (from === to || from < 0 || to < 0 || from >= this.queue.length || to >= this.queue.length) return;
    const cur = this.queue[this.idx];
    const [id] = this.queue.splice(from, 1); this.queue.splice(to, 0, id);
    if (from === this.idx) this.idx = to;
    else { if (from < this.idx && to >= this.idx) this.idx--; else if (from > this.idx && to <= this.idx) this.idx++; }
    if (this.queue[this.idx] !== cur) this.idx = this.queue.indexOf(cur);
    if (!this.shuffle) this.orig = this.queue.slice();
    this._changed();
  }
  clearUpNext() {
    const gone = this.queue.slice(this.idx + 1);
    this.queue = this.queue.slice(0, this.idx + 1);
    if (!this.shuffle) this.orig = this.queue.slice();
    else for (const id of gone) { const i = this.orig.lastIndexOf(id); if (i >= 0) this.orig.splice(i, 1); }
    this._changed();
  }
  _changed() { this.emit('queue'); this.save(); if (this.playing) this._preload(); }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    const cur = this.queue[this.idx];
    if (this.shuffle) this.queue = this.queue.slice(0, this.idx + 1).concat(shuffled(this.queue.slice(this.idx + 1)));
    else { const oi = this.orig.indexOf(cur); if (oi >= 0) { this.queue = this.orig.slice(); this.idx = oi; } }
    this._changed();
  }
  cycleRepeat() { this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat]; this._changed(); }

  /** Scoate din coadă melodiile șterse din bibliotecă. */
  removeIds(set) {
    this._endXf();
    if (this.pre && set.has(this.pre.id)) this._dropPre();
    const cur = this.queue[this.idx];
    const before = this.queue.slice(0, Math.max(0, this.idx)).filter(x => !set.has(x)).length;
    this.orig = this.orig.filter(x => !set.has(x));
    this.queue = this.queue.filter(x => !set.has(x));
    if (set.has(cur)) {
      this.au.pause(); this.au.removeAttribute('src'); this.au.load();
      if (this.url) URL.revokeObjectURL(this.url); this.url = null; this.loadedId = null;
      this.idx = this.queue.length ? Math.min(before, this.queue.length - 1) : -1;
      this.emit('track', this.current); this._state();
    } else this.idx = this.queue.length ? before : -1;
    this.emit('queue'); this.save();
  }

  setSleep(v) {
    clearTimeout(this.sleepTimer);
    if (this.fading) { this.fading = false; this.studio?.fadeLevel(1); }
    this.sleepEOT = v === 'eot';
    this.sleepAt = typeof v === 'number' && v > 0 ? Date.now() + v * 60000 : 0;
    if (this.sleepAt) this.sleepTimer = setTimeout(() => this._tick(), v * 60000 + 100);
    this.emit('sleepset');
  }

  _session() {
    const ms = navigator.mediaSession; if (!ms) return;
    const h = (a, f) => { try { ms.setActionHandler(a, f); } catch {} };
    h('play', () => this.play());
    h('pause', () => this.pause());
    h('stop', () => this.pause());
    h('previoustrack', () => this.prev());
    h('nexttrack', () => this.next());
    h('seekto', d => { if (d.fastSeek && 'fastSeek' in this.au) this.au.fastSeek(d.seekTime); else this.seek(d.seekTime); this._pos(); });
  }
  async _meta(s) {
    if (!navigator.mediaSession || !s) return;
    let art = null;
    try { art = s.artId ? await this.api.artData(s.artId) : null; } catch {}
    if (this.current !== s) return;
    const abs = new URL('icons/icon-512.png', location.href).href;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: s.title, artist: s.artist || '', album: s.album || '',
        artwork: art ? [{ src: art, sizes: '512x512', type: 'image/jpeg' }] : [{ src: abs, sizes: '512x512', type: 'image/png' }],
      });
    } catch (e) { console.warn(e); }
  }
  _pos() {
    const ms = navigator.mediaSession;
    if (!ms || !ms.setPositionState || !this.loadedId || this.isSilent) return;
    const d = this.au.duration;
    if (!isFinite(d) || d <= 0) return;
    try { ms.setPositionState({ duration: d, playbackRate: this.au.playbackRate || 1, position: Math.max(0, Math.min(this.au.currentTime, d)) }); } catch {}
  }

  save() {
    this.lastSave = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify({ q: this.queue, o: this.orig, i: this.idx, sh: this.shuffle, rp: this.repeat, t: this.time || 0 })); } catch {}
  }
  restore() {
    try {
      const st = JSON.parse(localStorage.getItem(KEY) || 'null'); if (!st) return;
      this.shuffle = !!st.sh; this.repeat = ['off', 'all', 'one'].includes(st.rp) ? st.rp : 'off';
      const ok = id => this.api.song(id);
      const cur = st.q?.[st.i];
      this.queue = (st.q || []).filter(ok); this.orig = (st.o || []).filter(ok);
      if (!this.orig.length) this.orig = this.queue.slice();
      this.idx = ok(cur) ? this.queue.indexOf(cur) : (this.queue.length ? 0 : -1);
      this.restoreTime = ok(cur) ? +st.t || 0 : 0;
      this.emit('queue'); this.emit('track', this.current); this.emit('time');
      this._meta(this.current);
    } catch (e) { console.warn(e); }
  }
}
