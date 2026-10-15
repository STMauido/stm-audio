  // Ayarlar > Uygulamalar: web uygulamaları (YouTube, ileride YouTube Music / Spotify) — /api/apps/info.
  // Her uygulama: kapladığı alan, ana ekranda göster / gizle, hesaptan çıkış, tüm verileri sil.
  // (Tasarımdaki "USB'den .deb kur" yerine: kurulum dokunmatik ekrandan yapılmaz, bilgi bandı olarak kullanılır.)
  const list = $('appList');
  const countEl = $('appCount');
  // ana ekran kutucuklarıyla aynı ikon dosyaları (/icons/home) ve zemin renkleri (home.js)
  const ICONS = {
    youtube: { bg: 'linear-gradient(155deg, #e03d3d 0%, #a81f1f 100%)', file: 'icons8_youtube.svg' },
    ytmusic: { bg: 'linear-gradient(155deg, #d94a4a 0%, #8c1530 100%)', file: 'icons8_YouTube_Music.svg' },
    spotify: { bg: 'linear-gradient(155deg, #1fb566 0%, #11733e 100%)', file: 'icons8_spotify.svg' },
  };
  const iconSvg = {};
  Object.keys(ICONS).forEach(k => fetch('/icons/home/' + ICONS[k].file).then(r => r.ok ? r.text() : '').then(t => {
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
    '#view-apps .app-status { font-size: 14px; }';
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
        (a.available ? '<div class="app-actions">' +
          '<button class="app-btn' + (a.hidden ? '' : ' on') + '" data-act="toggle">' + (a.hidden ? 'Ana ekranda gizli' : 'Ana ekranda') + '</button>' +
          '<button class="app-btn" data-act="signout"' + (a.has_data ? '' : ' disabled') + '>Çıkış yap</button>' +
          '<button class="app-btn danger" data-act="all"' + (a.has_data ? '' : ' disabled') + '>Verileri sil</button>' +
        '</div>' : '') +
      '</div>';
    }).join('');
    list.__data = d;
  }

  list.addEventListener('click', e => {
    const b = e.target.closest('.app-btn');
    if (!b) return;
    const id = b.closest('.app-row').dataset.id;
    const app = list.__data.apps.find(a => a.id === id);
    const act = b.dataset.act;
    if (act === 'toggle') {
      fetch('/api/apps/' + id + '/hidden', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hidden: !app.hidden }) }).then(load);
      return;
    }
    // çıkış / silme: ikinci dokunuşla onay
    if (!b.classList.contains('confirm')) {
      list.querySelectorAll('.app-btn.confirm').forEach(x => { x.classList.remove('confirm'); x.textContent = x.__label; });
      b.__label = b.textContent;
      b.classList.add('confirm');
      b.textContent = act === 'all' ? 'Emin misin? Sil' : 'Emin misin? Çık';
      clearTimeout(b.__t);
      b.__t = setTimeout(() => { if (b.isConnected) { b.classList.remove('confirm'); b.textContent = b.__label; } }, 4000);
      return;
    }
    b.disabled = true;
    b.textContent = act === 'all' ? 'Siliniyor…' : 'Çıkılıyor…';
    fetch('/api/apps/' + id + '/clear', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: act }) })
      .then(r => r.json()).then(d => {
        render(d);
        if (window.showToast) window.showToast(app.name + (act === 'all' ? ': tüm veriler silindi' : ': hesaptan çıkıldı'));
      }).catch(load);
  });

  function load() { return fetch('/api/apps/info').then(r => r.json()).then(render).catch(() => {}); }
  new MutationObserver(() => { if (__VIEW.classList.contains('active')) load(); })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  load();

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
