# Valorile de referință pentru analiza Lumina, din unelte independente:
# tăria (LUFS integrat) din ffmpeg ebur128, tempoul din librosa.
# python test/referinte.py <dosar> [<dosar> ...]  → JSON pe ieșire
import json, os, re, subprocess, sys

import librosa
import numpy

out = {}
for d in sys.argv[1:]:
    for f in sorted(os.listdir(d)):
        if not re.search(r'\.(mp3|m4a|flac|ogg|opus|wav)$', f, re.I):
            continue
        p = os.path.join(d, f)
        r = subprocess.run(['ffmpeg', '-nostats', '-hide_banner', '-i', p, '-af', 'ebur128', '-f', 'null', '-'],
                           capture_output=True, text=True, encoding='utf-8', errors='replace')
        m = re.findall(r'I:\s+(-?[\d.]+) LUFS', r.stderr)
        # decodare tot prin ffmpeg (librosa nu citește singur m4a/opus)
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', p, '-ac', '1', '-ar', '22050', '-f', 'f32le', '-'], capture_output=True).stdout
        y, sr = numpy.frombuffer(raw, dtype=numpy.float32), 22050
        t, _ = librosa.beat.beat_track(y=y, sr=sr)
        t = float(t[0]) if hasattr(t, '__len__') else float(t)
        out[f] = {'lufs': float(m[-1]) if m else None, 'bpm': round(t, 1)}
print(json.dumps(out, ensure_ascii=False))
