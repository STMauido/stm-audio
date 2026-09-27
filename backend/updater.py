"""Uygulama güncellemesi: GitHub Releases (ayar: settings "update".repo, ör. "STMauido/stm-audio").

- Denetim: api.github.com/repos/<repo>/releases/latest -> sürüm (etiket, ör. v0.5.0), notlar, arşiv adresi.
  6 saatte bir kendiliğinden (auto_check) ve istenince. Yeni sürümde bildirim paneline "yeni sürüm hazır" düşer.
- Gizli depo: GitHub'da salt-okunur bir erişim anahtarı (fine-grained token, Contents: Read) oluşturulur,
  telefon sayfasından girilir; data/github_token (0600) dosyasında durur, hiçbir yerde gösterilmez.
- Kurulum / geri dönüş: tools/update_runner.py, systemd-run --user ile ayrı bir birim olarak çalışır
  (arka uç yeniden başlarken yarıda kalmaz). İlerleme data/update_status.json -> Live "update".
"""
import asyncio
import json
import logging
import os
import re
import shutil
import time
import urllib.error
import urllib.request
from pathlib import Path

import hub
import notifications
import settings_store

log = logging.getLogger("updater")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
TOKEN_FILE = DATA / "github_token"
STATE_FILE = DATA / "update_state.json"
STATUS_FILE = DATA / "update_status.json"
RUNNER = ROOT / "tools" / "update_runner.py"
BACKUPS = Path("/home/can/mediaplayer-update/backups")
CHECK_EVERY = 6 * 3600
FIRST_CHECK_AFTER = 120


def current_version():
    try:
        return (ROOT / "VERSION").read_text().strip() or "0.0.0"
    except OSError:
        return "0.0.0"


def _vtuple(v):
    """'v0.10.2' -> (0, 10, 2); karşılaştırma için."""
    nums = re.findall(r"\d+", v or "")
    return tuple(int(n) for n in nums[:3]) + (0,) * (3 - min(3, len(nums)))


def newer(a, b):
    return _vtuple(a) > _vtuple(b)


