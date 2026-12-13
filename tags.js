// Citește etichetele din fișierele audio: titlu, artist, album, copertă, durată.
// Formate: MP3 (ID3v1/v2.2/2.3/2.4, Xing/VBRI), M4A/AAC/ALAC (MP4), FLAC, OGG Vorbis/Opus, WAV, AIFF.
const L1 = new TextDecoder('iso-8859-1'), U8 = new TextDecoder('utf-8');
const U16LE = new TextDecoder('utf-16le'), U16BE = new TextDecoder('utf-16be');

const asc = (b, s, e) => { let o = ''; for (let i = s; i < e && i < b.length; i++) o += String.fromCharCode(b[i]); return o; };
const be32 = (b, p) => ((b[p] << 24) >>> 0) + (b[p + 1] << 16) + (b[p + 2] << 8) + b[p + 3];
const le32 = (b, p) => b[p] + (b[p + 1] << 8) + (b[p + 2] << 16) + ((b[p + 3] << 24) >>> 0);
const ss = (b, p) => (b[p] & 0x7f) * 2097152 + (b[p + 1] & 0x7f) * 16384 + (b[p + 2] & 0x7f) * 128 + (b[p + 3] & 0x7f);
const first = s => (s || '').split('\0').map(x => x.replace(/^[﻿￾]/, '').trim()).find(Boolean) || '';

const EXT_MIME = {
  mp3: 'audio/mpeg', mpga: 'audio/mpeg', m4a: 'audio/mp4', m4b: 'audio/mp4', mp4: 'audio/mp4', alac: 'audio/mp4',
  aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', wave: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
  opus: 'audio/ogg', aif: 'audio/aiff', aiff: 'audio/aiff', aifc: 'audio/aiff', webm: 'audio/webm', weba: 'audio/webm', caf: 'audio/x-caf',
};
export const AUDIO_EXT = /\.(mp3|mpga|m4a|m4b|mp4|alac|aac|flac|wav|wave|ogg|oga|opus|aiff?|aifc|webm|weba|caf)$/i;

/** Tipul real al fișierului, după primii octeți (nu după nume, care poate minți). */
export function mimeFor(name, type, b) {
  if (b && b.length > 12) {
    if (asc(b, 0, 3) === 'ID3') return 'audio/mpeg';
    if (asc(b, 0, 4) === 'fLaC') return 'audio/flac';
    if (asc(b, 4, 8) === 'ftyp') return 'audio/mp4';
    if (asc(b, 0, 4) === 'OggS') return 'audio/ogg';
    if (asc(b, 0, 4) === 'RIFF' && asc(b, 8, 12) === 'WAVE') return 'audio/wav';
    if (asc(b, 0, 4) === 'FORM' && /AIF[FC]/.test(asc(b, 8, 12))) return 'audio/aiff';
    if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'audio/aac'; // ADTS
    if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  }
  const ext = (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
  return EXT_MIME[ext] || (type && type.startsWith('audio/') ? type : 'audio/mpeg');
}

export function readTags(buf, name = '') {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let t = {};
  try {
    let off = 0;
    if (asc(b, 0, 3) === 'ID3') { t = id3v2(b); off = t.end; }
    if (asc(b, off, off + 4) === 'fLaC') t = { ...flac(b, off), ...pick(t) };
    else if (asc(b, 4, 8) === 'ftyp') t = mp4(b);
    else if (asc(b, 0, 4) === 'OggS') t = ogg(b);
    else if (asc(b, 0, 4) === 'RIFF' && asc(b, 8, 12) === 'WAVE') t = riff(b);
    else if (asc(b, 0, 4) === 'FORM') t = aiff(b);
    else {
      if (!t.title || !t.artist) { const v1 = id3v1(b); for (const k in v1) if (!t[k]) t[k] = v1[k]; }
      if (!t.duration) t.duration = mp3Duration(b, off || 0, t.tlen);
    }
  } catch (e) { console.warn('etichete', name, e); }
  delete t.end; delete t.tlen;
  // Completează din numele fișierului ce lipsește: „01 - Artist - Titlu.mp3”.
  // Un titlu care e de fapt nume de fișier („Artist_-_02_-_Titlu”) se desface la fel.
  const looksLikeFile = s => /_/.test(s) && !/\s/.test(s);
  if (!t.title || looksLikeFile(t.title)) {
    const p = parseName(t.title || name.replace(/\.[^.]+$/, ''));
    t.title = p.title || 'Fără titlu';
    if (!t.artist && p.artist) t.artist = p.artist;
    if (!t.track && p.track) t.track = p.track;
  }
  for (const k of ['title', 'artist', 'album', 'albumArtist', 'genre']) if (typeof t[k] === 'string') t[k] = t[k].trim().slice(0, 300);
  if (t.year) t.year = +(String(t.year).match(/\d{4}/) || [0])[0] || 0;
  if (t.track) t.track = parseInt(t.track) || 0;
  if (t.disc) t.disc = parseInt(t.disc) || 0;
  if (t.genre) t.genre = t.genre.replace(/^\(\d+\)/, '').trim();
  if (!isFinite(t.duration) || t.duration < 0) t.duration = 0;
  return t;
}
export function parseName(base) {
  let s = base.replace(/_/g, ' ').replace(/\s+/g, ' ').trim(), track = 0;
  const lead = s.match(/^(\d{1,3})\s*[.)\]]\s*(?=\S)/) || s.match(/^(\d{1,3})\s*[-–—]\s*(?=\S)/) || s.match(/^(0\d)\s+(?=\S)/);
  if (lead) { track = +lead[1]; s = s.slice(lead[0].length); }
  const parts = s.split(/\s+[-–—]\s+/).map(x => x.trim()).filter(Boolean);
  const rest = parts.filter(x => { if (/^\d{1,3}$/.test(x)) { if (!track) track = +x; return false; } return true; });
  if (rest.length >= 2) return { artist: rest[0], title: rest.slice(1).join(' - '), track };
  return { title: rest[0] || s, track };
}
const pick = t => { const o = {}; for (const k of ['title', 'artist', 'album', 'albumArtist', 'track', 'disc', 'year', 'genre', 'pic', 'lyrics', 'rg']) if (t[k] != null && t[k] !== '') o[k] = t[k]; return o; };
const rgOf = v => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) && Math.abs(x) < 40 ? x : undefined; };
const skipStr = (fd, q, enc) => { if (enc === 1 || enc === 2) { while (q + 1 < fd.length && !(fd[q] === 0 && fd[q + 1] === 0)) q += 2; return q + 2; } while (q < fd.length && fd[q] !== 0) q++; return q + 1; };

