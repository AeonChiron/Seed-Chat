"""Build SeedChat.html from src/page.html + src/app.js, with fonts and libraries inlined.

Run:  python build.py
The result loads nothing from the internet. Its Content-Security-Policy only allows
connections to the page's own server (localhost:8765) and Ollama (127.0.0.1:11434).
"""
import base64
import re
from pathlib import Path

ROOT = Path(__file__).parent
V = ROOT / "vendor-src"

page = (ROOT / "src" / "page.html").read_text(encoding="utf-8")
app = (ROOT / "src" / "app.js").read_text(encoding="utf-8")


def rep(old, new):
    global page
    assert page.count(old) == 1, f"expected once: {old[:70]!r}"
    page = page.replace(old, new)


# Strip the old Claude-artifact bits and CDN links.
rep('<script type="application/json" id="claude-artifacts-manifest">{"permissions":["full-access"]}</script>\n', "")
page = re.sub(r'<meta name="claude:search"[^>]*>\n', "", page)
rep('<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource-variable/onest@5/index.css">\n', "")
rep('<script src="https://cdn.jsdelivr.net/npm/marked@15.0.12/marked.min.js"></script>\n', "")
rep('<script src="https://cdn.jsdelivr.net/npm/dompurify@3.5.0/dist/purify.min.js"></script>\n', "")

# 'self' + 'wasm-unsafe-eval' + blob: workers are for voice typing (Whisper runs in the page).
csp = ("<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; "
       "script-src 'self' blob: 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
       "style-src 'unsafe-inline'; font-src data:; img-src data:; media-src blob:; "
       "connect-src 'self' http://127.0.0.1:11434; base-uri 'none'; form-action 'none'\">\n")


def b64(name):
    return base64.b64encode((V / name).read_bytes()).decode()


font_css = (
    '<style>@font-face{font-family:"Geist Variable";font-style:normal;font-display:swap;font-weight:100 900;'
    f'src:url(data:font/woff2;base64,{b64("geist-latin-ext-wght-normal.woff2")}) format("woff2-variations");'
    "unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,"
    "U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}"
    '@font-face{font-family:"Geist Variable";font-style:normal;font-display:swap;font-weight:100 900;'
    f'src:url(data:font/woff2;base64,{b64("geist-latin-wght-normal.woff2")}) format("woff2-variations");'
    "unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,"
    "U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}</style>\n"
)


def inline_js(name):
    return "<script>" + (V / name).read_text(encoding="utf-8").replace("</script", "<\\/script") + "</script>\n"


rep('<meta name="color-scheme" content="dark">\n',
    '<meta name="color-scheme" content="dark">\n' + csp + font_css + inline_js("marked.min.js") + inline_js("purify.min.js"))
rep('      <button class="setup-btn" id="openSetup">Models and setup</button>',
    '      <button class="setup-btn" id="openSetup">Models and setup</button>\n'
    '      <button class="setup-btn" id="quitApp">Close Seed Chat</button>')
rep('<p class="sub" id="sheetSub">Everything here runs on your PC. Nothing is sent online.</p>',
    '<p class="sub" id="sheetSub">Everything here runs on your PC. Chats never leave it.</p>')

assert "</script" not in app
page = page.replace("/*APP*/", app)
(ROOT / "SeedChat.html").write_text(page, encoding="utf-8")
print(f"SeedChat.html: {len(page):,} bytes")
