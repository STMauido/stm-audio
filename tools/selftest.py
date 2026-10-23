#!/usr/bin/env python3
"""Sürüm öncesi otomatik kontroller — yalnız okur: radyo çalmaz, ses / çıkış / ayar değiştirmez, açık pencere bırakmaz.

  1 derleme              tools/build.py hatasız
  2 Python sözdizimi     backend/*.py
  3 JS sözdizimi         frontend/index.html ve frontend/m/index.html içindeki tüm betikler (node --check)
  4 arka uç              okuma uç noktaları 200 + geçerli JSON (cihazda çalışan arka uç)
  5 ayar kaydı           yan etkisiz bölümlere mevcut değer aynen geri yazılır, aynı döner
  6 arayüz taraması      gizli sekmede her sayfa açılır; JS hatası / konsol hatası / eksik dosya sayılır
  7 hesap testleri       saf fonksiyonlar (Bluetooth ses eğrisi, dosya adı temizleme), bozuk dosyadan kurtarma

  8 derin (--deep)       hiçbir şey çalmıyorken: ses yolu, ses düğmesi donanıma ulaşıyor mu, radyo gerçekten çalıyor mu
                         (radyo sessizde çalınır, sonunda her şey eski haline döner; bir şey çalıyorsa atlanır)

Kullanım:  .venv/bin/python tools/selftest.py [--no-ui] [--deep]   çıkış kodu 0 = hepsi geçti
tools/release.sh yayından önce çalıştırır; biri başarısızsa yayın yapılmaz.
"""
import asyncio
import json
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = "http://127.0.0.1:8000"
CDP = "http://127.0.0.1:9222"
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "tools"))

# yan etkisi olmayan, parametresiz okuma uç noktaları (ağ taraması / indirme / güncelleme denetimi yapanlar yok)
GET_ENDPOINTS = [
    "/api/health", "/api/system", "/api/system/power", "/api/version", "/api/clock", "/api/notifications",
    "/api/radio", "/api/radio/history", "/api/recorder", "/api/receditor", "/api/sleep", "/api/standby",
    "/api/music", "/api/music/folders", "/api/music/queue", "/api/music/playlists", "/api/playback",
    "/api/audio", "/api/bt", "/api/airplay", "/api/spconnect", "/api/dlna", "/api/aux/status",
    "/api/storage", "/api/disc", "/api/files/roots", "/api/video/list", "/api/wallpapers", "/api/apps",
    "/api/wifi/status", "/api/wifi/summary", "/api/leds", "/api/remote", "/api/relay", "/api/input",
    "/api/backup", "/api/hardware-health",
]
# aynı değeri geri yazmanın hiçbir şeyi yeniden başlatmadığı ayar bölümleri (dlna / airplay / spconnect / screen / playback
# yazılınca alıcılar ya da ekran yeniden uygulanır: onlara dokunulmaz)
ROUNDTRIP_SECTIONS = ["general", "clock", "radio", "recorder", "music", "home", "backup"]
# arayüz taramasında açılmayan sayfalar: bekleme ekranı bekleme durumunu değiştirir, video uzaktan modda açılmaz
UI_SKIP = {"standby", "video"}
# zararsız bilinen kayıtlar (hata sayılmaz, uyarı olarak yazılır)
UI_WARN = [r"/favicon\.ico", r"/api/music/cover\?", r"/api/music/thumb\?", r"/logos/"]

results = []


def ok(name, detail=""):
    results.append((True, name, detail))
    print(f"  ✓ {name}" + (f" — {detail}" if detail else ""))


def fail(name, detail=""):
    results.append((False, name, detail))
    print(f"  ✗ {name}" + (f" — {detail}" if detail else ""))