/* ---------------- ID3 ---------------- */
const unsync = d => { const o = new Uint8Array(d.length); let j = 0; for (let i = 0; i < d.length; i++) { o[j++] = d[i]; if (d[i] === 0xff && d[i + 1] === 0) i++; } return o.subarray(0, j); };
const decode = (enc, d) => {
  if (enc === 1) {
    if (d[0] === 0xfe && d[1] === 0xff) return U16BE.decode(d.subarray(2));
    if (d[0] === 0xff && d[1] === 0xfe) return U16LE.decode(d.subarray(2));
    return U16LE.decode(d);
  }
  if (enc === 2) return U16BE.decode(d);
  if (enc === 3) return U8.decode(d);
  return L1.decode(d);
};
const TXT = {
  TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album', TPE2: 'albumArtist', TP2: 'albumArtist',
  TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc', TYER: 'year', TYE: 'year', TDRC: 'year', TORY: 'year', TCON: 'genre', TCO: 'genre', TLEN: 'tlen', TLE: 'tlen',
};
const imgMime = (data, hint) => data[0] === 0x89 && data[1] === 0x50 ? 'image/png' : data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : (hint && hint.includes('/') ? hint : 'image/jpeg');

function id3v2(b) {
  const ver = b[3], flags = b[5], size = ss(b, 6);
  const t = { end: 10 + size + (flags & 0x10 ? 10 : 0) };
  let d = b.subarray(10, Math.min(b.length, 10 + size));
  if (flags & 0x80 && ver < 4) d = unsync(d);
  let p = 0;
  if (flags & 0x40) p = ver === 4 ? ss(d, 0) : be32(d, 0) + 4;
  const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
  while (p + hdr <= d.length) {
    const id = asc(d, p, p + idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    let fsz = ver === 2 ? (d[p + 3] << 16) | (d[p + 4] << 8) | d[p + 5] : ver === 4 ? ss(d, p + 4) : be32(d, p + 4);
    // unele programe scriu v2.4 cu mărimi ne-syncsafe: verifică ce urmează
    if (ver === 4 && fsz > 127) {
      const alt = be32(d, p + 4), nx = p + hdr + fsz, na = p + hdr + alt;
      const okId = q => q + 4 <= d.length && /^[A-Z0-9]{4}$/.test(asc(d, q, q + 4));
      if (!okId(nx) && nx < d.length - 10 && (okId(na) || na === d.length)) fsz = alt;
    }
    const fl = ver === 2 ? 0 : (d[p + 8] << 8) | d[p + 9];
    let fd = d.subarray(p + hdr, p + hdr + fsz);
    p += hdr + fsz;
    if (ver === 3) { if (fl & 0x00c0) continue; if (fl & 0x0020) fd = fd.subarray(1); }
    if (ver === 4) {
      if (fl & 0x000c) continue;
      if (fl & 0x0040) fd = fd.subarray(1);
      if (fl & 0x0001) fd = fd.subarray(4);
      if (fl & 0x0002) fd = unsync(fd);
    }
    if (!fd.length) continue;
    const key = TXT[id];
    if (key) { const v = first(decode(fd[0], fd.subarray(1))); if (v && !t[key]) t[key] = v; }
    else if (id === 'USLT' || id === 'ULT') {
      const enc = fd[0], q = skipStr(fd, 4, enc); // limba (3 octeți), apoi descrierea
      const txt = decode(enc, fd.subarray(q)).replace(/^[\ufeff\ufffe]/, '').replace(/\0+$/, '');
      if (txt.trim() && !t.lyrics) t.lyrics = txt;
    }
    else if (id === 'TXXX' || id === 'TXX') {
      const [k, v] = decode(fd[0], fd.subarray(1)).split('\0').map(x => x.replace(/^[\ufeff\ufffe]/, '').trim()).filter((x, i) => x || i === 0);
      if (/^replaygain_track_gain$/i.test(k || '') && t.rg == null) t.rg = rgOf(v);
    }
    else if (id === 'APIC' || id === 'PIC') {
      const enc = fd[0]; let q, hint;
      if (id === 'PIC') { hint = 'image/' + asc(fd, 1, 4).toLowerCase(); q = 4; }
      else { const z = fd.indexOf(0, 1); hint = asc(fd, 1, z); q = z + 1; }
      const ptype = fd[q++];
      if (enc === 1 || enc === 2) { while (q + 1 < fd.length && !(fd[q] === 0 && fd[q + 1] === 0)) q += 2; q += 2; }
      else { while (q < fd.length && fd[q] !== 0) q++; q++; }
      const data = fd.subarray(q);
      if (data.length > 100 && (!t.pic || (ptype === 3 && t.picType !== 3))) { t.pic = { mime: imgMime(data, hint), data }; t.picType = ptype; }
    }
  }
  delete t.picType;
  if (t.tlen) t.tlen = +t.tlen || 0;
  return t;
}

function id3v1(b) {
  const p = b.length - 128;
  if (p < 0 || asc(b, p, p + 3) !== 'TAG') return {};
  const f = (s, e) => L1.decode(b.subarray(p + s, p + e)).replace(/\0.*$/s, '').trim();
  const t = { title: f(3, 33), artist: f(33, 63), album: f(63, 93), year: f(93, 97) };
  if (b[p + 125] === 0 && b[p + 126]) t.track = b[p + 126];
  for (const k in t) if (!t[k]) delete t[k];
  return t;
}

const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
function mp3Duration(b, start, tlen) {
  if (tlen > 1000) return tlen / 1000;
  const max = Math.min(b.length - 4, start + 500000);
  for (let i = start; i < max; i++) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) continue;
    const vb = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3, bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3, mode = b[i + 3] >> 6;
    if (vb === 1 || layer !== 1 || bri === 0 || bri === 15 || sri === 3) continue;
    const v1 = vb === 3;
    const sr = [44100, 48000, 32000][sri] / (v1 ? 1 : vb === 2 ? 2 : 4);
    const br = (v1 ? BR1 : BR2)[bri] * 1000;
    const spf = v1 ? 1152 : 576;
    const flen = Math.floor(((v1 ? 144 : 72) * br) / sr) + ((b[i + 2] >> 1) & 1);
    const n = i + flen;
    if (n + 1 < b.length && !(b[n] === 0xff && (b[n + 1] & 0xe0) === 0xe0)) continue;
    const x = i + 4 + (v1 ? (mode === 3 ? 17 : 32) : (mode === 3 ? 9 : 17));
    const tag = asc(b, x, x + 4);
    if (tag === 'Xing' || tag === 'Info') { if (be32(b, x + 4) & 1) { const fr = be32(b, x + 8); if (fr) return (fr * spf) / sr; } }
    if (asc(b, i + 36, i + 40) === 'VBRI') { const fr = be32(b, i + 50); if (fr) return (fr * spf) / sr; }
    let end = b.length; if (asc(b, end - 128, end - 125) === 'TAG') end -= 128;
    return ((end - i) * 8) / br;
  }
  return 0;
}

