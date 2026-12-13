// Probă cap-coadă în Edge headless (CDP): import real, redare, ecrane, poze.
// node test/e2e.mjs <url> <dosar muzică> <dosar poze>
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, readdirSync, mkdirSync } from 'node:fs';
const [url, music, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const port = 9400 + Math.floor(Math.random() * 400);
const prof = `${process.env.TEMP}/lumina-e2e-${port}`;
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ['--headless=new', '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
const killTree = () => { try { spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} };
const sleep = t => new Promise(r => setTimeout(r, t));
const send0 = () => {}; setTimeout(() => { console.log('BLOCAT — oprire forțată'); try { killTree(); } catch {} process.exit(2); }, 200000).unref?.();
let targets;
for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {} await sleep(200); }
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pending = new Map(); const errors = [];
const send = (method, params = {}) => new Promise(res => { const my = ++id; pending.set(my, res); ws.send(JSON.stringify({ id: my, method, params })); setTimeout(() => { if (pending.has(my)) { pending.delete(my); console.log('  (fără răspuns la', method + ')'); res({}); } }, 15000); });
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m.error); pending.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) { const t = m.params.args.map(a => a.value ?? a.description).join(' '); console.log('CONSOLA', m.params.type, t); if (m.params.type === 'error') errors.push(t); }
  if (m.method === 'Runtime.exceptionThrown') { const t = m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text; console.log('EXCEPȚIE', t); errors.push(t); }
};
await send('Runtime.enable'); await send('Page.enable'); await send('DOM.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expr + ' → ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result?.value; };
const until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(`!!(${expr})`)) return true; } catch {} await sleep(250); } throw new Error('TIMEOUT: ' + expr); };
const shot = async name => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${out}/${name}.png`, Buffer.from(s.data, 'base64')); console.log('  poză', name); };
const tap = async sel => { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`); if (!r) throw new Error('lipsește ' + sel); const [x, y] = r;
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(40); await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(350); };
const drag = async (x0, y0, x1, y1, steps = 12) => { await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] }); for (let i = 1; i <= steps; i++) { await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps }] }); await sleep(16); } await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(700); };
const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { console.log('✗', name, '—', e.message); errors.push(name + ': ' + e.message); } };

