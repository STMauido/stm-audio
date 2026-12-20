#!/usr/bin/env python3
"""CM5 Media Hub - parça sayfalardan tek dosyalık SPA (frontend/index.html) üretir.

Kaynaklar:
  frontend/src/views/*.html   Her ekran bağımsız bir sayfa (tarayıcıda tek başına açılabilir)
  frontend/src/shell/         Ortak kısımlar: gömülü fontlar, temel CSS, ekran yönlendirici
  frontend/src/app/*.js       Backend bağlantı kodları (varsa, view'lerden sonra eklenir)
  frontend/src/app/views/<id>.js
                              Varsa o ekranın tasarım dosyasındaki (demo) JS yerine kullanılır.
                              Tasarım güncellense de gerçek mantık kaybolmaz.

Her parça için yapılan dönüşüm:
  CSS  -> :root => #view-<id>, tüm seçicilere #view-<id> öneki, html/body/* kuralları atılır,
          @keyframes adlarına -<id> eki (çakışma olmasın diye)
  HTML -> <body> içeriği <div class="view" id="view-<id>"> içine alınır
  JS   -> kendi kapsamına (IIFE) alınır; document.getElementById/querySelector bu ekranla
          sınırlanır; 'xxx.html' sayfa bağlantıları showView('<id>') olur

Kullanım:  python3 tools/build.py [çıktı_dosyası]
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "frontend" / "src"
OUT = ROOT / "frontend" / "index.html"

# view id -> kaynak dosya (sıra = index'teki sıra)
VIEWS = [
    ("home", "home-screen.html"),
    ("music", "hifi-player.html"),
    ("webradio", "webradio-player.html"),
    ("fmradio", "fm-radio-player.html"),
    ("video", "video-player.html"),
    ("btmedia", "bluetooth-media-player.html"),
    ("bluetooth", "bluetooth-page.html"),
    ("wifi", "wifi-page.html"),
    ("screensettings", "screen-settings.html"),
    ("clocksettings", "clock-settings.html"),
    ("spectrum", "spectrum-settings.html"),
    ("storage", "storage-info.html"),
    ("systeminfo", "system-info.html"),
    ("apps", "apps-page.html"),
    ("settingsmenu", "settings-menu.html"),
    ("audiosettings", "audio-settings.html"),
    ("standby", "standby-screen.html"),
    ("volumepopup", "volume-popup.html"),
    ("remote", "remote-page.html"),
    ("keyboard", "keyboard-settings.html"),
    ("aux", "aux-page.html"),
    ("disc", "disc-page.html"),
    ("leds", "led-settings.html"),
    ("dlna", "dlna-settings.html"),
    ("receditor", "rec-editor.html"),
    ("signal", "signal-path.html"),
    ("rdesign", "remote-design.html"),
]
FILE_TO_VIEW = {f: v for v, f in VIEWS}

# Bazı ekranların stili başka bir kapsayıcıda da geçerli olmalı:
# ses göstergesi (volume-popup.html) her ekranın üstünde açılan #vol-overlay katmanında da kullanılır.
EXTRA_SCOPES = {"volumepopup": ["#vol-overlay"]}

# Başka bir ekranın içine yerleştirilen ekranlar: ayrı sayfa olmaz, ev sahibi ekrandaki
# <div data-embed="<id>"></div> yerine konur (Genel Ayarlar'ın kaydırmalı sayfaları).
# Tasarım dosyaları ayrı kalır; stil ve JS kapsamı (#view-<id>) aynen çalışır.
EMBEDS = {"volumepopup": "screensettings", "keyboard": "screensettings"}


def toc(indent="    "):
    return "\n".join(f"{indent}{v:<16} -> {f}" for v, f in VIEWS)


# ---------------------------------------------------------------- CSS
def split_blocks(css):
    """Üst düzey CSS'i (prelude, body) çiftlerine ayırır. Yorumlar prelude'da kalır."""
    blocks, i, n = [], 0, len(css)
    while i < n:
        j = css.find("{", i)
        if j == -1:
            break
        depth, k = 1, j + 1
        while k < n and depth:
            if css.startswith("/*", k):
                k = css.index("*/", k) + 2
                continue
            if css[k] == "{":
                depth += 1
            elif css[k] == "}":
                depth -= 1
            k += 1
        blocks.append((css[i:j], css[j + 1:k - 1]))
        i = k
    return blocks


def strip_comments(s):
    return re.sub(r"/\*.*?\*/", "", s, flags=re.S)


def split_selectors(sel):
    """Virgülle ayrılmış seçici listesini parantez içini bozmadan böler."""
    parts, depth, cur = [], 0, ""
    for ch in sel:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    return [p.strip() for p in parts if p.strip()]


def scope_rules(css, vid, keyframes):
    scopes = [f"#view-{vid}"] + EXTRA_SCOPES.get(vid, [])
    # İçine başka ekran yerleştirilen ekranın stilleri gömülü ekranlara sızmasın:
    # @scope (#view-<id>) to (.embed) — kurallar .embed sınırında durur.
    # Seçicisinde .embed geçen kurallar (gömülü ekranı biçimlendirenler) bilerek dışarıda kalır.
    is_host = vid in EMBEDS.values()
    out, host_rules = [], []
    for prelude, body in split_blocks(css):
        sel = strip_comments(prelude).strip()
        if sel.startswith("@keyframes"):
            name = sel.split()[1]
            out.append(f"@keyframes {name}-{vid} {{{body}}}")
        elif sel.startswith(("@media", "@supports", "@container")):
            out.append(f"{sel} {{\n{scope_rules(body, vid, keyframes)}\n}}")
        elif sel.startswith("@"):
            out.append(f"{sel} {{{body}}}")
        else:
            selectors = [x for x in split_selectors(sel) if x not in ("html", "body", "*")]
            if not selectors:
                continue
            body = rename_animations(body, vid, keyframes)
            if is_host and ".embed" not in sel:
                host_rules.append(f"{', '.join(':scope' if x == ':root' else x for x in selectors)} {{{body}}}")
                continue
            kept = [scope if x == ":root" else f"{scope} {x}" for x in selectors for scope in scopes]
            out.append(f"{', '.join(kept)} {{{body}}}")
    if host_rules:
        out.insert(0, f"@scope (#view-{vid}) to (.embed) {{\n" + "\n".join(host_rules) + "\n}")
    return "\n".join(out)


def rename_animations(body, vid, keyframes):
    if not keyframes:
        return body

    def fix(m):
        val = m.group(2)
        for k in keyframes:
            val = re.sub(rf"(?<![\w-]){re.escape(k)}(?![\w-])", f"{k}-{vid}", val)
        return m.group(1) + val

    return re.sub(r"(animation(?:-name)?\s*:)([^;}]*)", fix, body)


def transform_css(css, vid):
    keyframes = re.findall(r"@keyframes\s+([\w-]+)", css)
    return scope_rules(css, vid, keyframes)


# ---------------------------------------------------------------- JS
def transform_js(js, vid):
    override = SRC / "app" / "views" / f"{vid}.js"
    if override.is_file():
        js = f"  // (tasarım dosyasındaki demo JS yerine: app/views/{vid}.js)\n" + override.read_text(encoding="utf-8")
    js = js.replace("document.getElementById(", "$(")
    js = js.replace("document.querySelectorAll(", "__VIEW.querySelectorAll(")
    js = js.replace("document.querySelector(", "__VIEW.querySelector(")
    js = js.replace("window.setAppLanguage", f"window.setAppLanguage_{vid}")
    js = re.sub(r"window\.location\.href\s*=\s*([^;]+);", r"showView(\1);", js)
    for fname, v in FILE_TO_VIEW.items():
        js = js.replace(f"'{fname}'", f"'{v}'").replace(f'"{fname}"', f"'{v}'")
    return (
        f"(function(){{\n"
        f"  const __VIEW = document.getElementById('view-{vid}');\n"
        f"  function $(id) {{ return __VIEW.querySelector('#' + id); }}\n"
        f"{js.rstrip()}\n\n"
        f"  if (typeof renderEQ === 'function') {{\n"
        f"    window.__viewShowCallbacks['{vid}'] = renderEQ;\n"
        f"  }}\n"
        f"}})();"
    )


# ---------------------------------------------------------------- parça okuma
def read_part(path):
    html = path.read_text(encoding="utf-8")
    css = "\n".join(re.findall(r"<style[^>]*>(.*?)</style>", html, flags=re.S))
    body = re.search(r"<body[^>]*>(.*)</body>", html, flags=re.S).group(1)
    scripts = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", body, flags=re.S)
    body = re.sub(r"<script\b.*?</script>", "", body, flags=re.S)
    return css, body.strip("\n"), "\n".join(scripts)


def build():
    shell = SRC / "shell"
    css_parts, html_parts, js_parts = [], [], []
    bodies = {}
    for vid, fname in VIEWS:
        css, body, js = read_part(SRC / "views" / fname)
        tag = f"===== {fname} ====="
        css_parts.append(f"/* {tag} */\n{transform_css(css, vid)}")
        cls = "embed" if vid in EMBEDS else "view"
        bodies[vid] = f"<!-- {tag} -->\n<div class=\"{cls}\" id=\"view-{vid}\">\n{body}\n</div>"
        js_parts.append(f"/* {tag} */\n{transform_js(js, vid)}")
    for vid, host in EMBEDS.items():
        placeholder = f'<div data-embed="{vid}"></div>'
        if placeholder not in bodies[host]:
            raise SystemExit(f"HATA: {host} içinde {placeholder} bulunamadı")
        bodies[host] = bodies[host].replace(placeholder, bodies.pop(vid))
    html_parts = list(bodies.values())

    app_js = ""
    app_dir = SRC / "app"
    if app_dir.is_dir():
        for f in sorted(app_dir.glob("*.js")):
            app_js += f"\n/* ===== app/{f.name} ===== */\n{f.read_text(encoding='utf-8')}\n"

    return f"""<!doctype html>
