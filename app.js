// Lumina — player de muzică PWA cu aspect de aplicație nativă.
import * as db from './db.js';
import { readTags, mimeFor, AUDIO_EXT } from './tags.js';
import { Player } from './player.js';
import { I } from './icons.js';
import { Studio } from './studio.js';
import { Analyzer } from './analysis.js';
import { initPanel } from './panel.js';

export const VERSION = '2.0.0';

/* ================= Unelte mărunte ================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const coll = new Intl.Collator('ro', { sensitivity: 'base', numeric: true });
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const fmt = sec => {
  if (!isFinite(sec) || sec < 0) sec = 0;
  sec = Math.floor(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};
const fmtLong = sec => { const m = Math.round(sec / 60); if (m < 60) return `${m} min`; const h = Math.floor(m / 60); return `${h} h ${m % 60} min`; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : (n % 100 >= 20 || n % 100 === 0) && n !== 0 ? 'de ' + many : many}`;
const bytes = n => n > 1e9 ? (n / 1e9).toFixed(2).replace('.', ',') + ' GB' : (n / 1e6).toFixed(n > 1e8 ? 0 : 1).replace('.', ',') + ' MB';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };
const wait = ms => new Promise(r => setTimeout(r, ms));
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const volumeWorks = (() => { try { const a = new Audio(); a.volume = 0.5; return a.volume === 0.5 && !isIOS; } catch { return false; } })();

/* ================= Biblioteca ================= */
const UNKNOWN = 'Artist necunoscut';
const lib = { songs: new Map(), playlists: new Map(), albums: [], artists: [], albumByKey: new Map(), artistByKey: new Map() };
const artistOf = s => s.artist || UNKNOWN;
const albumArtistOf = s => s.albumArtist || s.artist || UNKNOWN;
const albumKeyOf = s => (!s.album ? null : s.albumArtist ? norm(s.albumArtist) + '|' + norm(s.album) : s.year ? '*|' + norm(s.album) + '|' + s.year : norm(artistOf(s)) + '|' + norm(s.album));
const VARIOUS = 'Artiști diverși';
const artistKeyOf = s => norm(albumArtistOf(s));

function derive() {
  const am = new Map(), rm = new Map();
  for (const s of lib.songs.values()) {
    const k = albumKeyOf(s);
    if (k) {
      let a = am.get(k);
      if (!a) am.set(k, a = { key: k, title: s.album, artist: albumArtistOf(s), artistKey: artistKeyOf(s), artists: new Set(), songs: [], artId: null, year: 0, genre: '', added: 0 });
      a.artists.add(artistKeyOf(s));
      a.songs.push(s);
      if (!a.artId && s.artId) a.artId = s.artId;
      if (s.year && !a.year) a.year = s.year;
      if (s.genre && !a.genre) a.genre = s.genre;
      a.added = Math.max(a.added, s.added || 0);
    }
    const rk = artistKeyOf(s);
    let r = rm.get(rk);
    if (!r) rm.set(rk, r = { key: rk, name: albumArtistOf(s), songs: [], albums: new Set(), artId: null });
    r.songs.push(s); if (k) r.albums.add(k); if (!r.artId && s.artId) r.artId = s.artId;
  }
  const byTrack = (x, y) => (x.disc || 1) - (y.disc || 1) || (x.track || 999) - (y.track || 999) || coll.compare(x.title, y.title);
  for (const a of am.values()) { a.songs.sort(byTrack); if (a.artists.size > 1) { a.artist = VARIOUS; a.artistKey = null; } }
  for (const r of rm.values()) r.songs.sort((x, y) => coll.compare(x.title, y.title));
  lib.albums = [...am.values()].sort((a, b) => coll.compare(a.title, b.title));
  lib.artists = [...rm.values()].sort((a, b) => coll.compare(a.name, b.name));
  lib.albumByKey = am; lib.artistByKey = rm;
}

const settings = Object.assign({ sort: 'title', albumSort: 'title', hintClosed: false }, JSON.parse(localStorage.getItem('lumina.settings') || '{}'));
const saveSettings = () => localStorage.setItem('lumina.settings', JSON.stringify(settings));

function sortedSongs(mode = settings.sort) {
  const a = [...lib.songs.values()];
  if (mode === 'artist') a.sort((x, y) => coll.compare(artistOf(x), artistOf(y)) || coll.compare(x.album || '', y.album || '') || (x.track || 0) - (y.track || 0));
  else if (mode === 'added') a.sort((x, y) => (y.added || 0) - (x.added || 0));
  else if (mode === 'plays') a.sort((x, y) => (y.plays || 0) - (x.plays || 0) || coll.compare(x.title, y.title));
  else a.sort((x, y) => coll.compare(x.title, y.title));
  return a;
}

/* ================= Coperte ================= */
const artUrls = new Map();
function artUrl(artId) {
  if (!artId) return Promise.resolve(null);
  if (!artUrls.has(artId)) artUrls.set(artId, db.get('art', artId).then(b => (b ? URL.createObjectURL(b) : null)).catch(() => null));
  return artUrls.get(artId);
}
const artDataCache = new Map();
function artData(artId) {
  if (!artDataCache.has(artId)) {
    artDataCache.set(artId, db.get('art', artId).then(b => b && new Promise(res => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => res(null); fr.readAsDataURL(b); })));
    if (artDataCache.size > 6) artDataCache.delete(artDataCache.keys().next().value);
  }
  return artDataCache.get(artId);
}
const io = new IntersectionObserver(es => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    const img = e.target; io.unobserve(img);
    artUrl(img.dataset.art).then(u => { if (!u) return; img.onload = () => img.classList.add('ok'); img.src = u; if (img.complete) img.classList.add('ok'); });
  }
}, { rootMargin: '500px 200px' });
const hydrate = root => $$('img[data-art]:not([src])', root).forEach(i => io.observe(i));

function artHTML(artId, cls = '', seed = '', eq = false) {
  return `<div class="art ${cls}" style="--h:${hue(seed)}">${I.note}${artId ? `<img data-art="${esc(artId)}" alt="" decoding="async">` : ''}${eq ? '<div class="eq"><i></i><i></i><i></i><i></i></div>' : ''}</div>`;
}
function mosaicHTML(ids, cls = '', seed = '') {
  const arts = [...new Set(ids.map(id => lib.songs.get(id)?.artId).filter(Boolean))].slice(0, 4);
  if (arts.length < 4) return artHTML(arts[0], cls, seed);
  return `<div class="mosaic ${cls}">${arts.map(a => artHTML(a, '', seed)).join('')}</div>`;
}

/** Copertă → JPEG 600 px + culoarea dominantă pentru fundalul ecranului de redare. */
async function processArt(pic) {
  const blob = new Blob([pic.data], { type: pic.mime });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image(); img.decoding = 'async'; img.src = url;
    await img.decode();
    const S = 600, c = document.createElement('canvas');
    const sw = img.naturalWidth, sh = img.naturalHeight, m = Math.min(sw, sh);
    c.width = c.height = Math.min(S, m);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, (sw - m) / 2, (sh - m) / 2, m, m, 0, 0, c.width, c.height);
    const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
    const t = document.createElement('canvas'); t.width = t.height = 20;
    const tg = t.getContext('2d', { willReadFrequently: true }); tg.drawImage(c, 0, 0, 20, 20);
    const px = tg.getImageData(0, 0, 20, 20).data;
    let r = 0, gg = 0, b = 0, w = 0;
    for (let i = 0; i < px.length; i += 4) {
      const R = px[i], G = px[i + 1], B = px[i + 2];
      const mx = Math.max(R, G, B), mn = Math.min(R, G, B), sat = mx ? (mx - mn) / mx : 0, lum = (mx + mn) / 510;
      const wt = 0.15 + sat * sat * 3 * (1 - Math.abs(lum - 0.5));
      r += R * wt; gg += G * wt; b += B * wt; w += wt;
    }
    r /= w; gg /= w; b /= w;
    const k = 0.62; // mai închis, ca textul alb să se citească
    const color = '#' + [r, gg, b].map(v => Math.round(Math.min(255, v * k)).toString(16).padStart(2, '0')).join('');
    return { blob: out || blob, color };
  } catch (e) {
    console.warn('copertă', e);
    return null;
  } finally { URL.revokeObjectURL(url); }
}

/* ================= Player ================= */
const au = $('#au');
const player = new Player(au, {
  song: id => lib.songs.get(id),
  file: id => db.get('files', id),
  artData,
  saveSong: s => saveSong(s),
});
// Deblocarea sunetului pe iPhone: DOAR din atingerile care pornesc muzica (altfel ar opri muzica din alte aplicații).
const unlock = () => player.unlock();
// scrie doar melodiile care mai sunt în bibliotecă: o analiză sau o căutare de versuri terminată după ștergere
// nu are voie să readucă melodia (ar apărea una fără fișier)
const saveSong = s => (lib.songs.get(s.id) === s ? db.put('songs', s).catch(e => console.warn(e)) : Promise.resolve());
// Studio: egalizator și efecte (Web Audio), cu trecere singură pe sunetul simplu când iOS nu le lasă
const studio = new Studio(player, { isIOS, volumeWorks });
let panel = null;
const analyzer = new Analyzer({
  song: id => lib.songs.get(id), file: id => db.get('files', id), save: saveSong,
  done: s => {
    studio._normAll(); panel?.analyzed(s);
    const nx = lib.songs.get(player.queue[player.idx + 1]);
    if (nx) analyzer.want(nx); // pregătește și următoarea (pentru volum egal și undă)
  },
});

/* ================= Toast ================= */
let toastT = 0;
function toast(html, ms = 2600, icon = I.check) {
  const t = $('#toast');
  t.innerHTML = (icon || '') + `<span>${html}</span>`;
  t.classList.add('on'); clearTimeout(toastT);
  if (ms) toastT = setTimeout(() => t.classList.remove('on'), ms);
  return t;
}
const toastOff = () => { clearTimeout(toastT); $('#toast').classList.remove('on'); };

