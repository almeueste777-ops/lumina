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
    this._bind(); this._session();
  }

  on(ev, fn) { (this.ls[ev] ||= []).push(fn); }
  emit(ev, d) { for (const f of this.ls[ev] || []) try { f(d); } catch (e) { console.error(e); } }

  get current() { return this.idx >= 0 ? this.api.song(this.queue[this.idx]) : null; }
  get isSilent() { return this.au.src === SILENT; }
  get playing() { return !!this.loadedId && !this.isSilent && !this.au.paused; }
  get time() { return this.loadedId && !this.isSilent ? this.au.currentTime : this.restoreTime; }
  get duration() { const d = this.au.duration; return this.loadedId && !this.isSilent && isFinite(d) && d > 0 ? d : (this.current?.duration || 0); }

  /** Chemat la primul atingere: pe iPhone elementul audio trebuie pornit o dată dintr-un gest. */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    if (this.au.getAttribute('src')) return;
    const au = this.au; au.src = SILENT;
    au.play().then(() => { if (au.src === SILENT) au.pause(); }).catch(() => {});
  }

  _bind() {
    const au = this.au;
    au.addEventListener('play', () => { if (!this.isSilent) this._state(); });
    au.addEventListener('pause', () => { if (!this.isSilent) { this._state(); this.save(); } });
    au.addEventListener('playing', () => { if (!this.isSilent) { this.errors = 0; this._pos(); } });
    au.addEventListener('ended', () => {
      if (this.isSilent) return;
      this._count(true);
      if (this.sleepEOT) { this.sleepEOT = false; this.emit('sleep'); this.emit('sleepset'); return; }
      this.next(true);
    });
    au.addEventListener('timeupdate', () => { if (!this.isSilent && this.loadedId) { this.emit('time'); this._tick(); } });
    au.addEventListener('loadedmetadata', () => {
      if (this.isSilent) return;
      if (this.pendingTime) { try { au.currentTime = this.pendingTime; } catch {} this.pendingTime = 0; }
      const s = this.current;
      if (s && isFinite(au.duration) && au.duration > 0 && Math.abs((s.duration || 0) - au.duration) > 1.5) { s.duration = au.duration; this.api.saveSong(s); this.emit('duration', s); }
      this._pos(); this.emit('time');
    });
    au.addEventListener('seeked', () => this._pos());
    au.addEventListener('error', () => {
      if (this.isSilent || !this.loadedId) return;
      this.errors++;
      this.emit('error', this.current);
      if (this.errors < 3 && this.queue.length > 1) setTimeout(() => this.next(false, true), 500);
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.save(); });
    window.addEventListener('pagehide', () => this.save());
  }

  _state() {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = this.au.paused ? 'paused' : 'playing';
    this._pos(); this.emit('state');
  }

  _tick() {
    const now = Date.now();
    if (this.sleepAt && now >= this.sleepAt) { this.sleepAt = 0; this.au.pause(); this.emit('sleep'); this.emit('sleepset'); }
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
    this.idx = i; this.counted = false; this.restoreTime = 0;
    this.emit('track', s); this.emit('queue');
    this._meta(s);
    let blob = null;
    try { blob = await this.api.file(id); } catch (e) { console.error(e); }
    if (tok !== this.token) return;
    if (!blob) { this.emit('error', s); return; }
    const old = this.url;
    this.url = URL.createObjectURL(blob); this.loadedId = id;
    this.pendingTime = at;
    this.au.src = this.url;
    if (old) URL.revokeObjectURL(old);
    if (autoplay) {
      try { await this.au.play(); }
      catch (e) { if (e.name === 'NotAllowedError') this.emit('blocked'); else if (e.name !== 'AbortError') console.warn(e); }
    } else this._state();
    this.save();
  }

  toggle() {
    if (this.idx < 0) return;
    if (!this.loadedId || this.isSilent || this.loadedId !== this.queue[this.idx]) return this.load(this.idx, true, this.restoreTime);
    if (this.au.paused) return this.au.play().catch(e => { if (e.name === 'NotAllowedError') this.emit('blocked'); });
    this.au.pause();
  }
  play() { if (!this.playing) return this.toggle(); }
  pause() { if (this.playing) this.au.pause(); }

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
    const cur = this.queue[this.idx], oi = this.orig.indexOf(cur);
    this.orig.splice(oi + 1, 0, ...ids);
    this.emit('queue'); this.save();
  }
  addToQueue(ids) {
    if (!this.queue.length) return this.playList(ids, 0, { shuffle: false });
    this.queue.push(...ids); this.orig.push(...ids);
    this.emit('queue'); this.save();
  }
  removeAt(qi) {
    if (qi === this.idx || qi < 0 || qi >= this.queue.length) return;
    const [id] = this.queue.splice(qi, 1);
    if (qi < this.idx) this.idx--;
    const oi = this.orig.lastIndexOf(id); if (oi >= 0) this.orig.splice(oi, 1);
    this.emit('queue'); this.save();
  }
  move(from, to) {
    if (from === to || from < 0 || to < 0 || from >= this.queue.length || to >= this.queue.length) return;
    const cur = this.queue[this.idx];
    const [id] = this.queue.splice(from, 1); this.queue.splice(to, 0, id);
    if (from === this.idx) this.idx = to;
    else { if (from < this.idx && to >= this.idx) this.idx--; else if (from > this.idx && to <= this.idx) this.idx++; }
    if (this.queue[this.idx] !== cur) this.idx = this.queue.indexOf(cur);
    this.emit('queue'); this.save();
  }
  clearUpNext() { this.queue = this.queue.slice(0, this.idx + 1); this.emit('queue'); this.save(); }

  toggleShuffle() {
    this.shuffle = !this.shuffle;
    const cur = this.queue[this.idx];
    if (this.shuffle) this.queue = this.queue.slice(0, this.idx + 1).concat(shuffled(this.queue.slice(this.idx + 1)));
    else { const oi = this.orig.indexOf(cur); if (oi >= 0) { this.queue = this.orig.slice(); this.idx = oi; } }
    this.emit('queue'); this.save();
  }
  cycleRepeat() { this.repeat = { off: 'all', all: 'one', one: 'off' }[this.repeat]; this.emit('queue'); this.save(); }

  /** Scoate din coadă melodiile șterse din bibliotecă. */
  removeIds(set) {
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