<html lang="tr" translate="no">
<head>
<meta charset="utf-8">
<meta name="google" content="notranslate">
<title>CM5 Media Hub</title>
<meta name="viewport" content="width=1280, height=720, initial-scale=1">
<!--
  ============================================================
  CM5 MEDIA HUB - tek dosya SPA ({len(VIEWS)} gorunum)
  BU DOSYA OTOMATIK URETILIR - elle duzenleme!
  Kaynaklar: frontend/src/  |  Uretmek icin: python3 tools/build.py

  ICINDEKILER (view id -> kaynak dosya):
{toc("  ")}
  ============================================================
-->
<style>
  /* ---------- embedded fonts (no internet required) ---------- */
{(shell / "fonts.css").read_text(encoding="utf-8")}
{(shell / "base.css").read_text(encoding="utf-8")}
{(shell / "keyboard.css").read_text(encoding="utf-8")}
{chr(10).join(css_parts)}
</style>
</head>
<body>

{chr(10).join(html_parts)}

<script>
{(shell / "router.js").read_text(encoding="utf-8")}
{(shell / "page-swipe.js").read_text(encoding="utf-8")}
{(shell / "kb-extras.js").read_text(encoding="utf-8")}
{(shell / "keyboard.js").read_text(encoding="utf-8")}
{(shell / "live.js").read_text(encoding="utf-8")}
{(shell / "theme.js").read_text(encoding="utf-8")}
{(shell / "cover-fx.js").read_text(encoding="utf-8")}
{chr(10).join(f.read_text(encoding="utf-8") for f in sorted((SRC / "i18n").glob("*.js")))}
{(shell / "i18n.js").read_text(encoding="utf-8")}

  // ---------- per-view scripts (each wrapped in its own closure) ----------
{chr(10).join(js_parts)}
{app_js}
  // boot into the home view
  showView('home');
