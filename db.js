// Baza de date locală (IndexedDB): melodiile, fișierele audio, copertele, playlisturile.
const NAME = 'lumina', VER = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(NAME, VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('songs')) d.createObjectStore('songs', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
      if (!d.objectStoreNames.contains('art')) d.createObjectStore('art');
      if (!d.objectStoreNames.contains('playlists')) d.createObjectStore('playlists', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      const d = r.result;
      d.onversionchange = () => { d.close(); dbp = null; };
      d.onclose = () => { dbp = null; }; // iOS închide uneori legătura după fundal
      res(d);
    };
    r.onerror = () => { dbp = null; rej(r.error); };
    r.onblocked = () => console.warn('IndexedDB blocat de altă fereastră');
  });
  return dbp;
}

/** Rulează o operație; dacă iOS a pierdut legătura cu baza de date, o redeschide o dată și reîncearcă. */
const LOST = ['InvalidStateError', 'UnknownError', 'TransactionInactiveError'];
async function run(fn) {
  try { return await fn(await open()); }
  catch (e) {
    if (!LOST.includes(e?.name) && !/connection|lost|closing/i.test(e?.message || '')) throw e;
    dbp = null;
    return fn(await open());
  }
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = tx.onabort = () => rej(tx.error || new Error('tranzacție anulată')); });

export function all(store) {
  return run(async d => {
    return req(d.transaction(store).objectStore(store).getAll());
  });
}
export function allKeys(store) {
  return run(async d => {
    return req(d.transaction(store).objectStore(store).getAllKeys());
  });
}
export function get(store, key) {
  return run(async d => {
    return req(d.transaction(store).objectStore(store).get(key));
  });
}
export function put(store, val, key) {
  return run(async d => {
    const tx = d.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    key === undefined ? os.put(val) : os.put(val, key);
    return done(tx);
  });
}
export function del(store, key) {
  return run(async d => {
    const tx = d.transaction(store, 'readwrite');
    tx.objectStore(store).delete(key);
    return done(tx);
  });
}

/** Pune o melodie nouă dintr-o singură tranzacție: înregistrarea, fișierul și (dacă e nouă) coperta. */
export function addSong(song, file, artBlob) {
  return run(async d => {
    const tx = d.transaction(['songs', 'files', 'art'], 'readwrite');
    tx.objectStore('songs').put(song);
    tx.objectStore('files').put(file, song.id);
    if (artBlob && song.artId) tx.objectStore('art').put(artBlob, song.artId);
    return done(tx);
  });
}

/** Șterge melodii (și copertele rămase fără nicio melodie). */
export function deleteSongs(ids, artIds = []) {
  return run(async d => {
    const tx = d.transaction(['songs', 'files', 'art'], 'readwrite');
    for (const id of ids) { tx.objectStore('songs').delete(id); tx.objectStore('files').delete(id); }
    for (const a of artIds) tx.objectStore('art').delete(a);
    return done(tx);
  });
}

export function wipe() {
  return run(async d => {
    const tx = d.transaction(['songs', 'files', 'art', 'playlists'], 'readwrite');
    for (const s of ['songs', 'files', 'art', 'playlists']) tx.objectStore(s).clear();
    return done(tx);
  });
}