/* ================= Foi de acțiuni și dialoguri ================= */
const overlay = $('#overlay');
let overlayClose = null;
function openOverlay(html, onClose) {
  overlay.innerHTML = html;
  overlayClose = onClose;
  overlay.getBoundingClientRect();
  overlay.classList.add('on');
}
function closeOverlay(val) {
  if (!overlay.classList.contains('on')) return;
  overlay.classList.remove('on');
  const f = overlayClose; overlayClose = null;
  setTimeout(() => { if (!overlay.classList.contains('on')) overlay.innerHTML = ''; }, 450);
  f && f(val);
}
overlay.addEventListener('click', e => { if (e.target === overlay) closeOverlay(null); });

/** items: [{label, icon, fn, danger, checked}] — returnează după închidere */
function sheet({ title, sub, artId, seed, msg, items }) {
  const head = title ? `<div class="sheet-head">${artId !== undefined ? artHTML(artId, '', seed) : ''}<div><div class="t">${esc(title)}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div></div>` : '';
  const its = items.filter(Boolean).map((it, i) => `<button class="sheet-item ${it.danger ? 'danger' : ''} ${it.checked ? 'checked' : ''}" data-i="${i}"><span>${esc(it.label)}</span>${it.checked ? I.check : it.icon || ''}</button>`).join('');
  return new Promise(res => {
    const list = items.filter(Boolean);
    openOverlay(`<div class="sheet"><div class="sheet-card">${head}${msg ? `<div class="sheet-msg">${esc(msg)}</div>` : ''}<div class="sheet-items">${its}</div></div><button class="sheet-cancel">Anulează</button></div>`, v => res(v));
    hydrate(overlay);
    const sh = $('.sheet', overlay);
    $$('.sheet-item', sh).forEach(b => b.onclick = () => { const it = list[+b.dataset.i]; if (it.unlock) unlock(); closeOverlay(it); setTimeout(() => it.fn && it.fn(), 60); });
    $('.sheet-cancel', sh).onclick = () => closeOverlay(null);
    dragToClose(sh, () => closeOverlay(null));
  });
}
function dragToClose(el, close) {
  let y0 = null, dy = 0;
  el.addEventListener('touchstart', e => { const sc = $('.sheet-items', el); if (sc && sc.scrollTop > 0 && sc.contains(e.target)) return; y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
  el.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 4) { el.classList.add('drag'); el.style.transform = `translateY(${dy}px)`; } }, { passive: true });
  el.addEventListener('touchend', () => { if (y0 == null) return; y0 = null; el.classList.remove('drag'); el.style.transform = ''; if (dy > 90) close(); });
}
function dialog({ title, msg, input, placeholder, value = '', ok = 'OK', cancel = 'Anulează', danger }) {
  return new Promise(res => {
    openOverlay(`<div class="dialog"><h3>${esc(title)}</h3>${msg ? `<p>${esc(msg)}</p>` : ''}${input ? `<input type="text" placeholder="${esc(placeholder || '')}" value="${esc(value)}" enterkeyhint="done" autocapitalize="sentences">` : ''}<div class="btns"><button class="c">${esc(cancel)}</button><button class="o ${danger ? 'danger' : ''}">${esc(ok)}</button></div></div>`, v => res(v));
    const inp = $('input', overlay);
    const okf = () => closeOverlay(input ? inp.value.trim() : true);
    $('.c', overlay).onclick = () => closeOverlay(null);
    $('.o', overlay).onclick = okf;
    if (inp) { inp.onkeydown = e => { if (e.key === 'Enter') okf(); }; setTimeout(() => { inp.focus(); inp.select(); }, 60); }
  });
}

/* ================= Ecrane (stive pe taburi) ================= */
class View {
  constructor(def) {
    Object.assign(this, def);
    this.el = document.createElement('div');
    this.el.className = 'view' + (def.cls ? ' ' + def.cls : '');
    this.el.__view = this;
    this.el.innerHTML = `<header class="navbar"><div class="nav-left"></div><div class="nav-title"></div><div class="nav-right"></div></header><div class="scroller"><div class="content"></div></div>`;
    this.scroller = $('.scroller', this.el);
    this.content = $('.content', this.el);
    const th = def.titleAt ?? 44;
    this.scroller.addEventListener('scroll', () => this.el.classList.toggle('scrolled', this.scroller.scrollTop > th), { passive: true });
  }
  get titleText() { return typeof this.title === 'function' ? this.title() : this.title; }
  render() {
    const title = this.titleText;
    $('.nav-title', this.el).textContent = title;
    $('.nav-left', this.el).innerHTML = this.backLabel != null ? `<button class="back" data-act="back">${I.back}<span>${esc(this.backLabel)}</span></button>` : '';
    const acts = (typeof this.actions === 'function' ? this.actions() : this.actions) || [];
    $('.nav-right', this.el).innerHTML = acts.map(a => `<button class="nav-btn" data-act="${a.act}" aria-label="${esc(a.label || '')}">${I[a.icon]}</button>`).join('');
    this.content.innerHTML = (this.large !== false ? `<h1 class="large-title">${esc(title)}</h1>` : '') + this.body(this);
    hydrate(this.content); markPlaying(this.content);
    this.after && this.after(this);
  }
  refresh() { (this.update || this.render).call(this); }
}

const TABS = [
  { id: 'songs', label: 'Melodii', icon: 'note', root: () => songsView() },
  { id: 'albums', label: 'Albume', icon: 'album', root: () => albumsView() },
  { id: 'artists', label: 'Artiști', icon: 'person', root: () => artistsView() },
  { id: 'playlists', label: 'Playlisturi', icon: 'playlist', root: () => playlistsView() },
  { id: 'search', label: 'Caută', icon: 'search', root: () => searchView() },
];
const stacks = {}, panes = {};
let curTab = localStorage.getItem('lumina.tab') || 'songs';
if (!TABS.find(t => t.id === curTab)) curTab = 'songs';

function initTabs() {
  const stage = $('#stage');
  $('#tabs').innerHTML = TABS.map(t => `<button data-tab="${t.id}" aria-label="${t.label}">${I[t.icon]}<span>${t.label}</span></button>`).join('');
  for (const t of TABS) {
    const p = document.createElement('section'); p.className = 'tabpane'; p.dataset.tab = t.id;
    stage.append(p); panes[t.id] = p; stacks[t.id] = [];
    const v = new View(t.root()); stacks[t.id].push(v); v.render(); p.append(v.el);
    edgeSwipe(p, t.id);
  }
  $('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) selectTab(b.dataset.tab); });
  selectTab(curTab, true);
}
function selectTab(id, first) {
  if (id === curTab && !first) {
    const st = stacks[id];
    if (st.length > 1) popTo(id, 1);
    else { st[0].scroller.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); if (id === 'search') $('input', st[0].el)?.focus(); }
    return;
  }
  curTab = id; localStorage.setItem('lumina.tab', id);
  for (const t of TABS) panes[t.id].classList.toggle('on', t.id === id);
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === id));
}
const topView = (tab = curTab) => stacks[tab].at(-1);

function push(def) {
  const st = stacks[curTab], pane = panes[curTab];
  const prev = st.at(-1);
  const v = new View(def);
  v.backLabel = prev.titleText;
  st.push(v); v.render();
  v.el.classList.add('right'); pane.append(v.el);
  v.el.getBoundingClientRect();
  requestAnimationFrame(() => { v.el.classList.remove('right'); prev.el.classList.add('left'); });
  setTimeout(() => { if (st.includes(prev) && st.at(-1) !== prev) prev.el.classList.add('hidden-under'); }, 520);
  return v;
}
function pop(tab = curTab) {
  const st = stacks[tab];
  if (st.length < 2) return;
  const v = st.pop(), prev = st.at(-1);
  prev.el.classList.remove('hidden-under');
  prev.el.getBoundingClientRect();
  prev.el.classList.remove('left'); v.el.classList.add('right');
  setTimeout(() => v.el.remove(), 520);
  prev.refresh();
}
function popTo(tab, n) {
  const st = stacks[tab];
  while (st.length > n + 1) { const v = st.splice(st.length - 2, 1)[0]; v.el.remove(); }
  pop(tab);
}
/** Glisare de la marginea stângă = înapoi, ca în iOS. */
function edgeSwipe(pane, tab) {
  let sx = 0, sy = 0, active = false, decided = false, top, prev, w = 0, lastX = 0, lastT = 0, vx = 0;
  pane.addEventListener('touchstart', e => {
    const st = stacks[tab]; const t = e.touches[0];
    if (st.length < 2 || t.clientX > 28 || e.touches.length > 1) return;
    sx = t.clientX; sy = t.clientY; active = true; decided = false; top = st.at(-1); prev = st.at(-2); w = pane.clientWidth; lastX = sx; lastT = e.timeStamp; vx = 0;
  }, { passive: true });
  pane.addEventListener('touchmove', e => {
    if (!active) return;
    const t = e.touches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (!decided) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dy) > Math.abs(dx)) { active = false; return; }
      decided = true; top.el.classList.add('drag'); prev.el.classList.add('drag'); prev.el.classList.remove('hidden-under');
    }
    if (e.cancelable) e.preventDefault();
    const x = Math.max(0, dx);
    top.el.style.transform = `translateX(${x}px)`;
    prev.el.style.transform = `translateX(${-28 + (x / w) * 28}%)`;
    prev.el.style.setProperty('--dim', 1 - x / w);
    vx = (t.clientX - lastX) / Math.max(1, e.timeStamp - lastT); lastX = t.clientX; lastT = e.timeStamp;
  }, { passive: false });
  const end = () => {
    if (!active) return; active = false;
    if (!decided) return;
    const x = lastX - sx;
    top.el.classList.remove('drag'); prev.el.classList.remove('drag');
    top.el.style.transform = ''; prev.el.style.transform = '';
    if (x > w * 0.35 || vx > 0.5) pop(tab);
    else setTimeout(() => { if (stacks[tab].at(-1) !== prev && stacks[tab].includes(prev)) prev.el.classList.add('hidden-under'); }, 500);
  };
  pane.addEventListener('touchend', end); pane.addEventListener('touchcancel', end);
}