def http(method, path, body=None, timeout=15):
    req = urllib.request.Request(BASE + path, method=method,
                                 data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"} if body is not None else {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


# ---------------------------------------------------------------- 1-3 statik
def check_build():
    print("1 derleme")
    p = subprocess.run([sys.executable, str(ROOT / "tools" / "build.py")], capture_output=True, text=True)
    (ok if p.returncode == 0 else fail)("tools/build.py", (p.stdout.strip().splitlines() or [""])[-1] if p.returncode == 0 else p.stderr.strip()[-300:])


def check_python():
    print("2 Python sözdizimi")
    bad = []
    for f in sorted((ROOT / "backend").glob("*.py")):
        p = subprocess.run([sys.executable, "-m", "py_compile", str(f)], capture_output=True, text=True)
        if p.returncode != 0:
            bad.append(f"{f.name}: {p.stderr.strip().splitlines()[-1]}")
    (fail if bad else ok)("backend/*.py", "; ".join(bad) if bad else f"{len(list((ROOT / 'backend').glob('*.py')))} dosya")


def check_js():
    print("3 JS sözdizimi")
    for page in ("frontend/index.html", "frontend/m/index.html"):
        html = (ROOT / page).read_text(encoding="utf-8")
        scripts = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, re.S)
        bad = []
        with tempfile.TemporaryDirectory() as td:
            for i, js in enumerate(scripts):
                f = Path(td) / f"s{i}.js"
                f.write_text(js, encoding="utf-8")
                p = subprocess.run(["node", "--check", str(f)], capture_output=True, text=True)
                if p.returncode != 0:
                    msg = next((x for x in p.stderr.splitlines() if "Error" in x), p.stderr.strip()[-200:])
                    bad.append(f"betik {i}: {msg}")
        (fail if bad else ok)(page, "; ".join(bad[:3]) if bad else f"{len(scripts)} betik")


# ---------------------------------------------------------------- 4-5 arka uç
def check_api():
    print("4 arka uç")
    bad, slow = [], []
    for path in GET_ENDPOINTS:
        t0 = time.monotonic()
        try:
            status, data = http("GET", path)
            json.loads(data)
            dt = time.monotonic() - t0
            if dt > 3:
                slow.append(f"{path} {dt:.1f} sn")
        except urllib.error.HTTPError as e:
            bad.append(f"{path} {e.code}")
        except Exception as e:  # noqa: BLE001
            bad.append(f"{path} {type(e).__name__}: {e}"[:120])
    for path in ("/", "/m/"):
        try:
            status, data = http("GET", path)
            if b"<html" not in data[:2000].lower():
                bad.append(f"{path} sayfa değil")
        except Exception as e:  # noqa: BLE001
            bad.append(f"{path} {e}"[:120])
    (fail if bad else ok)("okuma uç noktaları", "; ".join(bad) if bad else f"{len(GET_ENDPOINTS) + 2} uç nokta")
    if slow:
        print("    uyarı: yavaş yanıt — " + ", ".join(slow))


def check_settings():
    print("5 ayar kaydı")
    bad = []
    for sec in ROUNDTRIP_SECTIONS:
        try:
            _, cur = http("GET", f"/api/settings/{sec}")
            cur = json.loads(cur)
            _, back = http("PUT", f"/api/settings/{sec}", cur)
            if json.loads(back) != cur:
                bad.append(f"{sec}: geri dönen değer farklı")
        except Exception as e:  # noqa: BLE001
            bad.append(f"{sec}: {e}"[:120])
    (fail if bad else ok)("aynı değeri geri yazma", "; ".join(bad) if bad else ", ".join(ROUNDTRIP_SECTIONS))