</script>
</body>
</html>
"""


# Uygulama penceresinin (Spotify, YouTube...) üstünde açılan spektrum: yalnız spektrum kodu, ana arayüz yok.
# backend/webapps.py yüzen düğmedeki "Spektrum" ile bu sayfayı ayrı tam ekran pencerede açar; dokununca kapanır.
VIZ_APP_FILES = ["spectrum-engine.js", "bar-viz.js", "fire-viz.js", "fireplace-viz.js", "ice-viz.js", "viz-volume.js", "viz.js"]


# Bildirim durumu -> balon (webapps.py _notify_args ile aynı: ilk gelen durumda yalnız okunmamış izi, sonra yeni gelenler balonla)
VIZ_NOTIFY_SHIM = r"""
(function () {
  if (!window.Live || !window.__mediahubNotify) return;
  var seen = null;
  Live.on('notifications', function (s) {
    var items = (s && s.items) || [], unread = null, fresh = [];
    items.forEach(function (n) {
      if (n.read) return;
      if (!unread) unread = n;
      if (seen && seen.indexOf(n.id) < 0) fresh.push({ kind: n.kind, title: n.title || '' });
    });
    seen = items.map(function (n) { return n.id; });
    window.__mediahubNotify(unread ? unread.kind : null, fresh);
  });
})();
"""


def build_viz():
    shell = SRC / "shell"
    app_js = "".join(f"\n/* ===== app/{n} ===== */\n{(SRC / 'app' / n).read_text(encoding='utf-8')}\n"
                     for n in VIZ_APP_FILES if (SRC / "app" / n).is_file())
    # Ses göstergesi spektrum penceresinde de açılsın (yoksa uygulama üstündeki spektrumda ses kartı görünmez):
    # tasarımın stili + gizli kaynak öğe + volume-overlay.js
    vcss, vbody, _ = read_part(SRC / "views" / "volume-popup.html")
    vol_css = transform_css(vcss, "volumepopup")
    vol_html = f'<div class="view" id="view-volumepopup" style="display:none">\n{vbody}\n</div>'
    # Uygulama penceresine iletilen diğer uyarılar da spektrumun üstünde görünsün: uyku geri sayımı, kayıt etiketi, bildirim balonu
    for n in ("volume-overlay.js", "sleep-warn.js", "rec-status.js"):
        app_js += f"\n/* ===== app/{n} ===== */\n{(SRC / 'app' / n).read_text(encoding='utf-8')}\n"
    wa = (ROOT / "backend" / "webapps.py").read_text(encoding="utf-8")
    notify_js = re.search(r'^NOTIFY_JS = r"""(.*?)^"""', wa, flags=re.S | re.M).group(1)
    app_js += f"\n/* ===== backend/webapps.py NOTIFY_JS ===== */\n{notify_js}\n" + VIZ_NOTIFY_SHIM
    return f"""<!doctype html>
