"""Find the strokes in a landmark track and cut one clip per stroke.
usage: python segment.py lm.json outprefix [--hand R|L]
A stroke = a peak of the hitting wrist's speed (relative to the hips). Its type comes from where the hand is at the
peak: above the head -> overhead (oh), on the hitting-hand side -> forehand (fh), across the body -> backhand (bh),
low and in front with little speed -> volley (vo). Each clip runs from ~0.9 s before to ~0.6 s after the contact.
Writes <outprefix>_<k>_<type>.json ({fps, frames, contact}) and prints a table.
"""
import json, sys
import numpy as np
from scipy.signal import find_peaks

src, prefix = sys.argv[1], sys.argv[2]
hand = 'L' if '--hand' in sys.argv and sys.argv[sys.argv.index('--hand') + 1].upper() == 'L' else 'R'
d = json.load(open(src)); fps = d['fps']; F = np.array(d['frames'])
WR, SH, EL = (16, 12, 14) if hand == 'R' else (15, 11, 13)
OSH = 11 if hand == 'R' else 12
hip = (F[:, 23, :3] + F[:, 24, :3]) / 2
wr = F[:, WR, :3] - hip
spd = np.linalg.norm(np.gradient(wr, axis=0), axis=1) * fps
spd_s = np.convolve(spd, np.ones(3) / 3, mode='same')
peaks, props = find_peaks(spd_s, height=max(3.0, np.percentile(spd_s, 75)), distance=int(fps * 0.9), prominence=1.5)
rows = []
for k, p in enumerate(peaks):
    # contact: the fastest frame, refined to where the hand is highest (overheads) / most in front (ground strokes)
    lo, hi = max(0, p - int(fps * 0.12)), min(len(F) - 1, p + int(fps * 0.06))
    nose_y = F[p, 0, 1] - hip[p, 1]
    over = wr[p, 1] > nose_y - 0.05
    if over: c = lo + int(np.argmax(wr[lo:hi + 1, 1]))
    else: c = lo + int(np.argmax(spd_s[lo:hi + 1]))
    # side: the hitting hand relative to the body's centre line, measured along the shoulders
    shl = F[c, SH, :3] - F[c, OSH, :3]; shl /= np.linalg.norm(shl) + 1e-9
    side = float(np.dot(wr[c], shl))
    kind = 'oh' if over else ('fh' if side > -0.05 else 'bh')
    if not over and spd_s[c] < 6 and wr[c, 1] > -0.2: kind = 'vo'
    a, b = max(0, c - int(fps * 0.9)), min(len(F), c + int(fps * 0.6))
    seg = {'fps': fps, 'frames': F[a:b].round(4).tolist(), 'contact': (c - a) / fps, 'src': src, 'at': c / fps}
    name = f'{prefix}_{k}_{kind}.json'
    json.dump(seg, open(name, 'w'))
    rows.append((k, kind, round(c / fps, 2), round(float(spd_s[c]), 1), round(float(wr[c, 1]), 2), round(side, 2), name))
for r in rows: print(*r)
if not rows: print('no strokes found')
