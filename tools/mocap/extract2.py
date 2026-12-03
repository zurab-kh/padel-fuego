"""Video -> 3D body landmarks, robust to small players: each frame is cropped around the tracked player and
upscaled before MediaPipe Pose (heavy) runs; world landmarks (metres, hip-centred) are smoothed.
usage: python extract2.py model.task video out.json [start_s end_s] [--pick x,y]  (x,y: player position 0..1 at start)
"""
import json, sys
import numpy as np, cv2, mediapipe as mp
from scipy.signal import savgol_filter

model, video, out = sys.argv[1], sys.argv[2], sys.argv[3]
t0 = float(sys.argv[4]) if len(sys.argv) > 4 else 0
t1 = float(sys.argv[5]) if len(sys.argv) > 5 else 1e9
pick = None
if '--pick' in sys.argv:
    pick = [float(v) for v in sys.argv[sys.argv.index('--pick') + 1].split(',')]
BO = mp.tasks.BaseOptions
PL = mp.tasks.vision.PoseLandmarker
def mk(mode):
    return PL.create_from_options(mp.tasks.vision.PoseLandmarkerOptions(base_options=BO(model_asset_path=model), running_mode=mode,
        num_poses=4, min_pose_detection_confidence=0.3, min_pose_presence_confidence=0.3, min_tracking_confidence=0.3))
cap = cv2.VideoCapture(video)
fps = cap.get(cv2.CAP_PROP_FPS) or 25.0
W, H = cap.get(3), cap.get(4)
frames, boxes = [], []
box = None   # crop box (x0,y0,x1,y1) in pixels
img_lm = mk(mp.tasks.vision.RunningMode.IMAGE)
i = -1
while True:
    ok, fr = cap.read()
    if not ok: break
    i += 1
    t = i / fps
    if t < t0: continue
    if t > t1: break
    rgb = cv2.cvtColor(fr, cv2.COLOR_BGR2RGB)
    def run(img):
        return img_lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(img)))
    res, off, sc = None, (0, 0), 1.0
    if box is not None:
        x0, y0, x1, y1 = [int(v) for v in box]
        crop = rgb[y0:y1, x0:x1]
        s = max(1.0, 640 / max(1, (y1 - y0)))
        crop = cv2.resize(crop, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)
        res, off, sc = run(crop), (x0, y0), s
        cw, ch = crop.shape[1], crop.shape[0]
    if not res or not res.pose_landmarks:
        s = max(1.0, 960 / W)
        big = cv2.resize(rgb, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)
        res, off, sc = run(big), (0, 0), s
        cw, ch = big.shape[1], big.shape[0]
    if res and res.pose_landmarks:
        # choose the pose closest to the tracked box centre (or the picked point)
        def centre(lms):
            xs = [p.x * cw / sc + off[0] for p in lms]; ys = [p.y * ch / sc + off[1] for p in lms]
            return (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, min(xs), min(ys), max(xs), max(ys)
        cands = [centre(l) for l in res.pose_landmarks]
        ref = ((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) if box is not None else ((pick[0] * W, pick[1] * H) if pick else (W / 2, H / 2))
        k = min(range(len(cands)), key=lambda j: (cands[j][0] - ref[0]) ** 2 + (cands[j][1] - ref[1]) ** 2)
        cx, cy, a, b, c, d = cands[k]
        h = max(d - b, 40) * 1.45; w = max(c - a, h * 0.75)
        box = [max(0, cx - w / 2), max(0, cy - h / 2), min(W, cx + w / 2), min(H, cy + h / 2)]
        wl = res.pose_world_landmarks[k]
        frames.append([[p.x, -p.y, -p.z, p.visibility] for p in wl])
        boxes.append(box)
    else:
        frames.append(None); boxes.append(None)
N = len(frames)
arr = np.full((N, 33, 4), np.nan)
for k, f in enumerate(frames):
    if f is not None: arr[k] = f
tt = np.arange(N)
for j in range(33):
    for c in range(4):
        v = arr[:, j, c]; g = ~np.isnan(v)
        if g.sum() >= 2: arr[:, j, c] = np.interp(tt, tt[g], v[g])
win = max(5, int(round(fps * 0.2)) | 1)
if N > win: arr[:, :, :3] = savgol_filter(arr[:, :, :3], win, 3, axis=0)
miss = sum(1 for f in frames if f is None)
json.dump({"fps": fps, "frames": np.round(arr, 4).tolist(), "missing": miss, "boxes": boxes}, open(out, "w"))
print(f"{video}: {N} frames @ {fps:.1f}fps, missing {miss}")
