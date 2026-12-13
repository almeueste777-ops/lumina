# STARE — Lumina

**Versiune:** 2.0.0 „Studio” (13.12.2026) · **Live:** https://almeueste777-ops.github.io/lumina/ · depozit `almeueste777-ops/lumina`, push pe `main` = publicare.

## Harta fișierelor
| Fișier | Ce face |
|---|---|
| `index.html` | scheletul: scenă, mini-player, taburi, „Se redă acum” (copertă + vizualizator + versuri + coadă), ecranele de pornire iOS |
| `style.css` | tot aspectul; la sfârșit secțiunea „Studio, versuri, vizualizator (2.0)” |
| `app.js` | biblioteca, ecranele pe stive, meniuri, import (și `.lrc`), mini-player, „Se redă acum”, gesturi, legăturile cu Studio |
| `player.js` | motorul: coadă, amestecare, repetare, Media Session, somn (+ stingere), **mai multe elemente audio** (`attach`, `switchTo`), **trecere lină** (`_crossTo`), **buclă A–B** |
| `studio.js` | lanțul de efecte Web Audio (`Graph`) + `Studio`: când trece pe elementul cu efecte și când pe cel simplu (iOS: ecran blocat → simplu) |
| `pitch-worklet.js` | transpunerea (AudioWorklet) |
| `panel.js` | interfața: foaia Studio (egalizator, efecte, redare, info), versurile (urmărire, atingere = salt, sincronizare prin atingere), vizualizator, unda din bara de timp, detaliile melodiei |
| `analysis.js` / `analysis-worker.js` | analiza: decodare la 16 kHz, apoi în fundal tărie (EBU R128), undă, tempo, tonalitate; coadă câte una |
| `lyrics.js` | LRC ↔ rânduri, rândul activ, căutare pe lrclib.net |
| `tags.js` | etichete + copertă + durată + **versuri** (USLT, ©lyr, LYRICS) + **ReplayGain** |
| `db.js` | IndexedDB `lumina`: songs (acum și `an`, `lyr`, `rg`), files, art, playlists |
| `icons.js` | iconițele SVG desenate de mână |
| `sw.js` | memoria versiunii întâi; crește `V` la FIECARE publicare (și adaugă fișierele noi în `ASSETS`) |
| `tools/` | `icon.svg`, `render.html`, `icons.sh` |
| `test/` | `cdp.mjs` (uneltele comune Edge headless), `e2e.mjs` (21 pași), `studio.mjs` (20 probe Studio), `referinte.py` (ffmpeg + librosa), `tags.test.mjs` |

## Ce e probat
- Etichete pe 10 fișiere reale + versuri/ReplayGain scrise de ffmpeg în MP3, FLAC, M4A.
- Cap-coadă 21/21 (redare, coadă, gesturi, playlisturi, repornire, temă luminoasă).
- Audit independent (Opus) pe Studio: 12 probleme, toate reparate (detalii în JURNAL).
- Studio 20/20 în Edge headless: măsurători pe sunet (egalizator +3 dB la 1 kHz cu preamplificarea automată, karaoke −34 dB pe vocea din mijloc,
  transpunere +12 → 874 Hz, limitator la vârf 1,035), tăria la ±0,1 LU față de ffmpeg pe 12 fișiere, tempoul ca librosa pe 4 din 5 melodii reale
  (a cincea: 171 față de 112, raport 3/2), tonalitatea La minor pe o progresie generată, trecerea lină pe două elemente, bucla A–B,
  comutarea simplu ↔ efecte la „ecran blocat” (simulată), versuri sincronizate + lrclib.net pe bune.

## Ce NU e probat
- Pe un iPhone real: sunetul cu ecranul blocat, trecerea singură la următoarea cu ecranul blocat, ecranul blocat cu Studio pornit
  (trecerea pe sunetul simplu), transpunerea în Safari, ecranele de pornire, „Răsfoiește” din Fișiere. Nu afirm că merg până nu confirmă Otilia.
- Tempoul și tonalitatea sunt estimări (muzica psaltică nu e major/minor).

## Cum se pornește
- Folosire: linkul live; pașii pentru iPhone și pentru instrumente în README.md.
- Local: `python -m http.server 8765` în dosar → http://127.0.0.1:8765/
- Probe:
  - `node test/tags.test.mjs <dosar muzică>`
  - `node test/e2e.mjs <url> <dosar muzică> <dosar poze>`
  - `python test/referinte.py <dosar muzică> <dosar sintetice> > referinte.json` (cere `pip install librosa`), apoi
    `node test/studio.mjs <url> <dosar muzică> <dosar sintetice cu .lrc> referinte.json <dosar poze>`
  - muzica de probă: archive.org/details/NS050 + conversii ffmpeg; sinteticele (click 128 BPM, progresie La minor, `proba-flac.lrc`) se fac cu ffmpeg (comenzile în JURNAL).
- Publicare: crește `V` în sw.js și `VERSION` în app.js → commit → push pe main → verifică live.

## Idei pentru mai târziu
- Copie de siguranță a bibliotecii (export/import), statistici de ascultare, egalizator automat pe gen.
