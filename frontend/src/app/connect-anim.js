// ---------------------------------------------------------------- TV (HDMI), USB bellek ve Bluetooth modülü takılınca / çıkarılınca kart
// Görseller: /icons/hdmi-connect.svg, usb-connect.svg, bluetooth-connect.svg (satır içine konur; "connected" sınıfı fişi
// içeri sokar ve ışıkları yakar, kaldırılınca fiş çıkar). CD / DVD kartıyla (app/disc-anim.js) aynı görünüm.
// Olaylar: Live 'display_event' (backend/display.py), 'storage' (disk listesi değişimi), 'bt' (adaptör var / yok, cihaz
// bağlandı / koptu), 'net_event' (backend/netwatch.py: kablo, Wi-Fi, internet), 'airplay' / 'spconnect' / 'dlna' (yayın başladı),
// 'remote_link' (ESP32 kumanda bağlandı / koptu).
// Açılıştaki ilk durum kart göstermez; yalnız sonradan olan değişiklikler.
(function () {
  function tr(s, p) { return window.T ? T(s, p) : s; }
  var st = document.createElement('style');
  st.textContent =
    '#conn-anim { position: absolute; inset: 0; z-index: 955; display: none; align-items: center; justify-content: center;' +
    '  background: rgba(6,6,9,.55); font-family: "IBM Plex Sans", system-ui, sans-serif; color: #F5F4F1; opacity: 0; transition: opacity .3s ease; }' +
    '#conn-anim.on { display: flex; } #conn-anim.show { opacity: 1; }' +
    '#conn-anim .ca-card { width: 520px; padding: 26px 30px 28px; border-radius: 28px; background: rgba(20,24,28,.94); border: 1px solid rgba(127,214,227,.18);' +
    '  box-shadow: 0 30px 80px rgba(0,0,0,.6); display: flex; flex-direction: column; align-items: center; text-align: center; transform: scale(.94); transition: transform .35s cubic-bezier(.22,.61,.36,1); }' +
    '#conn-anim.show .ca-card { transform: scale(1); }' +
    '#conn-anim .ca-svg { width: 400px; height: 242px; margin: -6px 0 6px; }' +
    '#conn-anim .ca-svg svg { width: 100%; height: 100%; display: block; overflow: visible; }' +
    '#conn-anim h3 { margin: 0; font: 600 26px "Space Grotesk", sans-serif; }' +
    '#conn-anim p { margin: 8px 0 0; min-height: 22px; font-size: 18px; color: #9fd9e3; }';
  document.head.appendChild(st);
  var el = document.createElement('div');
  el.id = 'conn-anim';
  el.innerHTML = '<div class="ca-card"><div class="ca-svg"></div><h3></h3><p class="no-i18n"></p></div>';
  document.body.appendChild(el);
  var box = el.querySelector('.ca-svg'), h3 = el.querySelector('h3'), sub = el.querySelector('p');
  var FILES = { hdmi: 'hdmi-connect.svg', usb: 'usb-connect.svg', bt: 'bluetooth-connect.svg', btdev: 'bluetooth-device.svg',
    eth: 'ethernet-connect.svg', wifi: 'wifi-connect.svg', net: 'internet-status.svg', airplay: 'airplay-status.svg',
    spconnect: 'spotify-connect-status.svg', dlna: 'dlna-status.svg', fshuffle: 'folder-shuffle.svg',
    remote: 'remote-status.svg' };
  var CLS = { fshuffle: 'active', remote: 'active' };                         // açık hali "connected" yerine bu sınıfla gösterilen görseller
  var SVG = {};
  Object.keys(FILES).forEach(function (k) {
    fetch('/icons/' + FILES[k]).then(function (r) { return r.ok ? r.text() : null; }).then(function (t) { SVG[k] = t; }).catch(function () {});
  });
  var hideT = 0, stepT = 0;
  function hide() {
    clearTimeout(hideT); clearTimeout(stepT);
    el.classList.remove('show');
    setTimeout(function () { if (!el.classList.contains('show')) { el.classList.remove('on'); box.innerHTML = ''; } }, 320);
  }
  el.addEventListener('pointerdown', function (e) { e.stopPropagation(); hide(); });

  // kind: hdmi | usb | bt; plugged: takıldı mı; title / text: kartın yazıları
  function show(kind, plugged, title, text) {
    if (!SVG[kind]) return;
    clearTimeout(hideT); clearTimeout(stepT);
    box.innerHTML = SVG[kind];
    var s = box.querySelector('svg');
    if (s) {
      s.classList.remove('auto');
      var cls = CLS[kind] || 'connected';
      s.classList.toggle(cls, !plugged);                     // başlangıç: takılırken çıkık, çıkarılırken takılı
      s.querySelectorAll('text').forEach(function (t) { t.textContent = tr(t.textContent.trim()); });
    }
    h3.textContent = title;
    sub.textContent = text || '';
    if (window.DiscAnim && DiscAnim.hide) DiscAnim.hide();     // iki kart üst üste binmesin
    el.classList.add('on');
    requestAnimationFrame(function () { el.classList.add('show'); });
    stepT = setTimeout(function () { if (s) s.classList.toggle(CLS[kind] || 'connected', plugged); }, 450);   // fiş girer / çıkar
    hideT = setTimeout(hide, 4800);
  }
  window.ConnectAnim = { show: show, hide: hide };

  function gb(b) { return b == null ? '' : (b / 1073741824).toFixed(1).replace('.', ',') + ' GB'; }
  var MODES = { off: 'TV kapalı', mirror: 'Ayna', video: 'Yalnız video' };

  if (!window.Live) return;
  // ---- TV (HDMI)
  Live.on('display_event', function (e) {
    var tv = e && e.tv;
    if (e && e.plugged) {
      var name = tv ? ((tv.make + ' ' + tv.model).replace(/\s+/g, ' ').trim() || tv.name) : '';
      if (name.length > 34) name = (tv.model || name).trim();
      show('hdmi', true, tr('TV bağlandı'), [name, tv && tv.width ? tv.width + '×' + tv.height : '', tr(MODES[e.mode] || '')].filter(Boolean).join(' · '));
    } else {
      show('hdmi', false, tr('TV bağlantısı kesildi'), tr('Görüntü yalnız bu ekranda'));
    }
  });
  // ---- USB bellek (disk listesindeki değişim)
  var usb = null;                                           // ad -> {free}
  Live.on('storage', function (s) {
    var now = {};
    ((s && s.volumes) || []).forEach(function (v) { if (v.kind === 'usb') now[v.name] = v; });
    if (usb) {
      Object.keys(now).forEach(function (n) {
        if (!usb[n]) show('usb', true, tr('USB bellek takıldı'), n + (now[n].free != null ? ' · ' + tr('{s} boş', { s: gb(now[n].free) }) : ''));
      });
      Object.keys(usb).forEach(function (n) { if (!now[n]) show('usb', false, tr('USB bellek çıkarıldı'), n); });
    }
    usb = now;
  });
  // ---- Bluetooth: modül (USB adaptör) takıldı / çıkarıldı, cihaz (hoparlör / telefon) bağlandı / koptu
  var btAvail = null, btDev = null;                         // adres -> {name, sink}
  Live.on('bt', function (s) {
    if (!s || typeof s.available !== 'boolean') return;
    if (btAvail !== null && s.available !== btAvail) {
      show('bt', s.available, tr(s.available ? 'Bluetooth modülü takıldı' : 'Bluetooth modülü çıkarıldı'),
        tr(s.available ? 'Hoparlör ve telefon bağlanabilir' : 'Bluetooth kullanılamıyor'));
      btAvail = s.available; btDev = null;                  // modül değişti: cihaz listesi baştan
      return;
    }
    btAvail = s.available;
    var now = {};
    (s.devices || []).forEach(function (d) { if (d.connected && d.address) now[d.address] = d; });
    if (btDev) {
      Object.keys(now).forEach(function (a) {
        if (btDev[a]) return;
        var d = now[a];
        show('btdev', true, tr('{n} bağlandı', { n: d.name }),
          tr(d.sink ? 'Ses artık bu hoparlörde' : d.audio ? 'Telefondan müzik çalabilirsiniz' : 'Bluetooth cihazı'));
      });
      Object.keys(btDev).forEach(function (a) {
        if (now[a]) return;
        var d = btDev[a];
        show('btdev', false, tr('{n} bağlantısı koptu', { n: d.name }), d.sink ? tr('Ses cihazın kendi çıkışına döndü') : '');
      });
    }
    btDev = now;
  });

  // ---- ağ: kablo, Wi-Fi, internet (backend/netwatch.py)
  Live.on('net_event', function (e) {
    if (!e) return;
    if (e.kind === 'eth') show('eth', e.up, tr(e.up ? 'Ağ kablosu takıldı' : 'Ağ kablosu çıkarıldı'), tr(e.up ? 'Kablolu ağ kullanılıyor' : 'Wi-Fi varsa onunla devam edilir'));
    else if (e.kind === 'wifi') show('wifi', e.up, tr(e.up ? 'Wi-Fi bağlandı' : 'Wi-Fi bağlantısı koptu'), e.name || '');
    else if (e.kind === 'internet') show('net', e.up, tr(e.up ? 'İnternet geri geldi' : 'İnternet bağlantısı kesildi'),
      tr(e.up ? 'Radyo ve uygulamalar yeniden çalışabilir' : 'Radyo ve uygulamalar çalışmaz; ağ bağlantısını kontrol edin'));
  });

  // ---- telefondan yayın başladı: AirPlay, Spotify Connect, DLNA (duraklat / devam kart göstermez: oturum başı)
  function streamWatch(ev, kind, on, title, who) {
    var was = null, lastEnd = 0;
    Live.on(ev, function (s) {
      if (!s) return;
      var now = !!on(s);
      if (was === false && now && Date.now() - lastEnd > 60000) show(kind, true, tr(title), who(s) || '');
      if (was && !now) lastEnd = Date.now();
      was = now;
    });
  }
  streamWatch('airplay', 'airplay', function (s) { return s.playing; }, 'AirPlay başladı',
    function (s) { return [s.client, s.title ? (s.artist ? s.artist + ' — ' : '') + s.title : ''].filter(Boolean).join(' · '); });
  streamWatch('spconnect', 'spconnect', function (s) { return s.active; }, 'Spotify Connect başladı',
    function (s) { return [s.user, s.title ? (s.artist ? s.artist + ' — ' : '') + s.title : ''].filter(Boolean).join(' · '); });
  // ---- ESP32 kumanda bağlandı / koptu (backend: /ws bağlantısı, kopma 8 sn beklenir)
  Live.on('remote_link', function (e) {
    if (!e) return;
    show('remote', e.connected, tr(e.connected ? 'Kumanda bağlandı' : 'Kumanda bağlantısı koptu'),
      e.connected ? e.name || '' : tr('Kumanda kapalı ya da kapsama dışında'));
  });
  // ---- kumanda pili %10'a indi (backend: POST /api/remote/status, bir kez)
  Live.on('remote_battery', function (e) {
    if (!e || !e.low) return;
    show('remote', false, tr('Kumanda pili zayıf'), (e.name ? e.name + ' · ' : '') + '%' + e.pct + ' · ' + tr('şarj edin'));
  });
  streamWatch('dlna', 'dlna', function (s) { return s.playing; }, 'DLNA başladı',
    function (s) { return [s.controller, s.title ? (s.artist ? s.artist + ' — ' : '') + s.title : ''].filter(Boolean).join(' · '); });
})();