# ---------------------------------------------------------------- 6 arayüz
async def ui_sweep():
    import websockets
    from build import VIEWS, EMBEDS
    views = [v for v, _ in VIEWS if v not in UI_SKIP and v not in EMBEDS]
    info = json.loads(urllib.request.urlopen(CDP + "/json/version", timeout=5).read())
    errors, warns = [], []
    async with websockets.connect(info["webSocketDebuggerUrl"], max_size=None) as ws:
        n = 0
        pending = {}

        async def call(method, params=None, sid=None):
            nonlocal n
            n += 1
            msg = {"id": n, "method": method, "params": params or {}}
            if sid:
                msg["sessionId"] = sid
            fut = asyncio.get_running_loop().create_future()
            pending[n] = fut
            await ws.send(json.dumps(msg))
            return await asyncio.wait_for(fut, 20)

        def note(m):
            p = m.get("params", {})
            meth = m.get("method")
            if meth == "Runtime.exceptionThrown":
                d = p["exceptionDetails"]
                errors.append("JS hatası: " + (d.get("exception", {}).get("description") or d.get("text", ""))[:200])
            elif meth == "Runtime.consoleAPICalled" and p.get("type") == "error":
                errors.append("konsol: " + " ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", []))[:200])
            elif meth == "Log.entryAdded" and p["entry"]["level"] == "error":
                text = (p["entry"].get("text", "") + " " + p["entry"].get("url", "")).strip()
                (warns if any(re.search(w, text) for w in UI_WARN) else errors).append(text[:200])

        async def reader():
            async for raw in ws:
                m = json.loads(raw)
                if "id" in m and m["id"] in pending:
                    pending.pop(m["id"]).set_result(m)
                elif "method" in m:
                    note(m)
        rd = asyncio.create_task(reader())
        tid = None
        try:
            r = await call("Target.createTarget", {"url": "about:blank", "background": True})
            tid = r["result"]["targetId"]
            r = await call("Target.attachToTarget", {"targetId": tid, "flatten": True})
            sid = r["result"]["sessionId"]
            await call("Runtime.enable", sid=sid)
            await call("Log.enable", sid=sid)
            await call("Page.enable", sid=sid)
            await call("Emulation.setDeviceMetricsOverride", {"width": 1280, "height": 720, "deviceScaleFactor": 1, "mobile": False}, sid=sid)
            await call("Page.navigate", {"url": BASE + "/?remote=1"}, sid=sid)
            await asyncio.sleep(4)
            opened = 0
            for v in views + ["home"]:
                r = await call("Runtime.evaluate", {"expression": f"(function(){{ try {{ showView('{v}'); return document.querySelector('.view.active').id; }} catch (e) {{ return 'HATA ' + e.message; }} }})()",
                                                    "returnByValue": True}, sid=sid)
                val = r.get("result", {}).get("result", {}).get("value")
                if val != "view-" + v:
                    errors.append(f"sayfa açılmadı: {v} ({val})")
                else:
                    opened += 1
                await asyncio.sleep(0.9)
            return opened, len(views) + 1, errors, warns
        finally:
            if tid:
                try:
                    await call("Target.closeTarget", {"targetId": tid})
                except Exception:  # noqa: BLE001
                    pass
            rd.cancel()


def check_ui():
    print("6 arayüz taraması")
    try:
        opened, total, errors, warns = asyncio.run(ui_sweep())
    except Exception as e:  # noqa: BLE001
        fail("gizli sekmede sayfalar", f"çalıştırılamadı: {type(e).__name__}: {e}"[:200])
        return
    (fail if errors else ok)("gizli sekmede sayfalar", f"{opened}/{total} sayfa açıldı" + (f"; {len(errors)} hata: " + " | ".join(dict.fromkeys(errors))[:600] if errors else ""))
    if warns:
        print(f"    uyarı: {len(warns)} bilinen zararsız kayıt (" + ", ".join(sorted({re.sub(r'.*(/[a-z/._-]+).*', r'\1', w)[:40] for w in warns})) + ")")


