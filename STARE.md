# STARE — Lumina

**Versiune:** 1.1.0 (13.12.2026) · **Live:** https://almeueste777-ops.github.io/lumina/ · depozit `almeueste777-ops/lumina`, push pe `main` = publicare.

## Harta fișierelor
| Fișier | Ce face |
|---|---|
| `index.html` | scheletul: scenă, mini-player, bara de taburi, ecranul „Se redă acum”, ecranele de pornire iOS |
| `style.css` | tot aspectul (întunecat + luminos, iOS: zone sigure, sticlă, arcuri) |
| `app.js` | biblioteca, ecranele pe stive (View/push/pop), meniuri, import, mini-player, „Se redă acum”, gesturi |
| `player.js` | motorul de redare: coadă, amestecare, repetare, Media Session, somn, salvare stare, deblocare audio iOS |
| `tags.js` | citește etichete + copertă + durată: ID3v1/2.2/2.3/2.4, MP4, FLAC, OGG/Opus, WAV, AIFF |
| `db.js` | IndexedDB `lumina`: songs, files (Blob), art (JPEG 600px), playlists |
| `icons.js` | iconițele SVG desenate de mână |
| `sw.js` | memoria versiunii întâi (toate fișierele din aceeași versiune); versiunea nouă se ia în fundal și intră la următoarea deschidere; crește `V` la FIECARE publicare |
| `tools/` | `icon.svg`, `render.html`, `icons.sh` (Edge headless + ffmpeg pentru 180/192) |
| `test/` | `tags.test.mjs` (față de ffprobe), `e2e.mjs` (19 pași în Edge headless, emulare iPhone) |

## Ce e probat
- Etichete pe 10 fișiere reale (archive.org NS050, CC BY-NC-SA + conversii ffmpeg cu diacritice): toate corecte.
- Cap-coadă în Edge headless cu emulare tactilă 390×844: 21/21 pași, de 5 ori la rând (inclusiv trecerea singură la melodia următoare și fișierul lipsă).
- Audit independent (Opus) pe tot codul: 9 greșeli confirmate + 5 riscuri iOS — toate reparate în 1.1.0.

## Ce NU e probat
- Pe un iPhone real: sunetul cu ecranul blocat, trecerea singură la melodia următoare cu ecranul blocat,
  controalele de pe ecranul blocat, ecranele de pornire, „Răsfoiește” din Fișiere. Nu afirm că merg până nu confirmă Otilia.

## Idei pentru mai târziu
- Versuri (.lrc lângă melodie), egalizator (Web Audio strică redarea în fundal pe iOS — de cântărit), copie de siguranță a bibliotecii.
