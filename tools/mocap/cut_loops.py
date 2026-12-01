import json, numpy as np, sys
def load(n): return json.load(open(f'mocap/lm_{n}.json'))
J=list(range(11,33))
def dist(F,a,b):
    A=np.array(F[a])[J,:3]; B=np.array(F[b])[J,:3]
    A-= (A[12]+A[13])/2; B-=(B[12]+B[13])/2   # hips (23,24 -> idx 12,13) centred
    return np.linalg.norm(A-B,axis=1).sum()
def loop(n,a,b,out,blend=5):
    d=load(n); F=d['frames']
    best=(1e9,a,b)
    for s in range(max(0,a-4),a+5):
        for e in range(b-6,min(len(F)-1,b+7)):
            if e-s<14: continue
            v=dist(F,s,e)
            if v<best[0]: best=(v,s,e)
    _,s,e=best
    seg=[list(map(list,f)) for f in F[s:e]]
    # cross-blend the tail toward the head so the loop seam is invisible
    for k in range(blend):
        t=(k+1)/(blend+1); i=len(seg)-blend+k
        seg[i]=[[ (1-t)*seg[i][j][c]+t*F[s+k][j][c] for c in range(4)] for j in range(33)]
    json.dump({'fps':d['fps'],'frames':seg},open(out,'w')); print(n,'loop',s,e,'seam',round(best[0],3))
def cut(n,a,b,out):
    d=load(n); json.dump({'fps':d['fps'],'frames':d['frames'][a:b]},open(out,'w')); print(n,'cut',a,b)
loop('shuf',24,48,'mocap/seg_shufL.json')
loop('shuf',48,72,'mocap/seg_shufR.json')
loop('back',16,44,'mocap/seg_back.json')
loop('ready',40,120,'mocap/seg_ready.json',blend=8)
cut('cele',0,104,'mocap/seg_cele.json')