// Chromium headless nu confirmă atingerile simulate dacă pagina nu produce cadre → un rAF permanent (doar în probă)
if (!process.env.FARA_KEEPALIVE) await send('Page.addScriptToEvaluateOnNewDocument', { source: '(function f(){ requestAnimationFrame(f); document.documentElement && document.documentElement.style.setProperty("--ka", Math.random()); })()' });
await send('Page.navigate', { url });
await until('window.lumina && document.querySelector(".tabpane.on .view")');
await shot('01-gol');
await step('import fișiere reale', async () => {
  const doc = await send('DOM.getDocument', {});
  const inp = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#picker' });
  const files = readdirSync(music).filter(f => /\.(mp3|m4a|flac|ogg|opus|wav)$/i.test(f)).map(f => `${music}/${f}`.replace(/\//g, '\\'));
  await send('DOM.setFileInputFiles', { nodeId: inp.nodeId, files });
  await until(`lumina.lib.songs.size === ${files.length}`, 60000);
  await sleep(1200);
});
await shot('02-melodii');
await step('date corecte în bibliotecă', async () => {
  const r = await ev(`[...lumina.lib.songs.values()].map(s => [s.title, s.artist, s.album, Math.round(s.duration), !!s.artId, s.color]).sort()`);
  console.log(r.map(x => '   ' + x.join(' | ')).join('\n'));
  if (r.some(x => !x[3])) throw new Error('durată lipsă');
  const arts = await ev(`[...new Set([...lumina.lib.songs.values()].map(s=>s.artId).filter(Boolean))].length`);
  console.log('   coperte unice:', arts);
});
await step('redare din listă', async () => {
  await tap('.tabpane.on .row.song[data-i="2"]');
  await until('lumina.player.playing && document.querySelector("#au").currentTime > 0.5', 15000);
  const t = await ev('[lumina.player.current.title, document.querySelector("#au").currentTime.toFixed(1)]'); console.log('   cântă:', t.join(' @ '));
});
await shot('03-mini');
await step('următoarea e pregătită din timp și pornește singură la final', async () => {
  await until('lumina.player.pre && lumina.player.pre.id === lumina.player.queue[lumina.player.idx + 1]', 8000);
  const a = await ev('lumina.player.current.id');
  await ev('lumina.player.seek(lumina.player.duration - 0.6)');
  await until(`lumina.player.current.id !== "${a}" && lumina.player.playing && document.querySelector('#au').currentTime > 0.2`, 10000);
  console.log('   a trecut singură la:', await ev('lumina.player.current.title'));
});
await step('fișier lipsă: se oprește melodia veche și trece mai departe', async () => {
  const r = await ev(`(async () => { const p = lumina.player; const bad = p.queue[p.idx + 1]; p._dropPre();
    await new Promise((res, rej) => { const o = indexedDB.open('lumina'); o.onsuccess = () => { const tx = o.result.transaction('files', 'readwrite'); tx.objectStore('files').delete(bad); tx.oncomplete = res; tx.onerror = rej; }; });
    return bad; })()`);
  await ev('lumina.player.next()');
  await until(`lumina.player.current.id !== "${r}" && lumina.player.playing`, 10000);
  console.log('   a sărit peste fișierul lipsă, cântă:', await ev('lumina.player.current.title'));
});
await step('deschide ecranul de redare', async () => { await tap('#mini .mini-text'); await until('document.body.classList.contains("np-open")'); await sleep(900); });
await shot('04-np');
await step('următoarea / anterioara', async () => {
  const a = await ev('lumina.player.current.id'); await tap('#np-next'); await until(`lumina.player.current.id !== "${a}" && lumina.player.playing`);
  await tap('#np-prev'); await until(`lumina.player.current.id === "${a}"`);
});
await step('pauză', async () => { await tap('#np-play'); await until('!lumina.player.playing'); await sleep(900); });
await shot('05-np-pauza');
await step('fundalul colorat după copertă', async () => {
  await ev('lumina.player.jump(lumina.player.queue.findIndex(id => lumina.lib.songs.get(id).artId))');
  await until('lumina.player.current.artId && [...document.querySelectorAll(".np-bg img.on")].some(i => i.src.startsWith("data:image/jpeg"))', 8000);
  await sleep(1300); await shot('05b-np-coperta'); await ev('lumina.player.pause()');
});
await step('derulare pe bară', async () => {
  const r = await ev(`(() => { const b = document.querySelector('#np-scrub .bar').getBoundingClientRect(); return [b.x, b.y + b.height / 2, b.width]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r[0] + r[2] * 0.5, y: r[1], button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r[0] + r[2] * 0.5, y: r[1], button: 'left', clickCount: 1 });
  await sleep(300);
  const t = await ev('[lumina.player.time, lumina.player.duration]'); console.log('   timp', t[0].toFixed(1), 'din', t[1].toFixed(1));
  if (Math.abs(t[0] / t[1] - 0.5) > 0.05) throw new Error('nu a sărit la mijloc');
});
await step('coada „Urmează”', async () => { await tap('#np-queue-btn'); await sleep(700); const n = await ev('document.querySelectorAll(".npq-list .qrow").length'); console.log('   rânduri în coadă:', n); });
await shot('06-coada');
await step('amestecare + repetare', async () => { await tap('#np-shuffle'); await tap('#np-repeat'); const r = await ev('[lumina.player.shuffle, lumina.player.repeat, lumina.player.queue.length]'); if (!r[0] || r[1] !== 'all') throw new Error(JSON.stringify(r)); await tap('#np-queue-btn'); });
await step('închide prin tragere în jos', async () => { await drag(195, 300, 195, 700); await until('!document.body.classList.contains("np-open")'); });
await step('tabul Albume + album', async () => { await tap('#tabs [data-tab="albums"]'); await sleep(400); await shot('07-albume'); await tap('.tabpane.on .card'); await sleep(800); });
await shot('08-album');
await step('înapoi prin glisare de la margine', async () => { await drag(5, 400, 330, 400); await until('document.querySelectorAll(".tabpane.on .view").length === 1'); });
await step('Artiști', async () => { await tap('#tabs [data-tab="artists"]'); await sleep(400); });
await shot('09-artisti');
await step('playlist nou + adaugă', async () => {
  await tap('#tabs [data-tab="songs"]'); await tap('.tabpane.on .row.song .row-more'); await sleep(500); await shot('10-meniu');
  await ev(`[...document.querySelectorAll('.sheet-item')].find(b => b.textContent.includes('playlist')).click()`); await sleep(500);
  await ev(`document.querySelector('.sheet-item').click()`); await sleep(500);
  await ev(`(() => { const i = document.querySelector('.dialog input'); i.value = 'Seara'; document.querySelector('.dialog .o').click(); })()`);
  await until('[...lumina.lib.playlists.values()].some(p => p.name === "Seara" && p.ids.length === 1)');
  await tap('#tabs [data-tab="playlists"]'); await sleep(500);
});
await shot('11-playlisturi');
await step('căutare cu diacritice', async () => {
  await tap('#tabs [data-tab="search"]');
  await ev(`(() => { const i = document.querySelector('.tabpane.on input'); i.value = 'soimii'; i.dispatchEvent(new Event('input')); })()`); await sleep(400);
  const n = await ev('document.querySelectorAll(".tabpane.on .results .row.song").length'); console.log('   rezultate „soimii”:', n); if (n < 3) throw new Error('prea puține');
});
await shot('12-cautare');
await step('repornire: biblioteca și coada rămân', async () => {
  const before = await ev('[lumina.lib.songs.size, lumina.player.current?.id]');
  await send('Page.reload', {}); await until('window.lumina && document.querySelector(".tabpane.on .view")');
  await sleep(800);
  const after = await ev('[lumina.lib.songs.size, lumina.player.current?.id, !document.querySelector("#mini").classList.contains("hidden")]');
  console.log('   înainte', before, 'după', after);
  if (after[0] !== before[0] || after[1] !== before[1] || !after[2]) throw new Error('nu s-a păstrat');
});
await step('service worker activ', async () => { await until('navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(r => !!r.active)', 10000); });
await step('ecran luminos', async () => {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await tap('#tabs [data-tab="songs"]'); await sleep(500);
});
await shot('13-luminos');
await step('ștergere melodie', async () => {
  const n = await ev('lumina.lib.songs.size');
  await tap('.tabpane.on .row.song .row-more'); await sleep(400);
  await ev(`[...document.querySelectorAll('.sheet-item')].find(b => b.textContent.includes('Șterge')).click()`); await sleep(500);
  await ev(`document.querySelector('.dialog .o').click()`);
  await until(`lumina.lib.songs.size === ${n - 1}`);
});
console.log(errors.length ? `\n${errors.length} PROBLEME:\n- ` + errors.join('\n- ') : '\nTOATE PAȘII AU MERS');
ws.close(); killTree();
process.exit(errors.length ? 1 : 0);