/* ---------------- MP4 / M4A ---------------- */
const MP4K = { '©nam': 'title', '©ART': 'artist', '©alb': 'album', aART: 'albumArtist', '©day': 'year', '©gen': 'genre' };
function mp4(b) {
  const t = {}, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const walk = (s, e, parent, depth) => {
    let p = s;
    while (p + 8 <= e && depth < 12) {
      let size = dv.getUint32(p), h = 8;
      const type = asc(b, p + 4, p + 8);
      if (size === 1) { if (p + 16 > e) break; size = Number(dv.getBigUint64(p + 8)); h = 16; }
      else if (size === 0) size = e - p;
      if (size < h || p + size > e) break;
      const cs = p + h, ce = p + size;
      if (parent === 'ilst') item(type, cs, ce);
      else if (type === 'moov' || type === 'udta' || type === 'ilst') walk(cs, ce, type, depth + 1);
      else if (type === 'meta') walk(asc(b, cs + 4, cs + 8) === 'hdlr' ? cs : cs + 4, ce, type, depth + 1);
      else if (type === 'mvhd') {
        const v = b[cs];
        const ts = v === 1 ? dv.getUint32(cs + 20) : dv.getUint32(cs + 12);
        const du = v === 1 ? Number(dv.getBigUint64(cs + 24)) : dv.getUint32(cs + 16);
        if (ts) t.duration = du / ts;
      }
      p = ce;
    }
  };
  const item = (type, cs, ce) => {
    if (cs + 16 > ce || asc(b, cs + 4, cs + 8) !== 'data') return;
    const dsize = Math.min(dv.getUint32(cs), ce - cs);
    const dtype = dv.getUint32(cs + 8) & 0xffffff;
    const v = b.subarray(cs + 16, cs + dsize);
    if (MP4K[type]) { if (!t[MP4K[type]]) t[MP4K[type]] = U8.decode(v); }
    else if (type === '©lyr') { if (!t.lyrics) t.lyrics = U8.decode(v); }
    else if (type === 'trkn' && v.length >= 4) t.track = (v[2] << 8) | v[3];
    else if (type === 'disk' && v.length >= 4) t.disc = (v[2] << 8) | v[3];
    else if (type === 'covr' && !t.pic && v.length > 100) t.pic = { mime: imgMime(v, dtype === 14 ? 'image/png' : 'image/jpeg'), data: v };
  };
  walk(0, b.length, '', 0);
  return t;
}