# ---------------------------------------------------------------- 7 hesap
def check_units():
    print("7 hesap testleri")
    bad = []
    try:
        from audio_dsp import AudioDSP
        for p, want in ((100, 0.0), (50, -18.5), (14, -37.1), (0, None)):
            got = AudioDSP._bt_db(p)
            if (got is None) != (want is None) or (got is not None and abs(got - want) > 0.2):
                bad.append(f"Bluetooth ses eğrisi {p}: {got} (beklenen {want})")
    except Exception as e:  # noqa: BLE001
        bad.append(f"audio_dsp: {e}")
    try:
        from rec_editor import _safe_name
        for src, want in (('a/b:c*?"<>|d', "a b c d"), ("  ..ad.  ", "ad"), ("", "")):
            if _safe_name(src) != want:
                bad.append(f"dosya adı {src!r}: {_safe_name(src)!r}")
    except Exception as e:  # noqa: BLE001
        bad.append(f"rec_editor: {e}")
    (fail if bad else ok)("saf fonksiyonlar", "; ".join(bad) if bad else "Bluetooth ses eğrisi, dosya adı temizleme")
    # bozuk dosya -> önceki sağlam sürümden açılır (geçici klasörde; gerçek dosyalara dokunulmaz)
    bad = []
    with tempfile.TemporaryDirectory() as td:
        td = Path(td)
        try:
            import settings_store as ss
            real = (ss.SETTINGS_FILE, ss.BACKUP_FILE)
            try:
                ss.SETTINGS_FILE, ss.BACKUP_FILE = td / "settings.json", td / "settings.json.bak"
                ss.SETTINGS_FILE.write_text('{"general": {"language": "en"}', encoding="utf-8")      # yarım yazılmış
                ss.BACKUP_FILE.write_text('{"general": {"language": "en"}}', encoding="utf-8")
                if ss.get("general").get("language") != "en":
                    bad.append("ayarlar yedekten açılmadı")
            finally:
                ss.SETTINGS_FILE, ss.BACKUP_FILE = real
        except Exception as e:  # noqa: BLE001
            bad.append(f"settings_store: {e}")
        try:
            import radio as rd
            f = td / "stations.json"
            f.write_text("[{", encoding="utf-8")
            (td / "stations.json.bak").write_text('[{"id": "a"}]', encoding="utf-8")
            if rd._read_json(f, []) != [{"id": "a"}]:
                bad.append("istasyonlar yedekten açılmadı")
        except Exception as e:  # noqa: BLE001
            bad.append(f"radio: {e}")
    (fail if bad else ok)("bozuk dosyadan kurtarma", "; ".join(bad) if bad else "ayarlar, istasyon listesi")
    # internet kontrolü: erişilebilen / erişilemeyen sunucu ayrılabiliyor mu (radyo kesintide vazgeçmesin diye)
    bad = []
    try:
        import radio as rd
        if not asyncio.run(rd.RadioController._net_ok("http://127.0.0.1:8000/")):
            bad.append("erişilebilen sunucu 'yok' sayıldı")
        if asyncio.run(rd.RadioController._net_ok("http://127.0.0.1:1/", timeout=2)):
            bad.append("erişilemeyen sunucu 'var' sayıldı")
    except Exception as e:  # noqa: BLE001
        bad.append(f"radio: {e}")
    (fail if bad else ok)("internet kontrolü", "; ".join(bad) if bad else "erişilebilen / erişilemeyen sunucu ayrımı")


# ---------------------------------------------------------------- 8 derin (yalnız --deep): gerçek çalma ve ses yolu
def _j(path):
    return json.loads(http("GET", path)[1])


def _amixer_db(ctl):
    out = subprocess.run(["amixer", "-c", "Pro", "sget", ctl], capture_output=True, text=True).stdout
    m = re.search(r"\[(-?[\d.]+)dB\]", out)
    return float(m.group(1)) if m else None


