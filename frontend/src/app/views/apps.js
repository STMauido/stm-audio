  // Ayarlar > Uygulamalar: web uygulamaları (YouTube, ileride YouTube Music / Spotify) — /api/apps/info.
  // Liste satırında yalnız uygulama, durum ve ok; satıra dokununca ayrıntı kartı açılır: bilgiler (durum, adres, kapladığı alan,
  // son kullanım) ve düğmeler (aç, ana ekranda göster / gizle, hesaptan çıkış, tüm verileri sil).
  // (Tasarımdaki "USB'den .deb kur" yerine: kurulum dokunmatik ekrandan yapılmaz, bilgi bandı olarak kullanılır.)
  const list = $('appList');
  const countEl = $('appCount');
  // ana ekran kutucuklarıyla aynı ikon dosyaları (/icons/home) ve zemin renkleri (home.js)
  const ICONS = {
    youtube: { bg: 'linear-gradient(155deg, #e03d3d 0%, #a81f1f 100%)', file: 'icons8_youtube.svg' },
    ytmusic: { bg: 'linear-gradient(155deg, #d94a4a 0%, #8c1530 100%)', file: 'icons8_YouTube_Music.svg' },
    spotify: { bg: 'linear-gradient(155deg, #1fb566 0%, #11733e 100%)', file: 'icons8_spotify.svg' },
    soundcloud: { bg: 'linear-gradient(155deg, #ff8a2b 0%, #d9480f 100%)', file: 'soundcloud.svg' },
    deezer: { bg: 'linear-gradient(155deg, #b45cff 0%, #6a1fd1 100%)', file: 'deezer.svg' },
    applemusic: { bg: 'linear-gradient(180deg, #fb5c74 0%, #fa233b 100%)', file: 'applemusic.svg' },
    fizy: { bg: 'linear-gradient(165deg, #ffdc33 0%, #f5b800 100%)', file: 'fizy.svg' },
  };
  const iconSvg = {};
  Object.keys(ICONS).forEach(k => fetch('/icons/home/' + ICONS[k].file, { cache: 'no-cache' }).then(r => r.ok ? r.text() : '').then(t => {
    iconSvg[k] = t.replace(/^\uFEFF?<\?xml[^>]*>\s*/, '').replace(/<title>[^<]*<\/title>/, '');
    list.querySelectorAll('.app-row[data-id="' + k + '"] .app-icon').forEach(el => { el.innerHTML = iconSvg[k]; });
  }).catch(() => {}));

  // üst bant: bilgi
  __VIEW.querySelector('.usb-title').textContent = 'Web Uygulamaları';
  __VIEW.querySelector('.usb-icon').innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
  const usbDesc = __VIEW.querySelector('.usb-desc');
  usbDesc.textContent = 'Uygulamalar tam ekran açılır; giriş yaptığın hesaplar bu cihazda saklanır.';
  __VIEW.querySelector('.card-title').textContent = 'Uygulamalar';

  const style = document.createElement('style');
  style.textContent =
    // diğer ayar sayfaları gibi tam genişlik (önceden ortada 860 px'lik dar sütundu)
    '#view-apps .layout { max-width: none; margin-left: 0; margin-right: 0; }' +
    '#view-apps .usb-row { border-style: solid; }' +
    '#view-apps .usb-title { font-size: 18px; }' +
    '#view-apps .usb-desc { font-size: 15px; }' +
    '#view-apps .card-title { font-size: 20px; }' +
    '#view-apps .app-count { font-size: 15px; }' +
    '#view-apps .app-list { gap: 12px; }' +
    '#view-apps .app-row { padding: 18px 22px; gap: 18px; }' +
    '#view-apps .app-row.coming { opacity: .55; }' +
    '#view-apps .app-icon { width: 56px; height: 56px; border-radius: 14px; display: grid; place-items: center; }' +
    '#view-apps .app-icon svg { width: 74%; height: 74%; }' +
    '#view-apps .app-name { font-size: 21px; }' +
    '#view-apps .app-meta { font-size: 15px; }' +
    '#view-apps .app-actions { gap: 10px; }' +
    '#view-apps .app-btn { font-size: 17px; padding: 12px 20px; border-radius: 11px; }' +
    '#view-apps .app-btn.on { border-color: var(--accent); color: var(--accent); }' +
    '#view-apps .app-btn.danger { color: #E85D75; border-color: rgba(232,93,117,.45); }' +
    '#view-apps .app-btn.confirm { background: #E85D75; border-color: #E85D75; color: #fff; }' +
    '#view-apps .app-btn:disabled { opacity: .4; pointer-events: none; }' +
    '#view-apps .app-status { font-size: 14px; }' +
    '#view-apps .app-row:not(.coming) { cursor: pointer; } #view-apps .app-row:not(.coming):active { background: #2b2b35; }' +
    '#view-apps .app-tag { flex: none; font-size: 15px; padding: 7px 14px; border-radius: 999px; color: var(--accent); background: rgba(var(--accent-rgb),.12); }' +
    '#view-apps .app-tag.off { color: #8C8C93; background: rgba(255,255,255,.06); }' +
    '#view-apps .app-chev { flex: none; color: #8C8C93; }' +
    // ayrıntı kartı: sayfanın üstünde büyük kart
    '#view-apps .app-det { position: absolute; inset: 0; z-index: 30; display: none; align-items: center; justify-content: center; background: rgba(5,5,8,.7); }' +
    '#view-apps .app-det.open { display: flex; }' +
    '#view-apps .ad-card { width: 100%; height: 100%; padding: 32px 40px 34px; border-radius: 0; background: #16161b; box-shadow: 0 30px 80px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.07);' +
    '  display: flex; flex-direction: column; gap: 26px; }' +
    '#view-apps .ad-head { display: flex; align-items: center; gap: 20px; }' +
    '#view-apps .ad-icon { width: 100px; height: 100px; border-radius: 26px; }' +
    '#view-apps .ad-ht { flex: 1; min-width: 0; } #view-apps .ad-name { font: 600 36px "Space Grotesk", sans-serif; }' +
    '#view-apps .ad-desc { font-size: 20px; color: #8C8C93; margin-top: 6px; line-height: 1.4; }' +
    '#view-apps .ad-close { width: 58px; height: 58px; flex: none; border-radius: 16px; border: none; background: #24242b; color: #fff; display: flex; align-items: center; justify-content: center; }' +
    '#view-apps .ad-rows { flex: 1; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 1fr; gap: 14px 24px; align-content: stretch; }' +
    '#view-apps .ad-row { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 0 24px; border-radius: 16px; background: #1f1f26; font-size: 22px; }' +
    '#view-apps .ad-row span { color: #8C8C93; } #view-apps .ad-row b { font-weight: 600; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-apps .ad-acts { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; }' +
    '#view-apps .ad-acts .app-btn { font-size: 20px; padding: 24px 8px; border-radius: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-apps .ad-acts .app-btn.primary { background: var(--accent); border-color: var(--accent); color: #17130d; font-weight: 600; }';
  document.head.appendChild(style);

  function size(b) {
    if (!b) return 'veri yok';
    return b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB';
  }
  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }

  function render(d) {
    const ready = d.apps.filter(a => a.available).length;
    countEl.textContent = ready + ' uygulama · ' + size(d.total);
    usbDesc.textContent = 'Uygulamalar tam ekran açılır; giriş yaptığın hesaplar bu cihazda saklanır. Toplam: ' + size(d.total);
    const sub = document.body.querySelector('#view-settingsmenu #rowApps .m-sub');   // body.: derleme 'document.' seçicilerini bu sayfayla sınırlar
    if (sub) sub.textContent = ready + ' uygulama';
    list.innerHTML = d.apps.map(a => {
      const ic = ICONS[a.id] || ICONS.youtube;
      const meta = a.available ? (a.open ? 'Açık · ' : '') + 'Kapladığı alan: ' + size(a.size) : 'Yakında eklenecek';
      return '<div class="app-row' + (a.available ? '' : ' coming') + '" data-id="' + a.id + '">' +
        '<div class="app-icon" style="background:' + ic.bg + '">' + (iconSvg[a.id] || '') + '</div>' +
        '<div class="app-info"><span class="app-name">' + esc(a.name) + '</span><span class="app-meta">' + meta + '</span></div>' +
        (a.available ? '<span class="app-tag' + (a.hidden ? ' off' : '') + '">' + (a.hidden ? 'Ana ekranda gizli' : 'Ana ekranda') + '</span>' +
          '<svg class="app-chev" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' : '') +
      '</div>';
    }).join('');
    list.__data = d;
    if (det.classList.contains('open')) drawDetail();
  }

  // ---------------------------------------------------------------- ayrıntı kartı
  const DESC = {
    youtube: 'YouTube\'un televizyon arayüzü: kumandayla gezilir, videolar tam ekran oynar.',
    ytmusic: 'YouTube Music web oynatıcısı: şarkılar, çalma listeleri ve albümler.',
    spotify: 'Spotify web oynatıcısı: şarkı ve çalma listelerini cihazın ekranından çal.',
  };
  const det = document.createElement('div');
  det.className = 'app-det';
  __VIEW.querySelector('.screen').appendChild(det);
  let detId = null;
  function ago(t) {
    if (!t) return '—';
    const s = Date.now() / 1000 - t;
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' dk önce';
    if (s < 86400) return Math.round(s / 3600) + ' saat önce';
    if (s < 86400 * 30) return Math.round(s / 86400) + ' gün önce';
    return new Date(t * 1000).toLocaleDateString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  function host(u) { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return u || '—'; } }
  function drawDetail() {
    const a = list.__data && list.__data.apps.find(x => x.id === detId);
    if (!a) { det.classList.remove('open'); return; }
    const ic = ICONS[a.id] || ICONS.youtube;
    det.innerHTML = '<div class="ad-card">' +
      '<div class="ad-head"><div class="app-icon ad-icon" style="background:' + ic.bg + '">' + (iconSvg[a.id] || '') + '</div>' +
      '<div class="ad-ht"><div class="ad-name">' + esc(a.name) + '</div><div class="ad-desc">' + esc(T(DESC[a.id] || '')) + '</div></div>' +
      '<button class="ad-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
      '<div class="ad-rows">' +
        '<div class="ad-row"><span>' + esc(T('Durum')) + '</span><b>' + esc(T(a.open ? 'Açık' : 'Kapalı')) + '</b></div>' +
        '<div class="ad-row"><span>' + esc(T('Adres')) + '</span><b class="no-i18n">' + esc(host(a.url)) + '</b></div>' +
        '<div class="ad-row"><span>' + esc(T('Kapladığı alan')) + '</span><b class="no-i18n">' + esc(size(a.size)) + '</b></div>' +
        '<div class="ad-row"><span>' + esc(T('Önbellek')) + '</span><b class="no-i18n">' + esc(size(a.cache || 0)) + '</b></div>' +
        '<div class="ad-row"><span>' + esc(T('Hesap verisi')) + '</span><b>' + esc(T(a.has_data ? 'Var (giriş yapılmış olabilir)' : 'Yok')) + '</b></div>' +
        '<div class="ad-row"><span>' + esc(T('Son kullanım')) + '</span><b class="no-i18n">' + esc(ago(a.used)) + '</b></div>' +
      '</div>' +
      '<div class="ad-acts">' +
        '<button class="app-btn primary" data-act="open">' + esc(T('Aç')) + '</button>' +
        '<button class="app-btn' + (a.hidden ? '' : ' on') + '" data-act="toggle">' + esc(T(a.hidden ? 'Ana ekranda gizli' : 'Ana ekranda')) + '</button>' +
        '<button class="app-btn" data-act="signout"' + (a.has_data ? '' : ' disabled') + '>' + esc(T('Çıkış yap')) + '</button>' +
        '<button class="app-btn" data-act="cache"' + (a.cache > 0 ? '' : ' disabled') + '>' + esc(T('Önbelleği temizle')) + '</button>' +
        '<button class="app-btn danger" data-act="all"' + (a.has_data ? '' : ' disabled') + '>' + esc(T('Kullanıcı bilgilerini sil')) + '</button>' +
      '</div></div>';
    det.classList.add('open');
  }
  list.addEventListener('click', e => {
    const row = e.target.closest('.app-row:not(.coming)');
    if (!row) return;
    detId = row.dataset.id; drawDetail();
  });
  det.addEventListener('click', e => {
    if (e.target.closest('.ad-close') || e.target === det) { det.classList.remove('open'); detId = null; }
  });

  det.addEventListener('click', e => {
    const b = e.target.closest('.app-btn');
    if (!b) return;
    const id = detId;
    const app = list.__data.apps.find(a => a.id === id);
    const act = b.dataset.act;
    if (!app) return;
    if (act === 'open') {
      fetch('/api/apps/' + id + '/open', { method: 'POST' }).catch(() => {});
      det.classList.remove('open'); detId = null;
      return;
    }
    if (act === 'toggle') {
      fetch('/api/apps/' + id + '/hidden', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: !app.hidden }) }).then(load);
      return;
    }
    // çıkış / silme: ikinci dokunuşla onay
    if (!b.classList.contains('confirm')) {
      det.querySelectorAll('.app-btn.confirm').forEach(x => { x.classList.remove('confirm'); x.textContent = x.__label; });
      b.__label = b.textContent;
      b.classList.add('confirm');
      b.textContent = T(act === 'all' ? 'Emin misin? Sil' : act === 'cache' ? 'Emin misin? Temizle' : 'Emin misin? Çık');
      clearTimeout(b.__t);
      b.__t = setTimeout(() => { if (b.isConnected) { b.classList.remove('confirm'); b.textContent = b.__label; } }, 4000);
      return;
    }
    b.disabled = true;
    b.textContent = T(act === 'all' ? 'Siliniyor…' : act === 'cache' ? 'Temizleniyor…' : 'Çıkılıyor…');
    fetch('/api/apps/' + id + '/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: act }) })
      .then(r => r.json()).then(d => {
        render(d);
        if (window.showToast) window.showToast(app.name + ': ' + T(act === 'all' ? 'kullanıcı bilgileri silindi' : act === 'cache' ? 'önbellek temizlendi' : 'hesaptan çıkıldı'));
      }).catch(load);
  });

  function load() { return fetch('/api/apps/info').then(r => r.json()).then(render).catch(() => {}); }
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) load(); })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  load();

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
