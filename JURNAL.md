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
