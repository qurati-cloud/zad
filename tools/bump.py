# Adds a version stamp to every file reference so browsers load the newest files after each update.
import re, time, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
v = time.strftime('%Y%m%d%H%M')
def sub(text):
    text = re.sub(r"((?:from\s+|import\()\s*['\"](?:\./|\.\./)[^'\"?]+\.m?js)(\?v=\d+)?(['\"])", lambda m: f"{m.group(1)}?v={v}{m.group(3)}", text)
    return text
for f in list((root / 'js').glob('*.js')):
    f.write_text(sub(f.read_text()))
idx = root / 'index.html'; t = idx.read_text()
t = re.sub(r'(src="js/app\.js)(\?v=\d+)?"', rf'\1?v={v}"', t)
t = re.sub(r'(href="css/app\.css)(\?v=\d+)?"', rf'\1?v={v}"', t)
idx.write_text(t)
sw = root / 'sw.js'; t = sw.read_text()
t = re.sub(r"const VERSION = 'zad-[^']*'", f"const VERSION = 'zad-{v}'", t)
sw.write_text(t)
print('version', v)
