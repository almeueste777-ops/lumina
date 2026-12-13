// Versuri: citirea formatului LRC (sincronizat) sau text simplu, scrierea LRC, căutarea pe lrclib.net.

/** → { synced, lines: [{ t, text }] } sau null */
export function parseLyrics(text) {
  if (!text || !String(text).trim()) return null;
  let offset = 0, synced = false;
  const timed = [], plain = [];
  for (const raw of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const off = raw.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/i);
    if (off) { offset = +off[1] / 1000; continue; }
    if (/^\s*\[(ar|ti|al|au|by|re|ve|length|tool|#)\s*:[^\]]*\]\s*$/i.test(raw)) continue;
    const re = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;
    let m, last = 0; const times = [];
    const s = raw.trimStart();
    while ((m = re.exec(s)) && m.index === last) { times.push(+m[1] * 60 + parseFloat(m[2].replace(':', '.'))); last = re.lastIndex; }
    const txt = s.slice(last).replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '').trim();
    if (times.length) { synced = true; for (const t of times) timed.push({ t: Math.max(0, t - offset), text: txt }); }
    else plain.push(raw.trim());
  }
  if (synced && timed.length >= 2) {
    timed.sort((a, b) => a.t - b.t);
    return { synced: true, lines: timed };
  }
  while (plain.length && !plain[0]) plain.shift();
  while (plain.length && !plain.at(-1)) plain.pop();
  const lines = plain.filter((x, i) => x || plain[i - 1]); // cel mult un rând gol la rând
  return lines.length ? { synced: false, lines: lines.map(text => ({ t: null, text })) } : null;
}

const two = n => String(n).padStart(2, '0');
export const stamp = t => { const m = Math.floor(t / 60), s = t - m * 60; return `[${two(m)}:${two(Math.floor(s))}.${two(Math.floor((s % 1) * 100))}]`; };
export const toLRC = lines => lines.map(l => (l.t != null ? stamp(l.t) : '') + l.text).join('\n');

/** Indicele rândului care se cântă acum (căutare binară). */
export function activeLine(lines, t) {
  let lo = 0, hi = lines.length - 1, r = -1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (lines[mid].t <= t) { r = mid; lo = mid + 1; } else hi = mid - 1; }
  return r;
}

/** Caută pe lrclib.net (gratuit, fără cont). Trimite doar titlul, artistul, albumul și durata. */
export async function fetchOnline(s, signal) {
  const base = 'https://lrclib.net/api/';
  const take = j => j && (j.syncedLyrics || j.plainLyrics) ? { text: j.syncedLyrics || j.plainLyrics, synced: !!j.syncedLyrics, src: 'lrclib' } : null;
  if (s.artist) {
    const q = new URLSearchParams({ track_name: s.title, artist_name: s.artist });
    if (s.album) q.set('album_name', s.album);
    if (s.duration) q.set('duration', String(Math.round(s.duration)));
    const r = await fetch(base + 'get?' + q, { signal });
    if (r.ok) { const got = take(await r.json()); if (got) return got; }
    else if (r.status !== 404) throw new Error('lrclib ' + r.status);
  }
  const q2 = new URLSearchParams({ track_name: s.title });
  if (s.artist) q2.set('artist_name', s.artist);
  const r2 = await fetch(base + 'search?' + q2, { signal });
  if (!r2.ok) throw new Error('lrclib ' + r2.status);
  const arr = (await r2.json()).filter(j => !j.instrumental && (j.syncedLyrics || j.plainLyrics));
  if (!arr.length) return null;
  const score = j => (s.duration && j.duration ? Math.abs(j.duration - s.duration) : 5) - (j.syncedLyrics ? 3 : 0);
  arr.sort((a, b) => score(a) - score(b));
  if (s.duration && arr[0].duration && Math.abs(arr[0].duration - s.duration) > 15) return null; // altă înregistrare
  return take(arr[0]);
}
