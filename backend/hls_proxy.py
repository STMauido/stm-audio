"""HLS radyo aktarıcısı: HLS (.m3u8) yayınlarını MPD'ye düz, kesintisiz bir AAC akışı olarak verir.

Neden: MPD'nin içindeki ffmpeg HLS'te çerez tutmaz ve reklam sunucusundan yayın sunucusuna geçerken bağlantıyı
yeniden kurmak zorunda kalır ("keepalive request failed"); bu geçişlerde MPD yavaşlayıp takılabiliyor. Ayrıca
bazı yayıncılar (ör. KRAL FM, radyotvonline) her yeni oturumu ~100 sn reklamla başlatır: her kopma = baştan reklam.

Burada telefonların yaptığı gibi HLS'i biz çekeriz:
  - çerezler ve oturum saklanır; oturum düşerse sessizce yenilenir (ana listeden yeniden),
  - yeni parçalar sırayla indirilir, başlarındaki / aralarındaki ID3 etiketleri ayıklanır (şarkı adı alınır),
  - MPD'ye tek, sonu gelmeyen bir ADTS AAC akışı gider (Shoutcast gibi); istenirse ICY ile şarkı adı da,
  - MPD bağlantıyı koparıp yeniden bağlansa bile oturum SESSION_GRACE sn açık kalır: reklam baştan başlamaz.

Adres: /api/radio/hls/<anahtar>  (anahtar = yayın adresinin kısa özeti; radio.py proxied_url() üretir)
Kopmalar ve oturum yenilemeleri data/radio-events.log'a yazılır (kalıcı; sistem kayıtları RAM'de tutuluyor).
"""
import asyncio
import hashlib
import http.cookiejar
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from pathlib import Path

log = logging.getLogger("hls")

DATA = Path(__file__).resolve().parent.parent / "data"
EVENTS = DATA / "radio-events.log"
EVENTS_MAX = 256 * 1024             # dosya bu boyutu aşınca eski yarısı atılır
UA = "Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
SESSION_GRACE = 45                  # dinleyici kalmayınca oturum bu kadar sn daha açık tutulur
HTTP_TIMEOUT = 10
SEG_RETRIES = 3
ICY_METAINT = 16000

_urls = {}                          # anahtar -> asıl adres
_sessions = {}                      # anahtar -> HlsSession


def is_hls(url):
    u = (url or "").lower().split("?")[0]
    return u.endswith(".m3u8") or u.endswith(".m3u8/")


def key_for(url):
    k = hashlib.sha1(url.encode()).hexdigest()[:12]
    _urls[k] = url
    return k


def event(msg):
    """Kalıcı radyo olay kaydı (kopma, oturum yenileme...). Okuması kolay tek satırlar."""
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n"
    try:
        DATA.mkdir(parents=True, exist_ok=True)
        if EVENTS.exists() and EVENTS.stat().st_size > EVENTS_MAX:
            keep = EVENTS.read_bytes()[-EVENTS_MAX // 2:]
            EVENTS.write_bytes(keep[keep.find(b"\n") + 1:])
        with EVENTS.open("a", encoding="utf-8") as f:
            f.write(line)
    except OSError:
        pass


# ---------------------------------------------------------------- ADTS / ID3
def _syncsafe(b):
    return (b[0] << 21) | (b[1] << 14) | (b[2] << 7) | b[3]


def _id3_text(tag):
    """ID3v2 etiketinden {TIT2, TPE1, TXXX...} metinleri."""
    out = {}
    if len(tag) < 10:
        return out
    ver = tag[3]
    pos, end = 10, len(tag)
    while pos + 10 <= end:
        fid = tag[pos:pos + 4]
        if not fid.strip(b"\0"):
            break
        size = _syncsafe(tag[pos + 4:pos + 8]) if ver >= 4 else int.from_bytes(tag[pos + 4:pos + 8], "big")
        body = tag[pos + 10:pos + 10 + size]
        pos += 10 + size
        if not body or not fid.startswith(b"T"):
            continue
        enc, raw = body[0], body[1:]
        try:
            txt = raw.decode({0: "latin-1", 1: "utf-16", 2: "utf-16-be", 3: "utf-8"}.get(enc, "latin-1"))
        except UnicodeDecodeError:
            continue
        txt = txt.replace("\x00", " ").strip()
        if txt:
            out[fid.decode("latin-1")] = txt
    return out


def clean_adts(data):
    """ADTS çerçevelerini yürü: ID3 etiketlerini çıkar, bozuk baytları atla. -> (temiz_ses, [etiket_metinleri])"""
    out, tags = bytearray(), []
    i, n = 0, len(data)
    while i < n - 7:
        if data[i] == 0xFF and (data[i + 1] & 0xF6) == 0xF0:          # ADTS eşleme sözcüğü (katman 00)
            flen = ((data[i + 3] & 0x03) << 11) | (data[i + 4] << 3) | (data[i + 5] >> 5)
            if flen >= 7 and i + flen <= n:
                out += data[i:i + flen]
                i += flen
                continue
            if flen >= 7 and i + flen > n:                              # son çerçeve yarım: olduğu gibi bırakma
                break
        if data[i:i + 3] == b"ID3" and i + 10 <= n:
            size = _syncsafe(data[i + 6:i + 10]) + 10
            tags.append(_id3_text(data[i:i + size]))
            i += size
            continue
        i += 1
    return bytes(out), tags


def title_from(tags):
    for t in tags:
        title = t.get("TIT2") or ""
        artist = t.get("TPE1") or ""
        if title or artist:
            return (artist + " - " + title).strip(" -")
    return None


# ---------------------------------------------------------------- HTTP (urllib, iş parçacığında)
class _Http:
    def __init__(self):
        self.jar = http.cookiejar.CookieJar()
        self.op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.jar))
        self.op.addheaders = [("User-Agent", UA), ("Accept", "*/*")]

    def get(self, url):
        with self.op.open(url, timeout=HTTP_TIMEOUT) as r:
            return r.geturl(), r.read()

    async def aget(self, url):
        return await asyncio.to_thread(self.get, url)


