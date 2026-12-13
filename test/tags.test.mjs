// node test/tags.test.mjs <dosar cu muzică> — compară etichetele citite de Lumina cu ffprobe
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { readTags, mimeFor, AUDIO_EXT } from '../tags.js';
const dir = process.argv[2];
let bad = 0;
for (const f of readdirSync(dir).filter(n => AUDIO_EXT.test(n))) {
  const b = readFileSync(`${dir}/${f}`);
  const t = readTags(new Uint8Array(b.buffer, b.byteOffset, b.length), f);
  const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags', '-of', 'json', `${dir}/${f}`]));
  const d = +p.format.duration, tg = Object.fromEntries(Object.entries(p.format.tags || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const errs = [];
  if (Math.abs(t.duration - d) > 1) errs.push(`durata ${t.duration?.toFixed(2)} ≠ ${d.toFixed(2)}`);
  if (tg.title && !(/_/.test(tg.title) && !/\s/.test(tg.title)) && t.title !== tg.title) errs.push(`titlu „${t.title}” ≠ „${tg.title}”`);
  if (tg.artist && t.artist !== tg.artist) errs.push(`artist „${t.artist}” ≠ „${tg.artist}”`);
  if (tg.album && t.album !== tg.album) errs.push(`album „${t.album}” ≠ „${tg.album}”`);
  const hasPic = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=codec_name', '-of', 'csv=p=0', `${dir}/${f}`]).toString().trim();
  if (!!hasPic !== !!t.pic) errs.push(`copertă: lumina=${!!t.pic} ffprobe=${!!hasPic}`);
  if (errs.length) bad++;
  console.log(errs.length ? '✗' : '✓', f, '|', mimeFor(f, '', b.subarray(0, 64)), '|', t.title, '|', t.artist, '|', t.album, '|', 'pista', t.track, '|', t.duration?.toFixed(1) + 's', t.pic ? `| copertă ${t.pic.mime} ${t.pic.data.length}B` : '', errs.length ? '\n   ' + errs.join('; ') : '');
}
console.log(bad ? `${bad} fișiere cu diferențe` : 'TOATE BUNE');
process.exit(bad ? 1 : 0);