function refreshAll() {
  derive();
  for (const t of TABS) for (const v of stacks[t.id]) v.refresh();
  updatePlayerUI();
}

/* ================= Rânduri și carduri ================= */
function songRow(s, i, opts = {}) {
  const sub = opts.sub ?? [artistOf(s), s.album].filter(Boolean).join(' · ');
  const lead = opts.num ? `<span class="num">${s.track || ''}</span>` : artHTML(s.artId, 'sm', s.album || s.title, true);
  return `<div class="row song ${opts.num ? 'track' : ''}" data-act="play" data-i="${i}" data-id="${s.id}">${lead}<div class="row-main"><div class="t">${esc(s.title)}</div>${opts.num && !opts.showArtist ? '' : `<div class="s">${esc(sub)}</div>`}</div>${opts.dur ? `<span class="dur">${fmt(s.duration)}</span>` : ''}<button class="row-more" data-act="more" data-id="${s.id}" aria-label="Opțiuni">${I.more}</button></div>`;
}
function albumCard(a) {
  return `<div class="card" data-act="album" data-key="${esc(a.key)}">${artHTML(a.artId, '', a.title)}<div class="t">${esc(a.title)}</div><div class="s">${esc(a.artist)}</div></div>`;
}
function pairButtons() {
  return `<div class="pair"><button class="pill" data-act="play-all">${I.play}Redă</button><button class="pill" data-act="shuffle-all">${I.shuffle}Amestecă</button></div>`;
}
function markPlaying(root = document) {
  const id = player.current?.id;
  $$('.row.song.playing', root).forEach(r => r.classList.remove('playing'));
  if (id) $$(`.row.song[data-id="${id}"]`, root).forEach(r => r.classList.add('playing'));
}

function emptyLibrary() {
  return `<div class="empty"><div class="glow">${I.sparkle}</div><h2>Bun venit în Lumina</h2>
  <p>Adaugă melodiile tale (MP3, M4A, FLAC, WAV). Rămân în aplicație și merg și fără internet, chiar cu ecranul blocat.</p>
  <button class="cta" data-act="import">${I.plus}Adaugă muzică</button>
  ${!isIOS ? `<button class="cta ghost" data-act="import-dir">${I.folder}Adaugă un dosar întreg</button>` : ''}
  </div>${helpHint()}`;
}
function helpHint() {
  return isIOS
    ? `<div class="hint"><span class="hi">${I.folder}</span><div><b>Cum ajung melodiile pe iPhone?</b><br>Pune fișierele în aplicația <b>Fișiere</b> (din iCloud Drive, din e-mail sau descărcate). Apoi aici apasă <b>Adaugă muzică</b> → <b>Răsfoiește</b> și alege-le — poți selecta mai multe deodată. Melodiile din Apple Music nu pot fi folosite: sunt protejate.</div></div>`
    : `<div class="hint"><span class="hi">${I.folder}</span><div><b>Sfat:</b> poți trage fișierele sau dosarele cu mausul direct peste fereastră.</div></div>`;
}
function installHint() {
  if (standalone || settings.hintClosed || !isIOS) return '';
  return `<div class="hint"><span class="hi">${I.share}</span><div><b>Pune Lumina pe ecranul principal</b><br>Apasă butonul <b>Partajează</b> din Safari (pătratul cu săgeata în sus), apoi <b>Adaugă pe ecranul principal</b>. Așa se deschide ca o aplicație adevărată și cântă și cu ecranul blocat.</div><button class="x" data-act="close-hint" aria-label="Închide">${I.close}</button></div>`;
}