/* ---------------- FLAC / Vorbis ---------------- */
function vorbisComments(b, s, e, t) {
  let p = s; const vlen = le32(b, p); p += 4 + vlen;
  if (p + 4 > e) return;
  const n = le32(b, p); p += 4;
  for (let i = 0; i < n && p + 4 <= e; i++) {
    const l = le32(b, p); p += 4;
    if (p + l > e) break;
    const kv = U8.decode(b.subarray(p, p + l)); p += l;
    const eq = kv.indexOf('='); if (eq < 0) continue;
    const k = kv.slice(0, eq).toUpperCase(), v = kv.slice(eq + 1).trim();
    const map = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', ALBUMARTIST: 'albumArtist', 'ALBUM ARTIST': 'albumArtist', TRACKNUMBER: 'track', DISCNUMBER: 'disc', DATE: 'year', YEAR: 'year', GENRE: 'genre' };
    if (map[k] && !t[map[k]]) t[map[k]] = v;
    else if ((k === 'LYRICS' || k === 'UNSYNCEDLYRICS' || k === 'SYNCEDLYRICS') && v && (!t.lyrics || k === 'SYNCEDLYRICS')) t.lyrics = kv.slice(eq + 1);
    else if (k === 'REPLAYGAIN_TRACK_GAIN' && t.rg == null) t.rg = rgOf(v);
    else if (k === 'METADATA_BLOCK_PICTURE' && !t.pic) {
      try { const raw = Uint8Array.from(atob(v), c => c.charCodeAt(0)); picture(raw, 0, raw.length, t); } catch {}
    }
  }
}
function picture(b, s, e, t) {
  let p = s; const ptype = be32(b, p); p += 4;
  const ml = be32(b, p); p += 4; const mime = asc(b, p, p + ml); p += ml;
  const dl = be32(b, p); p += 4 + dl + 16;
  const len = be32(b, p); p += 4;
  if (p + len > e || len < 100) return;
  if (!t.pic || ptype === 3) t.pic = { mime: imgMime(b.subarray(p, p + 4), mime), data: b.subarray(p, p + len) };
}
function flac(b, p) {
  const t = {}; p += 4;
  while (p + 4 <= b.length) {
    const hdr = b[p], type = hdr & 0x7f, len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
    const s = p + 4, e = s + len;
    if (e > b.length) break;
    if (type === 0 && len >= 18) {
      const sr = (b[s + 10] << 12) | (b[s + 11] << 4) | (b[s + 12] >> 4);
      const total = (b[s + 13] & 0x0f) * 4294967296 + be32(b, s + 14);
      if (sr) t.duration = total / sr;
    } else if (type === 4) vorbisComments(b, s, e, t);
    else if (type === 6) picture(b, s, e, t);
    p = e;
    if (hdr & 0x80) break;
  }
  return t;
}

