// Proba instrumentelor (Studio 2.0) în Edge headless: măsurători pe lanțul de efecte, analiza față de
// ffmpeg/librosa, versuri (inclusiv lrclib.net), egalizator, trecere lină, buclă, comutarea simplu ↔ efecte.
// node test/studio.mjs <url> <dosar muzică> <dosar sintetice (+ .lrc)> <referinte.json> <dosar poze>
import { readdirSync, readFileSync } from 'node:fs';
import { openEdge, sleep } from './cdp.mjs';
const [url, music, sint, refFile, out] = process.argv.slice(2);
const ref = JSON.parse(readFileSync(refFile, 'utf8'));
const { send, ev, until, shot, tap, drag, center, step, errors, close } = await openEdge({ out, watchdog: 420000 });
await send('Page.navigate', { url });
await until('window.lumina && document.querySelector(".tabpane.on .view")');

const files = [...readdirSync(music).map(f => `${music}/${f}`), ...readdirSync(sint).map(f => `${sint}/${f}`)]
  .filter(f => /\.(mp3|m4a|flac|ogg|opus|wav|lrc)$/i.test(f)).map(f => f.replace(/\//g, '\\'));
const nAudio = files.filter(f => !/\.lrc$/i.test(f)).length;

await step('import: melodii + fișier .lrc potrivit după nume', async () => {
  const doc = await send('DOM.getDocument', {});
  const inp = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#picker' });
  await send('DOM.setFileInputFiles', { nodeId: inp.nodeId, files });
  await until(`lumina.lib.songs.size === ${nAudio}`, 60000);
  await until(`[...lumina.lib.songs.values()].some(s => s.name === 'proba-flac.flac' && s.lyr?.src === 'file')`, 15000);
  const t = await ev(`[...lumina.lib.songs.values()].find(s => s.name === 'proba-flac.flac').lyr.text.split('\\n')[2]`);
  if (!t.includes('șoimii')) throw new Error('diacritice stricate: ' + t);
});

await step('măsurători pe lanțul de efecte (OfflineAudioContext)', async () => {
  const r = await ev(`(async () => {
    const { Graph, DEFAULTS } = await import('./studio.js');
    const SR = 44100, N = SR * 2;
    const run = async (st, gen, pitch) => {
      const ctx = new OfflineAudioContext(2, N, SR);
      if (pitch) await ctx.audioWorklet.addModule('pitch-worklet.js');
      const g = new Graph(ctx, { pitch }); g.apply({ ...DEFAULTS, ...st });
      const buf = ctx.createBuffer(2, N, SR); gen(buf.getChannelData(0), buf.getChannelData(1));
      const src = ctx.createBufferSource(); src.buffer = buf; src.connect(g.input); src.start();
      const o = await ctx.startRendering(); return [o.getChannelData(0), o.getChannelData(1)];
    };
    const rms = x => { let s = 0, n = 0; for (let i = x.length >> 1; i < x.length; i++) { s += x[i] * x[i]; n++; } return Math.sqrt(s / n) + 1e-12; };
    const dB = (a, b) => +(20 * Math.log10(rms(a) / rms(b))).toFixed(2);
    const sine = (f, amp = 0.25, both = true) => (L, R) => { for (let i = 0; i < L.length; i++) { const v = amp * Math.sin(2 * Math.PI * f * i / SR); L[i] = v; R[i] = both ? v : 0; } };
    const hz = x => { let c = 0; const a = x.length >> 1; for (let i = a + 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) c++; return +(c / ((x.length - a) / SR)).toFixed(1); };
    const eq6 = [0, 0, 0, 0, 0, 6, 0, 0, 0, 0];
    const b1 = await run({}, sine(1000)), b8 = await run({}, sine(8000)), bL = await run({}, sine(1000, 0.25, false));
    const o = {};
    o.eq1k = dB((await run({ eqOn: true, eq: eq6 }, sine(1000)))[0], b1[0]);
    o.eq8k = dB((await run({ eqOn: true, eq: eq6 }, sine(8000)))[0], b8[0]);
    o.karaokeMijloc = dB((await run({ karaoke: true }, sine(1000)))[0], b1[0]);
    o.karaokeLateral = dB((await run({ karaoke: true }, sine(1000, 0.25, false)))[0], bL[0]);
    const w = await run({ width: 0 }, sine(1000, 0.25, false)); o.latime0_RfataDeL = dB(w[1], w[0]);
    const m = await run({ mono: true }, sine(1000, 0.25, false)); o.mono_RfataDeL = dB(m[1], m[0]);
    const c = await run({ crossfeed: true }, sine(300, 0.25, false)); o.casti_RfataDeL = dB(c[1], c[0]);
    const b = await run({ balance: -1 }, sine(1000)); o.balansStanga_RfataDeL = dB(b[1], b[0]);
    const l = await run({ bass: 12, preamp: 6 }, sine(100, 0.9)); let pk = 0; for (let i = N >> 1; i < N; i++) pk = Math.max(pk, Math.abs(l[0][i])); o.limitatorVarf = +pk.toFixed(3);
    o.transpunere_plus12 = hz((await run({ pitch: 12 }, sine(440), true))[0]);
    o.transpunere_minus5 = hz((await run({ pitch: -5 }, sine(440), true))[0]);
    const bu = (L, R) => { for (let i = 0; i < SR * 0.4; i++) { const v = 0.4 * Math.sin(2 * Math.PI * 500 * i / SR); L[i] = R[i] = v; } };
    const rv = await run({ room: 'biserica', roomMix: 60 }, bu), dry = await run({}, bu);
    o.biserica_coada = dB(rv[0], dry[0]); // după ce sunetul s-a oprit: sala trebuie să mai sune
    return o;
  })()`);
  console.log('   ' + JSON.stringify(r));
  const bad = [];
  const chk = (k, lo, hi) => { if (!(r[k] >= lo && r[k] <= hi)) bad.push(`${k}=${r[k]} (aștept ${lo}…${hi})`); };
  chk('eq1k', 2.3, 4); chk('eq8k', -3.6, -2.2); chk('karaokeMijloc', -200, -30); chk('karaokeLateral', -3, 1);
  chk('latime0_RfataDeL', -0.5, 0.5); chk('mono_RfataDeL', -0.5, 0.5); chk('casti_RfataDeL', -13, -5); chk('balansStanga_RfataDeL', -400, -40);
  chk('limitatorVarf', 0, 1.12); chk('transpunere_plus12', 860, 900); chk('transpunere_minus5', 320, 340); chk('biserica_coada', 30, 400);
  if (bad.length) throw new Error(bad.join('; '));
});

await step('versuri: LRC, text simplu, lrclib.net (pe bune)', async () => {
  const r = await ev(`(async () => {
    const L = await import('./lyrics.js');
    const a = L.parseLyrics('[ar:X]\\n[offset:+500]\\n[00:01.00][00:05.50]Refren <00:01.20>cu cuvinte\\n[00:03.25]Strofă\\n');
    const b = L.parseLyrics('\\n\\nRând unu\\n\\n\\n\\nRând doi\\n');
    const net = await L.fetchOnline({ title: 'Bohemian Rhapsody', artist: 'Queen', album: 'A Night at the Opera', duration: 355 });
    const p = net && L.parseLyrics(net.text);
    return { a: a.lines.map(l => [l.t, l.text]), aSync: a.synced, b: b.lines.map(l => l.text), net: net && { synced: net.synced, rânduri: p.lines.length, primul: p.lines.find(l => l.text)?.text },
      activ: L.activeLine(a.lines, 3), lrc: L.toLRC([{ t: 65.5, text: 'x' }]) };
  })()`);
  console.log('   ' + JSON.stringify(r));
  if (!r.aSync || r.a.length !== 3 || r.a[0][0] !== 0.5 || r.a[0][1] !== 'Refren cu cuvinte' || r.a[1][1] !== 'Strofă' || r.a[2][0] !== 5) throw new Error('LRC citit greșit');
  if (r.b.join('|') !== 'Rând unu||Rând doi') throw new Error('text simplu greșit');
  if (!r.net || !r.net.synced || r.net.rânduri < 30) throw new Error('lrclib: ' + JSON.stringify(r.net));
  if (r.activ !== 1 || r.lrc !== '[01:05.50]x') throw new Error('rând activ / LRC');
});

await step('analiza tuturor melodiilor (tărie, tempo, tonalitate)', async () => {
  await ev(`for (const s of lumina.lib.songs.values()) lumina.analyzer.want(s)`);
  await until('lumina.analyzer.pending === 0', 240000);
  const rows = await ev(`[...lumina.lib.songs.values()].map(s => [s.name, s.an?.lufs, s.an?.bpm, s.an?.key, s.an?.wave?.length, s.anFail || 0])`);
  const bad = [];
  for (const [name, lufs, bpm, key, wl, fail] of rows) {
    const rf = ref[name] || {};
    const dl = lufs != null && rf.lufs != null ? +(lufs - rf.lufs).toFixed(1) : null;
    const beat = /NS050|Aydio|click/.test(name);
    const ratio = bpm && rf.bpm ? bpm / rf.bpm : 0;
    const okBpm = !beat || [1, 2, 0.5, 1.5, 2 / 3].some(k => Math.abs(ratio / k - 1) < 0.04);
    console.log(`   ${name.padEnd(46)} LUFS ${lufs} (ffmpeg ${rf.lufs}, Δ ${dl})  BPM ${bpm} (librosa ${rf.bpm})${okBpm ? '' : ' ✗'}  ${key}  undă ${wl}${fail ? ' EȘUAT' : ''}`);
    if (fail || lufs == null) bad.push(name + ': neanalizată');
    else if (Math.abs(dl) > 1) bad.push(`${name}: tărie Δ ${dl} LU`);
    if (!okBpm) bad.push(`${name}: tempo ${bpm} față de ${rf.bpm}`);
  }
  const click = rows.find(r => r[0] === 'click-128.wav'), am = rows.find(r => r[0] === 'la-minor.wav');
  if (!click || Math.abs(click[2] - 128) > 1) bad.push('click-128: ' + click?.[2]);
  if (!am || am[3] !== 'La minor') bad.push('la-minor: ' + am?.[3]);
  if (bad.length) throw new Error(bad.join('; '));
});

await step('redare + deschid Studio din ecranul de redare', async () => {
  await ev(`(() => { const s = [...lumina.lib.songs.values()].find(x => x.name.startsWith('01-NS050')); const v = lumina.lib; return lumina.player.playList([s.id, ...[...v.songs.keys()].filter(k => k !== s.id)], 0); })()`);
  await until('lumina.player.playing', 15000);
  await tap('#mini .mini-text'); await until('document.body.classList.contains("np-open")'); await sleep(700);
  await tap('#np-studio-btn'); await until('document.querySelector("#overlay .sheet.studio")'); await sleep(600);
  await shot('s01-studio-gol');
});

await step('preset „Bas puternic”: sunetul trece prin efecte', async () => {
  await tap('#overlay [data-preset="bas"]');
  await until('lumina.studio.live && lumina.studio.running && lumina.player.playing', 8000);
  const k = await ev('lumina.studio.g.key'); if (!k.includes('eq')) throw new Error('lanț: ' + k);
  await sleep(500); await shot('s02-egalizator');
});

await step('trag de banda de 1 kHz în sus', async () => {
  const [x, y] = await center('#overlay .eqb[data-i="5"] .eqk');
  await drag(x, y, x, y - 50, 10);
  const r = await ev('[lumina.studio.st.eq[5], lumina.studio.st.preset, lumina.studio.g.bands[5].gain.value]');
  console.log('   1 kHz:', r.join(' | '));
  if (!(r[0] >= 4 && r[1] === 'mine')) throw new Error(JSON.stringify(r));
});

await step('Efecte: Biserică + lărgime', async () => {
  await tap('#overlay .seg [data-tab="fx"]'); await sleep(300);
  await tap('#overlay [data-chip="room"][data-v="biserica"]'); await sleep(400);
  const k = await ev('lumina.studio.g.key'); if (!k.includes('room')) throw new Error('lanț: ' + k);
  await shot('s03-efecte');
});

await step('Redare: viteză 1,25× și transpunere +2', async () => {
  await tap('#overlay .seg [data-tab="play"]'); await sleep(300);
  await tap('#overlay [data-chip="speed"][data-v="1.25"]'); await sleep(200);
  await tap('#overlay [data-do="pitch+"]'); await tap('#overlay [data-do="pitch+"]');
  await until('lumina.studio.pitchReady && lumina.studio.g.key.includes("pitch")', 8000);
  const r = await ev('[lumina.player.au.playbackRate, lumina.studio.st.pitch, lumina.studio.g.pitchNode.parameters.get("ratio").value.toFixed(3)]');
  console.log('   viteză/ton/raport:', r.join(' | '));
  if (r[0] !== 1.25 || r[1] !== 2) throw new Error(JSON.stringify(r));
  await shot('s04-redare');
});

await step('buclă A–B', async () => {
  await ev('lumina.player.seek(20)'); await sleep(400);
  await tap('#overlay [data-do="ab-a"]');
  await ev('lumina.player.seek(23.5)'); await sleep(300);
  await tap('#overlay [data-do="ab-b"]');
  const ab = await ev('lumina.player.ab'); if (!ab || ab.b == null) throw new Error('fără buclă');
  await sleep(4500);
  const t = await ev('lumina.player.time');
  console.log(`   A ${ab.a.toFixed(1)} B ${ab.b.toFixed(1)}, după 4,5 s: ${t.toFixed(1)}`);
  if (!(t >= ab.a - 0.2 && t <= ab.b + 0.4)) throw new Error('a ieșit din buclă: ' + t);
  await tap('#overlay [data-do="ab-clear"]');
  await ev('lumina.studio.set({ speed: 1, pitch: 0, room: "off" })');
});

await step('trecere lină de 4 s între melodii', async () => {
  await ev('lumina.studio.set({ crossfade: 4 })');
  await until('lumina.player.pre && lumina.player.pre.id === lumina.player.queue[lumina.player.idx + 1]', 10000);
  const a = await ev('lumina.player.current.id'), deckA = await ev('lumina.player.au.id');
  await ev('lumina.player.seek(lumina.player.duration - 6)');
  await until(`lumina.player.xf && lumina.player.current.id !== "${a}"`, 9000);
  const both = await ev('[!lumina.player.xf.old.paused, !lumina.player.au.paused, lumina.player.xf.old.id, lumina.player.au.id]');
  console.log('   în timpul trecerii (vechea cântă, noua cântă, elemente):', both.join(' | '));
  if (!both[0] || !both[1] || both[2] === both[3]) throw new Error('nu se suprapun');
  await until('!lumina.player.xf', 8000);
  const after = await ev(`[lumina.player.au.id, document.getElementById("${deckA}").paused, lumina.player.playing]`);
  if (after[0] === deckA || !after[1] || !after[2]) throw new Error('după trecere: ' + after);
  await ev('lumina.studio.set({ crossfade: 0 })');
});

await step('Info: vizualizator „Cerc” + analiza melodiei', async () => {
  await tap('#overlay .seg [data-tab="info"]'); await sleep(300);
  await tap('#overlay [data-chip="viz"][data-v="cerc"]'); await sleep(300);
  await shot('s05-info');
  await tap('#overlay .sheet-cancel'); await sleep(900);
  await until('document.querySelector("#np").classList.contains("viz-cerc")');
  await ev(`lumina.analyzer.want(lumina.player.current, true)`); await until('lumina.player.current.an', 30000);
  await sleep(1500);
  const painted = await ev(`(() => { const c = document.querySelector('.np-viz'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; })()`);
  const wavy = await ev('document.querySelector("#np-scrub").classList.contains("wavy")');
  console.log('   pixeli desenați de vizualizator:', painted, '· bara ca undă:', wavy);
  if (painted < 500) throw new Error('vizualizatorul nu desenează');
  if (!wavy) throw new Error('bara nu e undă');
  await shot('s06-cerc-unda');
  await ev('lumina.studio.set({ viz: "bare" })'); await sleep(1200); await shot('s06b-bare');
  await ev('lumina.studio.set({ viz: "off" })');
});

await step('comutare: ecran blocat → sunet simplu, deblocat → efecte (simulat)', async () => {
  const r = await ev(`(async () => {
    const st = lumina.studio, p = lumina.player; st.isIOS = true;
    const t0 = p.time;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 1500));
    const hid = [p.au === st.plain, p.playing, +(p.time - t0).toFixed(1)];
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise(r => setTimeout(r, 1500));
    const vis = [st.live, p.playing, +(p.time - t0).toFixed(1)];
    st.isIOS = false; delete document.hidden;
    return { hid, vis };
  })()`);
  console.log('   blocat [simplu, cântă, Δt]:', r.hid.join(' | '), '· deblocat [efecte, cântă, Δt]:', r.vis.join(' | '));
  if (!r.hid[0] || !r.hid[1] || r.hid[2] < 0.5 || r.hid[2] > 3) throw new Error('la blocare');
  if (!r.vis[0] || !r.vis[1] || r.vis[2] < r.hid[2]) throw new Error('la deblocare');
});

await step('comutatorul Studio oprește/pornește efectele', async () => {
  await ev('lumina.studio.set({ on: false })'); await until('lumina.player.au === lumina.studio.plain && lumina.player.playing', 5000);
  await ev('lumina.studio.set({ on: true })'); await until('lumina.studio.live && lumina.player.playing', 5000);
});

await step('„Următoarea” imediat după comutare: cântă melodia nouă, nu cea veche', async () => {
  const r = await ev(`(async () => {
    const st = lumina.studio, p = lumina.player;
    st.set({ on: false }); await p.next();
    await new Promise(r => setTimeout(r, 1800));
    const ok1 = [p.au === st.plain, p.playing, p.au.src === p.url, p.current.id === p.queue[p.idx]];
    st.set({ on: true }); await p.next();
    await new Promise(r => setTimeout(r, 1800));
    return { simplu: ok1, efecte: [st.live, p.playing, p.au.src === p.url] };
  })()`);
  console.log('   ' + JSON.stringify(r));
  if (r.simplu.includes(false) || r.efecte.includes(false)) throw new Error('melodia greșită sau oprită');
});

await step('volum egal + stingere la somn', async () => {
  const r = await ev(`(async () => {
    const st = lumina.studio, p = lumina.player, { normGain } = await import('./studio.js');
    st.set({ normalize: true }); await new Promise(r => setTimeout(r, 400));
    const want = Math.pow(10, normGain(p.current) / 20), got = st.deckNodes.get(p.au).norm.gain.value;
    p.sleepAt = Date.now() + 12000; await new Promise(r => setTimeout(r, 1200));
    const fade = st.g.fade.gain.value;
    p.setSleep(0); await new Promise(r => setTimeout(r, 1500));
    return { want: +want.toFixed(3), got: +got.toFixed(3), fade: +fade.toFixed(2), back: +st.g.fade.gain.value.toFixed(2) };
  })()`);
  console.log('   ' + JSON.stringify(r));
  if (Math.abs(r.want - r.got) > 0.02) throw new Error('nivelare');
  if (!(r.fade < 0.6) || r.back < 0.95) throw new Error('stingere');
  await ev('lumina.studio.set({ normalize: false })');
});

await step('versuri sincronizate în ecranul de redare', async () => {
  await ev(`(() => { const s = [...lumina.lib.songs.values()].find(x => x.name === 'proba-flac.flac'); return lumina.player.playList([s.id], 0); })()`);
  await until('lumina.player.playing', 10000);
  await tap('#np-lyrics-btn');
  await until('document.querySelectorAll(".npl-list.synced .lyl").length === 6', 8000);
  await ev('lumina.player.seek(8.4)'); await sleep(1200);
  const on = await ev('document.querySelector(".lyl.on")?.textContent');
  console.log('   rândul aprins la 8,4 s:', on);
  if (on !== 'Al treilea rând') throw new Error('rând greșit: ' + on);
  await shot('s07-versuri');
  await tap('.lyl[data-i="1"]'); await sleep(300);
  const t = await ev('lumina.player.time'); if (!(t >= 2.9 && t <= 4.4)) throw new Error('atingerea pe rând nu a derulat: ' + t);
});

await step('melodie fără versuri: ecranul gol cu butoane', async () => {
  await ev(`(() => { const s = [...lumina.lib.songs.values()].find(x => x.name === 'proba-opus.opus'); return lumina.player.playList([s.id], 0); })()`);
  await until('document.querySelector(".npl-empty [data-l=net]")', 8000);
  await shot('s08-fara-versuri');
  await tap('#np-lyrics-btn');
});

await step('Detalii și analiză din meniul melodiei', async () => {
  await tap('#np-more'); await sleep(400);
  await ev(`[...document.querySelectorAll('.sheet-item')].find(b => b.textContent.includes('Detalii')).click()`); await sleep(700);
  await until('document.querySelector(".sheet.info .kv")');
  await shot('s09-detalii');
  await ev(`document.querySelector('.sheet.info .sheet-cancel').click()`); await sleep(500);
});

await step('ecran luminos: panoul Studio', async () => {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await tap('#np-studio-btn'); await sleep(700); await tap('#overlay .seg [data-tab="eq"]'); await sleep(400);
  await shot('s10-luminos');
});

console.log(errors.length ? `\n${errors.length} PROBLEME:\n- ` + errors.join('\n- ') : '\nTOATE PROBELE STUDIO AU MERS');
close();
process.exit(errors.length ? 1 : 0);
