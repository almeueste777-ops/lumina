// Interfața instrumentelor: panoul Studio, versurile, vizualizatorul, unda din bara de timp, detaliile melodiei.
import { BANDS, BAND_LABELS, PRESETS, ROOMS, normGain, needsFx } from './studio.js';
import { parseLyrics, toLRC, stamp, activeLine, fetchOnline } from './lyrics.js';
import { quality, isLossless } from './analysis.js';
import { readTags } from './tags.js';

export function initPanel(d) {
  const { player, studio, analyzer, $, $$, esc, fmt, I, toast, np, settings } = d;
  const S = () => studio.st;
  const overlay = $('#overlay');
  const dpr = () => Math.min(3, window.devicePixelRatio || 1);
  const num = (v, dec = 1) => (Math.round(v * 10 ** dec) / 10 ** dec).toString().replace('.', ',');
  const dB = v => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v)) + ' dB';
  const FMT = {
    preamp: dB, bass: dB, treble: dB,
    width: v => (v === 100 ? 'Normal' : v + ' %'),
    roomMix: v => v + ' %',
    balance: v => (Math.abs(v) < 0.01 ? 'La mijloc' : (v < 0 ? 'Stânga ' : 'Dreapta ') + Math.round(Math.abs(v) * 100) + ' %'),
    speed: v => num(v, 2) + '×',
    crossfade: v => (v ? v + ' s' : 'Oprită'),
  };
  const semis = v => (v === 0 ? 'Tonul original' : (v > 0 ? '+' : '−') + Math.abs(v) + (Math.abs(v) === 1 ? ' semiton' : ' semitonuri'));

  /* ================= Panoul Studio ================= */
  const TABS = [['eq', 'Egalizator'], ['fx', 'Efecte'], ['play', 'Redare'], ['info', 'Info']];
  let tab = localStorage.getItem('lumina.studioTab') || 'eq';
  let isOpen = false;
  // cât trage de un glisor, panoul nu se reface (glisorul ar dispărea de sub deget)
  const dragging = () => !!overlay.querySelector('.studio .rng.active, .studio .eqb.active');

  const activeNames = st => {
    const n = [];
    if (st.eqOn) n.push('Egalizator'); if (st.bass || st.treble) n.push('Bas/Înalte');
    if (st.room !== 'off') n.push(ROOMS[st.room]?.name); if (st.width !== 100 && !st.mono) n.push('Lărgime');
    if (st.crossfeed) n.push('Căști'); if (st.balance) n.push('Balans'); if (st.mono) n.push('Mono');
    if (st.karaoke) n.push('Karaoke'); if (st.night) n.push('Noapte'); if (st.normalize) n.push('Volum egal');
    if (st.pitch) n.push('Transpunere'); if (st.crossfade) n.push('Trecere lină'); if (st.viz !== 'off') n.push('Vizualizator');
    return n.filter(Boolean);
  };
  function status() {
    const st = S();
    if (!studio.ok) return 'Browserul acesta nu are Web Audio — merg doar viteza și bucla.';
    if (!st.on) return 'Oprit: se aude sunetul original';
    if (!needsFx(st)) return st.speed !== 1 ? `Viteză ${FMT.speed(st.speed)} · fără efecte` : 'Nimic pornit: sunet original';
    if (studio.live && studio.running) return 'Activ: ' + activeNames(st).join(' · ');
    if (!player.current) return 'Pornește o melodie ca să auzi efectele';
    return 'Apasă ▶ ca să pornească efectele';
  }

  const sw = (k, label, sub = '') => `<div class="st-row sw"><div class="st-lab"><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div><button class="switch ${S()[k] ? 'on' : ''}" data-sw="${k}" aria-label="${esc(label)}"></button></div>`;
  const rng = (k, label, min, max, step, mid = null, sub = '') => `<div class="st-row"><div class="st-lab"><span>${label}</span><b data-val="${k}">${FMT[k](S()[k])}</b></div>${sub ? `<small class="st-sub">${sub}</small>` : ''}<div class="rng" data-k="${k}" data-min="${min}" data-max="${max}" data-step="${step}" ${mid != null ? `data-mid="${mid}"` : ''}><div class="rng-t"><i></i></div><div class="rng-k"></div></div></div>`;
  const chips = (k, opts) => `<div class="chips">${opts.map(([v, l]) => `<button class="chip ${S()[k] === v ? 'on' : ''}" data-chip="${k}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;

  function body() {
    const st = S();
    if (tab === 'eq') {
      return `${sw('eqOn', 'Egalizator cu 10 benzi')}
        <div class="eq-wrap ${st.eqOn ? '' : 'off'}"><canvas class="eq-curve"></canvas><div class="eqbands">${BANDS.map((f, i) => `<div class="eqb" data-i="${i}"><div class="eqv">${num(st.eq[i])}</div><div class="eqt"><i></i><div class="eqk"></div></div><span>${BAND_LABELS[i]}</span></div>`).join('')}</div></div>
        <div class="chips scroll presets">${presetChips()}</div>
        ${rng('bass', 'Bas', -12, 12, 1, 0)}${rng('treble', 'Înalte', -12, 12, 1, 0)}${rng('preamp', 'Preamplificare', -12, 6, 0.5, 0, 'Limitatorul împiedică distorsiunea, oricât ai urca.')}`;
    }
    if (tab === 'fx') {
      return `<div class="st-title">Acustica încăperii</div>${chips('room', Object.entries(ROOMS).map(([k, r]) => [k, r.name]))}
        ${st.room !== 'off' ? rng('roomMix', 'Cât de mult', 0, 100, 5) : ''}
        <div class="st-title">Spațiu</div>
        ${rng('width', 'Lărgime stereo', 0, 200, 5, 100)}
        ${sw('crossfeed', 'Sunet natural în căști', 'Ca din boxe: urechile aud puțin și din celălalt canal')}
        ${rng('balance', 'Balans', -1, 1, 0.05, 0)}
        ${sw('mono', 'Mono', 'Același sunet în ambele urechi')}
        <div class="st-title">Altele</div>
        ${sw('karaoke', 'Karaoke (fără voce)', 'Scoate ce e la mijloc, de obicei vocea; nu merge la toate melodiile')}
        ${sw('night', 'Mod de noapte', 'Părțile tari mai încet, cele încete mai tare')}`;
    }
    if (tab === 'play') {
      const ab = player.ab;
      return `<div class="st-title">Viteză</div>${chips('speed', [[0.5, '0,5×'], [0.75, '0,75×'], [1, '1×'], [1.25, '1,25×'], [1.5, '1,5×'], [2, '2×']])}
        ${rng('speed', 'Fină', 0.5, 2, 0.05, 1)}${sw('keepPitch', 'Păstrează tonul', 'Oprit: ca la pick-up, tonul urcă odată cu viteza')}
        <div class="st-title">Transpunere</div>
        <div class="st-row stepper"><button class="stp" data-do="pitch-">${I.minus}</button><div class="stv"><b>${semis(st.pitch)}</b><small>${st.pitch ? 'Viteza rămâne aceeași' : 'Urcă sau coboară tonul, ca să-ți vină în voce'}</small></div><button class="stp" data-do="pitch+">${I.plus}</button></div>
        <div class="st-title">Buclă A–B</div>
        <div class="st-row ab"><button class="pillb ${ab ? 'on' : ''}" data-do="ab-a">A ${ab ? fmt(ab.a) : ''}</button><button class="pillb ${ab?.b != null ? 'on' : ''}" data-do="ab-b">B ${ab?.b != null ? fmt(ab.b) : ''}</button><button class="pillb" data-do="ab-clear" ${ab ? '' : 'disabled'}>Oprește</button></div>
        <small class="st-sub">Apasă A la începutul bucății, B la sfârșit: se repetă până o oprești.</small>
        <div class="st-title">Între melodii</div>
        ${rng('crossfade', 'Trecere lină', 0, 12, 1)}
        ${sw('normalize', 'Volum egal', volSub())}
        ${sw('sleepFade', 'Stingere lină la somn', 'Ultimele 30 de secunde scad încet, înainte de oprire')}`;
    }
    const s = player.current;
    return `<div class="st-title">Vizualizator</div>${chips('viz', [['off', 'Fără'], ['bare', 'Bare'], ['unda', 'Undă'], ['cerc', 'Cerc']])}
      ${sw('wave', 'Bara de timp ca undă', 'Se vede după ce melodia e analizată')}
      ${s ? `<div class="st-title">Melodia aceasta</div>${infoRows(s)}` : ''}
      <div class="st-title">Biblioteca</div>${libRow()}`;
  }
  function volSub() {
    const s = player.current;
    if (!s) return 'Toate melodiile la aceeași tărie, ca Sound Check';
    if (s.an || s.rg != null) return `Melodia aceasta: ${dB(normGain(s))}`;
    return 'Melodia aceasta nu e încă analizată';
  }
  function infoRows(s) {
    const a = s.an;
    const row = (l, v) => `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
    let h = row('Format', esc(quality(s))) + row('Mărime', (s.size / 1e6).toFixed(1).replace('.', ',') + ' MB') + row('Durată', fmt(s.duration || 0));
    if (a) {
      h += row('Tempo', a.bpm ? `${a.bpm} BPM` : '—') + row('Tonalitate', a.key ? `${esc(a.key)}${a.keyConf < 0.5 ? ' <small>(aprox.)</small>' : ''}` : '—') +
        row('Tărie (loudness)', `${num(a.lufs)} LUFS`) + row('Vârf', `${num(a.peak)} dBFS`) + row('Volum egal ar aplica', dB(normGain(s)));
    } else if (s.rg != null) h += row('ReplayGain', dB(s.rg));
    if (!a) {
      const busy = analyzer.cur === s.id || analyzer.q.includes(s.id);
      h += s.anFail ? `<div class="kv"><span>Analiza nu a mers pentru fișierul acesta.</span></div>` :
        `<button class="pillb wide" data-do="analyze-now" ${busy ? 'disabled' : ''}>${busy ? 'Se analizează…' : 'Analizează acum (tempo, tonalitate, tărie)'}</button>`;
    }
    return `<div class="kvs">${h}</div>`;
  }
  function libRow() {
    const all = [...d.lib.songs.values()], done = all.filter(s => s.an).length, left = all.filter(s => analyzer.need(s)).length;
    return `<div class="kvs"><div class="kv"><span>Analizate</span><b>${done} din ${all.length}</b></div>
      ${left ? `<button class="pillb wide" data-do="analyze-all" ${analyzer.pending > 1 ? 'disabled' : ''}>${analyzer.pending > 1 ? `Se analizează… mai sunt ${analyzer.pending}` : `Analizează toată biblioteca (${left})`}</button>` : ''}</div>
      <small class="st-sub">Analiza se face doar pe telefon, cât ecranul e deschis. Durează câteva secunde pe melodie.</small>`;
  }

  function openStudio(t) {
    if (t) tab = t;
    const foot = studio.isIOS ? '<div class="st-foot">Pe iPhone efectele merg cât ecranul e aprins. Când blochezi ecranul, muzica merge mai departe fără efecte; revin când îl deschizi.</div>' : '';
    d.openOverlay(`<div class="sheet studio"><div class="sheet-card">
      <div class="st-head"><div class="grabber"></div><div class="st-ht"><div class="t">${I.sliders}<span>Studio</span></div><div class="s" id="st-status">${esc(status())}</div></div><button class="switch ${S().on ? 'on' : ''}" data-sw="on" aria-label="Studio pornit"></button></div>
      <div class="seg">${TABS.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="st-body"></div>${foot}</div><button class="sheet-cancel">Gata</button></div>`, () => { isOpen = false; });
    isOpen = true;
    const sh = $('.sheet', overlay);
    $('.sheet-cancel', sh).onclick = () => d.closeOverlay(null);
    renderBody();
    sh.addEventListener('click', onClick);
    sh.addEventListener('pointerdown', onDown);
    // trage de capul foii în jos = închide
    const head = $('.st-head', sh); let y0 = null, dy = 0;
    head.addEventListener('touchstart', e => { if (e.target.closest('.switch')) return; y0 = e.touches[0].clientY; dy = 0; }, { passive: true });
    head.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.classList.add('drag'); sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
    head.addEventListener('touchend', () => { if (y0 == null) return; y0 = null; sh.classList.remove('drag'); sh.style.transform = ''; if (dy > 90) d.closeOverlay(null); });
  }
  function renderBody() {
    if (!isOpen) return;
    const b = $('.studio .st-body', overlay); if (!b) return;
    const top = b.scrollTop;
    b.innerHTML = body();
    b.scrollTop = top;
    $$('.rng', b).forEach(paintRng);
    if (tab === 'eq') { paintEq(); drawCurve(); }
    $$('.studio .seg button', overlay).forEach(x => x.classList.toggle('on', x.dataset.tab === tab));
    refreshHead();
  }
  function refreshHead() {
    if (!isOpen) return;
    const s = $('#st-status'); if (s) s.textContent = status();
    const m = $('.studio [data-sw="on"]', overlay); if (m) m.classList.toggle('on', S().on);
  }
  function onClick(e) {
    const t = e.target;
    const tb = t.closest('[data-tab]'); if (tb) { tab = tb.dataset.tab; localStorage.setItem('lumina.studioTab', tab); $('.studio .st-body', overlay).scrollTop = 0; renderBody(); return; }
    const s = t.closest('[data-sw]'); if (s) { const k = s.dataset.sw; studio.set({ [k]: !S()[k] }); s.classList.toggle('on', S()[k]); if (k !== 'on') renderBody(); else refreshHead(); return; }
    const c = t.closest('[data-chip]'); if (c) { const k = c.dataset.chip, raw = c.dataset.v, v = isNaN(+raw) ? raw : +raw; studio.set({ [k]: v }); renderBody(); return; }
    const p = t.closest('[data-preset]'); if (p) {
      const id = p.dataset.preset, pr = PRESETS.find(x => x.id === id);
      const eq = id === 'mine' ? S().custom.slice() : pr.g.slice();
      studio.set({ eqOn: true, preset: id, eq }); renderBody(); return;
    }
    const a = t.closest('[data-do]'); if (!a) return;
    const st = S();
    switch (a.dataset.do) {
      case 'pitch-': case 'pitch+': {
        const v = Math.max(-12, Math.min(12, st.pitch + (a.dataset.do === 'pitch+' ? 1 : -1)));
        studio.set({ pitch: v }); renderBody();
        if (v && studio.ctx && !studio.pitchReady) setTimeout(() => { if (!studio.pitchReady) toast('Transpunerea nu merge în browserul acesta', 2600, I.close); }, 2500);
        break;
      }
      case 'ab-a': if (!player.current) break; player.setAB({ a: player.time, b: null }); renderBody(); break;
      case 'ab-b': {
        const ab = player.ab; if (!ab) { toast('Apasă întâi A', 1600, I.loop); break; }
        if (player.time <= ab.a + 0.5) { toast('B trebuie să fie după A', 1600, I.loop); break; }
        player.setAB({ a: ab.a, b: player.time }); player.seek(ab.a); renderBody(); break;
      }
      case 'ab-clear': player.setAB(null); renderBody(); break;
      case 'analyze-now': if (player.current) { analyzer.want(player.current, true, true); renderBody(); } break;
      case 'analyze-all': for (const x of d.lib.songs.values()) analyzer.want(x); renderBody(); break;
    }
  }

  /* --- glisoare orizontale --- */
  function paintRng(el) {
    const k = el.dataset.k, min = +el.dataset.min, max = +el.dataset.max, v = S()[k];
    const p = (v - min) / (max - min), m = el.dataset.mid != null ? (+el.dataset.mid - min) / (max - min) : 0;
    el.style.setProperty('--p', p); el.style.setProperty('--a', Math.min(p, m)); el.style.setProperty('--b', Math.max(p, m));
    const lab = el.parentElement.querySelector(`[data-val="${k}"]`); if (lab) lab.textContent = FMT[k](v);
  }
  function onDown(e) {
    const r = e.target.closest('.rng');
    if (r) return dragRng(r, e);
    const b = e.target.closest('.eqb');
    if (b) return dragEq(b, e);
  }
  function dragRng(el, e) {
    e.preventDefault();
    const k = el.dataset.k, min = +el.dataset.min, max = +el.dataset.max, step = +el.dataset.step, mid = el.dataset.mid != null ? +el.dataset.mid : null;
    const t = $('.rng-t', el).getBoundingClientRect();
    const val = x => {
      let v = min + Math.max(0, Math.min(1, (x - t.left) / t.width)) * (max - min);
      v = Math.round(v / step) * step;
      if (mid != null && Math.abs(v - mid) < (max - min) * 0.03) v = mid; // se „lipește” de mijloc
      return +v.toFixed(3);
    };
    el.setPointerCapture(e.pointerId); el.classList.add('active');
    const set = x => { const v = val(x); if (v !== S()[k]) { studio.set({ [k]: v }); paintRng(el); if (k === 'speed') $$('.studio [data-chip="speed"]', overlay).forEach(c => c.classList.toggle('on', +c.dataset.v === v)); } };
    set(e.clientX);
    const mv = ev => set(ev.clientX);
    const up = () => { el.classList.remove('active'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (k === 'roomMix' || k === 'crossfade') refreshHead(); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }

  /* --- egalizatorul --- */
  function paintEq() {
    $$('.studio .eqb', overlay).forEach(b => {
      const g = S().eq[+b.dataset.i];
      b.style.setProperty('--y', (12 - g) / 24);
      $('.eqv', b).textContent = (g > 0 ? '+' : '') + num(g);
      b.classList.toggle('nz', g !== 0);
    });
  }
  let lastTap = { i: -1, t: 0 };
  function dragEq(b, e) {
    e.preventDefault();
    const i = +b.dataset.i, tr = $('.eqt', b).getBoundingClientRect();
    if (lastTap.i === i && e.timeStamp - lastTap.t < 320) { setBand(i, 0); lastTap = { i: -1, t: 0 }; return; } // dublă atingere = 0
    lastTap = { i, t: e.timeStamp };
    b.setPointerCapture(e.pointerId); b.classList.add('active');
    const at = y => Math.round((12 - 24 * Math.max(0, Math.min(1, (y - tr.top) / tr.height))) * 2) / 2;
    const y0 = e.clientY, g0 = S().eq[i];
    let moved = false;
    const mv = ev => { if (!moved && Math.abs(ev.clientY - y0) < 3) return; moved = true; setBand(i, Math.max(-12, Math.min(12, Math.round((g0 - (24 * (ev.clientY - y0)) / tr.height) * 2) / 2))); };
    const up = ev => { b.classList.remove('active'); if (!moved && Math.abs(ev.clientY - y0) < 3) setBand(i, at(ev.clientY)); b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up); b.removeEventListener('pointercancel', up); };
    b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up);
  }
  function setBand(i, g) {
    const eq = S().eq.slice(); if (eq[i] === g && S().eqOn) return;
    eq[i] = g;
    studio.set({ eq, eqOn: true, preset: 'mine', custom: eq.slice() });
    // fără să refac tot panoul: banda trasă trebuie să rămână sub deget
    paintEq(); drawCurve(); paintPresets();
    $('.studio [data-sw="eqOn"]', overlay)?.classList.add('on');
    $('.studio .eq-wrap', overlay)?.classList.remove('off');
  }
  function presetChips() {
    const st = S(), list = [...PRESETS, ...(st.custom ? [{ id: 'mine', name: 'Al meu' }] : [])];
    return list.map(p => `<button class="chip ${st.preset === p.id ? 'on' : ''}" data-preset="${p.id}">${esc(p.name)}</button>`).join('');
  }
  function paintPresets() {
    const box = $('.studio .chips.presets', overlay); if (!box) return;
    const sl = box.scrollLeft; box.innerHTML = presetChips(); box.scrollLeft = sl;
    if (S().preset === 'mine') $('[data-preset="mine"]', box)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  let curveF = null;
  function drawCurve() {
    const cv = $('.studio .eq-curve', overlay); if (!cv) return;
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OAC) return;
    if (!curveF) {
      const c = new OAC(1, 128, 44100);
      const mk = (type, f) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; return b; };
      curveF = { bands: BANDS.map((f, i) => { const b = mk(i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking', f); b.Q.value = 1.2; return b; }), bass: mk('lowshelf', 110), tre: mk('highshelf', 6500) };
    }
    const st = S(), W = cv.clientWidth, H = cv.clientHeight, r = dpr();
    if (!W || !H) return;
    cv.width = W * r; cv.height = H * r;
    const g = cv.getContext('2d'); g.scale(r, r);
    const N = 160, fr = new Float32Array(N);
    for (let k = 0; k < N; k++) fr[k] = 20 * Math.pow(1000, k / (N - 1));
    const tot = new Float32Array(N), mag = new Float32Array(N), ph = new Float32Array(N);
    const add = f => { f.getFrequencyResponse(fr, mag, ph); for (let k = 0; k < N; k++) tot[k] += 20 * Math.log10(mag[k] || 1e-6); };
    curveF.bands.forEach((f, i) => { f.gain.value = st.eq[i]; add(f); });
    curveF.bass.gain.value = st.bass; curveF.tre.gain.value = st.treble; add(curveF.bass); add(curveF.tre);
    const y = v => H / 2 - (Math.max(-15, Math.min(15, v)) / 15) * (H / 2 - 6);
    g.strokeStyle = 'rgba(128,128,128,.25)'; g.lineWidth = 1; g.setLineDash([3, 4]);
    g.beginPath(); g.moveTo(0, H / 2); g.lineTo(W, H / 2); g.stroke(); g.setLineDash([]);
    const acc = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffb340';
    g.beginPath();
    for (let k = 0; k < N; k++) { const x = (k / (N - 1)) * W; k ? g.lineTo(x, y(tot[k])) : g.moveTo(x, y(tot[k])); }
    g.strokeStyle = acc; g.lineWidth = 2.5; g.lineJoin = 'round'; g.stroke();
    g.lineTo(W, H / 2); g.lineTo(0, H / 2); g.closePath();
    const grd = g.createLinearGradient(0, 0, 0, H); grd.addColorStop(0, acc + '55'); grd.addColorStop(0.5, acc + '10'); grd.addColorStop(1, acc + '55');
    g.fillStyle = grd; g.fill();
  }

  /* ================= Insignele de sub bara de timp ================= */
  function badges() {
    const st = S(), s = player.current, b = $('#np-badge'); if (!b) return;
    const out = [];
    if (s && isLossless(s)) out.push('<span class="bdg">Lossless</span>');
    if (st.on && needsFx(st) && studio.live) out.push(`<span class="bdg st">${I.sparkle}Studio</span>`);
    if (st.speed !== 1) out.push(`<span class="bdg">${FMT.speed(st.speed)}</span>`);
    if (player.ab) out.push('<span class="bdg">A–B</span>');
    b.innerHTML = out.join('');
    $('#np-studio-btn')?.classList.toggle('on', st.on && (needsFx(st) || st.speed !== 1));
    np.classList.toggle('viz-bare', vizMode() === 'bare'); np.classList.toggle('viz-unda', vizMode() === 'unda'); np.classList.toggle('viz-cerc', vizMode() === 'cerc');
  }
  const vizMode = () => (S().on && S().viz !== 'off' && studio.ok ? S().viz : 'off');
  $('#np-badge')?.addEventListener('click', () => openStudio());

  /* ================= Unda din bara de timp ================= */
  const scrub = $('#np-scrub'), waveCv = $('canvas.wave', scrub);
  let waveKey = '';
  function drawWave(p) {
    const s = player.current, w = S().wave && s?.an?.wave;
    scrub.classList.toggle('wavy', !!w);
    if (!w || !document.body.classList.contains('np-open')) return;
    const W = waveCv.clientWidth, H = waveCv.clientHeight; if (!W) return;
    const key = `${s.id}|${W}|${Math.round(p * 600)}|${scrub.classList.contains('active')}`;
    if (key === waveKey) return; waveKey = key;
    const r = dpr(); if (waveCv.width !== Math.round(W * r)) { waveCv.width = Math.round(W * r); waveCv.height = Math.round(H * r); }
    const g = waveCv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    const bars = Math.min(w.length, Math.floor(W / 3)), bw = W / bars;
    for (let k = 0; k < bars; k++) {
      const a = Math.floor((k * w.length) / bars), z = Math.max(a + 1, Math.floor(((k + 1) * w.length) / bars));
      let v = 0; for (let j = a; j < z; j++) v = Math.max(v, w[j]);
      const h = Math.max(2, (v / 100) * H);
      g.fillStyle = (k + 0.5) / bars <= p ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.28)';
      const x = k * bw + bw * 0.18, wd = Math.max(1, bw * 0.64);
      g.beginPath(); g.roundRect ? g.roundRect(x, (H - h) / 2, wd, h, wd / 2) : g.rect(x, (H - h) / 2, wd, h); g.fill();
    }
  }

  /* ================= Vizualizatorul ================= */
  const vizCv = $('.np-viz', np);
  let fbuf = null, tbuf = null, vizClear = true;
  function drawViz() {
    const mode = vizMode(), an = studio.analyser;
    const g = vizCv.getContext('2d');
    if (mode === 'off' || !an || !document.body.classList.contains('np-open') || np.classList.contains('queue-mode') || np.classList.contains('lyrics-mode')) {
      if (!vizClear) { g.clearRect(0, 0, vizCv.width, vizCv.height); vizClear = true; }
      return;
    }
    vizClear = false;
    const W = vizCv.clientWidth, H = vizCv.clientHeight, r = dpr();
    if (vizCv.width !== Math.round(W * r) || vizCv.height !== Math.round(H * r)) { vizCv.width = Math.round(W * r); vizCv.height = Math.round(H * r); }
    g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    if (!fbuf || fbuf.length !== an.frequencyBinCount) { fbuf = new Uint8Array(an.frequencyBinCount); tbuf = new Uint8Array(an.fftSize); }
    const sr = studio.ctx.sampleRate, nb = fbuf.length;
    const band = (f0, f1) => { const a = Math.max(1, Math.floor((f0 / (sr / 2)) * nb)), b = Math.max(a + 1, Math.ceil((f1 / (sr / 2)) * nb)); let m = 0; for (let i = a; i < b && i < nb; i++) m = Math.max(m, fbuf[i]); return m / 255; };
    if (mode === 'unda') {
      an.getByteTimeDomainData(tbuf);
      const y0 = H * 0.88, amp = H * 0.1;
      const path = () => { g.beginPath(); for (let i = 0; i < tbuf.length; i += 4) { const x = (i / (tbuf.length - 1)) * W, yy = y0 + ((tbuf[i] - 128) / 128) * amp; i ? g.lineTo(x, yy) : g.moveTo(x, yy); } };
      path(); g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 9; g.lineJoin = 'round'; g.stroke();
      path(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 2.2; g.stroke();
      return;
    }
    an.getByteFrequencyData(fbuf);
    if (mode === 'bare') {
      const n = 40, gap = 3, bw = (W - gap * (n - 1)) / n, base = H * 0.97, maxH = H * 0.24;
      for (let k = 0; k < n; k++) {
        const f0 = 40 * Math.pow(400, k / n), f1 = 40 * Math.pow(400, (k + 1) / n);
        const v = Math.pow(band(f0, f1), 1.6), h = Math.max(3, v * maxH), x = k * (bw + gap);
        g.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * v})`;
        g.beginPath(); g.roundRect ? g.roundRect(x, base - h, bw, h, Math.min(bw / 2, 3)) : g.rect(x, base - h, bw, h); g.fill();
      }
      return;
    }
    // cerc: raze în jurul copertei rotunde
    const ar = $('.np-art', np).getBoundingClientRect(), cr = vizCv.getBoundingClientRect();
    const cx = ar.left + ar.width / 2 - cr.left, cy = ar.top + ar.height / 2 - cr.top, r0 = ar.width / 2 + 6;
    const n = 90;
    g.lineCap = 'round';
    for (let k = 0; k < n; k++) {
      const kk = k < n / 2 ? k : n - 1 - k; // simetric stânga–dreapta
      const f0 = 45 * Math.pow(300, kk / (n / 2)), f1 = 45 * Math.pow(300, (kk + 1) / (n / 2));
      const v = Math.pow(band(f0, f1), 1.5), len = 3 + v * r0 * 0.42, a = (k / n) * Math.PI * 2 - Math.PI / 2;
      g.strokeStyle = `rgba(255,255,255,${0.3 + 0.65 * v})`; g.lineWidth = 3;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len)); g.stroke();
    }
  }

  /* ================= Versurile ================= */
  const pane = $('.np-lyrics', np), list = $('.npl-list', pane), tools = $('.npl-tools', pane);
  let lyr = null, lyrFor = null, cur = -2, userScroll = 0, sync = null;
  const lyricsOn = () => np.classList.contains('lyrics-mode');
  list.addEventListener('touchstart', () => (userScroll = Date.now()), { passive: true });
  list.addEventListener('wheel', () => (userScroll = Date.now()), { passive: true });

  function toggleLyrics(force) {
    const on = force ?? !lyricsOn();
    np.classList.toggle('lyrics-mode', on);
    if (on) { np.classList.remove('queue-mode'); loadLyrics(player.current); }
    else stopSync(false);
    d.updateModes();
  }
  async function readFileTags(s) {
    const blob = await d.file(s.id); if (!blob) return {};
    const buf = await (blob.size > 30e6 ? blob.slice(0, 16e6) : blob).arrayBuffer();
    return readTags(buf, s.name);
  }
  async function loadLyrics(s) {
    if (!s) return;
    lyrFor = s.id; cur = -2;
    if (!s.lyr && !s.lyrTried) {
      renderLyr('loading');
      try { const t = await readFileTags(s); if (t.lyrics) s.lyr = { text: t.lyrics, src: 'tag' }; if (t.rg != null && s.rg == null) s.rg = t.rg; } catch (e) { console.warn(e); }
      s.lyrTried = 1; d.saveSong(s);
      if (lyrFor !== s.id) return;
    }
    if (!s.lyr && settings.lyrOnline && !s.lyrNet) { renderLyr('loading'); await searchOnline(s, true); if (lyrFor !== s.id) return; }
    lyr = parseLyrics(s.lyr?.text);
    renderLyr();
  }
  async function searchOnline(s, quiet) {
    if (!quiet) toast('Caut versurile pe lrclib.net…', 0, I.globe);
    try {
      const r = await fetchOnline(s);
      s.lyrNet = Date.now();
      if (r) { s.lyr = { text: r.text, src: 'lrclib' }; if (!quiet) toast(r.synced ? 'Am găsit versuri sincronizate' : 'Am găsit versurile', 1800, I.check); }
      else if (!quiet) toast('Nu am găsit versuri pentru melodia aceasta', 2600, I.close);
      d.saveSong(s);
    } catch (e) { console.warn(e); if (!quiet) toast('Nu pot căuta acum — ești conectată la internet?', 3000, I.close); }
  }
  const SRC = { tag: 'din fișier', file: 'din fișierul .lrc', lrclib: 'de pe lrclib.net', user: 'scrise de tine' };
  function renderLyr(state) {
    const s = player.current;
    pane.classList.remove('syncing');
    if (state === 'loading') { list.className = 'npl-list'; list.innerHTML = '<div class="npl-empty"><div class="spin"></div></div>'; tools.innerHTML = ''; return; }
    if (!lyr) {
      list.className = 'npl-list';
      list.innerHTML = `<div class="npl-empty"><div class="big">${I.lyrics}</div><h3>Nu am versuri pentru melodia aceasta</h3>
        <button class="pillb" data-l="net">${I.globe}<span>Caută pe internet</span></button>
        <button class="pillb" data-l="edit">${I.pencil}<span>Scrie sau lipește versurile</span></button>
        <p>Poți adăuga și un fișier <b>.lrc</b> cu același nume ca melodia, din „Adaugă muzică”.</p></div>`;
      tools.innerHTML = '';
      return;
    }
    list.className = 'npl-list' + (lyr.synced ? ' synced' : ' plain');
    list.innerHTML = `<div class="npl-pad"></div>${lyr.lines.map((l, i) => `<div class="lyl ${l.text ? '' : 'gap'}" data-i="${i}">${l.text ? esc(l.text) : '<span class="dots"><i></i><i></i><i></i></span>'}</div>`).join('')}<div class="npl-src">Versuri ${SRC[s?.lyr?.src] || ''}</div><div class="npl-pad end"></div>`;
    tools.innerHTML = `<button class="pillb sm" data-l="sync">${I.clock}<span>${lyr.synced ? 'Resincronizează' : 'Sincronizează'}</span></button><button class="pillb sm" data-l="more">${I.more}</button>`;
    cur = -2; follow(true);
  }
  function follow(jump) {
    if (!lyr?.synced || !lyricsOn() || sync) return;
    const i = activeLine(lyr.lines, player.time + 0.25);
    if (i === cur && !jump) return;
    const prev = cur; cur = i;
    $$('.lyl', list).forEach((el, k) => { el.classList.toggle('on', k === i); el.classList.toggle('past', k < i); });
    const el = list.querySelector(`.lyl[data-i="${Math.max(0, i)}"]`);
    if (!el || Date.now() - userScroll < 3500) return;
    const top = el.offsetTop - list.clientHeight * 0.3;
    list.scrollTo({ top, behavior: jump || Math.abs(i - prev) > 3 ? 'auto' : 'smooth' });
  }
  pane.addEventListener('click', async e => {
    const s = player.current; if (!s) return;
    if (sync) return syncClick(e);
    const b = e.target.closest('[data-l]');
    if (b) {
      const k = b.dataset.l;
      if (k === 'net') { await searchOnline(s, false); if (player.current === s) { lyr = parseLyrics(s.lyr?.text); renderLyr(); } }
      else if (k === 'edit') editLyrics(s);
      else if (k === 'sync') startSync(s);
      else if (k === 'more') d.sheet({
        title: 'Versuri', sub: `${s.title} · ${SRC[s.lyr?.src] || ''}`, items: [
          { label: 'Editează versurile', icon: I.pencil, fn: () => editLyrics(s) },
          { label: 'Caută din nou pe internet', icon: I.globe, fn: async () => { const old = s.lyr; s.lyr = null; await searchOnline(s, false); if (!s.lyr) s.lyr = old; d.saveSong(s); if (player.current === s) { lyr = parseLyrics(s.lyr?.text); renderLyr(); } } },
          { label: 'Șterge versurile', icon: I.trash, danger: true, fn: () => { s.lyr = null; s.lyrNet = Date.now(); d.saveSong(s); lyr = null; renderLyr(); } },
        ],
      });
      return;
    }
    const line = e.target.closest('.lyl');
    if (line && lyr?.synced) { const t = lyr.lines[+line.dataset.i].t; d.unlock(); player.seek(t); if (!player.playing) player.toggle(); userScroll = 0; cur = -2; follow(true); }
  });
  function editLyrics(s) {
    d.openOverlay(`<div class="dialog big"><h3>Versuri</h3><p>Scrie sau lipește versurile. Merge și formatul LRC: <b>[01:23.45] rândul</b>.</p><textarea spellcheck="false">${esc(s.lyr?.text || '')}</textarea><div class="btns"><button class="c">Anulează</button><button class="o">Salvează</button></div></div>`);
    const ta = $('textarea', overlay);
    $('.c', overlay).onclick = () => d.closeOverlay(null);
    $('.o', overlay).onclick = () => {
      const txt = ta.value.trim();
      s.lyr = txt ? { text: txt, src: 'user' } : null; s.lyrNet = s.lyrNet || Date.now();
      d.saveSong(s); d.closeOverlay(null);
      if (player.current === s) { lyr = parseLyrics(s.lyr?.text); renderLyr(); }
      toast(txt ? 'Versurile sunt salvate' : 'Versurile sunt șterse', 1600, I.check);
    };
    setTimeout(() => ta.focus(), 80);
  }

  /* --- sincronizarea prin atingere: atingi când începe fiecare rând --- */
  function startSync(s) {
    if (!lyr) return editLyrics(s);
    const lines = lyr.lines.filter(l => l.text).map(l => l.text);
    if (!lines.length) return;
    sync = { s, lines, times: [], i: 0 };
    pane.classList.add('syncing');
    d.unlock(); player.seek(0); if (!player.playing) player.toggle();
    renderSync();
  }
  function renderSync() {
    const { lines, i } = sync;
    list.className = 'npl-list synced';
    list.innerHTML = `<div class="npl-pad"></div>${lines.map((t, k) => `<div class="lyl ${k < i ? 'past' : k === i ? 'on' : ''}" data-i="${k}">${esc(t)}</div>`).join('')}<div class="npl-pad end"></div>`;
    tools.innerHTML = `<button class="pillb sm" data-s="back" ${i ? '' : 'disabled'}>Înapoi</button><button class="pillb tapnow" data-s="tap">Atinge când începe rândul</button><button class="pillb sm" data-s="done">Gata</button>`;
    const el = list.querySelector(`.lyl[data-i="${Math.min(i, lines.length - 1)}"]`);
    if (el) list.scrollTo({ top: el.offsetTop - list.clientHeight * 0.3, behavior: 'smooth' });
  }
  function syncClick(e) {
    const b = e.target.closest('[data-s]'); if (!b) return;
    const k = b.dataset.s;
    if (k === 'tap') { sync.times[sync.i] = player.time; sync.i++; if (sync.i >= sync.lines.length) return stopSync(true); renderSync(); }
    else if (k === 'back') { if (sync.i) { sync.i--; sync.times.length = sync.i; player.seek(Math.max(0, (sync.times[sync.i - 1] ?? 0) - 0.5)); } renderSync(); }
    else if (k === 'done') stopSync(sync.i > 1);
  }
  function stopSync(save) {
    if (!sync) return;
    const { s, lines, times, i } = sync; sync = null;
    if (save && i >= 2) {
      const timed = lines.slice(0, i).map((text, k) => ({ t: times[k], text }));
      // rândurile nesincronizate rămân la sfârșit, câte 4 secunde unul după altul
      const rest = i < lines.length ? '\n' + lines.slice(i).map((t, k) => stamp(times[i - 1] + (k + 1) * 4) + t).join('\n') : '';
      s.lyr = { text: toLRC(timed) + rest, src: 'user' }; d.saveSong(s);
      toast(i < lines.length ? `Am sincronizat ${i} din ${lines.length} rânduri` : 'Versurile sunt sincronizate', 2200, I.check);
    }
    if (player.current === s) { lyr = parseLyrics(s.lyr?.text); renderLyr(); }
  }

  /* ================= Detaliile melodiei (din meniul ei) ================= */
  function songInfo(s) {
    d.openOverlay(`<div class="sheet info"><div class="sheet-card"><div class="sheet-head">${d.artHTML(s.artId, '', s.album || s.title)}<div><div class="t">${esc(s.title)}</div><div class="s">${esc(d.artistOf(s))}${s.album ? ' · ' + esc(s.album) : ''}</div></div></div><div class="st-body">${infoRows(s)}</div></div><button class="sheet-cancel">Gata</button></div>`);
    d.hydrateNow(overlay);
    const sh = $('.sheet', overlay);
    $('.sheet-cancel', sh).onclick = () => d.closeOverlay(null);
    sh.addEventListener('click', e => { if (e.target.closest('[data-do="analyze-now"]')) { analyzer.want(s, true, true); e.target.closest('button').disabled = true; e.target.closest('button').textContent = 'Se analizează…'; } });
    infoOpenFor = s.id;
  }
  let infoOpenFor = null;

  /* ================= Legături cu restul aplicației ================= */
  studio.on(() => { badges(); refreshHead(); waveKey = ''; });
  player.on('ab', () => { badges(); if (isOpen && tab === 'play') renderBody(); });
  player.on('output', () => { badges(); refreshHead(); });

  return {
    openStudio, toggleLyrics, songInfo,
    onTrack(s) {
      waveKey = ''; badges();
      if (lyricsOn() && s && s.id !== lyrFor) { stopSync(false); loadLyrics(s); }
      if (isOpen && (tab === 'info' || tab === 'play') && !dragging()) renderBody();
    },
    analyzed(s) {
      waveKey = '';
      if (s === player.current) { badges(); drawWave(player.duration ? player.time / player.duration : 0); }
      if (isOpen && (tab === 'info' || tab === 'play') && !dragging()) renderBody();
      if (infoOpenFor === s?.id && overlay.classList.contains('on') && $('.sheet.info', overlay)) { const b = $('.sheet.info .st-body', overlay); if (b) b.innerHTML = infoRows(s); }
    },
    frame(p) { drawWave(p); if (lyricsOn()) follow(false); drawViz(); },
    drawWave, badges,
    closeLyrics() { if (lyricsOn()) toggleLyrics(false); },
    get lyricsOn() { return lyricsOn(); },
    refresh() { if (isOpen) renderBody(); badges(); },
  };
}
