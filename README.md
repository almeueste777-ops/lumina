# Lumina — player de muzică pentru iPhone (PWA)

Un player de muzică cu aspect de aplicație nativă: îți pui melodiile tale (MP3, M4A, FLAC, WAV, OGG),
ele rămân în aplicație, merg fără internet și se aud și cu ecranul blocat.

**Deschide:** https://almeueste777-ops.github.io/lumina/

## Cum o pui pe iPhone (o singură dată)
1. Deschide linkul de mai sus în **Safari** (nu în Chrome).
2. Apasă butonul **Partajează** (pătratul cu săgeata în sus, jos pe ecran).
3. Derulează și alege **Adaugă pe ecranul principal** → **Adaugă**.
4. Pe ecranul telefonului apare iconița **Lumina**. De acum o deschizi de acolo, ca pe orice aplicație.

## Cum adaugi muzică
1. Melodiile trebuie să fie întâi în aplicația **Fișiere** a iPhone-ului
   (de exemplu: le copiezi din calculator în iCloud Drive, sau le descarci din e-mail).
2. În Lumina apasă **+** (sus, în dreapta) sau **Adaugă muzică**.
3. Alege **Răsfoiește**, intră în dosarul cu muzică, apasă **Selectează** (sus), bifează melodiile, apoi **Deschide**.
4. Lumina citește singură titlul, artistul, albumul și coperta.

Melodiile din Apple Music sau Spotify **nu** se pot adăuga (sunt protejate). Doar fișiere audio proprii.

## Ce știe
- Bibliotecă: Melodii, Albume (cu coperte), Artiști, Playlisturi, Căutare (merge și fără diacritice).
- Ecranul „Se redă acum” cu fundal colorat după copertă; coperta se micșorează la pauză.
- Gesturi: tragi în jos ca să închizi; glisezi coperta stânga/dreapta = melodia următoare/anterioară;
  glisezi de la marginea stângă = înapoi; apăsare lungă pe o melodie = meniu.
- Coada „Urmează”: vezi ce vine, scoți, muți (tragi de mâner), golești.
- Amestecare, repetare (toate / una), temporizator de somn (5–90 min sau „la sfârșitul melodiei”).
- Controale pe ecranul blocat și în Centrul de control.
- Playlisturi proprii + automate: Favorite, Adăugate recent, Cele mai ascultate, Ascultate recent.
- Editezi titlul / artistul / albumul; ștergi melodii sau albume.
- Temă întunecată sau luminoasă, după setarea telefonului.
- Pe calculator: tragi fișiere sau dosare întregi peste fereastră; tasta Spațiu = pauză.

## Bine de știut
- Muzica stă **doar pe telefonul tău**, nu se trimite nicăieri.
- Dacă ștergi iconița Lumina de pe ecranul principal, se șterge și muzica din ea.
- Volumul pe iPhone se schimbă din butoanele telefonului (iOS nu lasă aplicațiile web să-l schimbe).

## Pentru dezvoltare
Fără compilare: fișiere statice. Probe: `node test/tags.test.mjs <dosar>` (etichete față de ffprobe),
`node test/e2e.mjs <url> <dosar muzică> <dosar poze>` (cap-coadă în Edge headless).
La fiecare publicare crește `V` din `sw.js`. Iconițele: `bash tools/icons.sh`.