def check_deep():
    """Hiçbir şey çalmıyorken: ses yolu seçili çıkışla uyumlu mu, ses düğmesi donanımı gerçekten değiştiriyor mu,
    radyo gerçekten çalıyor mu (sessizde: hoparlörden ses çıkmaz). Sonunda her şey eski haline döner."""
    print("8 derin kontroller (gerçek çalma, sessizde)")
    try:
        radio = _j("/api/radio")["state"]
        busy = []
        if radio.get("desired") or radio.get("state") == "play":
            busy.append("radyo çalıyor")
        if _j("/api/music").get("active"):
            busy.append("müzik çalıyor")
        if _j("/api/apps").get("active"):
            busy.append("uygulama açık")
        if _j("/api/recorder").get("active"):
            busy.append("kayıt yapılıyor")
        if _j("/api/airplay").get("playing"):
            busy.append("AirPlay çalıyor")
    except Exception as e:  # noqa: BLE001
        fail("derin kontroller", f"durum okunamadı: {e}")
        return
    if busy:
        print("    atlandı: " + ", ".join(busy) + " (çalan sese dokunulmaz)")
        return
    out = _j("/api/audio")["output"]["current"]
    # 1) ses yolu
    bad = []
    rc = Path.home().joinpath(".asoundrc").read_text()
    m = (re.search(r'pcm\.mh_app_rest \{[^}]*slave\.pcm "([^"]+)"', rc)          # spektrum kopyası olan yol
         or re.search(r'pcm\.!default \{[^}]*slave\.pcm "([^"]+)"', rc))
    dflt = m.group(1) if m else "?"
    want_default = ("mh_bt_appeq", "mh_bt_vol") if out == "bt" else ("mh_eq", "mh_dmix", "mh_hdmi_vol")   # mh_hdmi_vol: TV hoparlörü
    if dflt not in want_default:
        bad.append(f"uygulama sesi yolu {dflt} (çıkış {out})")
    outs = subprocess.run(["mpc", "outputs"], capture_output=True, text=True).stdout
    enabled = re.findall(r"\(([^)]+)\) is enabled", outs)
    if not any((n.startswith("Bluetooth") if out == "bt" else n.startswith("DAC")) for n in enabled):
        bad.append(f"MPD çıkışı {enabled} (çıkış {out})")
    (fail if bad else ok)("ses yolu", "; ".join(bad) if bad else f"{'Bluetooth' if out == 'bt' else 'DAC'}: uygulama {dflt}, MPD {', '.join(n for n in enabled if n != 'Görselleştirici')}")
    # 2) ses düğmesi donanıma ulaşıyor mu (çalan bir şey yok: duyulmaz)
    ctl = "MH BT Ses" if out == "bt" else "Digital"
    v0 = radio.get("volume") or 0
    v1 = v0 + 3 if v0 <= 95 else v0 - 3
    try:
        db0 = _amixer_db(ctl)
        http("POST", "/api/volume", {"volume": v1})
        time.sleep(1.5)
        db1 = _amixer_db(ctl)
        http("POST", "/api/volume", {"volume": v0})
        time.sleep(1.5)
        db2 = _amixer_db(ctl)
        good = db0 is not None and db1 is not None and db1 != db0 and abs((db2 or 0) - db0) < 0.6
        (ok if good else fail)("ses düğmesi", f"{ctl}: {db0} dB -> {db1} dB -> {db2} dB (ses {v0} -> {v1} -> {v0})")
    except Exception as e:  # noqa: BLE001
        fail("ses düğmesi", str(e)[:150])
        try:
            http("POST", "/api/volume", {"volume": v0})
        except Exception:  # noqa: BLE001
            pass
    # 3) radyo gerçekten çalıyor mu (sessize alınarak)
    muted_by_us = False
    try:
        if not _j("/api/radio")["state"].get("muted"):
            http("POST", "/api/mute?source=selftest")
            muted_by_us = True
        http("POST", "/api/radio/play", {})
        t0, played, br = time.time(), False, None
        while time.time() - t0 < 25:
            time.sleep(1)
            st = _j("/api/radio")["state"]
            br = st.get("bitrate")
            if st.get("state") == "play" and br:
                e1 = subprocess.run(["mpc", "status", "%currenttime%"], capture_output=True, text=True).stdout.strip()
                time.sleep(2)
                e2 = subprocess.run(["mpc", "status", "%currenttime%"], capture_output=True, text=True).stdout.strip()
                played = e1 != e2
                break
        (ok if played else fail)("radyo çalıyor", f"{st.get('station', {}).get('name')}: {br} kbps, {time.time() - t0:.0f} sn'de başladı, süre ilerliyor" if played
                                 else f"25 sn içinde çalmadı (durum {st.get('state')}, {br} kbps)")
    except Exception as e:  # noqa: BLE001
        fail("radyo çalıyor", str(e)[:150])
    finally:
        try:
            http("POST", "/api/radio/stop")
        except Exception:  # noqa: BLE001
            pass
        if muted_by_us:
            time.sleep(0.5)
            try:
                http("POST", "/api/mute?source=selftest")
            except Exception:  # noqa: BLE001
                pass
    t0 = time.time()                                       # ses açılırken seviye yumuşakça yükselir (~1,5 sn): hedefe ulaşmasını bekle
    while True:
        time.sleep(0.5)
        end = _j("/api/radio")["state"]
        if end.get("volume") == v0 or time.time() - t0 > 5:
            break
    (ok if not end.get("desired") and bool(end.get("muted")) == bool(radio.get("muted")) and end.get("volume") == v0 else fail)(
        "eski haline döndü", f"radyo {end.get('state')}, sessiz {end.get('muted')}, ses {end.get('volume')}")


def main():
    t0 = time.monotonic()
    check_build()
    check_python()
    check_js()
    check_api()
    check_settings()
    if "--no-ui" not in sys.argv:
        check_ui()
    check_units()
    if "--deep" in sys.argv:
        check_deep()
    failed = [r for r in results if not r[0]]
    print(f"\n{'GEÇTİ' if not failed else 'BAŞARISIZ'}: {len(results) - len(failed)}/{len(results)} kontrol, {time.monotonic() - t0:.0f} sn")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
