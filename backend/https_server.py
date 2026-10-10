"""Güvenli bağlantı (https) dinleyicisi: aynı uygulama 8443 kapısında, kendi ürettiğimiz sertifikayla.

Neden: tarayıcılar mikrofona (oda düzeltme ölçümü) yalnızca güvenli bağlantıda izin verir; ev ağındaki düz http yetmez.
Sertifika kendinden imzalıdır: tarayıcı ilk açılışta "güvenli değil" uyarısı gösterir, bir kez onaylanır.
Asıl sunucu (uvicorn, 8000) aynen çalışır; bu ikinci dinleyici aynı uygulamayı aynı süreçte sunar (eşleşme çerezi ortaktır).
"""
import asyncio
import logging
import socket
import subprocess
from pathlib import Path

log = logging.getLogger("https")

PORT = 8443
TLS_DIR = Path(__file__).resolve().parent.parent / "data" / "tls"
CERT, KEY = TLS_DIR / "cert.pem", TLS_DIR / "key.pem"


def _make_cert():
    """10 yıllık kendinden imzalı sertifika (openssl). Varsa dokunma."""
    if CERT.is_file() and KEY.is_file():
        return True
    TLS_DIR.mkdir(parents=True, exist_ok=True)
    host = socket.gethostname()
    names = ["DNS:" + host, "DNS:" + host + ".local", "DNS:localhost", "IP:127.0.0.1"]
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        names.append("IP:" + s.getsockname()[0])
        s.close()
    except OSError:
        pass
    cmd = ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-keyout", str(KEY), "-out", str(CERT),
           "-subj", "/CN=STM.audio", "-addext", "subjectAltName=" + ",".join(names)]
    try:
        subprocess.run(cmd, check=True, capture_output=True, timeout=60)
        KEY.chmod(0o600)
        return True
    except Exception as e:  # noqa: BLE001
        log.warning("https sertifikası üretilemedi: %s", e)
        return False


async def run(app):
    if not await asyncio.to_thread(_make_cert):
        return
    import uvicorn
    config = uvicorn.Config(app, host="0.0.0.0", port=PORT, ssl_keyfile=str(KEY), ssl_certfile=str(CERT),
                            lifespan="off", log_level="warning", access_log=False)
    server = uvicorn.Server(config)
    try:
        await server._serve()            # serve() sinyal yakalayıcılarını da kurar; onlar asıl sunucunun işi
    except asyncio.CancelledError:
        server.should_exit = True
        raise
    except Exception as e:  # noqa: BLE001
        log.warning("https dinleyicisi çalışmıyor: %s", e)