/* ---------- Melodii ---------- */
const SORTS = { title: 'Titlu', artist: 'Artist', added: 'Adăugate recent', plays: 'Cele mai ascultate' };
function songsView() {
  return {
    title: 'Melodii', id: 'songs',
    actions: () => lib.songs.size ? [{ icon: 'sort', act: 'sort', label: 'Sortează' }, { icon: 'plus', act: 'import', label: 'Adaugă muzică' }, { icon: 'settings', act: 'settings', label: 'Setări' }] : [{ icon: 'settings', act: 'settings', label: 'Setări' }],
    body(v) {
      const list = sortedSongs();
      v.list = list.map(s => s.id);
      if (!list.length) return installHint() + emptyLibrary();
      const total = list.reduce((a, s) => a + (s.duration || 0), 0);
      return installHint() + pairButtons() + `<div class="list">${list.map((s, i) => songRow(s, i)).join('')}</div><div class="foot">${plural(list.length, 'melodie', 'melodii')} · ${fmtLong(total)} · sortate după ${SORTS[settings.sort].toLowerCase()}</div>`;
    },
  };
}
/* ---------- Albume ---------- */
function albumsView() {
  return {
    title: 'Albume', id: 'albums',
    actions: () => lib.albums.length ? [{ icon: 'sort', act: 'album-sort', label: 'Sortează' }] : [],
    body() {
      if (!lib.albums.length) return `<div class="empty"><div class="glow">${I.album}</div><h2>Niciun album încă</h2><p>Albumele apar singure, din etichetele melodiilor adăugate.</p><button class="cta" data-act="import">${I.plus}Adaugă muzică</button></div>`;
      const a = lib.albums.slice();
      if (settings.albumSort === 'artist') a.sort((x, y) => coll.compare(x.artist, y.artist) || coll.compare(x.title, y.title));
      else if (settings.albumSort === 'added') a.sort((x, y) => y.added - x.added);
      else if (settings.albumSort === 'year') a.sort((x, y) => (y.year || 0) - (x.year || 0));
      return `<div class="grid">${a.map(albumCard).join('')}</div><div class="foot">${plural(a.length, 'album', 'albume')}</div>`;
    },
  };
}
function albumView(key) {
  return {
    title: () => lib.albumByKey.get(key)?.title || 'Album', large: false, titleAt: 300,
    actions: [{ icon: 'more', act: 'album-more', label: 'Opțiuni' }],
    key,
    body(v) {
      const a = lib.albumByKey.get(key);
      if (!a) { v.list = []; return `<div class="empty"><h2>Albumul nu mai există</h2></div>`; }
      v.list = a.songs.map(s => s.id);
      const total = a.songs.reduce((x, s) => x + (s.duration || 0), 0);
      const multiDisc = new Set(a.songs.map(s => s.disc || 1)).size > 1;
      const variousArtists = new Set(a.songs.map(s => artistOf(s))).size > 1;
      let rows = '', disc = null;
      a.songs.forEach((s, i) => {
        if (multiDisc && (s.disc || 1) !== disc) { disc = s.disc || 1; rows += `</div><div class="section-title" style="font-size:17px">Discul ${disc || 1}</div><div class="list">`; }
        rows += songRow(s, i, { num: true, dur: true, showArtist: variousArtists, sub: artistOf(s) });
      });
      return `<div class="hero">${artHTML(a.artId, '', a.title)}<h2>${esc(a.title)}</h2><div class="by" ${a.artistKey ? `data-act="artist" data-key="${esc(a.artistKey)}"` : 'style="color:var(--text2);cursor:default"'}>${esc(a.artist)}</div><div class="meta">${[a.genre, a.year].filter(Boolean).map(esc).join(' · ')}</div></div>${pairButtons()}<div class="list">${rows}</div><div class="foot">${plural(a.songs.length, 'melodie', 'melodii')}, ${fmtLong(total)}</div>`;
    },
  };
}
/* ---------- Artiști ---------- */
function artistsView() {
  return {
    title: 'Artiști', id: 'artists',
    body() {
      if (!lib.artists.length) return `<div class="empty"><div class="glow">${I.person}</div><h2>Niciun artist încă</h2><p>Artiștii apar singuri, din etichetele melodiilor.</p></div>`;
      return `<div class="list">${lib.artists.map(r => `<div class="row artist nav" data-act="artist" data-key="${esc(r.key)}">${artHTML(r.artId, 'round', r.name)}<div class="row-main"><div><div class="t">${esc(r.name)}</div><div class="s">${r.albums.size ? plural(r.albums.size, 'album', 'albume') + ' · ' : ''}${plural(r.songs.length, 'melodie', 'melodii')}</div></div><span class="chev">${I.chevR}</span></div></div>`).join('')}</div>`;
    },
  };
}
function artistView(key) {
  return {
    title: () => lib.artistByKey.get(key)?.name || 'Artist', key,
    body(v) {
      const r = lib.artistByKey.get(key);
      if (!r) { v.list = []; return `<div class="empty"><h2>Artistul nu mai există</h2></div>`; }
      v.list = r.songs.map(s => s.id);
      const albums = [...r.albums].map(k => lib.albumByKey.get(k)).filter(Boolean).sort((a, b) => (b.year || 0) - (a.year || 0) || coll.compare(a.title, b.title));
      return `${pairButtons()}${albums.length ? `<div class="section-title">Albume</div><div class="hscroll">${albums.map(albumCard).join('')}</div>` : ''}<div class="section-title">Melodii</div><div class="list">${r.songs.map((s, i) => songRow(s, i, { sub: s.album || artistOf(s) })).join('')}</div>`;
    },
  };
}
/* ---------- Playlisturi ---------- */
const SMART = {
  fav: { name: 'Favorite', icon: 'heartFill', grad: 'linear-gradient(140deg,#ff6b81,#d6304f)', ids: () => sortedSongs('title').filter(s => s.fav).map(s => s.id) },
  recent: { name: 'Adăugate recent', icon: 'sparkle', grad: 'linear-gradient(140deg,#ffc35c,#ff7a3d)', ids: () => sortedSongs('added').slice(0, 100).map(s => s.id) },
  top: { name: 'Cele mai ascultate', icon: 'star', grad: 'linear-gradient(140deg,#8a7dff,#5b45e0)', ids: () => sortedSongs('plays').filter(s => s.plays).slice(0, 50).map(s => s.id) },
  last: { name: 'Ascultate recent', icon: 'clock', grad: 'linear-gradient(140deg,#4fd1c5,#2b8fd6)', ids: () => [...lib.songs.values()].filter(s => s.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 50).map(s => s.id) },
};
const userPlaylists = () => [...lib.playlists.values()].sort((a, b) => coll.compare(a.name, b.name));
function playlistsView() {
  return {
    title: 'Playlisturi', id: 'playlists',
    actions: [{ icon: 'plus', act: 'new-pl', label: 'Playlist nou' }],
    body() {
      const smart = Object.entries(SMART).map(([k, p]) => { const n = p.ids().length; return `<div class="row big icon-row nav" data-act="smart" data-key="${k}"><span class="ic" style="background:${p.grad};width:58px;height:58px">${I[p.icon]}</span><div class="row-main"><div><div class="t">${p.name}</div><div class="s">${plural(n, 'melodie', 'melodii')}</div></div><span class="chev">${I.chevR}</span></div></div>`; }).join('');
      const mine = userPlaylists().map(p => `<div class="row big nav pl" data-act="pl" data-key="${p.id}">${mosaicHTML(p.ids, '', p.name)}<div class="row-main"><div><div class="t">${esc(p.name)}</div><div class="s">${plural(p.ids.length, 'melodie', 'melodii')}</div></div><span class="chev">${I.chevR}</span></div></div>`).join('');
      return `<div class="list"><div class="row big icon-row accent" data-act="new-pl"><span class="ic" style="background:var(--fill);color:var(--accent);width:58px;height:58px">${I.plus}</span><div class="row-main"><div class="t">Playlist nou…</div></div></div>${smart}${mine}</div>`;
    },
  };
}
function playlistView(id, smartKey) {
  const get = () => smartKey ? { name: SMART[smartKey].name, ids: SMART[smartKey].ids(), smart: true } : lib.playlists.get(id);
  return {
    title: () => get()?.name || 'Playlist', large: false, titleAt: 300, plId: id, smartKey,
    actions: smartKey ? [] : [{ icon: 'more', act: 'pl-more', label: 'Opțiuni' }],
    body(v) {
      const p = get();
      if (!p) { v.list = []; return `<div class="empty"><h2>Playlistul nu mai există</h2></div>`; }
      v.list = p.ids.filter(x => lib.songs.has(x));
      const songs = v.list.map(x => lib.songs.get(x));
      const total = songs.reduce((x, s) => x + (s.duration || 0), 0);
      const cover = smartKey ? `<div class="art" style="background:${SMART[smartKey].grad};color:#fff">${I[SMART[smartKey].icon]}</div>` : mosaicHTML(p.ids, '', p.name);
      const emptyMsg = smartKey === 'fav' ? 'Apasă inima ♡ la o melodie ca s-o adaugi aici.' : smartKey ? 'Se completează singur pe măsură ce asculți.' : 'Apasă ••• la orice melodie → „Adaugă la playlist”.';
      return `<div class="hero">${cover}<h2>${esc(p.name)}</h2><div class="meta">${plural(songs.length, 'melodie', 'melodii')}${total ? ' · ' + fmtLong(total) : ''}</div></div>${songs.length ? pairButtons() + `<div class="list">${songs.map((s, i) => songRow(s, i)).join('')}</div>` : `<div class="empty" style="padding-top:10px"><p>${emptyMsg}</p></div>`}`;
    },
  };
}
/* ---------- Căutare ---------- */
function searchView() {
  return {
    title: 'Caută', id: 'search', q: '',
    body(v) {
      return `<div class="searchbox">${I.search}<input type="search" placeholder="Melodii, artiști, albume" value="${esc(v.q)}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><button class="clear" data-act="clear-search" ${v.q ? '' : 'hidden'} aria-label="Șterge">${I.close}</button></div><div class="results"></div>`;
    },
    after(v) {
      const inp = $('input', v.el);
      inp.oninput = () => { v.q = inp.value; $('.clear', v.el).hidden = !v.q; v.update(); };
      inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
      v.scroller.addEventListener('touchstart', () => inp.blur(), { passive: true });
      v.update();
    },
    update() {
      const v = this, res = $('.results', v.el); if (!res) return v.render();
      const q = norm(v.q);
      if (!q) {
        const recent = [...lib.songs.values()].filter(s => s.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 12);
        v.list = recent.map(s => s.id);
        res.innerHTML = recent.length ? `<div class="section-title">Ascultate recent</div><div class="list">${recent.map((s, i) => songRow(s, i)).join('')}</div>` : (lib.songs.size ? `<div class="empty"><p>Scrie un titlu, un artist sau un album.</p></div>` : `<div class="empty"><p>Biblioteca e goală. Adaugă muzică din tabul Melodii.</p></div>`);
      } else {
        const words = q.split(/\s+/);
        const hit = str => { const n = norm(str); return words.every(w => n.includes(w)); };
        const songs = [...lib.songs.values()].filter(s => hit(`${s.title} ${s.artist} ${s.album} ${s.albumArtist || ''}`)).sort((a, b) => (norm(b.title).startsWith(q) - norm(a.title).startsWith(q)) || coll.compare(a.title, b.title)).slice(0, 200);
        const artists = lib.artists.filter(r => hit(r.name)).slice(0, 8);
        const albums = lib.albums.filter(a => hit(`${a.title} ${a.artist}`)).slice(0, 12);
        v.list = songs.map(s => s.id);
        res.innerHTML = (!songs.length && !artists.length && !albums.length) ? `<div class="empty"><h2>Niciun rezultat</h2><p>Nu am găsit nimic pentru „${esc(v.q)}”.</p></div>` :
          (artists.length ? `<div class="section-title">Artiști</div><div class="list">${artists.map(r => `<div class="row artist nav" data-act="artist" data-key="${esc(r.key)}">${artHTML(r.artId, 'round', r.name)}<div class="row-main"><div class="t">${esc(r.name)}</div><span class="chev">${I.chevR}</span></div></div>`).join('')}</div>` : '') +
          (albums.length ? `<div class="section-title">Albume</div><div class="hscroll">${albums.map(albumCard).join('')}</div>` : '') +
          (songs.length ? `<div class="section-title">Melodii</div><div class="list">${songs.map((s, i) => songRow(s, i)).join('')}</div>` : '');
      }
      hydrate(res); markPlaying(res);
    },
  };
}
/* ---------- Setări ---------- */
function settingsView() {
  return {
    title: 'Setări', cls: 'grouped',
    body() {
      const n = lib.songs.size;
      const size = [...lib.songs.values()].reduce((a, s) => a + (s.size || 0), 0);
      return `<div class="group-title">Biblioteca</div><div class="group">
        <div class="cell"><span>Melodii</span><span class="v">${n}</span></div>
        <div class="cell"><span>Albume</span><span class="v">${lib.albums.length}</span></div>
        <div class="cell"><span>Artiști</span><span class="v">${lib.artists.length}</span></div>
        <div class="cell"><span>Mărimea muzicii</span><span class="v">${bytes(size)}</span></div>
        <button class="cell accent" data-act="import">Adaugă muzică…</button>
        ${!isIOS ? '<button class="cell accent" data-act="import-dir">Adaugă un dosar întreg…</button>' : ''}
      </div>
      <div class="group-title">Spațiu pe telefon</div><div class="group">
        <div class="cell"><span>Folosit</span><span class="v" id="st-used">…</span></div>
        <div class="meter"><i id="st-bar" style="width:0"></i></div>
        <div class="cell"><span>Păstrare garantată</span><span class="v" id="st-persist">…</span></div>
      </div>
      <div class="group-title">Studio și versuri</div><div class="group">
        <button class="cell accent" data-act="studio">Deschide Studio: egalizator, efecte, viteză…</button>
        <div class="cell"><span>Caută versurile pe internet</span><button class="switch ${settings.lyrOnline ? 'on' : ''}" data-act="lyr-online" aria-label="Caută versurile pe internet"></button></div>
        <div class="cell"><span>Melodii analizate</span><span class="v">${[...lib.songs.values()].filter(x => x.an).length} din ${n}</span></div>
        <button class="cell accent" data-act="analyze-all">Analizează toată biblioteca</button>
      </div>
      <div class="group-foot">Când deschizi versurile unei melodii care nu le are, Lumina le caută pe lrclib.net (gratuit, fără cont). Se trimit doar titlul, artistul, albumul și durata melodiei. Analiza (tempo, tonalitate, tărie) se face doar pe telefon.</div>
      <div class="group-foot">Muzica stă doar pe acest aparat, în aplicație. Nu se trimite nicăieri. Dacă ștergi aplicația de pe ecranul principal, se șterge și muzica din ea.</div>
      ${helpHint().replace('class="hint"', 'class="hint" style="margin:0 16px 22px"')}
      <div class="group">
        <button class="cell danger" data-act="wipe">Șterge toată muzica</button>
      </div>
      <div class="group-foot" style="text-align:center;margin-top:0">Lumina ${VERSION}${standalone ? '' : ' · deschisă în browser'}</div>`;
    },
    after() { storageInfo(); },
  };
}
async function storageInfo() {
  try {
    const e = await navigator.storage?.estimate?.();
    if (e) { $('#st-used') && ($('#st-used').textContent = `${bytes(e.usage || 0)} din ${bytes(e.quota || 0)}`); $('#st-bar') && ($('#st-bar').style.width = Math.min(100, (100 * (e.usage || 0)) / (e.quota || 1)).toFixed(1) + '%'); }
    let p = await navigator.storage?.persisted?.();
    if (!p && navigator.storage?.persist) p = await navigator.storage.persist();
    $('#st-persist') && ($('#st-persist').textContent = p ? 'Da' : (standalone ? 'Nu încă' : 'Doar ca aplicație'));
  } catch {}
}

