# JURNAL — Lumina

## 13.12.2026 — 1.0.0, prima versiune
- Cerința: „PWA cu GitHub sau Cloudflare, ca o aplicație nativă de player muzical premium pentru Apple”.
- Hotărârile ei: muzica = fișierele ei; găzduire GitHub Pages; numele „Lumina”.
- Construit fără biblioteci, fără compilare. Design propriu în stil iOS (nu copie Apple Music): accent auriu-cald.
- Probă pe muzică reală CC de pe archive.org + conversii M4A/FLAC/Opus/WAV/ID3v2.4 cu diacritice.
- Găsit și reparat la probă: compilațiile fără „album artist” se rupeau pe artiști (acum: album + an, „Artiști diverși”);
  titluri care erau de fapt nume de fișier („Aydio_-_02_-_Deltitnu” → artist Aydio, piesa 2, „Deltitnu”);
  „4 Non Blondes” / „50 Cent” nu mai pierd cifra; linia dintre piese întreruptă la durată.
- Capcană de probă: `Runtime.evaluate` cu `returnByValue` pe un element DOM nu dă `true` → învelesc în `!!(…)`.
- Capcană de probă: Edge headless sub-dimensionează ferestrele < ~500 px → iconițele mici se micșorează cu ffmpeg.

## 13.12.2026 — 1.1.0, după audit
- Audit independent (Opus). Reparate: fișier lipsă → melodia veche cânta mai departe și pauza nu mergea (acum `_fail` oprește și trece mai departe);
  **melodia următoare se pregătește din timp** (`_preload`), ca trecerea cu ecranul blocat să nu aștepte baza de date;
  deblocarea sunetului doar din atingeri de redare (înainte orice atingere putea opri muzica altor aplicații);
  reconectare la IndexedDB când iOS închide legătura; import cu try/finally; fișiere > 80 MB fără copiere în memorie;
  coada „Golește”/mutările nu mai revin la oprirea amestecării; albume cu același nume fără an nu se mai unesc;
  discuri repetate; glisare anulată nu mai ascunde ecranul; apăsarea lungă nu mai închide meniul abia deschis;
  service worker: o singură versiune întreagă din memorie, niciodată o pagină de eroare peste aplicația bună.
- Randare mai ieftină: fundalul „Se redă acum” estompat o dată într-o imagine de 96 px (fără `filter: blur(70px)` animat);
  aplicația din spate se întunecă cu un strat negru, nu cu `filter`.
- Capcane de probă: `edge.kill()` lasă copiii Edge în viață (13 rămași, mașina încărcată) → `taskkill /T`;
  Chromium headless nu confirmă `Input.dispatchTouchEvent` când pagina nu produce cadre → rAF permanent în probă (5/5 față de ~2/3).
  În `String.replace`, `$$` din textul de înlocuire devine `$` — a stricat `$$('.sheet-item')`; prins de probă.
