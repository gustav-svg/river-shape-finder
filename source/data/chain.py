import sys,glob,numpy as np,pyarrow.parquet as pq,pyarrow as pa,pyarrow.compute as pc,shapely,time,collections
files=sorted(glob.glob(sys.argv[1])); out=sys.argv[2]; DS=60.
sys.path.insert(0,'/home/user'); from lib import *
X=[];O=[0];names=[];tot=0;seen=set()
for f in files:
    t=pq.read_table(f,columns=['id','name','en','sub','gt','g']); t=t.filter(pc.and_(pc.equal(t['sub'],'river'),pc.is_in(t['gt'],pa.array([2,5],pa.int8()))))
    g=shapely.from_wkb(t['g'].to_numpy(zero_copy_only=False)); 
    g,ix=shapely.get_parts(g,return_index=True)
    c,ci=shapely.get_coordinates(g,return_index=True)
    X.append(c); O.extend((tot+np.cumsum(np.bincount(ci,minlength=len(g)))).tolist()); tot+=len(c)
    nm=t['name'].to_pylist();en=t['en'].to_pylist(); names+= [ (en[i] or nm[i] or '',nm[i] or '') for i in ix]
X=np.concatenate(X);O=np.array(O);n=len(O)-1
print('ways',n,'verts',len(X))
ends=np.stack([X[O[:-1]],X[O[1:]-1]],1).reshape(-1,2)   # 2 per way
key=np.round(ends*1e7).astype(np.int64); key=key[:,0]*4000000000+key[:,1]
# direction pointing out of the way at each end, using a point a bit inside
def inner(i,e):
    a,b=O[i],O[i+1]; k=min(3,b-a-1); p=X[a+k] if e==0 else X[b-1-k]; q=X[a] if e==0 else X[b-1]
    d=(q-p)*[np.cos(q[1]*np.pi/180),1]; l=np.hypot(*d); return d/l if l else d
order=np.argsort(key,kind='stable'); ks=key[order]; st=np.flatnonzero(np.r_[True,ks[1:]!=ks[:-1]]); en=np.r_[st[1:],len(ks)]
mate=np.full(2*n,-1)
for a,b in zip(st.tolist(),en.tolist()):
    if b-a==1: continue
    e=order[a:b].tolist()
    if b-a==2:
        if e[0]>>1!=e[1]>>1: mate[e[0]]=e[1];mate[e[1]]=e[0]
        continue
    if b-a>8: continue
    d=[inner(j>>1,j&1) for j in e]; c=[]
    for p in range(len(e)):
        for q in range(p):
            if e[p]>>1==e[q]>>1: continue
            s=-float(d[p]@d[q]); np_=names[e[p]>>1][1];nq=names[e[q]>>1][1]
            s+= .8 if np_ and np_==nq else (-.0); s+= .5 if (e[p]&1)!=(e[q]&1) else 0
            c.append((s,p,q))
    used=set()
    for s,p,q in sorted(c,reverse=True):
        if p in used or q in used or s<0: continue
        used|={p,q}; mate[e[p]]=e[q];mate[e[q]]=e[p]
done=np.zeros(n,bool); cx=[];co=[0];cw=[];T=0
for start_pass in (0,1):
    for i in range(n):
        if done[i]: continue
        if start_pass==0:
            if mate[2*i]<0: e=2*i
            elif mate[2*i+1]<0: e=2*i+1
            else: continue
        else: e=2*i
        L=0
        while e>=0 and not done[e>>1]:
            w=e>>1; done[w]=True; s=X[O[w]:O[w+1]]
            if e&1: s=s[::-1]
            if L: s=s[1:]
            cx.append(s);cw.append(np.full(len(s),w,np.int32));L+=len(s)
            e=mate[e^1]
        T+=L;co.append(T)
cx=np.concatenate(cx);cw=np.concatenate(cw);co=np.array(co)
print('chains',len(co)-1)
np.savez(out,cx=cx,cw=cw,co=co); import pickle; pickle.dump(names,open(out+'.names','wb'))
