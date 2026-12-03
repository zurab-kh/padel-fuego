"""Clean a landmark track (from extract2.py or segment.py) before baking:
  1. low-pass filter per body region — torso hardest, legs medium, arms least (a racket swing is fast and must
     not be smoothed away)
  2. pin to the floor: the lowest foot point of each frame stands on y = 0 (video height estimates drift)
  3. plant the feet: while a foot is in contact (low and slow) its ankle/heel/toe hold one position, blended in
     and out, so the feet don't skate
usage: python clean.py in.json out.json
"""
import json, sys
import numpy as np
from scipy.signal import butter, filtfilt

src, dst = sys.argv[1], sys.argv[2]
d = json.load(open(src)); fps = float(d['fps']); F = np.array(d['frames'], dtype=float)
N = len(F)
TORSO = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 23, 24]
LEGS = [25, 26, 27, 28, 29, 30, 31, 32]
ARMS = [13, 14, 15, 16, 17, 18, 19, 20, 21, 22]

def lowpass(x, hz):
    if N < 12 or hz >= fps / 2 * 0.95: return x
    b, a = butter(2, hz / (fps / 2))
    return filtfilt(b, a, x, axis=0, padlen=min(N - 1, 9))

out = F.copy()
for js, hz in ((TORSO, 3.0), (LEGS, 6.0), (ARMS, 11.0)):
    out[:, js, :3] = lowpass(F[:, js, :3], hz)

# floor: lowest of heels / toes / ankles at y = 0 (smoothed so it doesn't jitter)
feet = [27, 28, 29, 30, 31, 32]
floor = lowpass(out[:, feet, 1].min(axis=1), 1.5)
out[:, :, 1] -= floor[:, None]

# foot plants: ankle low and slow -> contact; hold the foot's points at their mean position during the contact
blend = max(2, int(round(fps * 0.12)))
for ank, heel, toe in ((27, 29, 31), (28, 30, 32)):
    p = out[:, ank, :3]
    sp = np.linalg.norm(np.gradient(p, axis=0), axis=1) * fps
    low = out[:, [ank, heel, toe], 1].min(axis=1) < 0.06
    contact = (sp < 0.45) & low
    k = 0
    while k < N:
        if not contact[k]: k += 1; continue
        e = k
        while e + 1 < N and contact[e + 1]: e += 1
        if e - k >= 2:
            for j in (ank, heel, toe):
                hold = out[k:e + 1, j, :3].mean(axis=0)
                hold_y = out[k:e + 1, j, 1].min()
                for t in range(max(0, k - blend), min(N, e + blend + 1)):
                    w = 1.0 if k <= t <= e else 1 - min(abs(t - k), abs(t - e)) / (blend + 1)
                    target = np.array([hold[0], hold_y, hold[2]])
                    out[t, j, :3] = out[t, j, :3] * (1 - w) + target * w
        k = e + 1

d['frames'] = np.round(out, 4).tolist()
json.dump(d, open(dst, 'w'))
jerk = lambda X: float(np.abs(np.diff(X[:, TORSO, :3], n=3, axis=0)).mean() * fps ** 3)
print(f'{src}: {N} frames, torso jerk {jerk(F):.1f} -> {jerk(out):.1f}')
