# python build.py rivers.bin : writes dist/ (one file to download) and site/ (for hosting)
import gzip,base64,sys,os,shutil,hashlib
os.system('clang --target=wasm32 -O3 -msimd128 -ffast-math -nostdlib -Wl,--no-entry -Wl,--import-memory -Wl,-z,stack-size=16384 -o kernel.wasm app/kernel.c')
match=open('app/match.js').read().replace('/*WASM*/',base64.b64encode(open('kernel.wasm','rb').read()).decode()); open('match.node.js','w').write(match)
page=open('app/index.html').read()
for k,v in (('/*PHOTO*/',open('app/photo.js').read()),('/*WORKER*/',match)):
    assert k in page; page=page.replace(k,v)
data=gzip.compress(open(sys.argv[1],'rb').read(),9,mtime=0)
os.makedirs('dist',exist_ok=True); open('dist/River shape finder.html','w').write(page.replace('/*RIVERS*/',base64.b64encode(data).decode()))
shutil.rmtree('site/rivers',ignore_errors=True); os.makedirs('site/rivers'); ver=hashlib.sha1(data).hexdigest()[:8]+'-'; P=20_000_000; parts=[data[i:i+P] for i in range(0,len(data),P)]
for i,b in enumerate(parts): open(f'site/rivers/{ver}{i}.bin','wb').write(b)
s=page.replace('/*RIVERS*/','').replace('/*PARTS*/',','.join(str(len(b)) for b in parts)).replace("/*VER*/''",repr(ver)).replace('<!--CONFIG-->','<script src="config.js"></script>')
open('site/index.html','w').write(s); open('site/.nojekyll','w').close()
if not os.path.exists('site/config.js'): open('site/config.js','w').write("// Paste your free Esri key between the quotes. Limit the key to this website's address first: anyone can read this file.\nwindow.ESRI_KEY = '';\n")
print('data MB',len(data)/1e6)
