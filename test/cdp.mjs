// Uneltele comune ale probelor: Edge headless pe CDP, cu emulare de iPhone (atingeri, 390×844).
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

export const sleep = t => new Promise(r => setTimeout(r, t));

export async function openEdge({ out, watchdog = 200000 }) {
  mkdirSync(out, { recursive: true });
  const port = 9400 + Math.floor(Math.random() * 400);
  const prof = `${process.env.TEMP}/lumina-e2e-${port}`;
  const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    ['--headless=new', '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--remote-debugging-port=${port}`, `--user-data-dir=${prof}`, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
  // edge.kill() lasă în viață procesele-copil → se oprește tot arborele, după PID-ul nostru
  const killTree = () => { try { spawnSync('taskkill', ['/PID', String(edge.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} };
  setTimeout(() => { console.log('BLOCAT — oprire forțată'); killTree(); process.exit(2); }, watchdog).unref?.();
  let targets;
  for (let i = 0; i < 60; i++) { try { targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); if (targets.length) break; } catch {} await sleep(200); }
  const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise(r => (ws.onopen = r));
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
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(expr.slice(0, 120) + ' → ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await ev(`!!(${expr})`)) return true; } catch {} await sleep(250); } throw new Error('TIMEOUT: ' + expr); };
  const shot = async name => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${out}/${name}.png`, Buffer.from(s.data, 'base64')); console.log('  poză', name); };
  const touch = async (type, x, y) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const center = async sel => { const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`); if (!r) throw new Error('lipsește ' + sel); return r; };
  const tap = async sel => { const [x, y] = await center(sel); await touch('touchStart', x, y); await sleep(40); await touch('touchEnd'); await sleep(350); };
  const drag = async (x0, y0, x1, y1, steps = 12) => { await touch('touchStart', x0, y0); for (let i = 1; i <= steps; i++) { await touch('touchMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await sleep(16); } await touch('touchEnd'); await sleep(700); };
  const step = async (name, fn) => { try { await fn(); console.log('✓', name); } catch (e) { console.log('✗', name, '—', e.message); errors.push(name + ': ' + e.message); } };
  // Chromium headless nu confirmă atingerile simulate dacă pagina nu produce cadre → un rAF permanent (doar în probă)
  if (!process.env.FARA_KEEPALIVE) await send('Page.addScriptToEvaluateOnNewDocument', { source: '(function f(){ requestAnimationFrame(f); document.documentElement && document.documentElement.style.setProperty("--ka", Math.random()); })()' });
  const close = () => { try { ws.close(); } catch {} killTree(); };
  return { send, ev, until, shot, tap, drag, touch, center, step, errors, close };
}
