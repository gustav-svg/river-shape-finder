import sys,os,subprocess,pyarrow as pa,pyarrow.parquet as pq,pyarrow.compute as pc
i=int(sys.argv[1]); fn=open('files.txt').read().split()[i]
B='https://overturemaps-us-west-2.s3.amazonaws.com/release/2026-12-16.0/theme=base/type=water/'
raw=f'raw/{i:02d}.parquet'; out=f'work/{i:02d}.parquet'
if os.path.exists(out): sys.exit()
if not os.path.exists(raw):
    subprocess.check_call(['curl','-sf','--retry','5','-C','-','-o',raw+'.tmp',B+fn]); os.rename(raw+'.tmp',raw)
def en(n):
    c=pc.struct_field(n,'common'); 
    return pa.array([ (dict(x).get('en') if x else None) for x in c.to_pylist()],pa.string())
f=pq.ParquetFile(raw); w=None
for b in f.iter_batches(batch_size=100000,columns=['id','names.primary','names.common','subtype','class','is_intermittent','geometry','bbox']):
    t=pa.table({'id':b['id'],'name':pc.struct_field(b['names'],'primary'),'en':en(b['names']),'cls':b['class'],'sub':b['subtype'],'inter':b['is_intermittent'],
      'g':pc.cast(b['geometry'].storage if hasattr(b['geometry'],'storage') else b['geometry'],pa.binary()),
      **{k:pc.cast(pc.struct_field(b['bbox'],k),pa.float64()) for k in('xmin','ymin','xmax','ymax')}})
    d=pc.max_element_wise(pc.subtract(t['xmax'],t['xmin']),pc.subtract(t['ymax'],t['ymin']))
    m=pc.or_(pc.equal(t['sub'],'river'),pc.and_(pc.is_in(t['cls'],pa.array(['water','canal','stream','tidal_channel','oxbow'])),pc.greater(d,0.008)))
    # drop stream/canal LINES: WKB type byte 1 -> 2
    t=t.append_column('gt',pa.array([x[1] if x[0]==1 else x[4] for x in t['g'].to_pylist()],pa.int8()))
    m=pc.and_(m,pc.or_(pc.equal(t['sub'],'river'),pc.is_in(t['gt'],pa.array([3,6],pa.int8()))))
    t=t.filter(m)
    if w is None: w=pq.ParquetWriter(out+'.tmp',t.schema,compression='zstd')
    w.write_table(t)
w.close(); os.rename(out+'.tmp',out); os.remove(raw); print(i,os.path.getsize(out)/1e6,flush=True)