def _parse_playlist(base, text):
    """-> ('master', [(bant, adres)]) | ('media', seq, hedef_süre, [(sıra, süre, adres)])"""
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    if any(ln.startswith("#EXT-X-STREAM-INF") for ln in lines):
        out, bw = [], 0
        for ln in lines:
            if ln.startswith("#EXT-X-STREAM-INF"):
                bw = 0
                for part in ln.split(":", 1)[1].split(","):
                    if part.strip().upper().startswith("BANDWIDTH="):
                        try:
                            bw = int(part.split("=", 1)[1])
                        except ValueError:
                            pass
            elif not ln.startswith("#"):
                out.append((bw, urllib.parse.urljoin(base, ln)))
        return ("master", out)
    seq, target, segs, dur = 0, 10.0, [], 0.0
    for ln in lines:
        if ln.startswith("#EXT-X-MEDIA-SEQUENCE:"):
            try:
                seq = int(ln.split(":", 1)[1])
            except ValueError:
                pass
        elif ln.startswith("#EXT-X-TARGETDURATION:"):
            try:
                target = float(ln.split(":", 1)[1])
            except ValueError:
                pass
        elif ln.startswith("#EXTINF:"):
            try:
                dur = float(ln.split(":", 1)[1].split(",", 1)[0])
            except ValueError:
                dur = target
        elif not ln.startswith("#"):
            segs.append((seq + len(segs), dur, urllib.parse.urljoin(base, ln)))
    return ("media", seq, target, segs)