<html lang="tr" translate="no">
<head>
<meta charset="utf-8">
<meta name="google" content="notranslate">
<title>Spektrum</title>
<meta name="viewport" content="width=1280, height=720, initial-scale=1">
<!-- BU DOSYA OTOMATIK URETILIR (tools/build.py build_viz) - elle duzenleme! -->
<style>
{(shell / "fonts.css").read_text(encoding="utf-8")}
{(shell / "base.css").read_text(encoding="utf-8")}
{vol_css}
html, body {{ background: #000; overflow: hidden; }}
</style>
</head>
<body>
{vol_html}
<script>
window.VIZ_APP = new URLSearchParams(location.search).get('app') || 'Uygulama';
{(shell / "live.js").read_text(encoding="utf-8")}
{(shell / "theme.js").read_text(encoding="utf-8")}
{chr(10).join(f.read_text(encoding="utf-8") for f in sorted((SRC / "i18n").glob("*.js")))}
{(shell / "i18n.js").read_text(encoding="utf-8")}
{app_js}
// açılışta spektrum (temalar yüklenince); açılamazsa pencere kapanır
(function start(n) {{ if (window.Viz && Viz.show('app')) return; if (n > 0) setTimeout(function () {{ start(n - 1); }}, 300);
  else fetch('/api/apps/viz/close', {{ method: 'POST' }}).catch(function () {{}}); }})(20);
</script>
</body>
</html>
"""


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else OUT
    out.write_text(build(), encoding="utf-8")
    print(f"OK -> {out} ({out.stat().st_size // 1024} KB)")
    if out == OUT:
        viz = OUT.with_name("viz.html")
        viz.write_text(build_viz(), encoding="utf-8")
        print(f"OK -> {viz} ({viz.stat().st_size // 1024} KB)")
