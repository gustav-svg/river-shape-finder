import numpy as np, numba as nb, math
from numba import njit, prange
R=111319.49
@njit(cache=True)
def build_grid(cx,cy,ncell_hash):
    n=len(cx); cnt=np.zeros(ncell_hash+1,np.int64)
    h=np.empty(n,np.int64)
    for i in range(n):
        h[i]=((cx[i]*73856093)^(cy[i]*19349663))%ncell_hash; cnt[h[i]+1]+=1
    for i in range(ncell_hash): cnt[i+1]+=cnt[i]
    pos=cnt.copy(); idx=np.empty(n,np.int64)
    for i in range(n): idx[pos[h[i]]]=i; pos[h[i]]+=1
    return cnt,idx
CELL=0.004
@njit(cache=True)
def seg_cells(ax,ay,bx,by):
    # register each segment into every cell its bbox touches (segments are short)
    tot=0; n=len(ax)
    for p in range(2):
        if p==1:
            sx=np.empty(tot,np.int64);sy=np.empty(tot,np.int64);sid=np.empty(tot,np.int64);tot=0
        for i in range(n):
            x0=int(math.floor(min(ax[i],bx[i])/CELL));x1=int(math.floor(max(ax[i],bx[i])/CELL))
            y0=int(math.floor(min(ay[i],by[i])/CELL));y1=int(math.floor(max(ay[i],by[i])/CELL))
            if (x1-x0+1)*(y1-y0+1)>400: continue
            for x in range(x0,x1+1):
                for y in range(y0,y1+1):
                    if p==1: sx[tot]=x;sy[tot]=y;sid[tot]=i
                    tot+=1
    return sx,sy,sid
@njit(parallel=True,cache=True)
def cast(px,py,nx,ny,maxm,ax,ay,bx,by,cnt,idx,cx,cy,sid,H):
    """for every point, distance (m) to first bank along +n and -n, with inside test. n in metres frame."""
    N=len(px); out=np.zeros((N,2),np.float32)
    for i in prange(N):
        k=math.cos(py[i]*math.pi/180)
        for s in range(2):
            sg=1.0 if s==0 else -1.0
            dx=nx[i]*sg/(R*k); dy=ny[i]*sg/R   # degrees per metre
            ts=np.empty(48); sd=np.empty(48,np.int64); m=0
            # step through cells
            X=int(math.floor(px[i]/CELL));Y=int(math.floor(py[i]/CELL))
            stx=1 if dx>0 else -1; sty=1 if dy>0 else -1
            tdx=CELL/abs(dx) if dx!=0 else 1e18; tdy=CELL/abs(dy) if dy!=0 else 1e18
            tx=(((X+1)*CELL-px[i])/dx if dx>0 else (X*CELL-px[i])/dx) if dx!=0 else 1e18
            ty=(((Y+1)*CELL-py[i])/dy if dy>0 else (Y*CELL-py[i])/dy) if dy!=0 else 1e18
            tcur=0.0; found=0.0
            while tcur<maxm:
                tn=min(tx,ty)
                h=((X*73856093)^(Y*19349663))%H; m=0
                for q in range(cnt[h],cnt[h+1]):
                    j=idx[q]
                    if cx[j]!=X or cy[j]!=Y: continue
                    g=sid[j]
                    ex=bx[g]-ax[g];ey=by[g]-ay[g]
                    # metres-frame cross for side
                    den=dx*ey-dy*ex
                    if den==0: continue
                    qx=ax[g]-px[i];qy=ay[g]-py[i]
                    t=(qx*ey-qy*ex)/den; u=(qx*dy-qy*dx)/den
                    if t<0 or t<tcur-1e-6 or t>=tn+1e-6 or u<0 or u>=1: continue
                    if m<48: ts[m]=t; sd[m]=1 if den>0 else -1; m+=1
                # earliest non-cancelling hit
                best=0.0
                while m>0:
                    a=0
                    for z in range(1,m):
                        if ts[z]<ts[a]: a=z
                    t0=ts[a]; net=0; w=0
                    for z in range(m):
                        if ts[z]<=t0+0.02: net+=sd[z]
                        else: ts[w]=ts[z];sd[w]=sd[z];w+=1
                    m=w
                    if net!=0: best=t0 if net>0 else -1.0; break
                if best!=0.0:
                    found=best; break
                tcur=tn
                if tx<ty: X+=stx; tx+=tdx
                else: Y+=sty; ty+=tdy
            out[i,s]=max(found,0.3) if found>0 else (-1 if found<0 else 0)
    return out
@njit(cache=True)
def resample(x,y,off,ds):
    """each chain -> points every ds metres. returns px,py,poff,src vertex"""
    n=len(off)-1; tot=0; poff=np.zeros(n+1,np.int64)
    for p in range(2):
        if p==1: ox=np.empty(tot);oy=np.empty(tot);src=np.empty(tot,np.int64);tot=0
        for c in range(n):
            a,b=off[c],off[c+1]; nxt=0.0; acc=0.0
            for i in range(a,b-1):
                k=math.cos(y[i]*math.pi/180); L=math.hypot((x[i+1]-x[i])*R*k,(y[i+1]-y[i])*R)
                while nxt<=acc+L and L>0:
                    f=(nxt-acc)/L
                    if p==1: ox[tot]=x[i]+f*(x[i+1]-x[i]);oy[tot]=y[i]+f*(y[i+1]-y[i]);src[tot]=i
                    tot+=1; nxt+=ds
                acc+=L
            poff[c+1]=tot
    return ox,oy,poff,src
@njit(parallel=True,cache=True)
def normals(px,py,poff,h):
    n=len(px);nx=np.zeros(n);ny=np.zeros(n)
    for c in prange(len(poff)-1):
        a,b=poff[c],poff[c+1]
        for i in range(a,b):
            i0=max(a,i-h);i1=min(b-1,i+h); k=math.cos(py[i]*math.pi/180)
            dx=(px[i1]-px[i0])*k;dy=py[i1]-py[i0];l=math.hypot(dx,dy)
            if l>0: nx[i]=-dy/l;ny[i]=dx/l
            else: ny[i]=1.0
    return nx,ny
@njit(cache=True)
def reaches(w,poff,thr,DS):
    out=[]
    for c in range(len(poff)-1):
        s=-1;last=-1
        for i in range(poff[c],poff[c+1]):
            if w[i]>=thr:
                if s<0: s=i
                elif i-last>max(480/DS,min(2400/DS,2*w[last]/DS)): out.append((s,last+1)); s=i
                last=i
        if s>=0: out.append((s,last+1))
    return out