# ---------------------------------------------------------------- oturum
class HlsSession:
    def __init__(self, key, url):
        self.key, self.url = key, url
        self.subs = set()               # her dinleyicinin kuyruğu
        self.last = deque(maxlen=2)     # son parçalar: yeniden bağlanan dinleyici beklemeden başlasın
        self.title = None
        self.idle_since = None
        self.task = asyncio.create_task(self._run())
        self.started = time.time()

    def attach(self):
        q = asyncio.Queue(maxsize=12)
        if self.last:
            q.put_nowait(self.last[-1])
        self.subs.add(q)
        self.idle_since = None
        return q

    def detach(self, q):
        self.subs.discard(q)
        if not self.subs:
            self.idle_since = time.monotonic()

    def _push(self, chunk):
        self.last.append(chunk)
        for q in list(self.subs):
            if q.full():                # dinleyici takıldı: en eskiyi at (gecikme birikmesin)
                try:
                    q.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            q.put_nowait(chunk)

    async def _open(self, http):
        """Ana liste -> en yüksek bant genişlikli alt liste adresi."""
        final, body = await http.aget(self.url)
        kind = _parse_playlist(final, body.decode("utf-8", "replace"))
        if kind[0] == "master":
            if not kind[1]:
                raise ValueError("ana listede yayın yok")
            return max(kind[1])[1]
        return final

    async def _run(self):
        name = self.url.split("//", 1)[-1][:60]
        sessions = 0
        try:
            while True:
                if self.idle_since and time.monotonic() - self.idle_since > SESSION_GRACE:
                    return
                http = _Http()
                try:
                    media = await self._open(http)
                except Exception as e:  # noqa: BLE001
                    event(f"HLS {name}: oturum açılamadı ({e})")
                    await asyncio.sleep(3)
                    continue
                sessions += 1
                event(f"HLS {name}: oturum {'açıldı' if sessions == 1 else 'yenilendi'} (#{sessions})")
                await self._follow(http, media, name)
                await asyncio.sleep(1)
        except asyncio.CancelledError:
            pass
        finally:
            _sessions.pop(self.key, None)
            for q in list(self.subs):
                q.put_nowait(None)

    async def _follow(self, http, media, name):
        """Alt listeyi izle; yeni parçaları indirip gönder. Oturum bozulunca döner (dışarıda yenilenir)."""
        seen = deque(maxlen=300)
        seen_set = set()
        last_seq, errors = None, 0
        while True:
            if self.idle_since and time.monotonic() - self.idle_since > SESSION_GRACE:
                return
            t0 = time.monotonic()
            try:
                final, body = await http.aget(media)
                kind = _parse_playlist(final, body.decode("utf-8", "replace"))
                if kind[0] != "media":
                    raise ValueError("alt liste beklenirken ana liste geldi")
                _, seq, target, segs = kind
                errors = 0
            except Exception as e:  # noqa: BLE001
                errors += 1
                code = getattr(e, "code", None)
                event(f"HLS {name}: liste alınamadı ({e}){' — oturum yenilenecek' if code in (401, 403, 404, 410) or errors >= 3 else ''}")
                if code in (401, 403, 404, 410) or errors >= 3:
                    return
                await asyncio.sleep(2 * errors)
                continue
            if last_seq is not None and segs and segs[0][0] > last_seq + 1:
                event(f"HLS {name}: {segs[0][0] - last_seq - 1} parça kaçırıldı (liste çok geç alındı)")
            for sq, dur, uri in segs:
                if uri in seen_set or (last_seq is not None and sq <= last_seq and uri in seen_set):
                    continue
                data = None
                for attempt in range(SEG_RETRIES):
                    try:
                        _, data = await http.aget(uri)
                        break
                    except Exception as e:  # noqa: BLE001
                        if attempt == SEG_RETRIES - 1:
                            event(f"HLS {name}: parça indirilemedi, atlandı ({e})")
                        await asyncio.sleep(1)
                seen.append(uri)
                seen_set.add(uri)
                if len(seen_set) > len(seen):
                    seen_set = set(seen)
                last_seq = sq
                if not data:
                    continue
                audio, tags = clean_adts(data)
                t = title_from(tags)
                if t and t != self.title:
                    self.title = t
                if audio:
                    self._push(audio)
            # yeni parça için listeyi hedef sürenin yarısında bir yokla
            await asyncio.sleep(max(1.0, min(target, 10.0) / 2 - (time.monotonic() - t0)))


def session(key):
    url = _urls.get(key)
    if not url:
        return None
    s = _sessions.get(key)
    if not s or s.task.done():
        s = _sessions[key] = HlsSession(key, url)
    return s


_closing = False


def close_all():
    """Arka uç kapanıyor: açık akışlar bitsin. Yoksa uvicorn MPD'nin hiç kapanmayan bağlantısını bekler, kapanış takılır
    (systemd 90 sn sonra öldürür; yeniden başlatma / kapatma o kadar gecikir)."""
    global _closing
    _closing = True
    for s in list(_sessions.values()):
        for q in list(s.subs):
            while True:
                try:
                    q.put_nowait(None)
                    break
                except asyncio.QueueFull:
                    try:
                        q.get_nowait()
                    except asyncio.QueueEmpty:
                        pass


async def stream(key, icy=False):
    """MPD'ye giden akış (async üreteç). icy=True: her ICY_METAINT baytta bir şarkı adı bloğu."""
    s = None if _closing else session(key)
    if not s:
        return
    q = s.attach()
    sent, sent_title = 0, None
    try:
        while True:
            chunk = await q.get()
            if chunk is None:
                return
            if not icy:
                yield chunk
                continue
            pos = 0
            while pos < len(chunk):
                take = min(ICY_METAINT - sent, len(chunk) - pos)
                yield chunk[pos:pos + take]
                pos += take
                sent += take
                if sent == ICY_METAINT:
                    sent = 0
                    meta = b""
                    if s.title and s.title != sent_title:
                        sent_title = s.title
                        txt = ("StreamTitle='" + s.title.replace("'", "’") + "';").encode("utf-8")[:4000]
                        meta = txt + b"\0" * (-len(txt) % 16)
                    yield bytes([len(meta) // 16]) + meta
    finally:
        s.detach(q)