/* ================= Acțiuni (clic oriunde) ================= */
let longPressed = false;
document.addEventListener('click', e => {
  if (longPressed) { longPressed = false; e.preventDefault(); e.stopPropagation(); return; }
  const el = e.target.closest('[data-act]');
  if (!el || el.closest('#overlay')) return;
  const view = el.closest('.view')?.__view;
  act(el.dataset.act, el, view, e);
});
function act(a, el, view) {
  const id = el.dataset.id, key = el.dataset.key;
  switch (a) {
    case 'back': pop(); break;
    case 'play': unlock(); player.playList(view.list, +el.dataset.i); break;
    case 'play-all': unlock(); player.playList(view.list, 0, { shuffle: false }); break;
    case 'shuffle-all': unlock(); player.playList(view.list, null, { shuffle: true }); break;
    case 'more': songMenu(id, view); break;
    case 'album': push(albumView(key)); break;
    case 'artist': if (view?.key === key) break; push(artistView(key)); break;
    case 'smart': push(playlistView(null, key)); break;
    case 'pl': push(playlistView(key)); break;
    case 'new-pl': newPlaylist(); break;
    case 'pl-more': playlistMenu(view.plId); break;
    case 'album-more': albumMenu(view.key); break;
    case 'import': $('#picker').click(); break;
    case 'import-dir': $('#picker-dir').click(); break;
    case 'settings': push(settingsView()); break;
    case 'sort': sheet({ title: 'Sortează melodiile', items: Object.entries(SORTS).map(([k, l]) => ({ label: l, checked: settings.sort === k, fn: () => { settings.sort = k; saveSettings(); view.render(); } })) }); break;
    case 'album-sort': sheet({ title: 'Sortează albumele', items: [['title', 'Titlu'], ['artist', 'Artist'], ['year', 'An'], ['added', 'Adăugate recent']].map(([k, l]) => ({ label: l, checked: settings.albumSort === k, fn: () => { settings.albumSort = k; saveSettings(); view.render(); } })) }); break;
    case 'close-hint': settings.hintClosed = true; saveSettings(); el.closest('.hint').remove(); break;
    case 'clear-search': { const inp = $('input', view.el); inp.value = ''; view.q = ''; el.hidden = true; view.update(); inp.focus(); break; }
    case 'wipe': wipeAll(); break;
    case 'studio': panel.openStudio(); break;
    case 'lyr-online': settings.lyrOnline = !settings.lyrOnline; saveSettings(); el.classList.toggle('on', settings.lyrOnline); toast(settings.lyrOnline ? 'Caut singură versurile când le deschizi' : 'Nu mai caut versuri pe internet', 2000, I.globe); break;
    case 'analyze-all': { for (const x of lib.songs.values()) analyzer.want(x); const p = analyzer.pending; toast(p ? `Analizez ${plural(p, 'melodie', 'melodii')} — cât ecranul e deschis` : 'Toate melodiile sunt analizate', 2600, I.wave); break; }
  }
}

/* Apăsare lungă = meniul melodiei / albumului */
(() => {
  let t = 0, sx = 0, sy = 0, target = null;
  const cancel = () => { clearTimeout(t); target?.classList.remove('pressing'); target = null; };
  document.addEventListener('touchstart', e => {
    const el = e.target.closest('.row.song, .card, .row.pl');
    if (!el || e.target.closest('.row-more')) return;
    target = el; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    t = setTimeout(() => {
      if (!target) return;
      longPressed = true; setTimeout(() => (longPressed = false), 700);
      const el2 = target; cancel();
      openContext(el2);
    }, 480);
  }, { passive: true });
  document.addEventListener('touchmove', e => { if (target && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 8) cancel(); }, { passive: true });
  document.addEventListener('touchend', e => { if (longPressed && e.cancelable) e.preventDefault(); cancel(); }, { passive: false });
  document.addEventListener('touchcancel', cancel, { passive: true });
  document.addEventListener('contextmenu', e => {
    const el = e.target.closest('.row.song, .card, .row.pl');
    if (!el) return; e.preventDefault(); openContext(el);
  });
})();
function openContext(el) {
  const view = el.closest('.view')?.__view;
  if (el.matches('.row.song')) songMenu(el.dataset.id, view);
  else if (el.matches('.card')) albumMenu(el.dataset.key);
  else if (el.matches('.row.pl')) playlistMenu(el.dataset.key);
}

/* ================= Meniuri ================= */
function songMenu(id, view, fromNP) {
  const s = lib.songs.get(id); if (!s) return;
  const inPl = view?.plId && lib.playlists.has(view.plId);
  const ak = albumKeyOf(s);
  sheet({
    title: s.title, sub: [artistOf(s), s.album].filter(Boolean).join(' · '), artId: s.artId || null, seed: s.album || s.title,
    items: [
      !fromNP && { label: 'Redă următoarea', icon: I.playNext, fn: () => { player.playNext([id]); toast('Urmează după melodia curentă'); } },
      !fromNP && { label: 'Redă mai târziu', icon: I.playLater, fn: () => { player.addToQueue([id]); toast('Adăugată la sfârșitul cozii'); } },
      { label: 'Adaugă la playlist…', icon: I.addList, fn: () => addToPlaylist([id]) },
      { label: s.fav ? 'Scoate din Favorite' : 'Adaugă la Favorite', icon: s.fav ? I.heartFill : I.heart, fn: () => toggleFav(s) },
      ak && { label: 'Mergi la album', icon: I.album, fn: () => { if (fromNP) closeNP(); goTo(albumView(ak)); } },
      { label: 'Mergi la artist', icon: I.person, fn: () => { if (fromNP) closeNP(); goTo(artistView(artistKeyOf(s))); } },
      { label: 'Detalii și analiză', icon: I.wave, fn: () => panel.songInfo(s) },
      { label: 'Editează informațiile…', icon: I.pencil, fn: () => editSong(s) },
      inPl && { label: 'Scoate din playlist', icon: I.close, fn: () => removeFromPlaylist(view.plId, id) },
      { label: 'Șterge din bibliotecă', icon: I.trash, danger: true, fn: () => deleteSongs([id]) },
    ],
  });
}
function goTo(def) {
  const st = stacks[curTab];
  const top = st.at(-1);
  if (top.key && def.key === top.key) return;
  push(def);
}
function albumMenu(key) {
  const a = lib.albumByKey.get(key); if (!a) return;
  const ids = a.songs.map(s => s.id);
  sheet({
    title: a.title, sub: a.artist, artId: a.artId || null, seed: a.title,
    items: [
      { unlock: true, label: 'Redă', icon: I.play, fn: () => player.playList(ids, 0, { shuffle: false }) },
      { unlock: true, label: 'Amestecă', icon: I.shuffle, fn: () => player.playList(ids, null, { shuffle: true }) },
      { label: 'Redă următorul', icon: I.playNext, fn: () => { player.playNext(ids); toast('Albumul urmează'); } },
      { label: 'Redă mai târziu', icon: I.playLater, fn: () => { player.addToQueue(ids); toast('Album adăugat în coadă'); } },
      { label: 'Adaugă la playlist…', icon: I.addList, fn: () => addToPlaylist(ids) },
      { label: 'Editează albumul…', icon: I.pencil, fn: () => editAlbum(a) },
      { label: 'Șterge albumul', icon: I.trash, danger: true, fn: () => deleteSongs(ids, `Ștergi albumul „${a.title}”?`) },
    ],
  });
}
function playlistMenu(pid) {
  const p = lib.playlists.get(pid); if (!p) return;
  sheet({
    title: p.name, sub: plural(p.ids.length, 'melodie', 'melodii'),
    items: [
      p.ids.length && { unlock: true, label: 'Redă', icon: I.play, fn: () => player.playList(p.ids, 0, { shuffle: false }) },
      p.ids.length && { unlock: true, label: 'Amestecă', icon: I.shuffle, fn: () => player.playList(p.ids, null, { shuffle: true }) },
      p.ids.length && { label: 'Redă mai târziu', icon: I.playLater, fn: () => { player.addToQueue(p.ids); toast('Playlist adăugat în coadă'); } },
      { label: 'Redenumește…', icon: I.pencil, fn: async () => { const n = await dialog({ title: 'Redenumește playlistul', input: true, value: p.name, ok: 'Salvează' }); if (n) { p.name = n; await db.put('playlists', p); refreshAll(); } } },
      { label: 'Șterge playlistul', icon: I.trash, danger: true, fn: async () => { if (await dialog({ title: 'Ștergi playlistul?', msg: `„${p.name}” dispare; melodiile rămân în bibliotecă.`, ok: 'Șterge', danger: true })) { await db.del('playlists', pid); lib.playlists.delete(pid); const st = stacks[curTab]; if (st.at(-1).plId === pid) pop(); refreshAll(); } } },
    ],
  });
}

