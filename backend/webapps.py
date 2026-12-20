"""Web uygulamaları (YouTube TV, ileride YouTube Music / Spotify): ayrı, tam ekran Chromium penceresi.

- Pencere kiosk'un üstünde açılır; her uygulamanın kendi profili vardır (giriş kalıcı).
- Açılınca radyo ve Bluetooth durur, DAC pencereye geçer; kapanınca serbest kalır.
- Sayfaya küçük bir eklenti enjekte edilir (CDP): köşede ⌂ (ana arayüz) ve ‹ (geri) düğmeleri,
  parmakla kaydırma -> kumanda yön tuşları (YouTube TV dokunmatik kaydırmayı desteklemez).
  Eklenti düğmeleri backend'e CDP "binding" ile ulaşır; tuşlar gerçek klavye olayı olarak gönderilir.
- Ana arayüze dönüş: ⌂ düğmesi, fiziksel butona orta uzunlukta basış, bekleme modu.
"""
import asyncio
import base64
import json
import logging
import os
import re
import shutil
import signal
import time
import urllib.parse
import urllib.request
from pathlib import Path

import websockets

import hub
import notifications
from ui_sound import ui_sound
import kb_history
import settings_store
import webapp_tr

log = logging.getLogger("webapps")

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data" / "webapps"
POPUP_DESIGN = ROOT / "frontend" / "src" / "views" / "volume-popup.html"
KEYBOARD_CSS = ROOT / "frontend" / "src" / "shell" / "keyboard.css"
KB_EXTRAS_JS = ROOT / "frontend" / "src" / "shell" / "kb-extras.js"     # öneriler + tuş balonu (kiosk klavyesiyle ortak)
CDP_PORT = 9223
DAC_STATUS = "/proc/asound/Pro/pcm0p/sub0/status"
TV_UA = ("Mozilla/5.0 (SMART-TV; Linux; Tizen 6.0) AppleWebKit/537.36 "
         "(KHTML, like Gecko) Version/6.0 TV Safari/537.36")

APPS = {
    "youtube": {"name": "YouTube", "url": "https://www.youtube.com/tv?hl=tr&gl=TR", "ua": TV_UA, "remote": True,
                "search": True},
    # henüz eklenmedi: Ayarlar > Uygulamalar'da "Yakında" olarak görünür
    # YouTube Music web: normal sayfa (dokunmatik kaydırma), yazı alanlarında büyük klavye; giriş Google hesabıyla
    "ytmusic": {"name": "YouTube Music", "url": "https://music.youtube.com/?hl=tr&gl=TR", "keyboard": True,
                "btn_offset": 300, "btn_top": 3},
    # Spotify web oynatıcı: şifreli ses için Widevine gerekir (libwidevinecdm0). Normal sayfa: dokunmatik kaydırma
    # çalışır (yön tuşu dönüşümü yok); yazı alanlarına dokununca büyük klavyemiz açılır.
    "spotify": {"name": "Spotify", "url": "https://open.spotify.com/intl-tr/", "keyboard": True, "btn_offset": 480, "btn_top": 3},
    # SoundCloud web: ücretsiz, DRM yok. Üst çubuk sağa kadar dolu: "Yükle" gizlenir, arama kutusu daraltılır, sağ grup sola
    # kayar; köşede bizim Ana arayüz / Geri düğmelerine yer açılır. Yazı alanlarında büyük klavye.
    "soundcloud": {"name": "SoundCloud", "url": "https://soundcloud.com/discover", "keyboard": True, "btn_top": 0, "tr": "soundcloud",
                   # girişliyken: "Try Artist Pro", "Artist Studio", "Yükle" de gizlenir (yoksa Ana Sayfa / Akış alt satıra kayar)
                   "css": ".header__upload,.header__proUpsell,.header__upsell,.header__upsellWrapper,.header__forArtistsButton,"
                          ".header__soundInput{display:none!important}"
                          ".header__middle,.header__search{width:330px!important}.headerSearch{width:310px!important}"
                          ".header__right{margin-right:138px!important}"},
    # Deezer web: ücretsiz hesapla reklamlı dinlenir (128 kbps). Normal sayfa: dokunmatik kaydırma, yazı alanlarında büyük klavye.
    "deezer": {"name": "Deezer", "url": "https://www.deezer.com/tr/", "keyboard": True, "btn_top": 3, "dark": True},
    # Apple Music web: tam dinleme için abonelik gerekir (aboneliksiz 30 sn önizleme); şifreli ses Widevine ile (Spotify'daki gibi)
    "applemusic": {"name": "Apple Music", "url": "https://music.apple.com/tr/home", "keyboard": True, "btn_top": 3, "dark": True},
    # fizy (Turkcell) web oynatıcı: doğrudan listen.fizy.com (fizy.com "Web'de Dinle" oynatıcıyı ayrı pencerede açıyor,
    # orada ses göstergesi / yüzen düğme / medya tuşları olmuyordu)
    "fizy": {"name": "fizy", "url": "https://listen.fizy.com/", "keyboard": True, "btn_top": 3, "dark": True},
}
# oturum (giriş) bilgisini tutan profil dosyaları: "Çıkış yap" bunları siler, önbellek ve ayarlar kalır
SESSION_PATHS = ["Default/Cookies", "Default/Cookies-journal", "Default/Network/Cookies", "Default/Network/Cookies-journal",
                 "Default/Local Storage", "Default/Session Storage", "Default/IndexedDB", "Default/Service Worker",
                 "Default/Login Data", "Default/Login Data-journal", "Default/Web Data", "Default/Web Data-journal"]

# Önbellek (Ayarlar > Uygulamalar > "Önbelleği temizle"): tarayıcının sakladığı şarkı parçaları, resimler, sayfa kodu.
# Silinince oturum açık kalır; uygulama ilk açılışta biraz daha yavaş yüklenir.
CACHE_PATHS = ["Default/Cache", "Default/Code Cache", "Default/GPUCache", "Default/Service Worker/CacheStorage",
               "Default/Service Worker/ScriptCache", "GrShaderCache", "GraphiteDawnCache", "ShaderCache", "component_crx_cache"]
CACHE_MAX = 300 * 1024 * 1024        # tarayıcı önbelleği sınırı (--disk-cache-size): dolunca en eskiler kendiliğinden silinir

# Spotify / YouTube Music: kumanda medya tuşları sayfanın kendi oynatıcı düğmelerine basar (bulunamazsa sesi duraklat/sürdür)
MEDIA_JS = r"""
((cmd, sel) => {
  const pick = (list) => { for (const q of list) { const el = document.querySelector(q); if (el) return el; } return null; };
  const btn = pick(sel[cmd] || []);
  if (btn) { btn.click(); return 'düğme'; }
  if (cmd === 'toggle') {
    const m = [...document.querySelectorAll('video,audio')].find(x => x.currentSrc) || document.querySelector('video,audio');
    if (m) { m.paused ? m.play() : m.pause(); return 'medya'; }
  }
  return 'yok';
})
"""
MEDIA_SELECTORS = {
    "spotify": {"toggle": ['button[data-testid="control-button-playpause"]'],
                "next": ['button[data-testid="control-button-skip-forward"]'],
                "prev": ['button[data-testid="control-button-skip-back"]']},
    "soundcloud": {"toggle": ["button.playControls__play", ".playControl"],
                   "next": ["button.skipControl__next", ".playControls__next"],
                   "prev": ["button.skipControl__previous", ".playControls__prev"]},
    "deezer": {"toggle": ['button[data-testid="play_button_pause"]', 'button[data-testid="play_button_play"]'],
               "next": ['button[data-testid="next_track_button"]'],
               "prev": ['button[data-testid="previous_track_button"]']},
    # fizy: sınıf adlarının başındaki kod her sürümde değişebilir (IOBM2G_...), yalnız sonu aranır.
    # Çubuk: [karıştır] [önceki] ▶ [sonraki] [tekrarla] — ▶ doğrudan düğme, diğerleri birer kutunun içinde
    "fizy": {"toggle": ['[class*="_audioPlayerSection"] [class*="_playerControls"] > button'],
             "next": ['[class*="_audioPlayerSection"] [class*="_playerControls"] > div:nth-child(4) > button'],
             "prev": ['[class*="_audioPlayerSection"] [class*="_playerControls"] > div:nth-child(2) > button']},
    "ytmusic": {"toggle": ["ytmusic-player-bar #play-pause-button", "#play-pause-button"],
                "next": ["ytmusic-player-bar .next-button", ".next-button"],
                "prev": ["ytmusic-player-bar .previous-button", ".previous-button"]},
}

# Uygulama boş açıldığında (çalarda şarkı yok) oynat komutu sayfadaki ilk listeyi / şarkıyı başlatır: web sayfasındaki ▶ bir şey çalsın.
# (Spotify son şarkıyı hatırlıyor; YouTube Music ve SoundCloud giriş yapılmadan hatırlamıyor.)
LOADED_SELECTORS = {          # çalarda şarkı hazır mı (duraklatılmışken sayfa şarkı bilgisi bildirmiyor; çubuğa bakılır)
    "ytmusic": "#play-pause-button",
    "soundcloud": ".playbackSoundBadge__titleLink",
    "fizy": '[class*="_audioPlayerSection"] [class*="_infoNameSection"] p',
}
START_SELECTORS = {
    "ytmusic": ["ytmusic-two-row-item-renderer ytmusic-play-button-renderer", "ytmusic-responsive-list-item-renderer ytmusic-play-button-renderer"],
    "soundcloud": [".playableTile__playButton", "main .sc-button-play:not(.playControls__play)"],
}

KEYS = {
    "up": ("ArrowUp", 38), "down": ("ArrowDown", 40), "left": ("ArrowLeft", 37), "right": ("ArrowRight", 39),
    "enter": ("Enter", 13), "back": ("Escape", 27),
    # TV arayüzü (YouTube TV) kumanda medya tuşlarını tanır
    "playpause": ("MediaPlayPause", 179), "nexttrack": ("MediaTrackNext", 176), "prevtrack": ("MediaTrackPrevious", 177),
}

# Uyku zamanlayıcısının son 10 saniyesi uygulama penceresinde de görünsün (ana arayüzdeki app/sleep-warn.js'in kısa hali).
# window.__mediahubSleep(durum) backend'den çağrılır; İptal / 15 dk daha düğmeleri binding ile "sleep:..." gönderir.
SLEEP_JS = r"""
(() => {
  if (window.__mediahubSleep || window.top !== window) return;
  let endsAt = null, tick = null, box = null;
  const send = (m) => { try { window.mediahub(m); } catch (e) {} };
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; return e; };
  const hide = () => { if (box) { box.remove(); box = null; } };
  const build = () => {
    box = document.createElement('mediahub-ui');
    box.style.cssText = 'display:block !important;position:fixed;inset:0;z-index:2147483647;';
    const root = box.attachShadow({ mode: 'open' });
    const bg = el('div', 'position:fixed;inset:0;background:rgba(6,6,9,.6);display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;color:#F5F4F1;');
    const card = el('div', 'width:520px;padding:28px 32px 26px;border-radius:28px;background:rgba(24,24,30,.95);border:1px solid rgba(255,255,255,.1);box-shadow:0 30px 80px rgba(0,0,0,.6);text-align:center;');
    card.append(el('div', 'font:600 72px/1 system-ui,sans-serif;margin-bottom:12px;color:#c9c0ff', ''), el('div', 'font:600 26px system-ui,sans-serif;', __T('Uyku moduna geçiliyor')),
      el('div', 'font-size:17px;color:#a6a6b0;margin-top:6px;', __T('Ses kısılacak ve cihaz beklemeye geçecek')));
    const row = el('div', 'display:flex;gap:12px;margin-top:22px;');
    const bcss = 'flex:1;padding:18px 0;border-radius:16px;font:600 19px system-ui,sans-serif;user-select:none;';
    const no = el('div', bcss + 'background:#2c2c34;', __T('İptal')), more = el('div', bcss + 'background:#9b8cff;color:#120e2a;', __T('15 dk daha'));
    row.append(no, more); card.append(row); bg.append(card); root.append(bg);
    const act = (e) => { e.preventDefault(); e.stopPropagation(); const p = e.composedPath();
      if (p.includes(no)) { hide(); send('sleep:cancel'); } else if (p.includes(more)) { hide(); send('sleep:more'); } };
    ['touchstart', 'mousedown', 'pointerdown', 'click'].forEach(ev => bg.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false }));
    bg.addEventListener('touchend', act, { passive: false }); bg.addEventListener('mouseup', act);
    document.documentElement.appendChild(box);
    return { num: card.firstChild, row };
  };
  let ui = null;
  const render = () => {
    if (!endsAt) { hide(); ui = null; return; }
    const left = endsAt - Date.now() / 1000;
    if (left > 10.3) { hide(); ui = null; return; }
    if (!box) ui = build();
    ui.num.textContent = left > 0 ? Math.ceil(left) : '☾';
    ui.row.style.visibility = left > 0 ? '' : 'hidden';
  };
  window.__mediahubSleep = (s) => { endsAt = s && s.ends_at || null; clearInterval(tick); tick = endsAt ? setInterval(render, 250) : null; render(); };
})();
"""

# Bildirimler uygulama penceresinde de görünsün (ana arayüzdeki app/update-ui.js balonunun kısa hali): yeni bildirim
# üstte renkli balon olarak şişer, okunana kadar üst kenarda renkli ince iz kalır. window.__mediahubNotify(iz rengi, yeni bildirimler).
NOTIFY_JS = r"""
(() => {
  if (window.__mediahubNotify || window.top !== window) return;
  const host = document.createElement('mediahub-ui');
  host.style.cssText = 'display:block !important;position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<style>' +
    '.isl{position:fixed;top:12px;left:50%;height:64px;max-width:760px;display:flex;align-items:center;gap:14px;padding:0 26px 0 10px;border-radius:32px;' +
    'background:var(--nc);color:#16110a;font-family:system-ui,sans-serif;box-shadow:0 14px 40px rgba(0,0,0,.5);transform:translateX(-50%) scale(.12);opacity:0;' +
    'pointer-events:none;overflow:hidden;white-space:nowrap;transition:transform .5s cubic-bezier(.34,1.56,.64,1),opacity .25s ease;}' +
    '.isl.show{transform:translateX(-50%) scale(1);opacity:1;pointer-events:auto;}' +
    '.isl.hide{transition:transform .35s cubic-bezier(.5,0,.75,0),opacity .3s ease .1s;}' +
    '.ic{width:46px;height:46px;flex:none;border-radius:50%;background:rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;font:700 24px system-ui;}' +
    '.t{font-size:20px;font-weight:600;overflow:hidden;text-overflow:ellipsis;min-width:0;}' +
    '.n{flex:none;font:600 15px monospace;padding:4px 10px;border-radius:12px;background:rgba(0,0,0,.18);}' +
    '.line{position:fixed;top:0;left:0;width:100vw;height:36px;pointer-events:none;opacity:0;transform-origin:50% 0;' +
    'background:radial-gradient(ellipse 72% 100% at 50% 0,var(--nc) 0%,color-mix(in srgb,var(--nc) 55%,transparent) 50%,color-mix(in srgb,var(--nc) 18%,transparent) 68%,transparent 72%);transition:opacity .5s ease;}' +
    '.line.on{opacity:.8;animation:p 2.8s ease-in-out infinite;} .isl.show~.line{opacity:0;animation:none;}' +
    '@keyframes p{50%{transform:scaleY(.75);opacity:.55}}</style><div class="isl"></div><div class="line"></div>';
  const isl = root.querySelector('.isl'), line = root.querySelector('.line');
  const COLOR = { update: '#F2A65A', installed: '#4ECB71', error: '#E85D75', warning: '#F5B43C', info: '#5B9CF5' };
  const MARK = { update: '↓', installed: '✓', error: '!', warning: '!', info: 'i' };
  let queue = [], busy = false, timer = null;
  const hide = () => { clearTimeout(timer); isl.classList.add('hide'); isl.classList.remove('show'); setTimeout(() => { busy = false; next(); }, 450); };
  const next = () => {
    if (busy || !queue.length) return;
    const items = queue.splice(0), n = items[0];
    busy = true;
    isl.style.setProperty('--nc', COLOR[n.kind] || COLOR.info);
    isl.textContent = '';
    const el = (c, t) => { const e = document.createElement('span'); e.className = c; e.textContent = t; isl.append(e); };
    el('ic', MARK[n.kind] || 'i'); el('t', n.title || '');
    if (items.length > 1) el('n', '+' + (items.length - 1));
    isl.classList.remove('hide'); void isl.offsetWidth; isl.classList.add('show');
    timer = setTimeout(hide, 5500);
  };
  ['touchstart', 'mousedown', 'pointerdown'].forEach(ev => isl.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false }));
  isl.addEventListener('touchend', (e) => { e.preventDefault(); hide(); }, { passive: false });
  isl.addEventListener('mouseup', hide);
  const mount = () => { if (!host.isConnected) document.documentElement.appendChild(host); };
  window.__mediahubNotify = (kind, fresh) => {
    mount();
    line.classList.toggle('on', !!kind);
    if (kind) line.style.setProperty('--nc', COLOR[kind] || COLOR.info);
    if (fresh && fresh.length) { queue = queue.concat(fresh); next(); }
  };
})();
"""