def _read_json(path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _write_json(path, data):
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    tmp.replace(path)


class Updater:
    def __init__(self):
        self.info = _read_json(STATE_FILE, {})       # {"latest": {...}, "last_check": t, "error": str|None}
        self.checking = False
        self._status_mtime = 0

    # ---------------------------------------------------------------- ayarlar
    @property
    def cfg(self):
        return settings_store.get("update")

    def token(self):
        try:
            return TOKEN_FILE.read_text().strip()
        except OSError:
            return ""

    def set_token(self, token):
        token = (token or "").strip()
        if not token:
            TOKEN_FILE.unlink(missing_ok=True)
        else:
            DATA.mkdir(parents=True, exist_ok=True)
            TOKEN_FILE.write_text(token)
            os.chmod(TOKEN_FILE, 0o600)
        self._publish()

    # ---------------------------------------------------------------- durum
    def run_status(self):
        return _read_json(STATUS_FILE, {})

    def backups(self):
        try:
            items = sorted(BACKUPS.glob("*.tar.gz"), key=lambda p: p.stat().st_mtime, reverse=True)
        except OSError:
            return []
        return [{"name": p.name, "version": p.name.split("-")[0], "time": p.stat().st_mtime} for p in items]

    def state(self):
        latest = self.info.get("latest")
        cur = current_version()
        return {
            "current": cur,
            "repo": self.cfg.get("repo", ""),
            "auto_check": self.cfg.get("auto_check", True),
            "has_token": bool(self.token()),
            "latest": latest,
            "available": bool(latest and newer(latest.get("version"), cur)),
            "last_check": self.info.get("last_check"),
            "error": self.info.get("error"),
            "checking": self.checking,
            "status": self.run_status(),
            "backups": self.backups(),
        }

    def _publish(self):
        hub.publish("update", self.state())

    # ---------------------------------------------------------------- denetim
    def _fetch_latest(self, repo, token):
        req = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases/latest",
                                     headers={"Accept": "application/vnd.github+json", "User-Agent": "STM.audio-updater",
                                              "X-GitHub-Api-Version": "2022-11-28"})
        if token:
            req.add_header("Authorization", f"Bearer {token}")
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read())

    async def check(self, manual=False):
        repo = (self.cfg.get("repo") or "").strip()
        if not re.match(r"^[\w.-]+/[\w.-]+$", repo):
            self.info.update({"error": "GitHub deposu ayarlanmamış", "last_check": time.time()})
            self._publish()
            return self.state()
        if self.checking:
            return self.state()
        self.checking = True
        self._publish()
        try:
            rel = await asyncio.to_thread(self._fetch_latest, repo, self.token())
            version = (rel.get("tag_name") or "").lstrip("vV")
            self.info = {"last_check": time.time(), "error": None, "latest": {
                "version": version, "name": rel.get("name") or f"v{version}", "notes": rel.get("body") or "",
                "published": rel.get("published_at"), "url": rel.get("tarball_url"), "page": rel.get("html_url")}}
            if newer(version, current_version()):
                notifications.add("update", f"Yeni sürüm hazır: v{version}",
                                  "Ayarlar > Sistem > Yazılım Güncellemesi'nden kurabilirsin.", key="update-available",
                                  action="update", extra={"version": version})
            else:
                notifications.remove_key("update-available")
        except urllib.error.HTTPError as e:
            msg = {401: "Erişim anahtarı geçersiz ya da süresi dolmuş",
                   403: "GitHub erişimi reddedildi (çok sık denetim ya da anahtar yetkisi yetersiz)",
                   404: "Sürüm bulunamadı: depo adı yanlış, henüz sürüm yayınlanmamış ya da gizli depo için anahtar gerekli"}
            self.info.update({"error": msg.get(e.code, f"GitHub hatası {e.code}"), "last_check": time.time()})
        except Exception as e:  # noqa: BLE001 — ağ yok vb.
            self.info.update({"error": f"GitHub'a ulaşılamadı: {getattr(e, 'reason', e)}", "last_check": time.time()})
        finally:
            self.checking = False
        _write_json(STATE_FILE, self.info)
        if self.info.get("error") and manual:
            log.warning("güncelleme denetimi: %s", self.info["error"])
        self._publish()
        return self.state()

    # ---------------------------------------------------------------- kurulum / geri dönüş
    async def _launch(self, args):
        st = self.run_status()
        if st.get("running") and time.time() - st.get("time", 0) < 600:
            raise RuntimeError("Bir güncelleme zaten sürüyor")
        # yürütücü kendisini de güncelleyebilir: /tmp'deki kopyasından çalıştır
        runner = Path("/tmp/mediahub_update_runner.py")
        shutil.copy2(RUNNER, runner)
        _write_json(STATUS_FILE, {"running": True, "stage": "Başlıyor", "percent": 1, "message": "", "time": time.time()})
        env = {**os.environ, "XDG_RUNTIME_DIR": "/run/user/1000", "DBUS_SESSION_BUS_ADDRESS": "unix:path=/run/user/1000/bus"}
        proc = await asyncio.create_subprocess_exec(
            "systemd-run", "--user", "--collect", f"--unit=mediahub-update-{int(time.time())}",
            str(ROOT / ".venv" / "bin" / "python"), str(runner), *args,
            env=env, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        out, _ = await proc.communicate()
        if proc.returncode != 0:
            _write_json(STATUS_FILE, {"running": False, "ok": False, "stage": "Başarısız", "percent": 100,
                                      "message": "Güncelleyici başlatılamadı: " + out.decode(errors="replace")[-300:], "time": time.time()})
            self._publish()
            raise RuntimeError("Güncelleyici başlatılamadı")
        self._publish()
        return self.state()

    async def install(self):
        latest = self.info.get("latest")
        if not latest or not newer(latest.get("version"), current_version()):
            raise RuntimeError("Kurulacak yeni sürüm yok")
        # sürüm notları kurulumdan sonra "kuruldu" bildiriminde gösterilsin
        _write_json(DATA / "update_pending.json", latest)
        args = ["--mode", "install", "--url", latest["url"], "--version", latest["version"]]
        if self.token():
            args += ["--token-file", str(TOKEN_FILE)]
        return await self._launch(args)

    async def rollback(self):
        if not self.backups():
            raise RuntimeError("Geri dönülecek yedek yok")
        return await self._launch(["--mode", "rollback"])

    # ---------------------------------------------------------------- arka plan
    def _finish_notifications(self):
        """Yürütücü bitirdi: sonucu bildirim paneline yaz (bir kez)."""
        st = self.run_status()
        if st.get("running") or st.get("notified"):
            return
        if st.get("ok") and st.get("mode") == "install":
            pending = _read_json(DATA / "update_pending.json", {})
            notifications.remove_key("update-available")
            notifications.add("installed", f"v{st.get('to')} kuruldu", pending.get("notes") or "Güncelleme tamamlandı.",
                              key=f"installed-{st.get('to')}", action="notes", extra={"version": st.get("to")})
        elif st.get("ok") and st.get("mode") == "rollback":
            notifications.add("info", f"v{st.get('to')} sürümüne dönüldü", "Önceki sürüm geri yüklendi.", key="rollback")
        elif st.get("ok") is False:
            notifications.add("error", "Güncelleme başarısız", st.get("message") or "", key="update-failed")
        else:
            return
        st["notified"] = True
        _write_json(STATUS_FILE, st)

    async def run(self):
        """Durum dosyasını izle (yürütücü ayrı süreç) + düzenli denetim."""
        self._finish_notifications()                # arka uç güncellemeden sonra yeni açıldı
        next_check = time.time() + FIRST_CHECK_AFTER
        while True:
            try:
                mtime = STATUS_FILE.stat().st_mtime
            except OSError:
                mtime = 0
            if mtime != self._status_mtime:
                self._status_mtime = mtime
                self._finish_notifications()
                self._publish()
            if self.cfg.get("auto_check", True) and time.time() >= next_check:
                next_check = time.time() + CHECK_EVERY
                await self.check()
            await asyncio.sleep(1)


updater = Updater()