async function toggleFav(s) {
  s.fav = !s.fav; await db.put('songs', s);
  toast(s.fav ? 'Adăugată la Favorite' : 'Scoasă din Favorite', 1800, s.fav ? I.heartFill : I.heart);
  refreshAll();
}
async function newPlaylist(withIds = []) {
  const name = await dialog({ title: 'Playlist nou', msg: 'Dă-i un nume.', input: true, placeholder: 'ex. Dimineața', ok: 'Creează' });
  if (!name) return null;
  const p = { id: uid(), name, ids: withIds.slice(), created: Date.now() };
  await db.put('playlists', p); lib.playlists.set(p.id, p);
  refreshAll();
  if (withIds.length) toast(`Adăugat în „${esc(name)}”`);
  return p;
}
function addToPlaylist(ids) {
  const pls = userPlaylists();
  sheet({
    title: 'Adaugă la playlist', sub: ids.length > 1 ? plural(ids.length, 'melodie', 'melodii') : lib.songs.get(ids[0])?.title,
    items: [
      { label: 'Playlist nou…', icon: I.plus, fn: () => newPlaylist(ids) },
      ...pls.map(p => ({ label: p.name, icon: I.playlist, fn: async () => { p.ids.push(...ids); await db.put('playlists', p); refreshAll(); toast(`Adăugat în „${esc(p.name)}”`); } })),
    ],
  });
}
async function removeFromPlaylist(pid, id) {
  const p = lib.playlists.get(pid); if (!p) return;
  const real = p.ids.indexOf(id); if (real >= 0) p.ids.splice(real, 1);
  await db.put('playlists', p); refreshAll();
}
async function editSong(s) {
  const title = await dialog({ title: 'Titlul', input: true, value: s.title, ok: 'Mai departe' }); if (title == null) return;
  const artist = await dialog({ title: 'Artistul', input: true, value: s.artist || '', ok: 'Mai departe' }); if (artist == null) return;
  const album = await dialog({ title: 'Albumul', input: true, value: s.album || '', ok: 'Salvează' }); if (album == null) return;
  Object.assign(s, { title: title || s.title, artist, album });
  await db.put('songs', s); refreshAll(); player._meta(player.current); toast('Salvat');
}
async function editAlbum(a) {
  const title = await dialog({ title: 'Numele albumului', input: true, value: a.title, ok: 'Mai departe' }); if (title == null) return;
  const artist = await dialog({ title: 'Artistul albumului', input: true, value: [VARIOUS, UNKNOWN].includes(a.artist) ? '' : a.artist, placeholder: 'ex. ' + VARIOUS, ok: 'Salvează' }); if (artist == null) return;
  for (const s of a.songs) { s.album = title || s.album; s.albumArtist = artist; await db.put('songs', s); }
  const st = stacks[curTab]; if (st.at(-1).key === a.key) pop();
  refreshAll(); toast('Album actualizat');
}

async function deleteSongs(ids, question) {
  const ok = await dialog({ title: question || (ids.length > 1 ? `Ștergi ${ids.length} melodii?` : 'Ștergi melodia?'), msg: 'Fișierul dispare din Lumina (originalul din Fișiere rămâne).', ok: 'Șterge', danger: true });
  if (!ok) return;
  const set = new Set(ids);
  const used = new Set([...lib.songs.values()].filter(s => !set.has(s.id) && s.artId).map(s => s.artId));
  const orphanArt = [...new Set(ids.map(id => lib.songs.get(id)?.artId).filter(a => a && !used.has(a)))];
  await db.deleteSongs(ids, orphanArt);
  for (const id of ids) lib.songs.delete(id);
  for (const a of orphanArt) { artUrls.get(a)?.then(u => u && URL.revokeObjectURL(u)); artUrls.delete(a); }
  for (const p of lib.playlists.values()) { const n = p.ids.length; p.ids = p.ids.filter(x => !set.has(x)); if (p.ids.length !== n) await db.put('playlists', p); }
  player.removeIds(set);
  refreshAll();
  toast(ids.length > 1 ? `Am șters ${ids.length} melodii` : 'Melodie ștearsă', 2000, I.trash);
}
async function wipeAll() {
  if (!lib.songs.size && !lib.playlists.size) return;
  if (!await dialog({ title: 'Ștergi toată muzica?', msg: `Dispar ${plural(lib.songs.size, 'melodie', 'melodii')} și toate playlisturile. Nu se poate anula.`, ok: 'Șterge tot', danger: true })) return;
  player.removeIds(new Set(lib.songs.keys()));
  await db.wipe();
  lib.songs.clear(); lib.playlists.clear();
  for (const p of artUrls.values()) p.then(u => u && URL.revokeObjectURL(u));
  artUrls.clear(); artDataCache.clear(); bgCache.clear();
  refreshAll();
  toast('Biblioteca e goală', 2000, I.trash);
}

/* ================= Import ================= */
let importing = false;
async function importFiles(fileList) {
  const all = [...fileList], isLrc = f => /\.lrc$/i.test(f.name);
  const lrcs = all.filter(isLrc);
  const files = all.filter(f => !isLrc(f) && (AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/')));
  if (!files.length && !lrcs.length) { toast('Nu am găsit fișiere audio', 2600, I.close); return; }
  if (importing) { toast('Aștept să termin importul de acum…', 2000, I.clock); return; }
  importing = true;
  try { if (files.length) await importInner(files); if (lrcs.length) await attachLRC(lrcs); } finally { importing = false; }
}
/** Versuri .lrc: se potrivesc după nume cu melodia („Melodie.mp3” ↔ „Melodie.lrc”). */
async function attachLRC(lrcs) {
  const base = n => norm(String(n || '').replace(/\.[^.]+$/, ''));
  const byName = new Map();
  for (const s of lib.songs.values()) if (s.name) byName.set(base(s.name), s);
  let n = 0;
  for (const f of lrcs) {
    const s = byName.get(base(f.name)); if (!s) continue;
    try { const txt = await f.text(); if (!txt.trim()) continue; s.lyr = { text: txt, src: 'file' }; await saveSong(s); n++; } catch (e) { console.warn(e); }
  }
  if ($('#toast').classList.contains('on')) await wait(1800); // lasă să se citească rezultatul importului
  toast(n ? `Am pus versurile la ${plural(n, 'melodie', 'melodii')}` : `Nu am găsit melodiile pentru ${plural(lrcs.length, 'fișier .lrc', 'fișiere .lrc')}`, 3200, n ? I.check : I.close);
  if (n) panel?.refresh();
}
async function importInner(files) {
  const known = new Set([...lib.songs.values()].map(s => `${s.name}|${s.size}`));
  const knownArt = new Set(await db.allKeys('art'));
  let added = 0, skipped = 0, failed = 0, unplayable = 0;
  const t0 = Date.now();
  const show = i => toast(`Import ${i}/${files.length}<div class="prog"><i style="width:${(100 * i) / files.length}%"></i></div>`, 0, I.sparkle);
  show(0);
  try { await navigator.storage?.persist?.(); } catch {}
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    show(i + 1);
    if (known.has(`${f.name}|${f.size}`)) { skipped++; continue; }
    try {
      const BIG = 80e6; // peste ~80 MB citesc doar începutul pentru etichete, ca telefonul să nu rămână fără memorie
      const buf = await (f.size > BIG ? f.slice(0, 16e6) : f).arrayBuffer();
      const head = new Uint8Array(buf, 0, Math.min(64, buf.byteLength));
      const type = mimeFor(f.name, f.type, head);
      const tags = readTags(buf, f.name);
      const song = {
        id: uid(), title: tags.title, artist: tags.artist || '', album: tags.album || '', albumArtist: tags.albumArtist || '',
        track: tags.track || 0, disc: tags.disc || 0, year: tags.year || 0, genre: tags.genre || '', duration: tags.duration || 0,
        artId: null, color: null, added: t0 + i, size: f.size, type, name: f.name, fav: false, plays: 0, lastPlayed: 0,
        lyrTried: 1,
      };
      if (tags.rg != null) song.rg = tags.rg;
      if (tags.lyrics) song.lyr = { text: tags.lyrics, src: 'tag' };
      let artBlob = null;
      if (tags.pic) {
        const k = song.album ? 'a:' + albumKeyOf(song) : 's:' + song.id;
        const sameAlbum = [...lib.songs.values()].find(s => s.artId === k);
        if (knownArt.has(k) && sameAlbum) { song.artId = k; song.color = sameAlbum.color; }
        else {
          const r = await processArt(tags.pic);
          if (r) { song.artId = k; song.color = r.color; artBlob = r.blob; knownArt.add(k); artUrls.delete(k); artDataCache.delete(k); }
        }
      }
      if (!au.canPlayType(type)) unplayable++;
      await db.addSong(song, f.size > BIG ? f.slice(0, f.size, type) : new Blob([buf], { type }), artBlob);
      lib.songs.set(song.id, song); known.add(`${f.name}|${f.size}`); added++;
      if (added % 25 === 0) refreshAll();
    } catch (e) {
      console.error('import', f.name, e); failed++;
      if (e?.name === 'QuotaExceededError') { toast('Nu mai e spațiu pe telefon pentru alte melodii', 5000, I.close); break; }
    }
  }
  refreshAll();
  const parts = [];
  if (added) parts.push(`Am adăugat ${plural(added, 'melodie', 'melodii')}`);
  if (skipped) parts.push(`${skipped} existau deja`);
  if (failed) parts.push(`${failed} nu s-au putut citi`);
  if (unplayable) parts.push(`${unplayable} poate nu se redau pe acest aparat`);
  toast(parts.join(' · ') || 'Nimic nou', 4200, added ? I.check : I.close);
  if (added && !player.current) player.restore();
}
$('#picker').addEventListener('change', e => { importFiles(e.target.files); e.target.value = ''; });
$('#picker-dir').addEventListener('change', e => { importFiles(e.target.files); e.target.value = ''; });

// trage-și-lasă pe calculator (și dosare întregi)
(() => {
  const drop = $('#drop'); let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; drop.classList.add('on'); });
  window.addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; drop.classList.remove('on'); } });
  window.addEventListener('drop', async e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; drop.classList.remove('on');
    const items = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!items.length) return importFiles(e.dataTransfer.files);
    const out = [];
    const walk = async entry => {
      if (entry.isFile) out.push(await new Promise(r => entry.file(r, () => r(null))));
      else if (entry.isDirectory) {
        const rd = entry.createReader();
        for (;;) { const batch = await new Promise(r => rd.readEntries(r, () => r([]))); if (!batch.length) break; for (const x of batch) await walk(x); }
      }
    };
    for (const it of items) await walk(it);
    importFiles(out.filter(Boolean));
  });
})();

/* ================= Mini-player și ecranul „Se redă acum” ================= */
const np = $('#np'), mini = $('#mini');
const npArt = $('.np-art', np);
const [bgA, bgB] = $$('.np-bg img', np);
let bgFront = bgA, lastTrackId = null;

