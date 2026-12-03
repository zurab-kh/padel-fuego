"""Cut one known stroke out of a single-stroke reference clip (one generated video = one stroke).
usage: python cut1.py lm.json kind out.json [--pre 1.0] [--post 1.2] [--at seconds]
The contact is the hitting wrist's fastest moment (relative to the hips); for overheads (kind oh/bd/vi/sm) it is
refined to the highest hand position next to that peak. --at overrides the search with a hand-picked time.
"""
import json, sys
import numpy as np

src, kind, dst = sys.argv[1], sys.argv[2], sys.argv[3]
arg = lambda k, dv: float(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else dv
pre, post = arg('--pre', 1.0), arg('--post', 1.2)
d = json.load(open(src)); fps = float(d['fps']); F = np.array(d['frames'], dtype=float); N = len(F)
hip = (F[:, 23, :3] + F[:, 24, :3]) / 2
wr = F[:, 16, :3] - hip
spd = np.convolve(np.linalg.norm(np.gradient(wr, axis=0), axis=1) * fps, np.ones(3) / 3, mode='same')
if '--at' in sys.argv:
    c = int(round(arg('--at', 0) * fps))
else:
    lo, hi = int(0.5 * fps), N - int(1.2 * fps)
    c = lo + int(np.argmax(spd[lo:hi]))
    if kind in ('oh', 'bd', 'vi', 'sm'):
        a, b = max(0, c - 5), min(N, c + 4)
        c = a + int(np.argmax(wr[a:b, 1]))
a, b = max(0, c - int(round(pre * fps))), min(N, c + int(round(post * fps)) + 1)
out = {'fps': fps, 'frames': F[a:b].round(4).tolist(), 'contact': (c - a) / fps, 'src': src, 'at': c / fps}
json.dump(out, open(dst, 'w'))
print(f'{kind}: contact {c / fps:.2f}s (frame {c}), wrist {spd[c]:.1f} m/s, hand {wr[c, 1]:+.2f} m over hips, cut {a / fps:.2f}-{(b - 1) / fps:.2f}s')
