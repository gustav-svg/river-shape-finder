# river lines that have no mapped banks (or are under 20 m): same distinctive-shape filter as streams, minus water already in the main library
import sys,glob,pickle,numpy as np
sys.path.insert(0,'.'); from lib import resample; from streams import select,runs
H=2**31-1; h=lambda x,y:((np.floor(x/.0006).astype(np.int64)*73856093)^(np.floor(y/.0006).astype(np.int64)*19349663))%H
seen=np.zeros(H,bool)
for f in sorted(glob.glob('world.npz.g*.npz')):
    g=np.load(f); w=g['W'].sum(1); m=w>=16; seen[h(g['px'][m],g['py'][m])]=True
print('marked',seen.sum(),flush=True)
import zipfile,os
if not os.path.exists('wz/cx.npy'): zipfile.ZipFile('world.npz').extractall('wz')
co,cw,cx=[np.load(f'wz/{k}.npy',mmap_mode='r') for k in('co','cw','cx')];names=pickle.load(open('world.npz.names','rb'))
G=24;cut=np.searchsorted(co,len(cx)*np.arange(G+1)/G);cut[0]=0;cut[-1]=len(co)-1
for k in range(G):
    if os.path.exists(f'st/rv{k:02d}.npz'): continue
    X=[];Y=[];N=[];NM=[]
    a,b=cut[k],cut[k+1];o=co[a:b+1];s=np.array(cx[o[0]:o[-1]])
    px,py,po,sv=resample(s[:,0].copy(),s[:,1].copy(),np.array(o-o[0]),10.); keep=select(px,py,po,10.); i=np.flatnonzero(keep)
    c=np.zeros(len(i),bool)
    for dx in (-.0006,0,.0006):
        for dy in (-.0006,0,.0006): c|=seen[h(px[i]+dx,py[i]+dy)]
    keep[i[c]]=False; st,en=runs(keep,po); q=(en-st)>=32; way=np.array(cw[o[0]:o[-1]]);del s
    for p,r in zip(st[q].tolist(),en[q].tolist()): X.append(px[p:r]);Y.append(py[p:r]);N.append(r-p);NM.append(names[way[sv[(p+r)//2]]][0])
    print(k,round(len(px)*.01),'km, kept',round(sum(N)*.01),flush=True)
    np.savez(f'st/rv{k:02d}.npz',px=np.concatenate(X),py=np.concatenate(Y),n=np.array(N),name=np.array(NM))
