# keeps only the distinctive parts of small streams: windows that turn a lot, at the size a close-up would show
import sys,os,subprocess,math,numpy as np,pyarrow as pa,pyarrow.parquet as pq,pyarrow.compute as pc,shapely
from numba import njit
sys.path.insert(0,'.'); from lib import resample
@njit(cache=True)
def wiggly(px,py,poff,step,win,need):
    """mark points lying in a window of `win` steps whose heading (smoothed) turns by at least `need` radians and is not a scribble"""
    keep=np.zeros(len(px),np.bool_)
    for c in range(len(poff)-1):
        a,b=poff[c],poff[c+1]; m=(b-a-1)//step
        if m<win: continue
        t=np.zeros(m); 
        for i in range(1,m):
            p=a+(i-1)*step;q=p+step;r=q+step; k=math.cos(py[q]*math.pi/180)
            x1=(px[q]-px[p])*k;y1=py[q]-py[p];x2=(px[r]-px[q])*k;y2=py[r]-py[q]
            t[i]=abs(math.atan2(x1*y2-y1*x2,x1*x2+y1*y2))
        s=0.
        for i in range(m):
            s+=t[i]
            if i>=win: s-=t[i-win]
            if i>=win-1 and s>=need: keep[a+(i-win+1)*step:a+(i+1)*step+1]=True
    return keep
def select(px,py,poff,ds):
    k=np.zeros(len(px),bool)
    for L in (320,560,980): # metres; 16 steps per window
        st=max(1,round(L/16/ds)); k|=wiggly(px,py,poff,st,16,float(os.environ.get('TURN','7.5')))
    return k
def runs(k,poff):
    c=np.zeros(len(k)+1,bool);c[poff]=True
    s=np.flatnonzero(k&(np.r_[True,~k[:-1]]|c[:-1]));e=np.flatnonzero(k&(np.r_[~k[1:],True]|c[1:]))+1
    return s,e
if __name__=='__main__':
    i=int(sys.argv[1]); fn=open('files.txt').read().split()[i]; raw=f'raw/{i:02d}.parquet'; out=f'st/{i:02d}.npz'
    if os.path.exists(out): sys.exit()
    if not os.path.exists(raw):
        subprocess.check_call(['curl','-sf','--retry','5','-C','-','-o',raw+'.tmp','https://overturemaps-us-west-2.s3.amazonaws.com/release/2026-12-16.0/theme=base/type=water/'+fn]); os.rename(raw+'.tmp',raw)
    X=[];Y=[];N=[];NM=[];tot=0.
    for b in pq.ParquetFile(raw).iter_batches(batch_size=200000,columns=['names.primary','names.common','class','geometry']):
        t=pa.table({'n':b['names'],'c':b['class'],'g':pc.cast(b['geometry'].storage if hasattr(b['geometry'],'storage') else b['geometry'],pa.binary())}).filter(pc.is_in(b['class'],pa.array(['stream','tidal_channel'])))
        if not len(t): continue
        g=shapely.from_wkb(t['g'].to_numpy(zero_copy_only=False)); ok=np.isin(shapely.get_type_id(g),(1,5)); ix=np.flatnonzero(ok); g=g[ix]
        g,q=shapely.get_parts(g,return_index=True); ix=ix[q]; c,ci=shapely.get_coordinates(g,return_index=True); off=np.r_[0,np.cumsum(np.bincount(ci,minlength=len(g)))]
        px,py,po,_=resample(c[:,0].copy(),c[:,1].copy(),off,10.); tot+=len(px)*.01
        s,e=runs(select(px,py,po,10.),po); w=np.searchsorted(po,s,side='right')-1
        for a,z,k in zip(s.tolist(),e.tolist(),w.tolist()):
            n=t['n'][int(ix[k])].as_py(); en=(dict(n['common']).get('en') if n and n['common'] else None) or (n and n['primary']) or ''
            X.append(px[a:z]);Y.append(py[a:z]);N.append(z-a);NM.append(en)
    np.savez(out,px=np.concatenate(X) if X else np.zeros(0),py=np.concatenate(Y) if Y else np.zeros(0),n=np.array(N,int),name=np.array(NM,dtype=object if not NM else str)); os.remove(raw)
    print(i,'streams km',round(tot),'kept km',round(sum(N)*.01),len(N),flush=True)