def _notify_args(state, seen):
    """Bildirim durumu -> (__mediahubNotify argümanları, yeni görülen kimlikler). İz rengi: ilk okunmamış bildirimin türü."""
    items = state.get("items", [])
    unread = next((n for n in items if not n.get("read")), None)
    fresh = [{"kind": n.get("kind"), "title": n.get("title", "")} for n in items if not n.get("read") and seen is not None and n["id"] not in seen]
    return f"{json.dumps(unread['kind'] if unread else None)}, {json.dumps(fresh, ensure_ascii=False)}", {n["id"] for n in items}


# Çalan şarkının bilgisi (Media Session: başlık, sanatçı, albüm, kapak): değişince backend'e "meta:{...}" gider;
# uygulama penceresindeki spektrum (viz.html) bunu gösterir.
META_JS = r"""
(() => {
  if (window.__mediahubMeta4 || window.top !== window) { if (window.__mediahubMetaResend) window.__mediahubMetaResend(); return; }
  window.__mediahubMeta4 = true;                                   // 4: yeniden bağlanınca bilgiyi baştan gönderir
  let last = '';
  window.__mediahubMetaResend = () => { last = '#'; };
  // Media Session bildirmeyen sayfalar (fizy): şarkı bilgisi alttaki çalar çubuğundan okunur
  const DOM = {
    fizy: { title: '[class*="_audioPlayerSection"] [class*="_infoNameSection"] p:first-child',
            artist: '[class*="_audioPlayerSection"] [class*="_infoNameSection"] p[class*="_auxiliaryText"]',
            art: '[class*="_audioPlayerSection"] [class*="_imageSection"] img', big: [/\/albumimages\/\d+\//, '/albumimages/320/'] },
  };
  const txt = (q) => { const e = document.querySelector(q); return e ? e.textContent.trim() : ''; };
  function domMeta() {
    const d = DOM[window.__mediahubApp];
    if (!d) return null;
    const title = txt(d.title);
    if (!title) return null;
    const img = document.querySelector(d.art);
    let art = img && img.src ? img.src : null;
    if (art && d.big) art = art.replace(d.big[0], d.big[1]);           // çubuktaki küçük kapak yerine büyüğü
    return { title, artist: txt(d.artist), album: '', artwork: art ? [{ src: art }] : [] };
  }
  setInterval(() => {
    const m = (navigator.mediaSession && navigator.mediaSession.metadata) || domMeta();
    const a = m && m.artwork && m.artwork.length ? m.artwork[m.artwork.length - 1].src : null;
    // çalıyor mu: sayfanın bildirdiği durum; bildirmiyorsa sayfadaki ses / video öğesi
    // Spotify ve YouTube Music bunu bildirmiyor: oynat / duraklat düğmesinin yazısına (Duraklat / Pause) ya da sınıfına bakılır
    const ps = navigator.mediaSession && navigator.mediaSession.playbackState;
    // Deezer: durum bildirmiyor, ses öğesi de sayfada değil; düğmenin test kimliği "pause" ise çalıyor
    const dz = window.__mediahubApp === 'deezer' && document.querySelector('[data-testid="play_button_pause"], [data-testid="play_button_play"]');
    const pb = document.querySelector('[data-testid="control-button-playpause"], #play-pause-button, .playControls__play');
    const lb = pb ? (pb.getAttribute('aria-label') || pb.getAttribute('title') || '') : '';
    const playing = ps === 'playing' ? true : ps === 'paused' ? false
      : dz ? dz.dataset.testid === 'play_button_pause'
      : pb && pb.classList.contains('playing') ? true : lb ? /duraklat|pause/i.test(lb)
      : [...document.querySelectorAll('audio, video')].some(e => !e.paused && !e.ended);
    const v = m ? JSON.stringify({ title: m.title || '', artist: m.artist || '', album: m.album || '', art: a, playing }) : '';
    if (v !== last) { last = v; try { window.mediahub('meta:' + v); } catch (e) {} }
  }, 2000);
})();
"""

# Sayfaya enjekte edilen eklenti: köşe düğmeleri + kaydırma -> yön tuşu
OVERLAY_JS = r"""
(() => {
  if (window.__mediahub || window.top !== window) return;     // yalnız ana sayfada (giriş çerçevelerinde değil)
  window.__mediahub = true;
  const send = (m) => { try { window.mediahub(m); } catch (e) {} };
  const doAction = (action) => {
    if (action === 'search') window.__mediahubSearch();
    else if (action === 'home') confirmExit();                // yanlışlıkla dokunmaya karşı sor
    else if (action === 'key:back' && !window.__mediahubSwipe) history.back();   // normal web sayfası
    else send(action);
  };
  // sağ üst köşe (profil resmi ve arama çubuğu sol üstte; logo tıklanmaz, üstüne gelmesi sorun değil)
  const mk = (label, title, right, action) => {
    const b = document.createElement('mediahub-btn');
    b.textContent = label;
    b.title = title;
    // özel etiket + display !important: bazı sayfalar (Spotify) 'body > div' öğelerini gizliyor
    right += window.__mediahubBtnOffset || 0;          // bazı uygulamalarda sağ üst köşe dolu (Spotify: profil)
    const top = window.__mediahubBtnTop != null ? window.__mediahubBtnTop : 14;
    b.style.cssText = 'display:block !important;position:fixed;top:' + top + 'px;right:' + right + 'px;z-index:2147483647;width:58px;height:58px;' +
      'border-radius:16px;background:rgba(20,20,24,.72);border:1px solid rgba(255,255,255,.22);color:#fff;' +
      'font:600 30px/58px system-ui,sans-serif;text-align:center;user-select:none;touch-action:none;' +
      'box-shadow:0 6px 18px rgba(0,0,0,.4);opacity:.85;';
    const fire = (e) => { e.preventDefault(); e.stopPropagation(); b.style.transform = 'scale(.9)';
                          setTimeout(() => b.style.transform = '', 120);
                          doAction(action); };
    b.addEventListener('touchstart', fire, { passive: false, capture: true });
    b.addEventListener('mousedown', fire, true);
    return b;
  };
  // ---- çıkış onayı: "Uygulamadan çıkılsın mı?" (gölge DOM: sayfanın stillerinden etkilenmez; innerHTML yok: Trusted Types)
  let exitBox = null, exitTimer = null;
  const el = (tag, css, text) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text) e.textContent = text; return e; };
  const closeExit = () => { clearTimeout(exitTimer); if (exitBox) { exitBox.remove(); exitBox = null; } };
  const confirmExit = () => {
    if (exitBox) return;
    exitBox = document.createElement('mediahub-ui');
    exitBox.style.cssText = 'display:block !important;position:fixed;inset:0;z-index:2147483647;';
    const root = exitBox.attachShadow({ mode: 'open' });
    const bg = el('div', 'position:fixed;inset:0;background:rgba(0,0,0,.62);display:flex;align-items:center;justify-content:center;touch-action:none;' +
      'font-family:system-ui,-apple-system,"Segoe UI",sans-serif;');
    const card = el('div', 'width:520px;max-width:88vw;padding:30px 30px 24px;border-radius:26px;background:#16161A;border:1px solid rgba(255,255,255,.12);' +
      'box-shadow:0 30px 80px rgba(0,0,0,.6);text-align:center;color:#fff;');
    card.appendChild(el('div', 'font:600 26px system-ui,sans-serif;margin-bottom:8px;', __T('Uygulamadan çıkılsın mı?')));
    card.appendChild(el('div', 'font-size:17px;color:rgba(255,255,255,.6);margin-bottom:26px;', __T('Ana ekrana dönülecek ve çalan müzik duracak.')));
    const row = el('div', 'display:flex;gap:14px;');
    const btnCss = 'flex:1;padding:18px 0;border-radius:16px;font:600 20px system-ui,sans-serif;text-align:center;user-select:none;';
    const no = el('div', btnCss + 'background:#26262c;border:1px solid rgba(255,255,255,.14);color:#fff;', __T('Vazgeç'));
    const yes = el('div', btnCss + 'background:#E85D75;border:1px solid #E85D75;color:#fff;', __T('Çık'));
    row.append(no, yes); card.appendChild(row); bg.appendChild(card); root.appendChild(bg);
    // dokunuş alttaki sayfaya geçmesin; karar parmak kalkınca verilir
    const openedAt = Date.now();
    const act = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (Date.now() - openedAt < 350) return;           // pencereyi açan dokunuşun devamı sayılmasın
      const path = e.composedPath();
      if (path.includes(yes)) { closeExit(); send('home'); }
      else if (path.includes(no) || !path.includes(card)) closeExit();     // Vazgeç ya da kartın dışı
    };
    ['touchstart', 'mousedown', 'click', 'pointerdown', 'pointerup'].forEach(ev =>
      bg.addEventListener(ev, (e) => { e.preventDefault(); e.stopPropagation(); }, { passive: false }));
    bg.addEventListener('touchend', act, { passive: false });
    bg.addEventListener('mouseup', act);
    document.body.appendChild(exitBox);
    exitTimer = setTimeout(closeExit, 8000);                                // cevap yoksa kendiliğinden vazgeç
  };
  window.__mediahubConfirmExit = confirmExit;

  const fixed = [];
  const add = () => {
    if (!document.body) return setTimeout(add, 200);
    const put = (b) => { fixed.push(b); document.body.appendChild(b); };
    put(mk('⌂', __T('Ana arayüz'), 14, 'home'));
    put(mk('‹', 'Geri', 82, 'key:back'));
    if (window.__mediahubSearch) {                          // arama: büyük klavyemizi aç/kapat (sayfa içinde)
      const b = mk('', 'Ara', 150, 'search');
      const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.style.cssText = 'width:28px;height:28px;margin-top:15px;fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round';
      const c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', 11); c.setAttribute('cy', 11); c.setAttribute('r', 7);
      const l = document.createElementNS(NS, 'path'); l.setAttribute('d', 'M20 20l-4-4');
      svg.append(c, l); b.appendChild(svg);
      put(b);
    }
    setFloat(!!window.__mediahubFloatOn);
  };

  // ---- yüzen düğme (ayar apps.float_btn): sabit düğmeler gizlenir, yerine tek yuvarlak düğme çıkar (ilk yeri: sabit düğmelerin
  // yeri). Dokununca çevresinde Ana arayüz / Geri / Ara açılır; sürüklenip bırakılınca en yakın yan kenara yapışır, yeri
  // uygulama başına hatırlanır (localStorage). Uzun basış = çıkış sorusu. Bir süre dokunulmazsa soluklaşır.
  const NS = 'http://www.w3.org/2000/svg';
  const ico = (d) => { const v = document.createElementNS(NS, 'svg'); v.setAttribute('viewBox', '0 0 24 24');
    v.style.cssText = 'width:30px;height:30px;fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;display:block;';
    d.forEach(x => { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', x); v.appendChild(p); }); return v; };
  const ICONS = { home: ['M3 11l9-7 9 7', 'M5 10v10h14V10', 'M10 20v-6h4v6'], 'key:back': ['M15 5l-7 7 7 7'],
                  min: ['M5 19h14', 'M12 4v10', 'M7 10l5 5 5-5'],
                  viz: ['M4 20V14', 'M8 20V9', 'M12 20V4', 'M16 20V11', 'M20 20V7'],
                  rec: ['M12 5a7 7 0 1 0 0 14a7 7 0 1 0 0-14'], recstop: ['M8 8h8v8H8z'],
                  search: ['M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13', 'M20 20l-4.6-4.6'] };
  const SIZE = 64, ITEM = 62, R = 112, MARGIN = 10, PAD = 14;
  let rec = { active: false, started_at: 0 };
  window.__mediahubRec = (s) => { rec = { active: !!(s && s.active), started_at: s && s.current ? s.current.started_at : 0 };
    if (window.__mediahubRecUI) window.__mediahubRecUI.show(); };
  window.__mediahubRecMsg = (t) => { if (window.__mediahubRecUI) window.__mediahubRecUI.msg(t); };
  const posKey = '__mhFloat_' + (window.__mediahubApp || '');
  let fl = null;
  const setFloat = (on) => {
    fixed.forEach(b => b.style.setProperty('display', on ? 'none' : 'block', 'important'));
    if (on && !fl) fl = makeFloat();
    else if (!on && fl) { fl.destroy(); fl = null; }
  };
  window.__mediahubSetFloat = (on) => { window.__mediahubFloatOn = on; if (document.body && fixed.length) setFloat(on); };
  const makeFloat = () => {
    const host = document.createElement('mediahub-float');
    host.style.cssText = 'display:block !important;position:fixed;inset:0;z-index:2147483646;pointer-events:none;';
    const root = host.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent =
      '.shade{position:fixed;inset:0;pointer-events:none;background:rgba(0,0,0,0);transition:background .2s}' +
      '.shade.on{pointer-events:auto;background:rgba(0,0,0,.28)}' +
      '.ball{position:fixed;width:' + SIZE + 'px;height:' + SIZE + 'px;border-radius:50%;pointer-events:auto;touch-action:none;user-select:none;' +
      ' background:rgba(62,62,68,.82);border:1px solid rgba(255,255,255,.1);box-shadow:0 8px 22px rgba(0,0,0,.45);' +
      ' display:flex;align-items:center;justify-content:center;transition:opacity .4s,transform .15s,left .25s cubic-bezier(.22,.61,.36,1),top .25s cubic-bezier(.22,.61,.36,1)}' +
      '.ball.drag{transition:opacity .2s,transform .15s}.ball.idle{opacity:.42}.ball.press{transform:scale(.92)}' +
      // iPhone AssistiveTouch gibi: koyu zemin üstünde iç içe açılan halkalar, ortası beyaz
      '.ball i{display:block;width:56px;height:56px;border-radius:50%;' +
      ' background:radial-gradient(circle,rgba(255,255,255,.95) 0 30%,rgba(255,255,255,.55) 40% 50%,rgba(255,255,255,.3) 60% 70%,rgba(255,255,255,.14) 80%,rgba(255,255,255,.07) 100%)}' +
      // menü açıkken düğmelerin ve yüzen düğmenin arkasında koyu, yuvarlak köşeli kart
      '.bgc{position:fixed;border-radius:34px;pointer-events:auto;touch-action:none;background:rgba(22,22,26,.82);' +
      ' box-shadow:0 20px 60px rgba(0,0,0,.55);-webkit-backdrop-filter:blur(16px);backdrop-filter:blur(16px);transform:scale(.4);opacity:0;' +
      ' transition:transform .24s cubic-bezier(.32,1.25,.6,1),opacity .18s}.bgc.on{transform:scale(1);opacity:1}' +
      '.it{position:fixed;width:' + ITEM + 'px;height:' + ITEM + 'px;border-radius:50%;pointer-events:auto;touch-action:none;user-select:none;' +
      ' background:rgba(30,30,36,.92);border:1px solid rgba(255,255,255,.22);box-shadow:0 8px 20px rgba(0,0,0,.45);' +
      ' display:flex;align-items:center;justify-content:center;transform:scale(.3);opacity:0;transition:transform .22s cubic-bezier(.34,1.4,.64,1),opacity .18s}' +
      '.it.on{transform:scale(1);opacity:1}.it.home{background:rgba(232,93,117,.92);border-color:#E85D75}' +
      '.it.rec{background:rgba(200,30,40,.92);border-color:#ff5a5f}' +
      // kayıt sürerken: düğme kırmızı, nabız gibi atan halka; yanında geçen süre
      '.ball.rec{background:rgba(205,28,38,.9);border-color:#ff7a7f;opacity:1!important;animation:recPulse 1.6s ease-in-out infinite}' +
      '@keyframes recPulse{0%,100%{box-shadow:0 0 0 0 rgba(255,60,70,.55),0 8px 22px rgba(0,0,0,.45)}50%{box-shadow:0 0 0 10px rgba(255,60,70,0),0 8px 22px rgba(0,0,0,.45)}}' +
      '.rtime{position:fixed;height:34px;padding:0 12px 0 10px;border-radius:17px;background:rgba(20,20,24,.85);color:#fff;display:none;align-items:center;gap:7px;' +
      ' font:600 16px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums;pointer-events:none;box-shadow:0 6px 16px rgba(0,0,0,.4)}' +
      '.rtime i{width:10px;height:10px;border-radius:50%;background:#ff3b45;display:block}.rtime.on{display:flex}' +
      '.rmsg{position:fixed;left:50%;bottom:40px;transform:translateX(-50%);padding:12px 20px;border-radius:14px;background:rgba(20,20,24,.92);color:#fff;' +
      ' font:500 17px system-ui,sans-serif;display:none;pointer-events:none}.rmsg.on{display:block}';
    const shade = document.createElement('div'); shade.className = 'shade';
    const ball = document.createElement('div'); ball.className = 'ball'; ball.appendChild(document.createElement('i'));
    const rtime = document.createElement('div'); rtime.className = 'rtime'; rtime.append(document.createElement('i'), document.createElement('span'));
    const rmsg = document.createElement('div'); rmsg.className = 'rmsg';
    root.append(st, shade, ball, rtime, rmsg);
    document.body.appendChild(host);
    const W = () => innerWidth, H = () => innerHeight;
    const clampY = (y) => Math.max(MARGIN, Math.min(H() - SIZE - MARGIN, y));
    // ilk yer: sabit "Ana arayüz" düğmesinin yeri (sağ üst)
    const top0 = window.__mediahubBtnTop != null ? window.__mediahubBtnTop : 14;
    let pos = { side: 'r', y: top0 - (SIZE - 58) / 2, x: null };
    try { const s = JSON.parse(localStorage.getItem(posKey) || 'null'); if (s && typeof s.y === 'number') pos = s; } catch (e) {}
    const xOf = () => pos.side === 'l' ? MARGIN : W() - SIZE - MARGIN - (pos.side === 'r' && pos.x == null ? (window.__mediahubBtnOffset || 0) : 0);
    const place = () => { ball.style.left = xOf() + 'px'; ball.style.top = clampY(pos.y) + 'px'; placeTime(); };
    // kayıt süresi etiketi: düğmenin ekranın içine bakan yanında
    const placeTime = () => {
      const bx = parseFloat(ball.style.left) || xOf(), by = parseFloat(ball.style.top) || clampY(pos.y);
      rtime.style.top = (by + (SIZE - 34) / 2) + 'px';
      if (bx + SIZE / 2 < W() / 2) { rtime.style.left = (bx + SIZE + 8) + 'px'; rtime.style.right = ''; }
      else { rtime.style.right = (W() - bx + 8) + 'px'; rtime.style.left = ''; }
    };
    let recT = 0;
    const fmt = (s) => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
      return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
    const showRec = () => {
      ball.classList.toggle('rec', !!rec.active); rtime.classList.toggle('on', !!rec.active);
      clearInterval(recT);
      if (rec.active) {
        const tick = () => { rtime.lastChild.textContent = fmt(Date.now() / 1000 - (rec.started_at || Date.now() / 1000)); };
        tick(); recT = setInterval(tick, 1000); placeTime();
      }
    };
    window.__mediahubRecUI = { show: showRec, msg: (t) => { rmsg.textContent = t; rmsg.classList.add('on'); clearTimeout(rmsg.__t);
      rmsg.__t = setTimeout(() => rmsg.classList.remove('on'), 3200); } };
    showRec();
    place();
    let idleT = 0;
    const wake = () => { ball.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => { if (!items.length) ball.classList.add('idle'); }, 3000); };
    wake();
    // ---- menü
    let items = [], menuT = 0;
    const closeMenu = () => {
      clearTimeout(menuT); shade.classList.remove('on');
      const old = items; items = [];
      old.forEach(n => n.classList.remove('on')); setTimeout(() => old.forEach(n => n.remove()), 220);
      rtime.style.visibility = '';
      wake();
    };
    const openMenu = () => {
      const acts = ['home', 'min', 'key:back'].concat(window.__mediahubSearch ? ['search'] : [], ['viz', 'rec']);   // min: küçült, viz: spektrum, rec: kayıt
      const bx = xOf() + SIZE / 2, by = clampY(pos.y) + SIZE / 2;
      // içeri bakan yarım çember; ekrana sığmayan açılar atılır (köşede çeyrek çembere döner), düğmeler eşit aralıkla dizilir
      // düğmeler sığmazsa (köşede, çok düğme) yay büyür: komşu düğmeler arası en az ITEM + 8 px
      const face = pos.side === 'l' ? 0 : Math.PI;
      let R2 = R, a0 = face - 0.8, a1 = face + 0.8;
      for (const r of [R, 140, 170, 200, 235]) {
        const fits = (t) => { const x = bx + Math.cos(t) * r, y = by + Math.sin(t) * r;
          return x - ITEM / 2 >= MARGIN && x + ITEM / 2 <= W() - MARGIN && y - ITEM / 2 >= MARGIN && y + ITEM / 2 <= H() - MARGIN; };
        const ok = [];
        for (let d = -90; d <= 90; d += 5) { const t = face + d * Math.PI / 180; if (fits(t)) ok.push(t); }
        if (!ok.length) continue;
        R2 = r; a0 = ok[0]; a1 = ok[ok.length - 1];
        if (acts.length < 2 || r * (a1 - a0) / (acts.length - 1) >= ITEM + 8) break;
      }
      const span = Math.min(a1 - a0, 0.9 * (acts.length - 1)), mid = (a0 + a1) / 2;
      shade.classList.add('on');
      acts.forEach((a, i) => {
        const ang = acts.length === 1 ? mid : mid - span / 2 + span * i / (acts.length - 1);
        let x = bx + Math.cos(ang) * R2 - ITEM / 2, y = by + Math.sin(ang) * R2 - ITEM / 2;
        x = Math.max(MARGIN, Math.min(W() - ITEM - MARGIN, x)); y = Math.max(MARGIN, Math.min(H() - ITEM - MARGIN, y));
        const recOn = a === 'rec' && rec.active;
        const n = document.createElement('div'); n.className = 'it' + (a === 'home' ? ' home' : '') + (a === 'rec' ? ' rec' : '');
        n.style.left = x + 'px'; n.style.top = y + 'px'; n.appendChild(ico(ICONS[recOn ? 'recstop' : a]));
        if (a === 'rec' && !recOn) n.lastChild.style.fill = '#fff';
        const go = (e) => { e.preventDefault(); e.stopPropagation(); closeMenu(); doAction(a); };
        n.addEventListener('touchend', go, { passive: false }); n.addEventListener('mouseup', go);
        ['touchstart', 'mousedown'].forEach(ev => n.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); }, { passive: false }));
        root.appendChild(n); items.push(n);
        requestAnimationFrame(() => requestAnimationFrame(() => n.classList.add('on')));
      });
      // arka kart: düğmeleri ve yüzen düğmeyi saran kutu; düğmelerin altında durur, büyüme noktası yüzen düğme
      // arka kart: yüzen düğmeyi merkez alan daire; düğmelerin dizildiği yayla aynı merkezli (ekran dışında kalan yeri kesilir:
      // kenarda yarım, köşede çeyrek daire görünür)
      let Ro = R2 + ITEM / 2 + PAD;
      items.forEach(n => { const cx = parseFloat(n.style.left) + ITEM / 2, cy = parseFloat(n.style.top) + ITEM / 2;
        Ro = Math.max(Ro, Math.hypot(cx - bx, cy - by) + ITEM / 2 + PAD); });
      const card = document.createElement('div'); card.className = 'bgc';
      card.style.cssText = 'left:' + (bx - Ro) + 'px;top:' + (by - Ro) + 'px;width:' + (2 * Ro) + 'px;height:' + (2 * Ro) + 'px;border-radius:50%;';
      ['touchstart', 'mousedown'].forEach(ev => card.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); }, { passive: false }));
      root.insertBefore(card, shade.nextSibling); items.push(card);
      requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('on')));
      clearTimeout(idleT); ball.classList.remove('idle');
      rtime.style.visibility = 'hidden';
      menuT = setTimeout(closeMenu, 6000);
    };
    const shadeOff = (e) => { e.preventDefault(); e.stopPropagation(); if (e.type === 'touchend' || e.type === 'mouseup') closeMenu(); };
    ['touchstart', 'touchend', 'mousedown', 'mouseup'].forEach(ev => shade.addEventListener(ev, shadeOff, { passive: false }));
    // ---- dokunma / sürükleme / uzun basış
    let g = null;
    const pt = (e) => e.changedTouches ? e.changedTouches[0] : e;
    const down = (e) => {
      e.preventDefault(); e.stopPropagation();
      const p = pt(e);
      g = { x0: p.clientX, y0: p.clientY, bx: xOf(), by: clampY(pos.y), moved: false, long: false };
      ball.classList.add('press'); wake();
      g.lt = setTimeout(() => { if (g && !g.moved) { g.long = true; ball.classList.remove('press'); if (items.length) closeMenu(); confirmExit(); } }, 650);
    };
    const move = (e) => {
      if (!g) return;
      e.preventDefault(); e.stopPropagation();
      const p = pt(e), dx = p.clientX - g.x0, dy = p.clientY - g.y0;
      if (!g.moved && Math.hypot(dx, dy) < 10) return;
      if (!g.moved) { g.moved = true; clearTimeout(g.lt); ball.classList.add('drag'); ball.classList.remove('press'); if (items.length) closeMenu(); }
      ball.style.left = Math.max(0, Math.min(W() - SIZE, g.bx + dx)) + 'px';
      ball.style.top = clampY(g.by + dy) + 'px';
      placeTime();
    };
    const up = (e) => {
      if (!g) return;
      e.preventDefault(); e.stopPropagation();
      clearTimeout(g.lt); ball.classList.remove('press');
      if (g.moved) {
        const p = pt(e), cx = g.bx + (p.clientX - g.x0) + SIZE / 2;
        pos = { side: cx < W() / 2 ? 'l' : 'r', y: clampY(g.by + (p.clientY - g.y0)), x: 0 };
        ball.classList.remove('drag'); place();
        try { localStorage.setItem(posKey, JSON.stringify(pos)); } catch (err) {}
      } else if (!g.long) { if (items.length) closeMenu(); else openMenu(); }
      g = null; wake();
    };
    ball.addEventListener('touchstart', down, { passive: false });
    addEventListener('touchmove', move, { passive: false, capture: true });
    addEventListener('touchend', up, { passive: false, capture: true });
    addEventListener('touchcancel', () => { if (g) { clearTimeout(g.lt); g = null; ball.classList.remove('press', 'drag'); place(); } }, true);
    ball.addEventListener('mousedown', down);
    addEventListener('mousemove', move, true);
    addEventListener('mouseup', up, true);
    addEventListener('resize', place);
    return { destroy: () => { closeMenu(); clearTimeout(idleT); clearInterval(recT); window.__mediahubRecUI = null; host.remove();
      removeEventListener('touchmove', move, true); removeEventListener('touchend', up, true);
      removeEventListener('mousemove', move, true); removeEventListener('mouseup', up, true); removeEventListener('resize', place); } };
  };
  add();
  // kaydırma -> yön tuşu (parmak yukarı = aşağı in, sola = sağdakine geç); uzun kaydırma = birkaç adım
  let sx = null, sy = null;
  const ours = (e) => e.target && e.target.id === 'mediahub-kb';          // kendi klavyemize dokunuş kaydırma sayılmaz
  addEventListener('touchstart', e => { if (ours(e)) { sx = null; return; }
                                        const t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true, capture: true });
  addEventListener('touchend', e => {
    if (sx === null || !window.__mediahubSwipe) return;     // sadece kumanda gibi kullanılan uygulamalar (YouTube TV)
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    sx = sy = null;
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < 45) return;                     // dokunma: sayfa kendisi işler
    const dir = ax > ay ? (dx < 0 ? 'right' : 'left') : (dy < 0 ? 'down' : 'up');
    const steps = Math.min(4, 1 + Math.floor(Math.max(ax, ay) / 220));
    send('key:' + dir + ':' + steps);
  }, { passive: true, capture: true });
})();
"""


