# python build.py rivers.bin streams.bin : writes site/ (the whole app, ready for any web host)
import gzip,base64,sys,os,shutil,hashlib,json
os.system('clang --target=wasm32 -O3 -msimd128 -ffast-math -nostdlib -Wl,--no-entry -Wl,--import-memory -Wl,-z,stack-size=16384 -o kernel.wasm app/kernel.c')
match=open('app/match.js').read().replace('/*WASM*/',base64.b64encode(open('kernel.wasm','rb').read()).decode()); open('match.node.js','w').write(match)
page=open('app/index.html').read(); P=20_000_000
shutil.rmtree('site/rivers',ignore_errors=True); os.makedirs('site/rivers')
for tag,f in (('/*RIVERS*/',sys.argv[1]),('/*STREAMS*/',sys.argv[2])):
    data=gzip.compress(open(f,'rb').read(),9,mtime=0); ver=hashlib.sha1(data).hexdigest()[:8]+'-'; parts=[data[i:i+P] for i in range(0,len(data),P)]; print(tag,len(data)/1e6,'MB')
    for i,b in enumerate(parts): open(f'site/rivers/{ver}{i}.bin','wb').write(b)
    assert tag in page; page=page.replace(tag,json.dumps(ver)+','+json.dumps([len(b) for b in parts]))
for k,v in (('/*PHOTO*/',open('app/photo.js').read()),('/*WORKER*/',match),('<!--CONFIG-->','<script src="config.js"></script>')):
    assert k in page; page=page.replace(k,v)
open('site/index.html','w').write(page); open('site/.nojekyll','w').close()