$('#mini-next').innerHTML = I.next;
$('#np-prev').innerHTML = I.prev; $('#np-next').innerHTML = I.next;
$('#np-more').innerHTML = I.more;
$('#np-shuffle').innerHTML = I.shuffle; $('#np-sleep').innerHTML = I.moon; $('#np-queue-btn').innerHTML = I.queue;
$('#np-lyrics-btn').innerHTML = I.lyrics; $('#np-studio-btn').innerHTML = I.sliders;
const [vLow, vHigh] = $$('#np-volume .vi'); vLow.innerHTML = I.volLow; vHigh.innerHTML = I.volHigh;
if (!volumeWorks) $('#np-volume').hidden = true;

function updatePlayerUI() {
  const s = player.current;
  $('#app').classList.toggle('has-mini', !!s);
  mini.classList.toggle('hidden', !s);
  if (!s) { if (document.body.classList.contains('np-open')) closeNP(); lastTrackId = null; return; }
  $('.mini-title', mini).textContent = s.title;
  $('.mini-artist', mini).textContent = artistOf(s);
  $('.np-title', np).textContent = s.title;
  $('.np-artist', np).textContent = [artistOf(s), s.album].filter(Boolean).join(' — ');
  const fav = $('#np-fav'); fav.innerHTML = s.fav ? I.heartFill : I.heart; fav.classList.toggle('on', !!s.fav);
  if (s.id !== lastTrackId) {
    lastTrackId = s.id;
    $('.mini-art', mini).innerHTML = artHTML(s.artId, '', s.album || s.title);
    npArt.innerHTML = artHTML(s.artId, '', s.album || s.title);
    hydrateNow($('.mini-art', mini)); hydrateNow(npArt);
    np.style.setProperty('--c1', s.color || `hsl(${hue(s.album || s.title)} 30% 24%)`);
    bgUrl(s.artId).then(u => {
      if (player.current !== s) return;
      const back = bgFront === bgA ? bgB : bgA;
      if (u) { back.onload = () => { back.classList.add('on'); bgFront.classList.remove('on'); bgFront = back; }; back.src = u; }
      else { bgA.classList.remove('on'); bgB.classList.remove('on'); }
    });
    if (np.classList.contains('queue-mode')) renderQueue();
  }
  updateState(); updateTime(); updateModes();
  markPlaying();
}
/** Fundalul „Se redă acum”: coperta estompată o singură dată într-o imagine mică (fără filtru CSS scump). */
const bgCache = new Map();
function bgUrl(artId) {
  if (!artId) return Promise.resolve(null);
  if (!bgCache.has(artId)) bgCache.set(artId, artUrl(artId).then(async u => {
    if (!u) return null;
    const img = new Image(); img.src = u; await img.decode();
    const a = document.createElement('canvas'); a.width = a.height = 10;
    const ga = a.getContext('2d'); ga.imageSmoothingQuality = 'high'; ga.drawImage(img, 0, 0, 10, 10);
    const b = document.createElement('canvas'); b.width = b.height = 96;
    const gb = b.getContext('2d', { willReadFrequently: true }); gb.imageSmoothingQuality = 'high'; gb.drawImage(a, 0, 0, 96, 96);
    const d = gb.getImageData(0, 0, 96, 96), px = d.data;
    for (let i = 0; i < px.length; i += 4) { // mai saturat și puțin mai închis
      const r = px[i], g = px[i + 1], bl = px[i + 2], l = 0.3 * r + 0.59 * g + 0.11 * bl;
      px[i] = Math.max(0, Math.min(255, (l + (r - l) * 1.7) * 0.85));
      px[i + 1] = Math.max(0, Math.min(255, (l + (g - l) * 1.7) * 0.85));
      px[i + 2] = Math.max(0, Math.min(255, (l + (bl - l) * 1.7) * 0.85));
    }
    gb.putImageData(d, 0, 0);
    return b.toDataURL('image/jpeg', 0.9);
  }).catch(() => null));
  if (bgCache.size > 30) bgCache.delete(bgCache.keys().next().value);
  return bgCache.get(artId);
}
function hydrateNow(root) { $$('img[data-art]', root).forEach(img => artUrl(img.dataset.art).then(u => { if (u) { img.onload = () => img.classList.add('ok'); img.src = u; } })); }
function updateState() {
  const playing = player.playing;
  document.body.classList.toggle('is-playing', playing);
  $('#mini-play').innerHTML = playing ? I.pause : I.play;
  $('#np-play').innerHTML = playing ? I.pause : I.play;
  np.classList.toggle('paused', !playing);
}
let scrubbing = false;
function updateTime() {
  const d = player.duration, t = player.time;
  const p = d ? Math.min(1, t / d) : 0;
  mini.style.setProperty('--p', p);
  if (!scrubbing) {
    $('#np-scrub').style.setProperty('--p', p);
    $('#np-cur').textContent = fmt(t);
    $('#np-rem').textContent = '-' + fmt(Math.max(0, d - t));
  }
  if (panel && document.body.classList.contains('np-open')) panel.frame(p);
}
function updateModes() {
  $('#np-shuffle').classList.toggle('on', player.shuffle);
  const r = $('#np-repeat'); r.innerHTML = player.repeat === 'one' ? I.repeat1 : I.repeat; r.classList.toggle('on', player.repeat !== 'off');
  const sl = $('#np-sleep'); const on = player.sleepAt || player.sleepEOT;
  sl.classList.toggle('on', !!on);
  sl.innerHTML = I.moon + (player.sleepAt ? `<span class="badge">${Math.max(1, Math.ceil((player.sleepAt - Date.now()) / 60000))}′</span>` : player.sleepEOT ? '<span class="badge">♪</span>' : '');
  $('#np-queue-btn').classList.toggle('on', np.classList.contains('queue-mode'));
  $('#np-lyrics-btn').classList.toggle('on', np.classList.contains('lyrics-mode'));
  panel?.badges();
}

let anT = 0;
player.on('track', () => {
  updatePlayerUI(); panel?.onTrack(player.current);
  clearTimeout(anT); anT = setTimeout(() => analyzer.want(player.current, true), 2500);
});
player.on('state', () => { updateState(); if (player.playing) loop(); });
player.on('time', () => { if (!rafOn) updateTime(); });
player.on('queue', () => { updateModes(); if (np.classList.contains('queue-mode')) renderQueue(); });
player.on('sleepset', updateModes);
player.on('sleep', () => toast('Noapte bună — am oprit muzica', 4000, I.moon));
player.on('error', s => toast(`Nu pot reda „${esc(s?.title || '')}”`, 3000, I.close));
player.on('blocked', () => toast('Apasă ▶ ca să pornească sunetul', 2600, I.play));
player.on('end', () => updateState());
player.on('played', () => { const v = topView('playlists'); if (v.smartKey === 'top' || v.smartKey === 'last') v.refresh(); });
player.on('duration', () => {});

// mișcare lină a barei de progres
let rafOn = false;
function loop() {
  if (rafOn) return; rafOn = true;
  const f = () => { if (!player.playing || document.hidden) { rafOn = false; updateTime(); return; } player.checkAB(); updateTime(); requestAnimationFrame(f); };
  requestAnimationFrame(f);
}
setInterval(() => { if (player.sleepAt) updateModes(); }, 30000);

mini.addEventListener('click', e => {
  if (e.target.closest('#mini-play')) { unlock(); player.toggle(); return; }
  if (e.target.closest('#mini-next')) { unlock(); player.next(); return; }
  openNP();
});
// glisare stânga/dreapta pe mini-player = melodia următoare/anterioară; în sus = deschide
(() => {
  let sx = 0, sy = 0, on = false;
  mini.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; on = true; }, { passive: true });
  mini.addEventListener('touchend', e => {
    if (!on) return; on = false;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) { longPressed = true; setTimeout(() => (longPressed = false), 400); dx < 0 ? player.next() : player.prev(); }
    else if (dy < -40 && Math.abs(dy) > Math.abs(dx)) { longPressed = true; setTimeout(() => (longPressed = false), 400); openNP(); }
  }, { passive: true });
})();