async def _send_key(cdp, name):
    """Klavyemizin Sil / Enter / Tab tuşu -> gerçek tuş olayı (odaktaki alana)."""
    code = {"Backspace": 8, "Enter": 13, "Tab": 9}.get(name)
    if not code:
        return
    for t in ("rawKeyDown", "keyUp"):
        await cdp("Input.dispatchKeyEvent", {"type": t, "key": name, "code": name,
                                             "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code})
    if name == "Enter":     # bazı formlar Enter'ı "char" olayıyla bekler
        await cdp("Input.dispatchKeyEvent", {"type": "char", "text": "\r", "key": "Enter"})


async def _set_text(cdp, text):
    """Klavye geçmişinden seçilen yazı: odaktaki alanın içeriğinin yerine geçer (tümünü seç + yaz)."""
    for t in ("rawKeyDown", "keyUp"):
        await cdp("Input.dispatchKeyEvent", {"type": t, "key": "a", "code": "KeyA", "modifiers": 2, "windowsVirtualKeyCode": 65,
                                             **({"commands": ["selectAll"]} if t == "rawKeyDown" else {})})
    await cdp("Input.insertText", {"text": text})


def _css_js(css):
    """Uygulama sayfasına kalıcı stil (sayfa geçişlerinde de; head hazır olunca eklenir)."""
    return ("(() => { const add = () => { if (!document.head) return setTimeout(add, 50); "
            "const s = document.getElementById('mediahub-css') || document.createElement('style'); "
            f"s.id = 'mediahub-css'; s.textContent = {json.dumps(css)}; if (!s.parentNode) document.head.appendChild(s); }}; add(); }})();\n")


def _keyboard_js():
    """Büyük ekran klavyemiz (keyboard.css tasarımı) YouTube aramasında: YouTube TV'nin küçük klavyesi yerine."""
    try:
        css = KEYBOARD_CSS.read_text()
    except OSError as e:
        log.warning("klavye tasarımı okunamadı: %s", e)
        return ""
    try:
        extras = KB_EXTRAS_JS.read_text()
    except OSError:
        extras = ""
    kb = settings_store.get("keyboard")
    suggest = bool(kb.get("suggest", True))
    return extras + (KEYBOARD_JS.replace("__CSS__", json.dumps(css)).replace("__SCALE__", json.dumps(kb.get("scale", 1.0)))
                     .replace("__SUGGEST__", json.dumps(suggest))
                     .replace("__HIST__", json.dumps(kb_history.items() if suggest else [], ensure_ascii=False)))


# Arama: sağ üstte 🔍 düğmesi ya da YouTube'un arama ekranı açılınca klavyemiz çıkar;
# "Ara" -> #/search?q=... (YouTube TV sonuçları doğrudan gösterir)
KEYBOARD_JS = r"""
(() => {
  if (window.__mediahubKb) return;
  window.__mediahubKb = true;
  let policy = null;
  try { if (window.trustedTypes) policy = trustedTypes.createPolicy('mediahub-kb', { createHTML: (x) => x }); } catch (e) {}
  const H = (x) => policy ? policy.createHTML(x) : x;
  const LETTERS = [
    [['q','Q'],['w','W'],['e','E'],['r','R'],['t','T'],['y','Y'],['u','U'],['ı','I'],['o','O'],['p','P'],['ğ','Ğ'],['ü','Ü']],
    [['a','A'],['s','S'],['d','D'],['f','F'],['g','G'],['h','H'],['j','J'],['k','K'],['l','L'],['ş','Ş'],['i','İ']],
    [['z','Z'],['x','X'],['c','C'],['v','V'],['b','B'],['n','N'],['m','M'],['ö','Ö'],['ç','Ç']],
  ];
  const NUMBERS = ['1','2','3','4','5','6','7','8','9','0'];
  const SYMBOLS = [
    ['1','2','3','4','5','6','7','8','9','0'],
    ['-','/',':',';','(',')','&','@','"','#'],
    ['.',',','?','!',"'",'*','+','_'],
  ];
  const ICONS = {
    shift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 8h-5v7H9v-7H4z"/></svg>',
    backspace: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="M18 9l-6 6M12 9l6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  };
  let host = null, root = null, osk = null, rowsEl = null, textEl = null;
  let text = '', mode = 'letters', shift = false, isOpen = false, dismissedHash = null;
  // önceki aramalar (kb-extras.js): "Geçmiş" düğmesi listeyi tuşların yerine açar; yeni arama "kbsave:" ile kaydedilir
  const KX = window.__kbx, SUGGEST = __SUGGEST__, HIST = __HIST__, SEARCH = { type: 'search', hint: '' };
  let histBtn = null;

  function build() {
    if (host && host.isConnected) return true;
    if (!document.body) return false;
    host = document.createElement('mediahub-ui');
    host.id = 'mediahub-kb';
    host.style.cssText = 'display:block !important;position:fixed;left:0;right:0;bottom:0;z-index:2147483645;pointer-events:none;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = H('<style>' + __CSS__ +
      '#osk{position:absolute;pointer-events:auto;--kb-scale:' + __SCALE__ + '}' +
      '#osk:not(.open){pointer-events:none}' +
      '.q-row{display:flex;gap:10px;align-items:center;margin-bottom:6px}' +
      '.q-box{flex:1;display:flex;align-items:center;gap:12px;height:58px;padding:0 20px;border-radius:14px;' +
      '  background:#23232a;border:1px solid var(--border);color:var(--text);font:500 24px "IBM Plex Sans",system-ui,sans-serif;overflow:hidden}' +
      '.q-box svg{width:24px;height:24px;flex:none;color:var(--text-3)}' +
      '.q-text{white-space:pre;overflow:hidden;text-overflow:ellipsis;direction:ltr}' +
      '.q-text.empty{color:var(--text-3);order:2}' +
      '.q-text.empty + .q-caret{order:1;margin-left:0}' +
      '.q-caret{width:2px;height:28px;background:var(--accent);flex:none;margin-left:-10px;animation:blink 1s steps(1) infinite}' +
      '@keyframes blink{50%{opacity:0}}' +
      '.q-btn{height:58px;padding:0 26px;border-radius:14px;border:1px solid var(--border);background:var(--panel-2);' +
      '  color:var(--text);font:600 20px "IBM Plex Sans",system-ui,sans-serif;display:flex;align-items:center;gap:8px}' +
      '.q-btn.go{background:var(--accent);border-color:var(--accent);color:#1a1020}' +
      '.q-btn svg{width:22px;height:22px}.q-btn[hidden]{display:none}.q-btn.on{background:var(--accent);border-color:var(--accent);color:#1a1020}' +
      '#osk .kb-key{height:calc(58px * var(--kb-scale));font-size:calc(22px * var(--kb-scale))}' +
      '#osk .kb-key.dim{font-size:calc(17px * var(--kb-scale))}' +
      '#osk .kb-key svg{width:calc(24px * var(--kb-scale));height:calc(24px * var(--kb-scale))}' +
      '</style>' +
      '<div id="osk"><div class="kb">' +
      '<div class="q-row"><div class="q-box">' + ICONS.search + '<span class="q-text"></span><span class="q-caret"></span></div>' +
      '<button class="q-btn hist" data-action="hist" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/></svg>' + __T('Geçmiş') + '</button>' +
      '<button class="q-btn" data-action="clear">Temizle</button>' +
      '<button class="q-btn go" data-action="enter">' + ICONS.search + 'Ara</button>' +
      '<button class="q-btn" data-action="close" aria-label="Kapat">' + ICONS.down + '</button></div>' +
      '<div class="kb-rows"></div></div></div>');
    osk = root.getElementById('osk');
    rowsEl = root.querySelector('.kb-rows');
    textEl = root.querySelector('.q-text');
    histBtn = root.querySelector('.q-btn.hist');
    // dokunuşlar YouTube'a geçmesin; tuşlar pointerdown ile anında çalışır
    ['touchstart', 'touchend', 'mousedown', 'mouseup', 'click', 'pointerup'].forEach(ev =>
      osk.addEventListener(ev, (e) => { e.stopPropagation(); if (ev !== 'touchstart') e.preventDefault(); }));
    osk.addEventListener('pointerdown', onPress);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => osk.addEventListener(ev, stopRepeat));
    document.body.appendChild(host);
    return true;
  }

  function key(label, action, cls, ch) {
    const b = document.createElement('button');
    b.className = 'kb-key' + (cls ? ' ' + cls : '');
    b.innerHTML = H(ICONS[label] || label);
    b.dataset.action = action;
    if (ch !== undefined) b.dataset.char = ch;
    return b;
  }
  function row(keys) { const r = document.createElement('div'); r.className = 'kb-row'; keys.forEach(k => r.appendChild(k)); return r; }
  function layout() {
    rowsEl.replaceChildren();
    if (mode === 'letters') {
      rowsEl.appendChild(row(NUMBERS.map(n => key(n, 'char', '', n))));
      LETTERS.forEach((letters, ri) => {
        const keys = letters.map(p => { const c = shift ? p[1] : p[0]; return key(c, 'char', '', c); });
        if (ri === 2) { keys.unshift(key('shift', 'shift', 'wide shift' + (shift ? ' active' : ''))); keys.push(key('backspace', 'backspace', 'wide')); }
        rowsEl.appendChild(row(keys));
      });
      rowsEl.appendChild(row([key('123', 'symbols', 'wide dim'), key(__T('boşluk'), 'space', 'space dim'), key(__T('Ara'), 'enter', 'wide accent')]));
    } else {
      SYMBOLS.forEach((chars, ri) => {
        const keys = chars.map(c => key(c, 'char', '', c));
        if (ri === 2) keys.push(key('backspace', 'backspace', 'wide'));
        rowsEl.appendChild(row(keys));
      });
      rowsEl.appendChild(row([key('ABC', 'letters', 'wide dim'), key(__T('boşluk'), 'space', 'space dim'), key(__T('Ara'), 'enter', 'wide accent')]));
    }
  }
  function render() {
    textEl.textContent = text || "YouTube'da ara";
    textEl.classList.toggle('empty', !text);
    histBtn.hidden = !KX || !SUGGEST || !KX.histItems(SEARCH, HIST).length;
    histBtn.classList.toggle('on', !!KX && KX.histShown(rowsEl));
  }
  function toggleHist() {
    if (KX.histShown(rowsEl)) { layout(); render(); return; }
    KX.histShow(rowsEl, KX.histItems(SEARCH, HIST), (v) => {
      try { window.mediahub('tick'); } catch (err) {}
      text = v; shift = false; layout(); render();
    });
    render();
  }

  let repeatTimer = null, repeatInterval = null;
  function stopRepeat() { clearTimeout(repeatTimer); clearInterval(repeatInterval); }
  function backspace() { text = text.slice(0, -1); render(); }
  function onPress(e) {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    b.classList.add('pressed'); setTimeout(() => b.classList.remove('pressed'), 120);
    const a = b.dataset.action;
    try { window.mediahub('tick'); } catch (err) {}
    if (a === 'char') { text += b.dataset.char; if (shift) { shift = false; layout(); } }
    else if (a === 'space') { if (text && !text.endsWith(' ')) text += ' '; }
    else if (a === 'backspace') { backspace(); repeatTimer = setTimeout(() => { repeatInterval = setInterval(backspace, 60); }, 380); }
    else if (a === 'clear') text = '';
    else if (a === 'hist') { toggleHist(); return; }
    else if (a === 'shift') { shift = !shift; layout(); }
    else if (a === 'symbols' || a === 'letters') { mode = a; layout(); }
    else if (a === 'enter') { search(); return; }
    else if (a === 'close') { dismissedHash = location.hash; close(); return; }
    render();
  }

  function currentQuery() {
    const m = location.hash.match(/[?&]q=([^&]*)/);
    try { return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''; } catch (e) { return ''; }
  }
  const sendMode = (m) => { try { window.mediahub('mode:' + m); } catch (e) {} };
  function open() {
    if (!build()) return;
    text = currentQuery(); mode = 'letters'; shift = false;
    layout(); render();
    osk.classList.add('open'); isOpen = true;
    sendMode('typing');
  }
  function close() { if (osk) osk.classList.remove('open'); isOpen = false; stopRepeat(); sendMode('idle'); }
  // kumanda rakamlarıyla yazma (NAV_JS -> T9)
  window.__mediahubKbType = (ch, replaceLast) => {
    if (!isOpen) return;
    if (replaceLast) text = text.slice(0, -1);
    text += ch; render();
  };
  function search() {
    const q = text.trim();
    close();
    if (!q) return;
    const e = KX && SUGGEST ? KX.entry(SEARCH, q) : null;
    if (e) { KX.addLocal(HIST, e); try { window.mediahub('kbsave:' + JSON.stringify(e)); } catch (err) {} }
    dismissedHash = '#/search?q=' + encodeURIComponent(q);
    location.hash = dismissedHash;
  }
  window.__mediahubSearch = () => { dismissedHash = null; if (isOpen) close(); else open(); };

  // YouTube'un kendi arama ekranı (sorgusuz) açılınca bizim klavye otomatik çıkar
  let lastHash = null;
  setInterval(() => {
    const h = location.hash;
    if (h === lastHash) return;
    lastHash = h;
    if (/^#\/search/.test(h) && !/[?&]q=/.test(h)) { if (!isOpen && dismissedHash !== h) open(); }
    else if (isOpen && !/^#\/search/.test(h)) close();
  }, 400);
})();
"""


def _with_lang(app, url):
    """Apple Music dili adresteki ?l= parametresinden gelir (Ayarlar'da seçilen dil kalıcı değil, TR mağazasında
    varsayılan İngilizce): parametre yoksa arayüz dilimizi ekle."""
    if app != "applemusic":
        return url
    u = urllib.parse.urlparse(url)
    q = urllib.parse.parse_qs(u.query)
    if "l" in q:
        return url
    lang = "en" if settings_store.get("general").get("language") == "en" else "tr"
    return u._replace(query=(u.query + "&" if u.query else "") + "l=" + lang).geturl()


def _kb_save(raw):
    if not settings_store.get("keyboard").get("suggest", True):
        return
    try:
        kb_history.add(json.loads(raw))
    except ValueError:
        pass


def _field_keyboard_js():
    """Genel yazı alanı klavyesi (Spotify vb.): sayfadaki bir alana dokununca açılır, tuşlar gerçek klavye girişi olur."""
    try:
        css = KEYBOARD_CSS.read_text()
    except OSError:
        return ""
    try:
        extras = KB_EXTRAS_JS.read_text()
    except OSError:
        extras = ""
    kb = settings_store.get("keyboard")
    scale = kb.get("scale", 1.0)
    autocap = bool(kb.get("autoCap", True))
    suggest = bool(kb.get("suggest", True))
    return extras + (FIELD_KEYBOARD_JS.replace("__CSS__", json.dumps(css)).replace("__SCALE__", json.dumps(scale))
                     .replace("__AUTOCAP__", json.dumps(autocap)).replace("__SUGGEST__", json.dumps(suggest))
                     .replace("__KEYPOP__", json.dumps(bool(kb.get("keyPop", True))))
                     .replace("__HIST__", json.dumps(kb_history.items() if suggest else [], ensure_ascii=False)))


# Tuşlar backend'e gider (binding "type:<metin>" / "kb:<tuş>") ve CDP ile GERÇEK klavye olayı olarak yazılır:
# React vb. sayfalar da girişi görür, Enter formu gönderir. Klavye düğmeleri odağı alandan almaz.
FIELD_KEYBOARD_JS = r"""
(() => {
  if (window.__mediahubFieldKb) return;
  window.__mediahubFieldKb = true;
  const send = (m) => { try { window.mediahub(m); } catch (e) {} };
  let policy = null;
  try { if (window.trustedTypes) policy = trustedTypes.createPolicy('mediahub-fkb', { createHTML: (x) => x }); } catch (e) {}
  const H = (x) => policy ? policy.createHTML(x) : x;
  const LETTERS = [
    [['q','Q'],['w','W'],['e','E'],['r','R'],['t','T'],['y','Y'],['u','U'],['ı','I'],['o','O'],['p','P'],['ğ','Ğ'],['ü','Ü']],
    [['a','A'],['s','S'],['d','D'],['f','F'],['g','G'],['h','H'],['j','J'],['k','K'],['l','L'],['ş','Ş'],['i','İ']],
    [['z','Z'],['x','X'],['c','C'],['v','V'],['b','B'],['n','N'],['m','M'],['ö','Ö'],['ç','Ç']],
  ];
  const NUMBERS = ['1','2','3','4','5','6','7','8','9','0'];
  const SYMBOLS = [
    ['1','2','3','4','5','6','7','8','9','0'],
    ['-','_','/',':',';','(',')','&','@','"'],
    ['.',',','?','!',"'",'*','#','+','=','%'],
  ];
  const BS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="M18 9l-6 6M12 9l6 6"/></svg>';
  const SHIFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 8h-5v7H9v-7H4z"/></svg>';
  const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.9 17.9A10.4 10.4 0 0 1 12 19c-7 0-11-7-11-7a19 19 0 0 1 5.1-5.9M9.9 5.2A9.6 9.6 0 0 1 12 5c7 0 11 7 11 7a19 19 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M1 1l22 22"/></svg>';
  const DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  let host, root, osk, rowsEl, prevEl, mode = 'letters', shift = false, field = null, repeatT = null, repeatI = null;
  // Çerçeve içindeki alan (ör. Apple Music girişi: idmsa.apple.com iframe'i): klavye çerçeveye sıkışmasın diye ana sayfada açılır.
  // Çerçeve ana sayfaya postMessage ile haber verir (alan türü, ipucu, içerik — şifre noktalı); tuşlar yine CDP ile odaktaki alana yazılır.
  const IN_FRAME = window.top !== window;
  let childOpen = false, remote = null;
  // şifre "göster" (göz düğmesi): yalnız önizleme kutusunda düz yazı; sayfadaki alan değişmez. Çerçevedeki alan için
  // ana sayfa çerçevelere "reveal" der, çerçeve o sürece gerçek değeri de (pv) gönderir.
  let reveal = false, revealReq = false, eyeEl = null;
  function broadcast(w, msg, depth) {
    for (let i = 0; i < w.length; i++) {
      try { w[i].postMessage(msg, '*'); if (depth < 3) broadcast(w[i], msg, depth + 1); } catch (e) {}
    }
  }
  // öneriler + tuş balonu (kb-extras.js): geçmiş açılışta backend'den gelir, kaydedilen giriş "kbsave:" ile gider
  const KX = window.__kbx, SUGGEST = __SUGGEST__, KEYPOP = __KEYPOP__, HIST = __HIST__;
  let suggEl = null, histBtn = null;
  function post(kind, f) {
    let v = '';
    let pv;
    if (f) {
      v = (f.isContentEditable ? f.textContent : f.value) || '';
      if (f.type === 'password') { if (revealReq) pv = v; v = '•'.repeat(v.length); }
    }
    const ph = f ? (f.getAttribute('placeholder') || f.getAttribute('aria-label') || '') : '';
    const hint = f && KX ? KX.info(f).hint : '';
    try { window.top.postMessage({ __mhkb: kind, type: f ? f.type : '', ph: ph, hint: hint, v: v, pv: pv }, '*'); } catch (e) {}
  }

  function editable(el) {
    if (!el || el.disabled || el.readOnly) return false;
    if (el.isContentEditable) return true;
    if (el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && ['text', 'email', 'password', 'search', 'tel', 'url', 'number', ''].includes(el.type);
  }
  function build() {
    if (host && host.isConnected) return true;
    if (!document.body) return false;
    host = document.createElement('mediahub-ui');
    host.id = 'mediahub-kb';
    host.style.cssText = 'display:block !important;position:fixed;left:0;right:0;bottom:0;z-index:2147483645;pointer-events:none;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = H('<style>' + __CSS__ +
      '#osk{position:absolute;pointer-events:auto;--kb-scale:' + __SCALE__ + '}' +
      '#osk:not(.open){pointer-events:none}' +
      '.p-row{display:flex;gap:10px;align-items:center;margin-bottom:6px}' +
      '.p-box{flex:1;height:54px;padding:0 18px;border-radius:14px;background:#23232a;border:1px solid var(--border);' +
      '  color:var(--text);font:500 22px "IBM Plex Sans",system-ui,sans-serif;display:flex;align-items:center;overflow:hidden;white-space:pre}' +
      '.p-box.empty{color:var(--text-3)}#osk .p-row .p-box{min-width:220px}' +
      '#osk .p-row .kb-sugg{flex:0 1 auto;max-width:62%;justify-content:flex-start}' +
      '#osk .p-row .kb-sg{height:54px;padding:0 22px;border-radius:14px;font-size:20px}' +
      '.p-btn{height:54px;padding:0 24px;border-radius:14px;border:1px solid var(--border);background:var(--panel-2);' +
      '  color:var(--text);font:600 19px "IBM Plex Sans",system-ui,sans-serif;display:flex;align-items:center;gap:8px}' +
      '.p-btn.go{background:var(--accent);border-color:var(--accent);color:#1a1020}.p-btn svg{width:22px;height:22px}' +
      '.p-btn.eye{padding:0 18px}.p-btn.eye svg{width:26px;height:26px}.p-btn.eye.on{color:var(--accent);border-color:var(--accent)}.p-btn[hidden]{display:none}' +
      '.p-btn.hist{padding:0 18px}.p-btn.hist.on{background:var(--accent);border-color:var(--accent);color:#1a1020}' +
      '#osk .kb-key{height:calc(56px * var(--kb-scale));font-size:calc(22px * var(--kb-scale))}' +
      '#osk .kb-key.dim{font-size:calc(17px * var(--kb-scale))}' +
      '#osk .kb-key svg{width:calc(24px * var(--kb-scale));height:calc(24px * var(--kb-scale))}' +
      '</style><div id="osk"><div class="kb"><div class="p-row"><div class="p-box"></div><div class="kb-sugg"></div>' +
      '<button class="p-btn hist" data-action="hist" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 3.5v5h5M12 7.5V12l3 2"/></svg>' + __T('Geçmiş') + '</button>' +
      '<button class="p-btn eye" data-action="reveal" aria-label="Şifreyi göster" hidden>' + EYE + '</button>' +
      '<button class="p-btn go" data-action="enter">Tamam</button>' +
      '<button class="p-btn" data-action="close" aria-label="Kapat">' + DOWN + '</button></div><div class="kb-rows"></div></div></div>');
    osk = root.getElementById('osk');
    rowsEl = root.querySelector('.kb-rows');
    prevEl = root.querySelector('.p-box');
    suggEl = root.querySelector('.kb-sugg');
    eyeEl = root.querySelector('.p-btn.eye');
    histBtn = root.querySelector('.p-btn.hist');
    // dokunuşlar sayfaya geçmesin ve odak yazı alanında kalsın
    ['touchstart', 'touchend', 'mousedown', 'mouseup', 'click', 'pointerup'].forEach(ev =>
      osk.addEventListener(ev, (e) => { e.stopPropagation(); if (ev !== 'touchstart') e.preventDefault(); }));
    osk.addEventListener('pointerdown', onPress);
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => osk.addEventListener(ev, () => { stopRepeat(); if (KX) KX.popHide(osk); }));
    document.body.appendChild(host);
    return true;
  }
  function key(label, action, cls, ch) {
    const b = document.createElement('button');
    b.className = 'kb-key' + (cls ? ' ' + cls : '');
    b.innerHTML = H(label);
    b.dataset.action = action;
    if (ch !== undefined) b.dataset.char = ch;
    return b;
  }
  function row(keys) { const r = document.createElement('div'); r.className = 'kb-row'; keys.forEach(k => r.appendChild(k)); return r; }
  function layout() {
    rowsEl.replaceChildren();
    if (mode === 'letters') {
      rowsEl.appendChild(row(NUMBERS.map(n => key(n, 'char', '', n))));
      LETTERS.forEach((letters, ri) => {
        const keys = letters.map(p => { const c = shift ? p[1] : p[0]; return key(c, 'char', '', c); });
        if (ri === 2) { keys.unshift(key(SHIFT, 'shift', 'wide shift' + (shift ? ' active' : ''))); keys.push(key(BS, 'backspace', 'wide')); }
        rowsEl.appendChild(row(keys));
      });
      rowsEl.appendChild(row([key('123', 'symbols', 'wide dim'), key('@', 'char', '', '@'), key(__T('boşluk'), 'space', 'space dim'),
        key('.', 'char', '', '.'), key(__T('Tamam'), 'enter', 'wide accent')]));
    } else {
      SYMBOLS.forEach((chars, ri) => {
        const keys = chars.map(c => key(c, 'char', '', c));
        if (ri === 2) keys.push(key(BS, 'backspace', 'wide'));
        rowsEl.appendChild(row(keys));
      });
      rowsEl.appendChild(row([key('ABC', 'letters', 'wide dim'), key(__T('boşluk'), 'space', 'space dim'), key(__T('Tamam'), 'enter', 'wide accent')]));
    }
  }
  // üstteki önizleme: alanın içeriği (şifre noktalı)
  function preview() {
    if (!prevEl) return;
    const pw = remote ? remote.type === 'password' : !!(document.activeElement && document.activeElement.type === 'password');
    if (eyeEl) {
      eyeEl.hidden = !pw;
      eyeEl.classList.toggle('on', pw && reveal);
      eyeEl.innerHTML = H(pw && reveal ? EYE_OFF : EYE);
    }
    if (remote) {
      prevEl.textContent = (reveal && remote.pv != null ? remote.pv : remote.v) || remote.ph || __T('Yazın…');
      prevEl.classList.toggle('empty', !remote.v);
      sugg({ type: remote.type || '', hint: remote.hint || '' }, remote.v);
      return;
    }
    const f = document.activeElement;
    let v = f && editable(f) ? (f.isContentEditable ? f.textContent : f.value) || '' : '';
    sugg(f && editable(f) && KX ? KX.info(f) : null, v);
    if (f && f.type === 'password' && !reveal) v = '•'.repeat(v.length);
    const ph = f && (f.getAttribute('placeholder') || f.getAttribute('aria-label')) || __T('Yazın…');
    prevEl.textContent = v || ph;
    prevEl.classList.toggle('empty', !v);
  }
  function sugg(info, v) {
    if (!suggEl || !KX) return;
    KX.renderChips(suggEl, info && SUGGEST ? KX.suggest(info, v, HIST) : []);
    histBtn.hidden = !histList(info).length;
    histBtn.classList.toggle('on', KX.histShown(rowsEl));
  }
  // "Geçmiş" düğmesi: önceki yazılar tuşların yerine liste olarak açılır; seçilen, alandaki yazının yerine geçer ("kbset:")
  function histList(info) { return KX && SUGGEST && info ? KX.histItems(info, HIST) : []; }
  function toggleHist() {
    if (KX.histShown(rowsEl)) { layout(); return; }
    const f = document.activeElement;
    const info = remote ? { type: remote.type || '', hint: remote.hint || '' } : (f && editable(f) ? KX.info(f) : null);
    KX.histShow(rowsEl, histList(info), (v) => {
      try { window.mediahub('tick'); } catch (err) {}
      send('kbset:' + v);
      shift = false; layout();
      setTimeout(preview, 160);
    });
  }
  // alandan çıkarken / Tamam'da: e-posta ya da arama ise öneri geçmişine (şifre asla)
  function remember(f) {
    if (!KX || !SUGGEST) return;
    let info, v;
    if (f === 'remote') { if (!remote) return; info = { type: remote.type || '', hint: remote.hint || '' }; v = remote.v; }
    else if (f && editable(f)) { info = KX.info(f); v = f.isContentEditable ? f.textContent : f.value; }
    else return;
    const e = KX.entry(info, v);
    if (!e) return;
    KX.addLocal(HIST, e);
    send('kbsave:' + JSON.stringify(e));
  }
  function setReveal(on) {
    if (on === reveal) return;
    reveal = on;
    if (!IN_FRAME) broadcast(window, { __mhkb: 'reveal', on: on }, 0);
    preview();
  }
  function stopRepeat() { clearTimeout(repeatT); clearInterval(repeatI); }
  function onPress(e) {
    const b = e.target.closest('[data-action]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const a = b.dataset.action;
    try { window.mediahub('tick'); } catch (err) {}
    if (a === 'char') { if (KX && KEYPOP) KX.popShow(osk, b, b.dataset.char); send('type:' + b.dataset.char); if (shift) { shift = false; layout(); } }
    else if (a === 'hist') toggleHist();
    else if (a === 'sugg') { send('type:' + (b.dataset.add || '')); }
    else if (a === 'space') send('type: ');
    else if (a === 'backspace') { send('kb:Backspace'); repeatT = setTimeout(() => { repeatI = setInterval(() => send('kb:Backspace'), 70); }, 400); }
    else if (a === 'shift') { shift = !shift; layout(); }
    else if (a === 'reveal') { setReveal(!reveal); }
    else if (a === 'symbols' || a === 'letters') { mode = a; layout(); }
    else if (a === 'enter') { remember(remote ? 'remote' : document.activeElement); send('kb:Enter'); }
    else if (a === 'close') { close(); if (document.activeElement) document.activeElement.blur(); return; }
    setTimeout(preview, 80);
  }
  function open(f) {
    if (!build()) return;
    if (field && field !== f) remember(field);       // e-posta alanından şifre alanına geçerken e-posta kaydedilsin
    if (field !== f) setReveal(false);
    field = f; mode = 'letters';
    // boş metin alanında ilk harf büyük (Ayarlar > Klavye > Otomatik Büyük Harf açıksa)
    shift = __AUTOCAP__ && f.type !== 'email' && f.type !== 'password' && !(f.value || '').length;
    layout(); preview();
    osk.classList.add('open');
    try { window.mediahub('mode:typing'); } catch (e) {}
    // alan klavyenin altında kalmasın
    setTimeout(() => { try { f.scrollIntoView({ block: 'center' }); } catch (e) {} }, 60);
  }
  function openRemote() {
    if (!build()) return;
    field = null; mode = 'letters';
    shift = __AUTOCAP__ && remote.type !== 'email' && remote.type !== 'password' && !remote.v;
    layout(); preview();
    osk.classList.add('open');
    try { window.mediahub('mode:typing'); } catch (e) {}
  }
  function close() {
    remember(remote ? 'remote' : field);
    if (osk && osk.classList.contains('open')) { try { window.mediahub('mode:idle'); } catch (e) {} }
    if (osk) osk.classList.remove('open'); field = null; remote = null; stopRepeat(); setReveal(false);
  }
  if (IN_FRAME) window.addEventListener('message', (e) => {           // ana sayfa: şifreyi göster / gizle
    const d = e.data;
    if (!d || typeof d !== 'object' || d.__mhkb !== 'reveal' || e.source !== window.top) return;
    revealReq = !!d.on;
    const a = document.activeElement;
    if (childOpen && editable(a)) post('val', a);
  });
  if (!IN_FRAME) window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || typeof d !== 'object' || !d.__mhkb) return;
    if (d.__mhkb === 'open') { if (remote && remote.type !== d.type) { remember('remote'); setReveal(false); } remote = d; openRemote(); }
    else if (d.__mhkb === 'val') { if (remote) { remote.v = d.v; remote.pv = d.pv; preview(); } }
    else if (d.__mhkb === 'close') { if (remote) close(); }
  });
  document.addEventListener('focusin', (e) => {
    if (!editable(e.target) || e.target === host) return;
    if (IN_FRAME) { childOpen = true; post('open', e.target); } else open(e.target);
  }, true);
  document.addEventListener('focusout', () => {
    setTimeout(() => {
      const a = document.activeElement;
      if (IN_FRAME) {
        if (editable(a)) { childOpen = true; post('open', a); }
        else if (childOpen) { childOpen = false; post('close'); }
        return;
      }
      if (!editable(a)) { if (!(remote && a && a.tagName === 'IFRAME')) close(); }
      else if (a !== field) open(a);
    }, 0);
  }, true);
  document.addEventListener('input', (e) => { if (IN_FRAME) { if (childOpen && editable(e.target)) post('val', e.target); } else preview(); }, true);
})();
"""


# Kumandayla sayfa içinde gezinme (Spotify / YouTube Music) ve açık klavyede tuş gezinme + rakamla yazma (T9).
# window.__mediahubNav(tuş), window.__mediahubT9(rakam), window.__mediahubSearchKey() — backend CDP ile çağırır.
NAV_JS = r"""
(() => {
  if (window.__mediahubNavReady) return;
  window.__mediahubNavReady = true;
  const send = (m) => { try { window.mediahub(m); } catch (e) {} };
  const APP = window.__mediahubApp || '';
  // ---- odak çerçevesi (kendi gölge DOM'unda, sayfa stilinden etkilenmez)
  let ring = null, focused = null, ringTimer = null;
  function ringEl() {
    if (ring && ring.isConnected) return ring;
    if (!document.body) return null;
    const host = document.createElement('mediahub-ui');
    host.style.cssText = 'display:block !important;position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'open' });
    ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;border:3px solid #F2A65A;border-radius:10px;background:rgba(242,166,90,.12);' +
      'box-sizing:border-box;display:none;transition:all .12s ease;';
    root.appendChild(ring);
    document.body.appendChild(host);
    return ring;
  }
  function drawRing() {
    const r = ringEl(); if (!r) return;
    if (!focused || !focused.isConnected) { r.style.display = 'none'; return; }
    const b = focused.getBoundingClientRect();
    if (b.width < 2) { r.style.display = 'none'; return; }
    Object.assign(r.style, { display: 'block', left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
  }
  let lastPos = null;                                   // klavye yeniden çizilince odak aynı yerdeki tuşa geçsin
  function setFocus(el) {
    focused = el;
    if (el) { const b = el.getBoundingClientRect(); lastPos = { x: b.left + b.width / 2, y: b.top + b.height / 2 }; }
    if (el) { try { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) {} }
    drawRing();
    clearInterval(ringTimer);
    if (el) ringTimer = setInterval(drawRing, 250);          // sayfa kayınca / değişince çerçeve takip etsin
  }
  addEventListener('pointerdown', (e) => { if (e.isTrusted) setFocus(null); }, true);   // dokununca çerçeve kalkar

  // ---- adaylar
  function kbRoot() {
    const h = document.getElementById('mediahub-kb');
    const osk = h && h.shadowRoot && h.shadowRoot.getElementById('osk');
    return osk && osk.classList.contains('open') ? h.shadowRoot : null;
  }
  const SEL = 'button, a[href], [role="button"], [role="link"], [role="row"], [role="option"], [role="tab"], input, textarea, ' +
    '[tabindex="0"], ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer';
  function visible(el) {
    const b = el.getBoundingClientRect();
    if (b.width < 14 || b.height < 14 || b.bottom < 0 || b.top > innerHeight || b.right < 0 || b.left > innerWidth) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0';
  }
  function candidates() {
    const kb = kbRoot();
    if (kb) return [...kb.querySelectorAll('[data-action]')].filter(visible);
    return [...document.querySelectorAll(SEL)].filter(el => !el.closest('mediahub-ui, mediahub-btn') && !el.disabled && visible(el))
      // iç içe adaylarda (satırın içindeki düğme) en dıştaki satır yeterli değil: ikisi de kalır, yakınlık seçer
      ;
  }
  function neighbour(list, from, dir) {
    const a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bestScore = Infinity;
    for (const el of list) {
      if (el === from || el.contains(from) || from.contains(el)) continue;
      const b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
      const dx = bx - ax, dy = by - ay;
      // ana eksende merkez kayması şart; mesafe kenarlar arası, yan kayma ise dikdörtgenlerin örtüşmediği kısım
      const gapX = Math.max(0, b.left - a.right, a.left - b.right), gapY = Math.max(0, b.top - a.bottom, a.top - b.bottom);
      let main, side, edge;
      if (dir === 'left') { main = -dx; edge = a.left - b.right; side = gapY; }
      else if (dir === 'right') { main = dx; edge = b.left - a.right; side = gapY; }
      else if (dir === 'up') { main = -dy; edge = a.top - b.bottom; side = gapX; }
      else { main = dy; edge = b.top - a.bottom; side = gapX; }
      if (main <= 4 || edge < -Math.min(a.width, a.height) / 2) continue;
      const off = (dir === 'left' || dir === 'right') ? Math.abs(dy) : Math.abs(dx);     // eşitlikte hizadaki kazansın
      const score = Math.max(0, edge) + side * 3 + main * 0.1 + off * 0.3;
      if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
  }
  function scrollParent(el) {
    for (let p = el && el.parentElement; p; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 10) return p;
    }
    return document.scrollingElement;
  }
  function press(el) {
    const kb = kbRoot();
    if (kb && el.dataset && el.dataset.action) {                  // klavyemizin tuşu: pointerdown ile çalışır
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true }));
      return;
    }
    if (el.matches('input, textarea')) {
      el.focus(); el.click();
      // pencere odakta değilse focusin gelmez: klavyemiz yine açılsın
      if (!document.hasFocus()) el.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
      return;
    }
    // Spotify şarkı satırı: çift tıklama çalar; YouTube Music öğesi: içindeki çal düğmesi
    if (el.matches('[role="row"]')) { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })); return; }
    const play = el.matches('ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer') &&
      el.querySelector('ytmusic-play-button-renderer');
    (play || el).click();
  }
  window.__mediahubNav = (key) => {
    if (key === 'back') {                                  // klavye açıkken Geri = sil (odak yerinde kalır)
      const kb = kbRoot(), bs = kb && kb.querySelector('[data-action="backspace"]');
      if (bs) { bs.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        bs.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true })); }
      return;
    }
    let list = candidates();
    if (!list.length) return;
    // seçili öğe yok olduysa (klavye yeniden çizildi / Spotify sayfayı yeniden kurdu): aynı yerdeki öğeye geç
    if (focused && (!focused.isConnected || !list.includes(focused)) && lastPos) {
      let best = null, bd = Infinity;
      for (const el of list) {
        const b = el.getBoundingClientRect(), d = Math.hypot(b.left + b.width / 2 - lastPos.x, b.top + b.height / 2 - lastPos.y);
        if (d < bd) { bd = d; best = el; }
      }
      if (best && bd < 80) setFocus(best);
    }
    if (!focused || !focused.isConnected || !list.includes(focused)) {
      // ilk basış yalnızca çerçeveyi gösterir (klavyede 'q' harfinden başlar)
      const start = kbRoot() ? list.find(el => (el.dataset.char || '').toLowerCase() === 'q')
        : list.find(el => el.getAttribute('aria-selected') === 'true' || el.classList.contains('active'));
      setFocus(start || list[0]);
      return;
    }
    if (key === 'ok') { press(focused); return; }
    let next = neighbour(list, focused, key);
    if (!next && !kbRoot() && (key === 'up' || key === 'down')) {
      // görünür alanın sonu: sayfayı kaydır, sonra yeniden ara
      const sc = scrollParent(focused);
      sc.scrollBy({ top: (key === 'down' ? 1 : -1) * innerHeight * 0.55 });
      setTimeout(() => { const n = neighbour(candidates(), focused, key); if (n) setFocus(n); }, 260);
      return;
    }
    if (next) setFocus(next);
  };

  // ---- reklam: "Atla" düğmesi çıkınca odak oraya (Tamam'a basınca reklam geçer)
  if (!window.__mediahubSwipe) setInterval(() => {          // YouTube TV kendi odağıyla bunu zaten yapıyor
    const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, ' +
      'button[class*="skip-ad"], button[id*="skip-button"]');
    if (skip && visible(skip) && focused !== skip) setFocus(skip);
  }, 700);

  // ---- rakamlarla yazma (eski telefon usulü): aynı tuşa 1 sn içinde tekrar basınca sıradaki harf
  const T9 = { '1': '.,?!1', '2': 'abcç2', '3': 'def3', '4': 'ghığ4', '5': 'jkl5', '6': 'mnoö6', '7': 'pqrsş7',
    '8': 'tuvü8', '9': 'wxyz9', '0': ' 0' };
  const t9 = { key: null, idx: 0, at: 0 };
  window.__mediahubT9 = (d) => {
    const set = T9[d]; if (!set) return;
    const now = Date.now(), again = d === t9.key && now - t9.at < 1100;
    t9.idx = again ? (t9.idx + 1) % set.length : 0;
    t9.key = d; t9.at = now;
    const ch = set[t9.idx];
    if (window.__mediahubKbType) { window.__mediahubKbType(ch, again); return; }   // YouTube arama klavyesi
    if (again) send('kb:Backspace');
    send('type:' + ch);
  };

  // ---- kumandanın Arama tuşu
  window.__mediahubSearchKey = () => {
    const kb = kbRoot();                                   // klavye açıksa: Arama tuşu kapatır
    if (kb) {
      const c = kb.querySelector('[data-action="close"]');
      if (c) { c.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
        c.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, composed: true })); }
      setFocus(null);
      return;
    }
    if (window.__mediahubSearch) { window.__mediahubSearch(); return; }             // YouTube: kendi klavyemiz
    const q = APP === 'spotify'
      ? 'input[data-testid="search-input"], form[role="search"] input'
      : 'ytmusic-search-box input#input, ytmusic-search-box input, input[type="search"]';
    let inp = document.querySelector(q);
    if (!inp && APP === 'ytmusic') { const box = document.querySelector('ytmusic-search-box'); if (box) box.click(); inp = document.querySelector(q); }
    if (!inp && APP === 'spotify') { const a = document.querySelector('a[href="/search"], a[href$="/search"]'); if (a) a.click(); }
    setTimeout(() => { const i = document.querySelector(q); if (i) { i.focus(); i.click(); setFocus(null); } }, inp ? 0 : 600);
  };
})();
"""


# Uygulama sayfalarına eklenen arayüzün (çıkış onayı, klavye, ses göstergesi) çevirileri; dil: settings "general"
# Uygulamanın açtığı ayrı pencereler (yardım sayfası, giriş penceresi...): yüzen düğme / kumanda ana pencereye bağlı olduğundan
# buradan çıkılamıyordu. Sağ üstte kapatma düğmesi + sol/sağ kenardan içe kaydırma pencereyi kapatır ("popup:close"),
# uygulamaya dönülür. Kumandanın Geri tuşu da önce açık pencereyi kapatır (WebApps.key).
POPUP_JS = r"""
(() => {
  if (window.__mediahubPopup || window.top !== window) return;
  window.__mediahubPopup = true;
  const send = (m) => { try { window.mediahub(m); } catch (e) {} };
  const close = () => send('popup:close');
  const add = () => {
    if (!document.body) return setTimeout(add, 200);
    const b = document.createElement('mediahub-btn');
    b.textContent = '✕';
    b.title = __T('Kapat');
    b.style.cssText = 'display:block !important;position:fixed;top:14px;right:14px;z-index:2147483647;width:58px;height:58px;' +
      'border-radius:16px;background:rgba(20,20,24,.78);border:1px solid rgba(255,255,255,.22);color:#fff;' +
      'font:600 28px/58px system-ui,sans-serif;text-align:center;user-select:none;touch-action:none;' +
      'box-shadow:0 6px 18px rgba(0,0,0,.4);opacity:.9;';
    const fire = (e) => { e.preventDefault(); e.stopPropagation(); b.style.transform = 'scale(.9)'; close(); };
    b.addEventListener('touchstart', fire, { passive: false, capture: true });
    b.addEventListener('mousedown', fire, true);
    document.documentElement.appendChild(b);
  };
  add();
  // kenardan içe kaydırma (ana arayüzdeki kenar-geri hareketi gibi): 28 px kenar bandından başlayıp 90 px içe, çoğunlukla yatay
  let sx = null, sy = 0;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0], w = window.innerWidth;
    sx = (e.touches.length === 1 && (t.clientX < 28 || t.clientX > w - 28)) ? t.clientX : null; sy = t.clientY;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const t = e.changedTouches[0], dx = t.clientX - sx, dy = Math.abs(t.clientY - sy), w = window.innerWidth;
    const inward = sx < 28 ? dx : -dx;
    if (inward > 90 && dy < inward * 0.7) close();
    sx = null;
  }, { capture: true, passive: true });
})();
"""


WEBAPP_EN = {
    "Uygulamadan çıkılsın mı?": "Exit the app?", "Ana ekrana dönülecek ve çalan müzik duracak.": "You will return to the home screen and the music will stop.",
    "Vazgeç": "Cancel", "Çık": "Exit", "Kapat": "Close", "Ana arayüz": "Home", "boşluk": "space", "Ara": "Search", "Tamam": "Done", "Yazın…": "Type…",
    "Sessiz": "Muted", "Ses": "Volume", "Uygulama": "App", "Çalıyor:": "Playing:", "SESSİZ": "MUTED",
    "Uyku moduna geçiliyor": "Going to sleep", "Ses kısılacak ve cihaz beklemeye geçecek": "The sound will fade out and the device will go to standby",
    "İptal": "Cancel", "15 dk daha": "15 more min",
}


# uygulama sayfalarında uzun basınca yazı seçilmesin, tarayıcı menüsü açılmasın (yazı kutuları hariç)
NO_SELECT_JS = r"""
(() => {
  document.addEventListener('contextmenu', e => e.preventDefault(), true);
  const add = () => {
    const s = document.createElement('style');
    s.textContent = 'body *:not(input):not(textarea):not([contenteditable="true"]) { -webkit-user-select: none !important;' +
      ' user-select: none !important; -webkit-touch-callout: none !important; }';
    (document.head || document.documentElement).appendChild(s);
  };
  if (document.documentElement) add(); else document.addEventListener('DOMContentLoaded', add);
})();
"""


def _i18n_js():
    lang = settings_store.get("general").get("language", "tr")
    table = WEBAPP_EN if lang == "en" else {}
    return ("window.__mhT = " + json.dumps(table, ensure_ascii=False) + ";\n"
            "window.__T = window.__T || (s => (window.__mhT || {})[s] || s);\n")


def _hud_js():
    """Ses göstergesi (volume-popup.html tasarımı) uygulama sayfasında: gölge DOM içinde, sayfa stilinden bağımsız."""
    try:
        html = POPUP_DESIGN.read_text()
        css = re.search(r"<style>(.*?)</style>", html, re.S).group(1).replace(":root", ":host")
        body = html[html.index('<div class="popup-stage">'):html.index("<script>")].rstrip()
        stage = body[:body.rindex("</div>")].rstrip()      # sondaki .screen kapanışını at
        stage = re.sub(r'\s+id="[^"]*"', "", stage)
        if settings_store.get("general").get("language") == "en":       # tasarımdaki sabit yazılar
            stage = re.sub(r">([^<>]+)<", lambda m: ">" + WEBAPP_EN.get(m.group(1).strip(), m.group(1)) + "<", stage)
    except (OSError, AttributeError, ValueError) as e:
        log.warning("ses göstergesi tasarımı okunamadı: %s", e)
        return ""
    return HUD_JS.replace("__CSS__", json.dumps(css)).replace("__STAGE__", json.dumps(stage))


# window.__mediahubVolume(durum, ayarlar): ses olayını çizer (ana arayüzdeki volume-overlay.js ile aynı mantık)
HUD_JS = r"""
(() => {
  if (window.__mediahubVolume) return;
  const RING_C = 2 * Math.PI * 80, ARC_LEN = RING_C * 270 / 360, SEG_COUNT = 12;
  const ICON_ON = '<path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/>';
  const ICON_MUTED = '<path d="M4 9v6h4l5 5V4L8 9H4z"/><path d="M22 9l-6 6M16 9l6 6"/>';
  const SHAPES = { bar: '.popup-bar', ring: '.popup-ring', seg: '.popup-seg', pill: '.popup-pill', arc: '.popup-arc', retro: '.popup-retro', card: '.popup-card',
    knob: '.popup-knob' };
  let host = null, root = null, stage = null, hideTimer = null, anim = 0;
  // YouTube "Trusted Types" ister: HTML'i kendi politikamızdan geçir
  let policy = null;
  try { if (window.trustedTypes) policy = trustedTypes.createPolicy('mediahub-hud', { createHTML: (x) => x }); } catch (e) {}
  const H = (x) => policy ? policy.createHTML(x) : x;
  function build() {
    if (host && host.isConnected) return true;
    if (!document.body) return false;
    host = document.createElement('mediahub-ui');
    host.style.cssText = 'display:block !important;position:fixed;inset:0;z-index:2147483646;pointer-events:none;opacity:0;transition:opacity .18s ease;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = H('<style>' + __CSS__ + ':host{color:#F5F4F1;font-family:"IBM Plex Sans",system-ui,sans-serif}' +
      '.vo-blur{position:absolute;inset:0;background:rgba(8,8,10,.55)}</style><div class="vo-blur"></div>' + __STAGE__);
    stage = root.querySelector('.popup-stage');
    document.body.appendChild(host);
    return true;
  }
  let unit = 'percent';
  const dbText = (pct) => {                       // cihaz ekranındakiyle aynı: %100 = 0 dB, %0 = −100 dB
    const v = Math.round(pct) - 100;
    return v === 0 ? '0' : '−' + Math.abs(v);
  };
  function render(pct, muted) {
    pct = Math.max(0, Math.min(100, pct || 0));
    const q = (s) => stage.querySelector(s);
    q('.vb-fill').style.width = pct + '%';
    q('.ring-fill').style.strokeDashoffset = RING_C - pct / 100 * RING_C;
    q('.pl-fill').style.height = pct + '%';
    const arc = pct / 100 * ARC_LEN;
    q('.arc-fill').setAttribute('stroke-dasharray', arc + ' ' + (RING_C - arc));
    q('.ring-fill').style.opacity = pct > 0 ? '' : '0';
    q('.arc-fill').style.opacity = pct > 0 ? '' : '0';
    const stack = q('.seg-stack');
    if (!stack.children.length)
      for (let i = 0; i < SEG_COUNT; i++) { const b = document.createElement('div'); b.className = 'seg-block'; stack.appendChild(b); }
    const lit = Math.round(pct / 100 * SEG_COUNT);
    [...stack.children].forEach((b, i) => b.classList.toggle('lit', i < lit));
    const row = q('.rt-row');
    if (row) {
      if (!row.children.length)
        for (let j = 0; j < 20; j++) { const c = document.createElement('div'); c.className = 'rt-cell'; row.appendChild(c); }
      const on = Math.round(pct / 5);
      [...row.children].forEach((c, i) => c.classList.toggle('lit', i < on));
      q('.rt-label').textContent = __T(muted ? 'Sessiz' : 'Ses');
    }
    const krow = q('.kt-row');
    if (krow) {
      if (!krow.children.length)
        for (let k = 0; k < 18; k++) {
          const f = k / 18, c = document.createElement('div');
          c.className = 'kt-cell ' + (f < .34 ? 'c1' : f < .56 ? 'c2' : f < .78 ? 'c3' : 'c4');
          krow.appendChild(c);
        }
      const kon = Math.round(pct / 100 * 18);
      [...krow.children].forEach((c, i) => c.classList.toggle('lit', i < kon));
      q('.kt-num').textContent = muted ? __T('Sessiz') : unit === 'db' ? dbText(pct) + ' dB' : Math.round(pct) + '%';
      q('.kt-icon').innerHTML = H(muted ? ICON_MUTED : ICON_ON);
      q('.kt-src').textContent = ({ youtube: 'YouTube', ytmusic: 'YouTube Music', spotify: 'Spotify' })[window.__mediahubApp] || __T('Uygulama');
    }
    const kring = q('.kn-ring');
    if (kring) {                                   // düğme: 270°'lik yayda 31 LED (ana arayüzdeki volume-overlay.js ile aynı)
      const hue = t => 4 + t * 116;
      if (!kring.children.length)
        for (let n = 0; n < 31; n++) {
          const t = n / 30, a = -135 + t * 270, r = a * Math.PI / 180, led = document.createElement('span');
          led.className = 'kn-led';
          led.style.left = (136 * Math.sin(r)) + 'px'; led.style.top = (-136 * Math.cos(r)) + 'px';
          led.style.setProperty('--a', (a + 90) + 'deg'); led.style.setProperty('--h', hue(t));
          kring.appendChild(led);
        }
      const kt = pct / 100, klit = Math.round(kt * 30);
      [...kring.children].forEach((el, i) => el.classList.toggle('on', pct > 0 && i <= klit));
      const rotor = q('.kn-rotor');
      rotor.style.setProperty('--rot', (-135 + kt * 270) + 'deg'); rotor.style.setProperty('--ih', hue(kt));
      q('.popup-knob').classList.toggle('muted', !!muted);
      q('.kn-value').textContent = muted ? __T('SESSİZ') : unit === 'db' ? dbText(pct) + ' dB' : '%' + Math.round(pct);
    }
    const text = unit === 'db' ? dbText(pct) : String(Math.round(pct));
    stage.querySelectorAll('.vb-num,.ring-num,.seg-num,.pl-num,.arc-num').forEach(el => el.textContent = text);
    const rn = q('.rt-num'); if (rn) rn.textContent = unit === 'db' ? text + ' dB' : text;
    stage.querySelectorAll('.vb-icon,.ring-icon,.seg-icon,.pl-icon,.arc-icon').forEach(el => el.innerHTML = H(muted ? ICON_MUTED : ICON_ON));
  }
  function showShape(shape) {
    Object.keys(SHAPES).forEach(k => { const el = stage.querySelector(SHAPES[k]); if (el) el.classList.toggle('show', k === shape); });
  }
  function hideHud() { host.style.opacity = '0'; host.style.pointerEvents = 'none'; showShape(null); }
  let hudHooked = false;
  function hookHud() {
    if (hudHooked) return;
    hudHooked = true;
    // dokununca hemen kapan; dokunuş alttaki sayfaya geçmesin (parmak kalkana kadar tut)
    host.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      clearTimeout(hideTimer);
      host.style.opacity = '0'; showShape(null);
    }, true);
    host.addEventListener('pointerup', (e) => {
      e.preventDefault(); e.stopPropagation();
      setTimeout(() => { host.style.pointerEvents = 'none'; }, 450);
    }, true);
    ['click', 'touchend', 'mouseup', 'touchstart'].forEach(ev => host.addEventListener(ev, (e) => {
      if (ev !== 'touchstart') e.preventDefault(); e.stopPropagation();
    }, true));
  }
  window.__mediahubVolume = (s, cfg) => {
    if (!build()) return;
    hookHud();
    host.style.setProperty('--accent', cfg.popup_color);
    unit = cfg.popup_unit === 'db' ? 'db' : 'percent';
    cancelAnimationFrame(anim);
    let ms = 0;
    if (s.fade && s.fade.ms > 0) {
      ms = s.fade.ms;
      const t0 = performance.now(), f = s.fade;
      const step = (now) => { const k = Math.min(1, (now - t0) / ms); render(f.from + (f.to - f.from) * k, s.muted);
                              if (k < 1) anim = requestAnimationFrame(step); };
      step(t0);
    } else render(s.muted ? 0 : s.volume, s.muted);
    showShape(cfg.popup_shape);
    host.style.opacity = '1';
    host.style.pointerEvents = 'auto';                   // açıkken dokunuşu yakala (sayfaya geçmesin)
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideHud, ms + cfg.popup_timeout_ms);
  };
})();
"""


class _Adopted:
    """Önceki backend'in açtığı uygulama penceresi (asyncio süreci değil): close() / _watch_process() için aynı arayüz."""
    def __init__(self, pid):
        self.pid = pid

    @property
    def returncode(self):
        try:
            os.kill(self.pid, 0)
            with open(f"/proc/{self.pid}/stat") as f:
                if f.read().split(") ", 1)[1].startswith("Z"):     # zombi: kapanmış
                    return 0
            return None
        except (ProcessLookupError, OSError):
            return 0

    async def wait(self):
        while self.returncode is None:
            await asyncio.sleep(0.5)
        return 0


class WebApps:
    def __init__(self, radio, bt):
        self.radio = radio
        self.bt = bt
        self.current = None          # açık uygulama kimliği
        self.minimized = False       # küçültüldü: pencere gizli, arkada çalıyor
        self.proc = None
        self._ws = None
        self._ws_task = None
        self._msg_id = 0
        self.typing = False              # uygulama penceresinde klavye açık (kumanda rakamları yazar)
        self.meta = None                 # çalan şarkı (Media Session): {title, artist, album, art}
        self._viz_target = None          # uygulamanın üstünde açık spektrum penceresi (CDP hedef kimliği)
        self._popups = []                # uygulamanın açtığı ayrı pencereler (CDP hedef kimlikleri, son açılan sonda)

    async def cleanup_orphans(self):
        """Backend yeniden başladıysa (güncelleme, çökme) önceki uygulama penceresi hâlâ açıktır: kapatmak yerine sahiplen —
        sayfaya yeniden bağlanılır, kumanda / geri / ses göstergesi yine çalışır, çalan YouTube kesilmez.
        Birden fazla pencere ya da tanınmayan bir uygulama varsa eskisi gibi hepsi kapatılır."""
        found = []
        for pid in os.listdir("/proc"):
            if not pid.isdigit():
                continue
            try:
                with open(f"/proc/{pid}/cmdline", "rb") as f:
                    cmd = f.read().decode(errors="replace").replace("\0", " ")
            except OSError:
                continue
            # Chromium ana süreci komut satırını tek metin olarak gösterir (argümanlar \0 ile ayrılmaz): metin olarak taranır
            if "chromium" not in os.path.basename(cmd.split(" ", 1)[0]) or " --type=" in cmd:
                continue                                     # yalnız tarayıcının ana süreci (yardımcı süreçler değil)
            m = re.search(r"--user-data-dir=" + re.escape(str(DATA)) + r"/([^\s/]+)", cmd)
            if m:
                found.append((int(pid), m.group(1)))
        if len(found) == 1 and found[0][1] in APPS and not APPS[found[0][1]].get("coming"):
            pid, app = found[0]
            self.proc, self.current = _Adopted(pid), app
            log.info("%s penceresi açık kalmış: yeniden bağlanılıyor", APPS[app]["name"])
            loop = asyncio.get_running_loop()
            loop.create_task(self._watch_process(self.proc))
            self._ws_task = loop.create_task(self._attach())
            hub.publish("app", self.state())
            loop.create_task(self._detect_minimized())     # küçültülmüş bırakıldıysa öyle bilinsin (üst çubuk göstergesi)
            return
        if found:
            proc = await asyncio.create_subprocess_exec("pkill", "-f", "--", f"--user-data-dir={DATA}/")
            await proc.wait()

    def state(self):
        return {"active": self.current, "name": APPS[self.current]["name"] if self.current else None,
                "minimized": bool(self.current and getattr(self, "minimized", False)),
                "meta": self.meta if self.current else None,
                "apps": {k: v["name"] for k, v in APPS.items() if not v.get("coming")}}

    # ---------------------------------------------------------------- Ayarlar > Uygulamalar
    @staticmethod
    def _du(path):
        total = 0
        for root, _dirs, files in os.walk(path):
            for f in files:
                try:
                    total += os.lstat(os.path.join(root, f)).st_size
                except OSError:
                    pass
        return total

    async def info(self):
        hidden = set(settings_store.get("apps").get("hidden", []))
        apps = []
        for key, cfg in APPS.items():
            profile = DATA / key
            size = await asyncio.to_thread(self._du, profile) if profile.exists() else 0
            cache = sum([await asyncio.to_thread(self._du, profile / rel) for rel in CACHE_PATHS if (profile / rel).exists()])
            used = None                       # son kullanım: tarayıcı profilinin ayar dosyası her oturumda yazılır
            for f in (profile / "Default" / "Preferences", profile):
                try:
                    used = f.stat().st_mtime
                    break
                except OSError:
                    pass
            apps.append({"id": key, "name": cfg["name"], "available": not cfg.get("coming"),
                         "open": self.current == key, "size": size, "cache": cache, "has_data": size > 0,
                         "hidden": key in hidden, "url": cfg.get("url", ""), "used": used if size > 0 else None})
        return {"apps": apps, "total": sum(a["size"] for a in apps)}

    async def clear(self, app, mode):
        """mode "signout": oturum bilgileri silinir (hesaptan çıkış); "all": uygulamanın tüm verisi silinir;
        "cache": yalnız önbellek silinir (oturum açık kalır)."""
        if app not in APPS:
            raise ValueError("Bilinmeyen uygulama")
        if self.current == app:
            await self.close()
        profile = DATA / app
        if profile.exists():
            if mode == "all":
                await asyncio.to_thread(shutil.rmtree, profile, True)
            else:
                for rel in (CACHE_PATHS if mode == "cache" else SESSION_PATHS):
                    p = profile / rel
                    if p.is_dir():
                        await asyncio.to_thread(shutil.rmtree, p, True)
                    elif p.exists():
                        p.unlink(missing_ok=True)
        log.info("%s: %s", APPS[app]["name"], {"all": "tüm veriler silindi", "cache": "önbellek temizlendi"}.get(mode, "hesaptan çıkıldı"))
        return await self.info()

    def set_hidden(self, app, hidden):
        if app not in APPS:
            raise ValueError("Bilinmeyen uygulama")
        cur = set(settings_store.get("apps").get("hidden", []))
        cur.add(app) if hidden else cur.discard(app)
        saved = settings_store.put("apps", {"hidden": sorted(cur)})
        hub.publish("settings", {"section": "apps", "values": saved})     # ana ekran kutucukları
        return saved

    # ---------------------------------------------------------------- aç / kapat
    async def open(self, app):
        if app not in APPS:
            raise ValueError("Bilinmeyen uygulama")
        if APPS[app].get("coming"):
            raise ValueError(APPS[app]["name"] + " henüz eklenmedi")
        if self.current == app and self.proc and self.proc.returncode is None:
            if getattr(self, "minimized", False):
                await self.restore()                 # küçültülmüş uygulama: kutucuğa / panele dokununca geri gelir
            return self.state()
        await self.close()
        cfg = APPS[app]
        # ses: çalan her şey dursun, DAC pencereye geçsin
        try:
            await self.bt.release_dac(pause_phone=True)
        except Exception as e:  # noqa: BLE001
            log.warning("Bluetooth bırakılamadı: %s", e)
        try:
            await self.radio.stop_any()
        except Exception as e:  # noqa: BLE001
            log.warning("radyo durdurulamadı: %s", e)
        for other in getattr(self, "receivers", ()):          # AirPlay / Spotify Connect alıcıları (main.py bağlar)
            try:
                await other.release_dac()
            except Exception as e:  # noqa: BLE001
                log.warning("alıcı bırakılamadı: %s", e)
        await self._wait_dac_free()

        profile = DATA / app
        profile.mkdir(parents=True, exist_ok=True)
        self._prepare_profile(profile)
        env = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}", WAYLAND_DISPLAY="wayland-0")
        args = ["chromium", "--ozone-platform=wayland", f"--user-data-dir={profile}", "--kiosk",
                "--noerrdialogs", "--no-first-run", "--password-store=basic", "--lang=tr", "--accept-lang=tr-TR,tr",
                "--disable-pinch", "--overscroll-history-navigation=0", f"--disk-cache-size={CACHE_MAX}",
                "--disable-features=Translate,TouchpadOverscrollHistoryNavigation",
                "--autoplay-policy=no-user-gesture-required", "--check-for-update-interval=31536000",
                # küçültülünce (arkada çalarken) sayfa yavaşlatılmasın: şarkı bilgisi / medya tuşları gecikmesin
                "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
                "--disable-backgrounding-occluded-windows",
                "--remote-debugging-address=127.0.0.1", f"--remote-debugging-port={CDP_PORT}"]
        if cfg.get("ua"):
            args.append(f"--user-agent={cfg['ua']}")
        if cfg.get("dark"):                               # sayfaya "koyu tema tercih ediliyor" de (prefers-color-scheme: dark)
            args.append("--force-dark-mode")
        args.append(_with_lang(app, cfg["url"]))
        # Pencere kullanıcı oturumunda kendi kapsamında (scope) açılır: backend servisi yeniden başlarken (güncelleme, çökme)
        # systemd servisin bütün süreçlerini öldürür (KillMode=control-group) — pencere onlardan biri olunca YouTube kapanıyordu.
        # Yeni backend açılışta pencereyi sahiplenir (cleanup_orphans). Kullanıcı oturumu yoksa eskisi gibi doğrudan açılır.
        bus = f"/run/user/{os.getuid()}/bus"
        if shutil.which("systemd-run") and os.path.exists(bus):
            env["DBUS_SESSION_BUS_ADDRESS"] = f"unix:path={bus}"
            args = ["systemd-run", "--user", "--scope", "--quiet", "--collect", f"--unit=mh-webapp-{app}-{os.getpid()}-{int(time.time())}", "--"] + args
        self.proc = await asyncio.create_subprocess_exec(
            *args, env=env, stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
            start_new_session=True)
        self.current = app
        self.meta, self._viz_target, self._popups = None, None, []
        log.info("%s açıldı", cfg["name"])
        asyncio.get_running_loop().create_task(self._watch_process(self.proc))
        self._ws_task = asyncio.get_running_loop().create_task(self._attach())
        hub.publish("app", self.state())
        return self.state()

    @staticmethod
    def _prepare_profile(profile):
        """Chromium profil ayarları: çeviri önerisi kapalı, dil Türkçe (bayrakla kapatma bu sürümde yetmiyor)."""
        path = profile / "Default" / "Preferences"
        try:
            prefs = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        except (OSError, ValueError):
            prefs = {}
        prefs.setdefault("translate", {})["enabled"] = False
        prefs.setdefault("intl", {})["accept_languages"] = "tr-TR,tr"
        prefs["intl"]["selected_languages"] = "tr-TR,tr"
        prefs.setdefault("translate_blocked_languages", [])
        for lang in ("en", "tr"):
            if lang not in prefs["translate_blocked_languages"]:
                prefs["translate_blocked_languages"].append(lang)
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(prefs), encoding="utf-8")
        except OSError as e:
            log.warning("profil ayarları yazılamadı: %s", e)

    async def close(self):
        rc = getattr(self, "recorder", None)
        if rc and rc.info and rc.info.get("app"):                 # uygulama kaydı: uygulama kapanınca biter
            await rc.stop("app")
        proc, self.proc = self.proc, None
        was = self.current
        self.current = None
        self.minimized = False
        self.meta, self._viz_target, self._popups = None, None, []
        try:
            if self._ws_task and self._ws_task is not asyncio.current_task():
                self._ws_task.cancel()
            self._ws_task = None
            if proc and proc.returncode is None:
                try:
                    os.killpg(proc.pid, signal.SIGTERM)
                    await asyncio.wait_for(proc.wait(), 4)
                except (ProcessLookupError, asyncio.TimeoutError):
                    try:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
        finally:
            if was:                     # ne olursa olsun ekranlar "uygulama kapandı" bilgisini alsın
                log.info("%s kapatıldı", APPS[was]["name"])
                hub.publish("app", self.state())
        return self.state()

    async def _watch_process(self, proc):
        await proc.wait()
        if self.proc is proc:            # pencere kendiliğinden kapandı / çöktü
            rc = getattr(self, "recorder", None)
            if rc and rc.info and rc.info.get("app"):
                await rc.stop("app")
            self.proc = None
            self.current = None
            self.minimized = False
            self.meta, self._viz_target, self._popups = None, None, []
            hub.publish("app", self.state())

    @staticmethod
    async def _wait_dac_free(timeout=3.0):
        loop = asyncio.get_running_loop()
        deadline = loop.time() + timeout
        while loop.time() < deadline:
            try:
                with open(DAC_STATUS) as f:
                    if f.read().strip() == "closed":
                        return
            except OSError:
                return
            await asyncio.sleep(0.05)

    # ---------------------------------------------------------------- sayfa eklentisi (CDP)
    # ---------------------------------------------------------------- küçült / geri getir (labwc + wlrctl)
    # Yüzen düğmedeki "Küçült": pencere gizlenir, uygulama arkada çalmaya devam eder, kiosk (menü) görünür.
    # Kutucuğa ya da ana ekrandaki "şimdi çalıyor" paneline dokununca kaldığı yerden geri gelir. Radyo / müzik başlarsa
    # uygulama kapanır (main.py _close_app_for_playback / _before_play).
    @staticmethod
    async def _wlrctl(*args):
        env = dict(os.environ, XDG_RUNTIME_DIR=f"/run/user/{os.getuid()}", WAYLAND_DISPLAY="wayland-0")
        try:
            p = await asyncio.create_subprocess_exec("wlrctl", *args, env=env, stdout=asyncio.subprocess.PIPE,
                                                     stderr=asyncio.subprocess.DEVNULL)
            out, _ = await asyncio.wait_for(p.communicate(), 3)
            return out.decode(errors="replace") if p.returncode == 0 else None
        except (OSError, asyncio.TimeoutError) as e:
            log.warning("wlrctl çalıştırılamadı: %s", e)
            return None

    async def _app_windows(self):
        """Uygulama tarayıcısının pencereleri (başlık): kiosk penceresi (9222'deki sayfanın başlığı) dışındaki Chromium pencereleri."""
        out = await self._wlrctl("toplevel", "list")
        if out is None:
            return []
        try:
            tabs = json.loads(await asyncio.to_thread(
                lambda: urllib.request.urlopen("http://127.0.0.1:9222/json", timeout=1).read()))
            kiosk = {t.get("title", "") + " - Chromium" for t in tabs if t.get("type") == "page"}
        except Exception:  # noqa: BLE001
            kiosk = {"CM5 Media Hub - Chromium"}
        wins = []
        for line in out.splitlines():
            app_id, _, title = line.partition(": ")
            if app_id.strip().lower().startswith("chromium") and title and title not in kiosk:
                wins.append(title)
        return wins

    async def _detect_minimized(self):
        """Backend yeniden başladı, pencere açık kalmıştı: küçültülmüş mü (labwc'ye sor)."""
        for t in await self._app_windows():
            if await self._wlrctl("toplevel", "find", "state:minimized", f"title:{t}") is not None:
                self.minimized = True
                log.info("%s küçültülmüş durumda", APPS[self.current]["name"] if self.current else "uygulama")
                hub.publish("app", self.state())
                return

    async def minimize(self):
        if not self.current or getattr(self, "minimized", False):
            return self.state()
        wins = await self._app_windows()
        if not wins:
            log.warning("küçültülecek uygulama penceresi bulunamadı")
            return self.state()
        for t in wins:
            await self._wlrctl("toplevel", "minimize", f"title:{t}")
        self.minimized = True
        log.info("%s küçültüldü (arkada çalıyor)", APPS[self.current]["name"])
        hub.publish("app", self.state())
        return self.state()

    async def restore(self):
        if not self.current or not getattr(self, "minimized", False):
            return self.state()
        for t in await self._app_windows():          # sırayla: ana pencere önce, açılır pencereler üstte kalsın
            await self._wlrctl("toplevel", "focus", f"title:{t}")
        self.minimized = False
        log.info("%s geri getirildi", APPS[self.current]["name"])
        hub.publish("app", self.state())
        return self.state()

    async def snapshot(self):
        """Uygulama sayfasının ekran görüntüsü (JPEG) ya da None: alttan çekme hareketinde pencere kapanırken kiosk bu
        görüntüyü küçülterek kaybeder. Ayrı bir CDP bağlantısı (ana bağlantı yanıtları kendi döngüsünde okuyor);
        sayfa donmuşsa süre dolar, efektsiz kapanır."""
        url = getattr(self, "_page_ws", None)
        if not url or not self._ws:
            return None

        async def shot():
            async with websockets.connect(url, max_size=None, open_timeout=1) as ws:
                await ws.send(json.dumps({"id": 1, "method": "Page.captureScreenshot", "params": {"format": "jpeg", "quality": 72}}))
                while True:
                    m = json.loads(await ws.recv())
                    if m.get("id") == 1:
                        return base64.b64decode(m["result"]["data"])
        try:
            return await asyncio.wait_for(shot(), 1.2)
        except Exception as e:  # noqa: BLE001
            log.info("uygulama ekran görüntüsü alınamadı: %s", e)
            return None

    async def _cdp(self, method, params=None):
        self._msg_id += 1
        await self._ws.send(json.dumps({"id": self._msg_id, "method": method, "params": params or {}}))

    async def _attach(self):
        """Pencerenin sayfasına bağlan, eklentiyi yükle, düğme/kaydırma mesajlarını dinle."""
        ws_url = None
        for _ in range(60):                  # tarayıcının açılmasını bekle (en fazla ~15 sn)
            await asyncio.sleep(0.25)
            try:
                tabs = json.loads(await asyncio.to_thread(
                    lambda: urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json", timeout=1).read()))
                pages = [t for t in tabs if t.get("type") == "page" and not t["url"].startswith(("chrome", "devtools"))]
                host = urllib.parse.urlparse((APPS.get(self.current) or {}).get("url", "")).hostname or ""
                site = ".".join(host.split(".")[-2:])
                own = [t for t in pages if (urllib.parse.urlparse(t["url"]).hostname or "").endswith(site)] if site else []
                # aynı sitenin açılır penceresi (support.spotify.com) ana pencere sanılmasın: önce tam adres eşleşmesi
                exact = [t for t in own if urllib.parse.urlparse(t["url"]).hostname == host]
                main = (exact or own or pages or [None])[0]
                ws_url = main and main["webSocketDebuggerUrl"]
                if ws_url:
                    break
            except Exception:  # noqa: BLE001 - henüz hazır değil
                continue
        if not ws_url:
            log.warning("uygulama penceresine bağlanılamadı")
            return
        try:
            async with websockets.connect(ws_url, max_size=None) as ws:
                self._ws = ws
                self._page_ws = ws_url
                await self._cdp("Runtime.enable")
                await self._cdp("Runtime.addBinding", {"name": "mediahub"})
                await self._cdp("Page.enable")
                await self._cdp("Page.setBypassCSP", {"enabled": True})     # eklentimiz sayfa kurallarına takılmasın
                app = APPS.get(self.current) or {}
                page_js = (_i18n_js() + NO_SELECT_JS + ("window.__mediahubSwipe = true;\n" if app.get("remote") else "")
                           + (f"window.__mediahubBtnOffset = {app['btn_offset']};\n" if app.get("btn_offset") else "")
                           + (f"window.__mediahubBtnTop = {app['btn_top']};\n" if app.get("btn_top") is not None else "")
                           + (_keyboard_js() if app.get("search") else "") + (_field_keyboard_js() if app.get("keyboard") else "")
                           + (_css_js(app["css"]) if app.get("css") else "")
                           + (webapp_tr.tr_js(app["tr"]) if app.get("tr") and settings_store.get("general").get("language", "tr") != "en" else "")
                           + f"window.__mediahubApp = {json.dumps(self.current)};\n"
                           + f"window.__mediahubFloatOn = {'true' if settings_store.get('apps').get('float_btn') else 'false'};\n" + NAV_JS
                           + OVERLAY_JS + SLEEP_JS + NOTIFY_JS + META_JS + _hud_js())
                await self._cdp("Page.addScriptToEvaluateOnNewDocument", {"source": page_js})
                await self._cdp("Runtime.evaluate", {"expression": page_js})
                self._ntf_seen = None                           # bu oturumda önceden gelmiş bildirimler balon olmaz, yalnız iz
                await self._push_notify()
                volume_task = asyncio.get_running_loop().create_task(self._forward_volume())
                popup_task = asyncio.get_running_loop().create_task(self._watch_popups(ws_url.rsplit("/", 1)[-1]))
                rc = getattr(self, "recorder", None)
                if rc and rc.info:
                    await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubRec && window.__mediahubRec({json.dumps(rc.snapshot())})"})
                st = getattr(self, "sleep_timer", None)
                if st and st.ends_at:
                    await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubSleep && window.__mediahubSleep({json.dumps(st.state())})"})
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg.get("method") == "Runtime.bindingCalled":
                        await self._on_page_message(msg["params"].get("payload", ""))
                    elif msg.get("method") == "Page.loadEventFired":
                        await self._cdp("Runtime.evaluate", {"expression": page_js})
                        await self._push_notify()
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - pencere kapandı
            log.info("uygulama bağlantısı kapandı: %s", e)
        finally:
            self._ws = None
            if "volume_task" in locals():
                volume_task.cancel()
            if "popup_task" in locals():
                popup_task.cancel()

    async def _push_notify(self, state=None):
        """Uygulama penceresine bildirim durumu: ilk çağrıda (sayfa yüklenince) yalnız iz, sonra yeni gelenler balonla."""
        if not self._ws:
            return
        args, self._ntf_seen = _notify_args(state or notifications.state(), getattr(self, "_ntf_seen", None))
        await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubNotify && window.__mediahubNotify({args})"})

    async def apply_float(self):
        """Yüzen düğme ayarı değişti: açık uygulamada hemen uygula (sonraki sayfa yüklemeleri için de)."""
        if not self._ws:
            return
        on = "true" if settings_store.get("apps").get("float_btn") else "false"
        try:
            await self._cdp("Page.addScriptToEvaluateOnNewDocument", {"source": f"window.__mediahubFloatOn = {on};"})
            await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubSetFloat && window.__mediahubSetFloat({on})"})
        except Exception as e:  # noqa: BLE001
            log.info("yüzen düğme uygulanamadı: %s", e)

    async def _watch_popups(self, main_id):
        """Uygulamanın açtığı yeni pencereler (ör. "Google ile devam et" giriş penceresi): ekranı kaplar ve yazı alanlarında
        büyük klavyemiz açılır. Pencere kapanınca (giriş bitince) bağlantı kendiliğinden biter."""
        seen, tasks = {main_id}, []
        try:
            while True:
                await asyncio.sleep(1)
                try:
                    tabs = json.loads(await asyncio.to_thread(
                        lambda: urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json", timeout=1).read()))
                except Exception:  # noqa: BLE001
                    continue
                for t in tabs:
                    if (t.get("type") == "page" and t["id"] not in seen and not t["url"].startswith(("chrome", "devtools"))
                            and "/viz.html" not in t["url"] and t["id"] != self._viz_target):
                        seen.add(t["id"])
                        tasks.append(asyncio.get_running_loop().create_task(self._popup(t)))
        finally:
            for x in tasks:
                x.cancel()

    async def _popup(self, t):
        js = _i18n_js() + NO_SELECT_JS + _field_keyboard_js() + POPUP_JS
        self._popups.append(t["id"])
        try:
            await self._fullscreen(t["id"])
            async with websockets.connect(t["webSocketDebuggerUrl"], max_size=None) as ws:
                n = 0

                async def cdp(method, params=None):
                    nonlocal n
                    n += 1
                    await ws.send(json.dumps({"id": n, "method": method, "params": params or {}}))
                for m, prm in (("Runtime.enable", None), ("Runtime.addBinding", {"name": "mediahub"}), ("Page.enable", None),
                               ("Page.setBypassCSP", {"enabled": True}), ("Page.addScriptToEvaluateOnNewDocument", {"source": js}),
                               ("Runtime.evaluate", {"expression": js})):
                    await cdp(m, prm)
                log.info("açılır pencere: klavye eklendi (%s)", urllib.parse.urlparse(t["url"]).hostname)
                async for raw in ws:
                    msg = json.loads(raw)
                    if msg.get("method") == "Runtime.bindingCalled":
                        p = msg["params"].get("payload", "")
                        if p == "tick":
                            await ui_sound.click()
                        elif p.startswith("type:"):
                            await cdp("Input.insertText", {"text": p[5:]})
                        elif p.startswith("kb:"):
                            await _send_key(cdp, p[3:])
                        elif p.startswith("kbset:"):
                            await _set_text(cdp, p[6:])
                        elif p.startswith("kbsave:"):
                            _kb_save(p[7:])
                        elif p == "popup:close":
                            await self.close_popup(t["id"])
                    elif msg.get("method") == "Page.loadEventFired":
                        await cdp("Runtime.evaluate", {"expression": js})
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001 - pencere kapandı
            log.debug("açılır pencere kapandı: %s", e)
        finally:
            if t["id"] in self._popups:
                self._popups.remove(t["id"])

    async def close_popup(self, target_id=None):
        """Açılır pencereyi (verilmezse son açılanı) kapat; uygulama penceresine dönülür. Kapatılacak pencere yoksa False."""
        tid = target_id or (self._popups[-1] if self._popups else None)
        if not tid:
            return False
        if tid in self._popups:
            self._popups.remove(tid)
        try:
            await self._browser("Target.closeTarget", {"targetId": tid})
            log.info("açılır pencere kapatıldı")
        except Exception as e:  # noqa: BLE001 - zaten kapanmış
            log.debug("açılır pencere kapatılamadı: %s", e)
        return True

    @staticmethod
    async def _browser(method, params=None):
        """Uygulama tarayıcısının kendisine (sekmeye değil) tek bir CDP komutu; sonucu döner."""
        v = json.loads(await asyncio.to_thread(
            lambda: urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json/version", timeout=1).read()))
        async with websockets.connect(v["webSocketDebuggerUrl"], max_size=None) as ws:
            await ws.send(json.dumps({"id": 1, "method": method, "params": params or {}}))
            while True:
                r = json.loads(await asyncio.wait_for(ws.recv(), 5))
                if r.get("id") == 1:
                    return r.get("result") or {}

    async def open_viz(self):
        """Yüzen düğmedeki "Spektrum": uygulamanın üstünde tam ekran spektrum penceresi (frontend/viz.html; ana arayüzdeki
        spektrumla aynı temalar). Uygulama sesi spektruma levels.py "app" kanalından gelir. Dokununca kapanır."""
        if not self.current or self._viz_target:
            return
        name = APPS[self.current]["name"]
        try:
            r = await self._browser("Target.createTarget", {"url": f"http://127.0.0.1:8000/viz.html?app={urllib.parse.quote(name)}",
                                                            "newWindow": True})
            self._viz_target = r.get("targetId")
            if self._viz_target:
                await self._fullscreen(self._viz_target)
                log.info("spektrum açıldı (%s)", name)
        except Exception as e:  # noqa: BLE001
            log.warning("spektrum açılamadı: %s", e)
            self._viz_target = None

    async def toggle_record(self):
        """Yüzen düğmedeki kayıt: açık uygulamanın sesini kaydet / durdur (recorder.py start_app)."""
        rec = getattr(self, "recorder", None)
        if not rec or not self.current:
            return
        from recorder import RecorderError
        try:
            if rec.info:
                await rec.stop("user")
            else:
                await rec.start_app(self.current, APPS[self.current]["name"], self.meta)
        except RecorderError as e:
            if self._ws:
                await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubRecMsg && window.__mediahubRecMsg({json.dumps(__import__('webapps').WEBAPP_EN.get(str(e), str(e)) if settings_store.get('general').get('language') == 'en' else str(e))})"})

    async def close_viz(self):
        t, self._viz_target = self._viz_target, None
        if not t:
            return
        try:
            await self._browser("Target.closeTarget", {"targetId": t})
        except Exception as e:  # noqa: BLE001 - uygulama zaten kapanmış
            log.debug("spektrum penceresi kapatılamadı: %s", e)

    @staticmethod
    async def _fullscreen(target_id):
        """Açılır pencere 450x634'lük köşe penceresi olarak açılıyor: ekranı kaplasın (klavye tam genişlikte sığsın)."""
        try:
            v = json.loads(await asyncio.to_thread(
                lambda: urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json/version", timeout=1).read()))
            async with websockets.connect(v["webSocketDebuggerUrl"], max_size=None) as ws:
                await ws.send(json.dumps({"id": 1, "method": "Browser.getWindowForTarget", "params": {"targetId": target_id}}))
                while True:
                    r = json.loads(await asyncio.wait_for(ws.recv(), 3))
                    if r.get("id") == 1:
                        break
                wid = (r.get("result") or {}).get("windowId")
                if wid is not None:
                    await ws.send(json.dumps({"id": 2, "method": "Browser.setWindowBounds",
                                              "params": {"windowId": wid, "bounds": {"windowState": "fullscreen"}}}))
                    await asyncio.wait_for(ws.recv(), 3)
        except Exception as e:  # noqa: BLE001
            log.info("açılır pencere büyütülemedi: %s", e)

    async def _forward_volume(self):
        """Encoder/buton ile ses değişince göstergeyi uygulama penceresinde de göster."""
        queue = hub.subscribe()
        try:
            while True:
                msg = await queue.get()
                if msg["type"] == "recorder" and self._ws:           # kayıt: yüzen düğme kırmızı + süre
                    try:
                        await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubRec && window.__mediahubRec({json.dumps(msg['state'])})"})
                    except Exception:  # noqa: BLE001
                        return
                    continue
                if msg["type"] == "notifications" and self._ws:      # bildirim: üstte renkli balon + okunmamış izi
                    try:
                        await self._push_notify(msg["state"])
                    except Exception:  # noqa: BLE001
                        return
                    continue
                if msg["type"] == "sleep" and self._ws:              # uyku zamanlayıcısı: son 10 sn uyarısı
                    try:
                        await self._cdp("Runtime.evaluate", {"expression": f"window.__mediahubSleep && window.__mediahubSleep({json.dumps(msg['state'])})"})
                    except Exception:  # noqa: BLE001
                        return
                    continue
                if msg["type"] != "volume" or msg["state"].get("source") not in ("encoder", "button", "remote"):
                    continue
                cfg = settings_store.get("volume")
                if not cfg.get("popup_enabled", True) or not self._ws:
                    continue
                expr = f"window.__mediahubVolume && window.__mediahubVolume({json.dumps(msg['state'])}, {json.dumps(cfg)})"
                try:
                    await self._cdp("Runtime.evaluate", {"expression": expr})
                except Exception:  # noqa: BLE001 - pencere kapanıyor
                    return
        finally:
            hub.unsubscribe(queue)

    async def _on_page_message(self, payload):
        if payload.startswith("kbsave:"):                 # klavye öneri geçmişi (e-posta / arama; şifre gelmez)
            _kb_save(payload[7:])
            return
        if payload.startswith("meta:"):
            try:
                self.meta = json.loads(payload[5:]) if payload[5:] else None
            except ValueError:
                self.meta = None
            hub.publish("app", self.state())
            return
        if payload == "viz":
            await self.open_viz()
            return
        if payload == "min":
            asyncio.get_running_loop().create_task(self.minimize())
            return
        if payload == "rec":
            await self.toggle_record()
            return
        if payload.startswith("sleep:"):
            st = getattr(self, "sleep_timer", None)
            if st:
                st.set(15 if payload == "sleep:more" else 0)
            return
        if payload == "home":
            # ayrı görevde kapat: bu mesaj uygulama bağlantısının (_ws_task) içinden geliyor, close() o görevi iptal
            # ediyor — aynı görevde çağrılırsa kendini iptal edip "kapandı" bilgisini ekrana hiç göndermiyordu
            asyncio.get_running_loop().create_task(self.close())
        elif payload == "tick":
            await ui_sound.click()                          # klavye tuş sesi
        elif payload.startswith("mode:"):
            self.typing = payload == "mode:typing"
        elif payload.startswith("type:"):
            await self._cdp("Input.insertText", {"text": payload[5:]})
        elif payload.startswith("kb:"):
            await _send_key(self._cdp, payload[3:])
        elif payload.startswith("kbset:"):
            await _set_text(self._cdp, payload[6:])
        elif payload.startswith("key:"):
            parts = payload.split(":")
            steps = int(parts[2]) if len(parts) > 2 else 1
            for _ in range(max(1, min(4, steps))):
                await self.key(parts[1])
                await asyncio.sleep(0.09)

    @staticmethod
    def _share_target(url):
        """Paylaşılan bağlantı -> (uygulama, açılacak adres). Tanınmayan bağlantıda ValueError."""
        u = urllib.parse.urlparse((url or "").strip())
        host = (u.hostname or "").lower().removeprefix("www.").removeprefix("m.")
        q = urllib.parse.parse_qs(u.query)
        if host == "music.youtube.com":
            return "ytmusic", u.geturl()
        vid = None
        if host == "youtu.be":
            vid = u.path.strip("/").split("/")[0]
        elif host == "youtube.com":
            if u.path == "/watch":
                vid = (q.get("v") or [None])[0]
            elif u.path.startswith(("/shorts/", "/live/", "/embed/")):
                vid = u.path.split("/")[2] if len(u.path.split("/")) > 2 else None
        if vid:                                           # YouTube TV görünümü videoyu "#/watch?v=" ile açar
            return "youtube", APPS["youtube"]["url"] + "#/watch?v=" + urllib.parse.quote(vid)
        if host == "open.spotify.com":
            return "spotify", u.geturl()
        if host in ("soundcloud.com", "on.soundcloud.com"):
            return "soundcloud", u.geturl()
        if host in ("deezer.com", "link.deezer.com", "deezer.page.link"):
            return "deezer", u.geturl()
        if host in ("music.apple.com", "itunes.apple.com"):
            return "applemusic", u.geturl()
        if host in ("fizy.com", "fizy.com.tr", "listen.fizy.com"):
            return "fizy", u.geturl()
        raise ValueError("Bu bağlantı açılamıyor (YouTube, YouTube Music, Spotify, SoundCloud, Deezer, Apple Music ya da fizy bağlantısı olmalı)")

    async def open_url(self, url):
        """Telefondan paylaşılan bağlantıyı ilgili uygulamada aç: uygulama kapalıysa açılır, sayfa bağlantıya gider."""
        app, target = self._share_target(url)
        target = _with_lang(app, target)
        if self.current != app:
            await self.open(app)
        for _ in range(60):                               # pencere hazır olsun (en çok ~15 sn)
            if self._ws:
                break
            await asyncio.sleep(0.25)
        if not self._ws:
            raise ValueError("Uygulama penceresi açılamadı")
        await self._cdp("Page.navigate", {"url": target})
        log.info("paylaşılan bağlantı açıldı (%s): %s", APPS[app]["name"], urllib.parse.urlparse(target).path)
        return self.state()

    async def media(self, cmd):
        """Kumanda: çalan uygulamada oynat/duraklat (toggle), sonraki (next), önceki (prev)."""
        if not self._ws or not self.current:
            return
        if cmd == "toggle" and self.current in START_SELECTORS and not (self.meta and self.meta.get("title")):
            sel = json.dumps(", ".join(START_SELECTORS[self.current]))
            loaded = json.dumps(LOADED_SELECTORS.get(self.current, ""))
            play = f"{MEDIA_JS}({json.dumps(cmd)}, {json.dumps(MEDIA_SELECTORS[self.current])})"
            # çalarda şarkı varsa normal oynat; boşsa sayfadaki ilk listeyi / şarkıyı başlat
            expr = (f"(() => {{ if ({loaded} && document.querySelector({loaded})) return ({play}); "
                    f"const b = document.querySelector({sel}); if (b) b.click(); return !!b; }})()")
            await self._cdp("Runtime.evaluate", {"expression": expr, "userGesture": True})
            return
        if self.current in MEDIA_SELECTORS:
            expr = f"{MEDIA_JS}({json.dumps(cmd)}, {json.dumps(MEDIA_SELECTORS[self.current])})"
            await self._cdp("Runtime.evaluate", {"expression": expr, "userGesture": True})
        else:
            await self.key({"toggle": "playpause", "next": "nexttrack", "prev": "prevtrack"}[cmd])

    async def _call_page(self, expr):
        if self._ws:
            await self._cdp("Runtime.evaluate", {"expression": expr, "userGesture": True})

    async def nav(self, key):
        """Kumanda yön tuşu / Tamam: sayfada (ya da açık klavyede) odak çerçevesiyle gezinme."""
        await self._call_page(f"window.__mediahubNav && window.__mediahubNav({json.dumps(key)})")

    async def t9(self, digit):
        await self._call_page(f"window.__mediahubT9 && window.__mediahubT9({json.dumps(digit)})")

    async def search(self):
        await self._call_page("window.__mediahubSearchKey && window.__mediahubSearchKey()")

    def is_remote_app(self):
        """YouTube TV gibi kumandayla gezinilen uygulama mı (yön tuşları menüde gezinir)."""
        return bool(self.current and APPS.get(self.current, {}).get("remote"))

    async def key(self, name):
        """Kumanda tuşu gönder (gerçek klavye olayı)."""
        if name not in KEYS or not self._ws:
            return
        if name == "back" and self._popups and await self.close_popup():
            return                                          # açık ayrı pencere (yardım sayfası vb.): önce o kapanır
        key, code = KEYS[name]
        for t in ("rawKeyDown", "keyUp"):
            await self._cdp("Input.dispatchKeyEvent", {"type": t, "key": key, "code": key,
                                                       "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code})
