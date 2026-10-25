"""İnternetten erişim: Tailscale (Sistem > Telefon > İnternetten Erişim).

Cihaz ile kullanıcının telefonları arasında şifreli özel ağ kurar; modemde port açmak gerekmez, cihaz internete açılmaz.
Açma / kapama `tailscale up` / `tailscale down` ile yapılır; tailscaled bu durumu kendisi saklar (yeniden başlatınca korunur).
Arayüzün şifresiz çalıştırabilmesi için kurulumda bir kez: sudo tailscale set --operator=can
İlk açılışta hesap girişi gerekir: `tailscale up` bir giriş bağlantısı verir (ekranda karekod olarak gösterilir).
Dışarıdan gelen telefon da önce cihazdaki 4 haneli kodla eşleşir (remote_access.py); Tailscale adresi ayrı bir site
sayıldığı için telefon bu adresle bir kez (evdeyken) eşleştirilmelidir.
"""
import asyncio
import io
import json
import logging
import shutil
import subprocess

import hub

log = logging.getLogger("tailnet")
PORT = 8000


def _run(*args, timeout=8):
    return subprocess.run(["tailscale", *args], capture_output=True, text=True, timeout=timeout)


class Tailnet:
    def __init__(self):
        self._up = None              # arka planda çalışan `tailscale up` (giriş beklerken sürer)
        self.error = None

    @staticmethod
    def installed():
        return shutil.which("tailscale") is not None

    def _status(self):
        if not self.installed():
            return {"installed": False}
        try:
            r = _run("status", "--json")
            d = json.loads(r.stdout or "{}")
        except (OSError, subprocess.SubprocessError, ValueError) as e:
            return {"installed": True, "state": "Error", "error": str(e)}
        me = d.get("Self") or {}
        ips = [ip for ip in (me.get("TailscaleIPs") or []) if ":" not in ip]
        dns = (me.get("DNSName") or "").rstrip(".")
        state = d.get("BackendState") or "NoState"       # NeedsLogin | Stopped | Starting | Running | NoState
        url = None
        if state == "Running":
            url = f"http://{dns.split('.')[0] if dns else ips[0]}:{PORT}/m" if (dns or ips) else None
        return {"installed": True, "state": state, "on": state in ("Running", "Starting"),
                "auth_url": d.get("AuthURL") or None, "ip": ips[0] if ips else None, "dns": dns or None,
                "url": url, "ip_url": f"http://{ips[0]}:{PORT}/m" if ips and state == "Running" else None,
                "user": ((d.get("User") or {}).get(str(me.get("UserID"))) or {}).get("LoginName"),
                "error": self.error}

    async def status(self):
        return await asyncio.to_thread(self._status)

    async def set(self, on):
        if not self.installed():
            raise RuntimeError("Tailscale kurulu değil")
        self.error = None
        if on:
            if self._up and self._up.returncode is None:
                return await self.status()
            # giriş gerekiyorsa `up` giriş bitene kadar bekler: arka planda bırakılır, bağlantı status'tan (AuthURL) okunur
            self._up = await asyncio.create_subprocess_exec(
                "tailscale", "up", "--accept-dns=false", "--timeout=0s",
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
            asyncio.get_running_loop().create_task(self._watch_up(self._up))
            await asyncio.sleep(1.5)
        else:
            if self._up and self._up.returncode is None:
                self._up.terminate()
            r = await asyncio.to_thread(_run, "down")
            if r.returncode != 0:
                self.error = self._explain(r.stderr)
        st = await self.status()
        hub.publish("tailnet", st)
        return st

    async def _watch_up(self, proc):
        _, err = await proc.communicate()
        if proc.returncode not in (0, None, -15):
            self.error = self._explain(err.decode(errors="replace"))
            log.info("tailscale up: %s", err.decode(errors="replace").strip()[:300])
        hub.publish("tailnet", await self.status())

    @staticmethod
    def _explain(err):
        e = (err or "").strip()
        if "access denied" in e.lower() or "operator" in e.lower() or "permission" in e.lower():
            return "İzin yok: terminalde bir kez  sudo tailscale set --operator=can  çalıştırın"
        return e.splitlines()[-1][:200] if e else "Bilinmeyen hata"

    @staticmethod
    def qr_svg(data):
        import segno                 # isteğe bağlı paket (requirements.txt): yoksa karekod yerine bağlantı yazılır
        b = io.BytesIO()
        segno.make(data, error="m").save(b, kind="svg", scale=6, border=2, dark="#111111", light="#ffffff")
        return b.getvalue()