function openNP() {
  if (!player.current) return;
  document.body.classList.add('np-anim', 'np-open');
  np.setAttribute('aria-hidden', 'false');
  setMetaTheme(true);
  if (np.classList.contains('queue-mode')) renderQueue();
  loop();
}
function closeNP() {
  document.body.classList.remove('np-open');
  np.setAttribute('aria-hidden', 'true');
  setMetaTheme(false);
  setTimeout(() => { if (!document.body.classList.contains('np-open')) document.body.classList.remove('np-anim'); }, 600);
}
function setMetaTheme(open) { $('meta[name="theme-color"]').content = open ? '#000000' : getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#000000'; }

$('#np-play').onclick = () => { unlock(); player.toggle(); };
$('#np-next').onclick = () => { unlock(); player.next(); };
$('#np-prev').onclick = () => { unlock(); player.prev(); };
$('#np-shuffle').onclick = () => { player.toggleShuffle(); toast(player.shuffle ? 'Amestecare pornită' : 'Amestecare oprită', 1400, I.shuffle); };
$('#np-repeat').onclick = () => { player.cycleRepeat(); toast({ off: 'Repetare oprită', all: 'Repetă toată lista', one: 'Repetă melodia aceasta' }[player.repeat], 1400, player.repeat === 'one' ? I.repeat1 : I.repeat); };
$('#np-fav').onclick = async () => { const s = player.current; if (!s) return; await toggleFav(s); const f = $('#np-fav'); f.classList.remove('pop'); void f.offsetWidth; f.classList.add('pop'); };
$('#np-more').onclick = () => songMenu(player.current?.id, null, true);
$('.np-artist', np).onclick = () => { const s = player.current; if (!s) return; closeNP(); goTo(artistView(artistKeyOf(s))); };
$('#np-sleep').onclick = () => {
  const on = player.sleepAt || player.sleepEOT;
  sheet({
    title: 'Temporizator de somn', sub: player.sleepAt ? `Se oprește la ${new Date(player.sleepAt).toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' })}` : player.sleepEOT ? 'Se oprește la sfârșitul melodiei' : 'Muzica se oprește singură',
    items: [
      on && { label: 'Oprește temporizatorul', icon: I.close, fn: () => { player.setSleep(0); toast('Temporizator oprit', 1500, I.moon); } },
      ...[5, 15, 30, 45, 60, 90].map(m => ({ label: m < 60 ? `${m} minute` : m === 60 ? 'O oră' : 'O oră și jumătate', icon: I.clock, fn: () => { player.setSleep(m); toast(`Se oprește peste ${m} min`, 1800, I.moon); } })),
      { label: 'La sfârșitul melodiei', icon: I.note, fn: () => { player.setSleep('eot'); toast('Se oprește după melodia aceasta', 1800, I.moon); } },
    ],
  });
};
$('#np-queue-btn').onclick = () => { const on = !np.classList.contains('queue-mode'); if (on) panel.closeLyrics(); np.classList.toggle('queue-mode', on); if (on) renderQueue(); updateModes(); };
$('#np-lyrics-btn').onclick = () => panel.toggleLyrics();
$('#np-studio-btn').onclick = () => panel.openStudio();

function renderQueue() {
  const s = player.current; if (!s) return;
  $('.npq-now', np).innerHTML = `${artHTML(s.artId, '', s.album || s.title)}<div style="min-width:0"><div class="t">${esc(s.title)}</div><div class="s">${esc(artistOf(s))}</div></div>`;
  hydrateNow($('.npq-now', np));
  const up = player.queue.slice(player.idx + 1);
  const autoplay = player.repeat === 'all' && player.idx > 0 ? player.queue.slice(0, player.idx) : [];
  const row = (id, qi, past) => { const x = lib.songs.get(id); if (!x) return ''; return `<div class="qrow ${past ? 'past' : ''}" data-qi="${qi}">${artHTML(x.artId, '', x.album || x.title)}<div class="m"><div class="t">${esc(x.title)}</div><div class="s">${esc(artistOf(x))}</div></div>${past ? '' : `<button class="rm" data-rm="${qi}" aria-label="Scoate">${I.close}</button><span class="handle" aria-label="Mută">${I.queue.replace(/<path d="M15[^>]*>/, '')}</span>`}</div>`; };
  $('.npq-list', np).innerHTML =
    `<div class="npq-h"><span>Urmează <small>${up.length ? plural(up.length, 'melodie', 'melodii') : ''}</small></span>${up.length ? '<button data-clear>Golește</button>' : ''}</div>` +
    (up.length ? up.map((id, k) => row(id, player.idx + 1 + k)).join('') : `<div style="color:rgba(255,255,255,.55);font-size:14px;padding:4px 4px 14px">Nimic după melodia aceasta${player.repeat === 'all' ? ' — lista se reia de la capăt' : ''}.</div>`) +
    (autoplay.length ? `<div class="npq-h"><span>Apoi, de la început</span></div>` + autoplay.map((id, k) => row(id, k, true)).join('') : '');
  hydrateNow($('.npq-list', np));
}
$('.npq-list', np).addEventListener('click', e => {
  if (e.target.closest('[data-clear]')) { player.clearUpNext(); return; }
  const rm = e.target.closest('[data-rm]'); if (rm) { player.removeAt(+rm.dataset.rm); return; }
  if (e.target.closest('.handle')) return;
  const r = e.target.closest('.qrow'); if (r) { unlock(); player.jump(+r.dataset.qi); }
});
// rearanjarea cozii trăgând de mâner
(() => {
  const list = $('.npq-list', np);
  let drag = null;
  list.addEventListener('pointerdown', e => {
    const h = e.target.closest('.handle'); if (!h) return;
    const row = h.closest('.qrow'); e.preventDefault();
    const rows = $$('.qrow:not(.past)', list);
    drag = { row, rows, from: rows.indexOf(row), y0: e.clientY, h: row.offsetHeight, to: rows.indexOf(row), pid: e.pointerId };
    row.classList.add('dragging'); h.setPointerCapture(e.pointerId);
  });
  list.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const dy = e.clientY - drag.y0;
    drag.row.style.transform = `translateY(${dy}px)`;
    const to = Math.max(0, Math.min(drag.rows.length - 1, drag.from + Math.round(dy / drag.h)));
    drag.to = to;
    drag.rows.forEach((r, i) => { if (r === drag.row) return; let off = 0; if (drag.from < to && i > drag.from && i <= to) off = -drag.h; if (drag.from > to && i < drag.from && i >= to) off = drag.h; r.style.transition = 'transform .2s'; r.style.transform = off ? `translateY(${off}px)` : ''; });
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const { from, to, rows } = drag; drag = null;
    rows.forEach(r => { r.style.transform = ''; r.style.transition = ''; r.classList.remove('dragging'); });
    const base = player.idx + 1;
    if (from !== to) player.move(base + from, base + to); else renderQueue();
  };
  list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end);
})();

panel = initPanel({
  player, studio, analyzer, lib, $, $$, esc, fmt, I, toast, np, settings, unlock, saveSong, updateModes,
  openOverlay, closeOverlay, sheet, dialog, artHTML, hydrateNow, artistOf, file: id => db.get('files', id),
});

/* Bara de derulare a melodiei și volumul */
function slider(el, { get, preview, commit }) {
  let active = false;
  const ratio = e => { const r = $('.bar', el).getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  el.addEventListener('pointerdown', e => { if (e.target.closest('#np-badge')) return; active = true; el.setPointerCapture(e.pointerId); el.classList.add('active'); preview(ratio(e)); e.stopPropagation(); });
  el.addEventListener('pointermove', e => { if (active) { preview(ratio(e)); e.stopPropagation(); } });
  const up = e => { if (!active) return; active = false; el.classList.remove('active'); commit(ratio(e)); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', () => { active = false; el.classList.remove('active'); commit(get()); });
}
slider($('#np-scrub'), {
  get: () => (player.duration ? player.time / player.duration : 0),
  preview: p => { scrubbing = true; const d = player.duration; $('#np-scrub').style.setProperty('--p', p); $('#np-cur').textContent = fmt(p * d); $('#np-rem').textContent = '-' + fmt(d - p * d); },
  commit: p => { scrubbing = false; player.seek(p * player.duration); updateTime(); },
});
if (volumeWorks) {
  const vol = $('#np-vol');
  const setV = p => { for (const el of player.els) { el.volume = p; el._vol = p; } vol.style.setProperty('--p', p); localStorage.setItem('lumina.vol', p); };
  setV(+(localStorage.getItem('lumina.vol') ?? 1));
  slider(vol, { get: () => player.au.volume, preview: setV, commit: setV });
}

/* Gesturi pe ecranul de redare: trage în jos = închide; glisează coperta = melodia următoare/anterioară */
(() => {
  let sx = 0, sy = 0, mode = null, t0 = 0, onArt = false;
  np.addEventListener('touchstart', e => {
    if (e.target.closest('.slider, .npq-list, .npl-list, .npl-tools, button')) { mode = 'none'; return; }
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; t0 = e.timeStamp; mode = null;
    onArt = !!e.target.closest('.np-art') && !np.classList.contains('queue-mode') && !np.classList.contains('lyrics-mode');
  }, { passive: true });
  np.addEventListener('touchmove', e => {
    if (mode === 'none') return;
    const dx = e.touches[0].clientX - sx, dy = e.touches[0].clientY - sy;
    if (!mode) { if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return; mode = Math.abs(dy) > Math.abs(dx) ? 'v' : (onArt ? 'h' : 'none'); }
    if (e.cancelable) e.preventDefault();
    if (mode === 'v') { np.classList.add('drag'); np.style.transform = `translateY(${Math.max(0, dy)}px)`; }
    else if (mode === 'h') { npArt.classList.add('swipe'); npArt.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`; npArt.style.opacity = 1 - Math.min(0.6, Math.abs(dx) / 500); }
  }, { passive: false });
  np.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy, v = dy / Math.max(1, e.timeStamp - t0);
    if (mode === 'v') {
      np.classList.remove('drag'); np.style.transform = '';
      if (dy > 140 || (v > 0.6 && dy > 40)) closeNP();
    } else if (mode === 'h') {
      npArt.classList.remove('swipe'); npArt.style.transform = ''; npArt.style.opacity = '';
      if (dx < -70) player.next(); else if (dx > 70) player.prev();
    }
    mode = null;
  });
  $('.np-grab', np).addEventListener('click', closeNP);
})();

/* Tastatură (pe calculator) */
document.addEventListener('keydown', e => {
  if (e.target.matches('input, textarea')) return;
  if (e.key === 'Escape') { if (overlay.classList.contains('on')) closeOverlay(null); else if (document.body.classList.contains('np-open')) closeNP(); else pop(); }
  else if (e.code === 'Space') { e.preventDefault(); unlock(); player.toggle(); }
  else if (e.key === 'ArrowRight' && (e.metaKey || e.ctrlKey)) player.next();
  else if (e.key === 'ArrowLeft' && (e.metaKey || e.ctrlKey)) player.prev();
  else if (e.key === 'ArrowRight') player.seek(player.time + 10);
  else if (e.key === 'ArrowLeft') player.seek(player.time - 10);
});

/* ================= Pornire ================= */
async function boot() {
  try {
    const [songs, pls] = await Promise.all([db.all('songs'), db.all('playlists')]);
    for (const s of songs) lib.songs.set(s.id, s);
    for (const p of pls) lib.playlists.set(p.id, p);
  } catch (e) {
    console.error(e);
    toast('Nu pot deschide biblioteca (spațiu privat/blocat?)', 6000, I.close);
  }
  derive();
  initTabs();
  player.restore();
  updatePlayerUI();
  document.documentElement.classList.add('ready');
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(e => console.warn('SW', e));
  }
  window.lumina = { lib, player, studio, analyzer, panel, VERSION, importFiles, refreshAll };
}
boot();