/* ---------------- OGG (Vorbis / Opus) ---------------- */
function ogg(b) {
  const t = {};
  // lipește conținutul primelor pagini (comentariile pot trece peste granița paginii)
  const parts = []; let p = 0, total = 0;
  for (let pg = 0; pg < 400 && p + 27 <= b.length && asc(b, p, p + 4) === 'OggS' && total < 4e6; pg++) {
    const ns = b[p + 26]; let len = 0;
    for (let i = 0; i < ns; i++) len += b[p + 27 + i];
    const s = p + 27 + ns;
    parts.push(b.subarray(s, s + len)); total += len; p = s + len;
  }
  const d = new Uint8Array(total); let o = 0; for (const x of parts) { d.set(x, o); o += x.length; }
  const find = str => { const c = [...str].map(ch => ch.charCodeAt(0)); outer: for (let i = 0; i < d.length - c.length; i++) { for (let j = 0; j < c.length; j++) if (d[i + j] !== c[j]) continue outer; return i; } return -1; };
  let rate = 0, preskip = 0;
  const vh = find('\x01vorbis'); if (vh >= 0) rate = le32(d, vh + 12);
  const oh = find('OpusHead'); if (oh >= 0) { rate = 48000; preskip = d[oh + 10] | (d[oh + 11] << 8); }
  const vc = find('\x03vorbis'); if (vc >= 0) vorbisComments(d, vc + 7, d.length, t);
  const oc = find('OpusTags'); if (oc >= 0) vorbisComments(d, oc + 8, d.length, t);
  // durata: poziția ultimei pagini
  for (let i = b.length - 27; i > Math.max(0, b.length - 65536); i--) {
    if (b[i] === 0x4f && asc(b, i, i + 4) === 'OggS') {
      const g = le32(b, i + 6) + le32(b, i + 10) * 4294967296;
      if (rate && g > 0) t.duration = (g - preskip) / rate;
      break;
    }
  }
  return t;
}

/* ---------------- WAV / AIFF ---------------- */
function riff(b) {
  const t = {}; let p = 12, byteRate = 0, dataLen = 0;
  while (p + 8 <= b.length) {
    const id = asc(b, p, p + 4), len = le32(b, p + 4), s = p + 8;
    if (id === 'fmt ') byteRate = le32(b, s + 8);
    else if (id === 'data') dataLen = Math.min(len, b.length - s);
    else if (id === 'LIST' && asc(b, s, s + 4) === 'INFO') {
      let q = s + 4;
      while (q + 8 <= s + len) {
        const k = asc(b, q, q + 4), l = le32(b, q + 4);
        const v = U8.decode(b.subarray(q + 8, q + 8 + l)).replace(/\0+$/, '');
        const m = { INAM: 'title', IART: 'artist', IPRD: 'album', ICRD: 'year', IGNR: 'genre', ITRK: 'track' }[k];
        if (m && v) t[m] = v;
        q += 8 + l + (l & 1);
      }
    } else if ((id === 'id3 ' || id === 'ID3 ') && asc(b, s, s + 3) === 'ID3') Object.assign(t, pick(id3v2(b.subarray(s, s + len))));
    p = s + len + (len & 1);
  }
  if (byteRate) t.duration = dataLen / byteRate;
  return t;
}
function aiff(b) {
  const t = {}; let p = 12;
  while (p + 8 <= b.length) {
    const id = asc(b, p, p + 4), len = be32(b, p + 4), s = p + 8;
    if (id === 'COMM') {
      const frames = be32(b, s + 2);
      const exp = ((b[s + 8] & 0x7f) << 8) | b[s + 9], mant = be32(b, s + 10);
      const rate = mant * Math.pow(2, exp - 16383 - 31);
      if (rate) t.duration = frames / rate;
    } else if (id === 'NAME') t.title = L1.decode(b.subarray(s, s + len));
    else if ((id === 'ID3 ' || id === 'id3 ') && asc(b, s, s + 3) === 'ID3') Object.assign(t, pick(id3v2(b.subarray(s, s + len))));
    p = s + len + (len & 1);
  }
  return t;
}
