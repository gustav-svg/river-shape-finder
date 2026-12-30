import sys,glob,numpy as np,pyarrow.parquet as pq,pyarrow as pa,pyarrow.compute as pc,shapely,time
sys.path.insert(0,'/home/user'); from lib import *
DS=20.;g_,G_=int(sys.argv[3]),int(sys.argv[4])
d=np.load(sys.argv[1]);files=sorted(glob.glob(sys.argv[2]));cx,cw,co=d['cx'],d['cw'],d['co']
cut=np.searchsorted(co,len(cx)*np.arange(G_+1)/G_);cut[0]=0;cut[-1]=len(co)-1;a,b=cut[g_],cut[g_+1];co=co[a:b+1]
cx=cx[co[0]:co[-1]];cw=cw[co[0]:co[-1]];co=co-co[0]
px,py,poff,sv=resample(cx[:,0].copy(),cx[:,1].copy(),co,DS);way=cw[sv];del d,sv,cx,cw
print('km',len(px)*DS/1e3,flush=True)
nx,ny=normals(px,py,poff,3); W=np.zeros((len(px),2),np.float32); MAXM=4000.
for f in files:
    t0=time.time(); t=pq.read_table(f,columns=['gt','g','xmin','ymin','xmax','ymax']); t=t.filter(pc.is_in(t['gt'],pa.array([3,6],pa.int8())))
    bb=np.stack([t[k].to_numpy() for k in('xmin','ymin','xmax','ymax')],1)
    # only points in coarse cells occupied by polygon boxes
    m=(px>=bb[:,0].min()-.05)&(px<=bb[:,2].max()+.05)&(py>=bb[:,1].min()-.05)&(py<=bb[:,3].max()+.05)
    I=np.flatnonzero(m)
    q=np.zeros((1801,3601),bool); x0=np.floor((bb[:,0]+180)*10).astype(int);x1=np.floor((bb[:,2]+180)*10).astype(int);y0=np.floor((bb[:,1]+90)*10).astype(int);y1=np.floor((bb[:,3]+90)*10).astype(int)
    for a_,b_,c_,d_ in set(zip(x0,x1,y0,y1)): q[c_:d_+1,a_:b_+1]=True
    I=I[q[np.floor((py[I]+90)*10).astype(int),np.floor((px[I]+180)*10).astype(int)]]
    for s in range(0,len(bb),60000):
        g=shapely.orient_polygons(shapely.get_parts(shapely.from_wkb(t['g'].slice(s,60000).to_numpy(zero_copy_only=False))))
        r=shapely.get_rings(g); c,ci=shapely.get_coordinates(r,return_index=True)
        k=ci[1:]==ci[:-1]; A=c[:-1][k];B=c[1:][k]
        sx,sy,sid=seg_cells(A[:,0],A[:,1],B[:,0],B[:,1]); H=max(1024,len(sx)*2)
        cnt,idx=build_grid(sx,sy,H)
        o=cast(px[I],py[I],nx[I],ny[I],MAXM,A[:,0].copy(),A[:,1].copy(),B[:,0].copy(),B[:,1].copy(),cnt,idx,sx,sy,sid,H)
        ok=(o>0).all(1); w=o.sum(1); better=ok&((W[I,0]==0)|(w<W[I].sum(1))) ; W[I[better]]=o[better]
    print(f,len(I),'segs',len(A),round(time.time()-t0,1),flush=True)
w=W.sum(1);rs=reaches(w,poff,12.,DS);rs=[r for r in rs if r[1]-r[0]>30]
I=np.concatenate([np.arange(a,b) for a,b in rs]);roff=np.r_[0,np.cumsum([b-a for a,b in rs])]
np.savez(f'{sys.argv[1]}.g{g_:02d}.npz',px=px[I],py=py[I],nx=nx[I],ny=ny[I],W=W[I],way=way[I],roff=roff)
for q in (10,15,20,25,30,50,100,300,1000): print(q,'m+',round((w>q).sum()*DS/1e3),'km')
