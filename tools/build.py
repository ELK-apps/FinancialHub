"""Builds the published app. Run from the repo root:  python3 tools/build.py
Reads source/Dashboard.html + tools/loader.html and writes index.html. Also builds backend/engine.js and backend/engine.json (tools/build_engine.py)."""
import time, shutil, json, subprocess
subprocess.run(['python3', 'tools/build_engine.py'], check=True)
ENGINE_VERSION = json.load(open('backend/engine.json'))['version']
d = open('source/Dashboard.html').read()
def rep(a, b):
    global d
    assert d.count(a) == 1, 'anchor not found once: ' + a[:60]
    d = d.replace(a, b)
rep('<base target="_top">\n', '')
rep('<title>Spending</title>', '''<title>Spending</title>
<link rel="manifest" href="manifest.json">
<link rel="apple-touch-icon" href="apple-touch-icon.png">
<link rel="icon" type="image/png" href="icon-192.png">''')
rep('#fatal{', '.loading{text-align:center;color:var(--ink3);padding:120px 20px}\n.setup{padding:calc(40px + env(safe-area-inset-top)) 20px;max-width:560px;margin:0 auto}\n.setup label{display:block;font-size:13px;color:var(--ink2);margin:14px 0 6px}\n.setup input{width:100%;font:inherit;font-size:16px;padding:12px 14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink)}\n.setup p{color:var(--ink2);font-size:14px}\n#fatal{')
rep('var BOOT = __PAYLOAD__;', 'var BOOT = null;')
rep('(function(){\nvar D = BOOT.data', 'window.startApp=function(){\nvar D = BOOT.data')
rep("else{render();maybeIntro();}\n})();", "else{render();maybeIntro();}\n};")
rep('</body>', open('tools/loader.html').read() + '</body>')
d = d.replace('__LATESTENGINE__', ENGINE_VERSION)
d = d.replace('__APPVER__', time.strftime('%Y.%m.%d-%H%M', time.gmtime()))
open('index.html', 'w').write(d)
print('built index.html')
