"""Video -> 3D body landmarks (MediaPipe Pose, world coordinates in metres).

usage: python extract.py model.task video.mp4 out.json
Writes {fps, frames:[[33*[x,y,z,vis]] | null, ...]} with y up, z toward the camera,
smoothed over time (Savitzky-Golay), gaps interpolated.
"""
import json, sys
import numpy as np
import cv2
import mediapipe as mp
from scipy.signal import savgol_filter

model, video, out = sys.argv[1], sys.argv[2], sys.argv[3]
BaseOptions = mp.tasks.BaseOptions
PoseLandmarker = mp.tasks.vision.PoseLandmarker
opts = mp.tasks.vision.PoseLandmarkerOptions(
    base_options=BaseOptions(model_asset_path=model),
    running_mode=mp.tasks.vision.RunningMode.VIDEO,
    num_poses=1, min_pose_detection_confidence=0.4, min_tracking_confidence=0.4)
cap = cv2.VideoCapture(video)
fps = cap.get(cv2.CAP_PROP_FPS) or 24.0
frames, img2d = [], []
with PoseLandmarker.create_from_options(opts) as lm:
    i = 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        res = lm.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), int(i * 1000 / fps))
        if res.pose_world_landmarks:
            w = res.pose_world_landmarks[0]
            frames.append([[p.x, -p.y, -p.z, p.visibility] for p in w])
            n = res.pose_landmarks[0]
            img2d.append([[p.x, p.y] for p in n])
        else:
            frames.append(None); img2d.append(None)
        i += 1
N = len(frames)
arr = np.full((N, 33, 4), np.nan)
for k, f in enumerate(frames):
    if f is not None:
        arr[k] = f
# interpolate gaps per coordinate
t = np.arange(N)
for j in range(33):
    for c in range(4):
        v = arr[:, j, c]; good = ~np.isnan(v)
        if good.sum() >= 2:
            arr[:, j, c] = np.interp(t, t[good], v[good])
# temporal smoothing (keeps fast swings: short window, low order)
win = max(5, int(round(fps * 0.22)) | 1)
if N > win:
    arr[:, :, :3] = savgol_filter(arr[:, :, :3], win, 3, axis=0)
missing = sum(1 for f in frames if f is None)
json.dump({"fps": fps, "frames": np.round(arr, 4).tolist(), "missing": missing,
           "img2d": img2d}, open(out, "w"))
print(f"{video}: {N} frames @ {fps:.1f}fps, missing {missing}")
