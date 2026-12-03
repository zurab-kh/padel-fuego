import json, sys, numpy as np, cv2
d = json.load(open(sys.argv[1])); F = np.array(d['frames']); out = sys.argv[2]
idx = [int(x) for x in sys.argv[3].split(',')] if len(sys.argv) > 3 else list(np.linspace(0, len(F) - 1, 8).astype(int))
E = [(11,12),(11,13),(13,15),(12,14),(14,16),(11,23),(12,24),(23,24),(23,25),(25,27),(24,26),(26,28),(27,31),(28,32),(0,11),(0,12)]
tiles = []
for k in idx:
    f = F[k]
    for view in ('front', 'side'):
        img = np.full((260, 200, 3), 30, np.uint8)
        for a, b in E:
            pa, pb = f[a], f[b]
            def P(p): return (int(100 + (p[0] if view == 'front' else p[2]) * 120), int(140 - p[1] * 120))
            col = (80, 200, 255) if a in (12, 14, 16) or b in (12, 14, 16) else (255, 160, 60) if a in (11, 13, 15) or b in (11, 13, 15) else (200, 200, 200)
            cv2.line(img, P(pa), P(pb), col, 2)
        cv2.putText(img, f'{k} {view}', (5, 15), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 1)
        tiles.append(img)
rows = [np.hstack(tiles[i:i + 8]) for i in range(0, len(tiles), 8)]
w = max(r.shape[1] for r in rows); rows = [np.pad(r, ((0, 0), (0, w - r.shape[1]), (0, 0))) for r in rows]
cv2.imwrite(out, np.vstack(rows))
