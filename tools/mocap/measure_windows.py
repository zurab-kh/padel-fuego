"""Summarise PadelTracker100 labels.zip (doi:10.5281/zenodo.17020011).
Use only for relative timing. Projected joint positions are not 3D angles.
Run python tools/mocap/measure_windows.py labels.zip
"""
import collections
import itertools
import json
import math
import statistics
import sys
import zipfile


def frames(archive, name):
    data = json.loads(archive.read(name))
    ids = {x["id"]: x["file_name"] for x in data["images"]}
    out = collections.defaultdict(list)
    for ann in data["annotations"]:
        if ann["category_id"] == 1 and not ann["attributes"]["occluded"]:
            out[ids[ann["image_id"]]].append(ann)
    return out


def measure(archive, prefix, samples):
    poses = frames(archive, prefix+"pose.json")
    balls = frames(archive, prefix+"ball.json")
    rows = archive.read(prefix+"shots.csv").decode().splitlines()[1:]
    for kind, group in itertools.groupby(rows, lambda r: r.split(";")[-1]):
        names = [r.split(";")[0] for r in group]
        if kind in ("Other", "0") or not 8 <= len(names) <= 35:
            continue
        # Find a plausible hitter and contact within the annotated interval.
        best = .34
        for i, name in enumerate(names):
            for ball in balls[name]:
                x, y, w, h = ball["bbox"]
                for pose in poses[name]:
                    p = pose["keypoints"]
                    for wrist in (27, 30):
                        if not p[wrist+2]:
                            continue
                        d = math.dist(p[wrist:wrist+2], (x+w/2, y+h/2))/max(1, pose["bbox"][3])
                        if d < best:
                            best, hit = d, i
        if best < .34 and 1 < hit < len(names)-2:
            samples[kind].append((hit, len(names)-1-hit))


if __name__ == "__main__":
    samples = collections.defaultdict(list)
    with zipfile.ZipFile(sys.argv[1]) as archive:
        for gender in ("F", "M"):
            measure(archive, "2022_BCN_Final"+gender+"_1_", samples)
    for kind, values in sorted(samples.items()):
        print(kind, len(values), "median before/after (ms)",
              *(round(statistics.median(col)*1000/30) for col in zip(*values)))
