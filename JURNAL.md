# JURNAL — Lumina

## 13.12.2026 — 2.0.0 „Studio”: instrumentele premium
- Cerința: „o interfață cu tot ce se poate premium la ora actuală, mă refer la instrumente, într-un player”.
- Făcut: egalizator 10 benzi cu curbă + 13 reglaje (și „Cor și psaltică”), bas/înalte, preamplificare cu limitator;
  acustică (Cameră/Studio/Sală/Biserică), lărgime stereo, căști (crossfeed), balans, mono, karaoke, mod de noapte;
  viteză 0,5–2× cu ton păstrat, transpunere ±12 semitonuri (AudioWorklet), buclă A–B, trecere lină 0–12 s, volum egal (LUFS);
  vizualizator (bare/undă/cerc), bara de timp ca undă; versuri (din fișier, .lrc, lrclib.net, scrise de mână, sincronizare prin atingere);
  analiză pe telefon: tărie EBU R128, tempo, tonalitate; insigne Lossless/Studio; „Detalii și analiză” în meniul melodiei.
- Hotărârea de fond: iOS oprește Web Audio cu ecranul blocat (căutat pe net: Feishin #2769, WebKit 261554) → elementul simplu rămâne
  pentru fundal; efectele trec prin două elemente separate, iar la blocare muzica trece singură pe cel simplu.
- Probă: `test/studio.mjs` 20/20 — măsurători pe sunet, tărie ±0,1 LU față de ffmpeg pe 12 fișiere, tempo ca librosa pe 4/5 melodii reale
  (Christmas with Mr. Rice: 171 față de 112 — rămâne estimare). Sinteticele: click 128 BPM și progresie La minor cu `aevalsrc` (ffmpeg).
- Audit Opus: 12 probleme, toate reparate — „Următoarea” imediat după comutare putea reporni melodia veche; Studio pornea sunetul
  (și oprea muzica altor aplicații) fără să cânte nimic; locul pierdut la pornire; pauza în trecerea lină; memoria la analiză
  (acum un canal pe rând, limite mai strânse pe iPhone); melodii șterse readuse de o analiză întârziată; un efect putea cădea din lanț
  la glisare rapidă; insigna derula melodia; bucla vs trecerea lină; scrieri pe AudioParam neprotejate; fără reîncercare după refuz;
  glisor înlocuit sub deget. La blocare, elementul vechi tace abia când cel simplu chiar cântă.
- Capcană: clasa `.eq` exista deja (animația de pe melodia care cântă, cu fundal negru) → stratul întunecat peste egalizator; acum `.eqbands`.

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
