// ---------------------------------------------------------------- Yedekleme kartı (Sistem > Yazılım sayfası)
// Ayarlar, istasyonlar ve favoriler takılı bir diske (USB / SSD) yedeklenir; diskte bulunan yedek geri yüklenir.
// Arka uç: backend/backup.py. Telefona / bilgisayara indirme ve dosyadan yükleme web kumandada (/m/ > Ayarlar > Sistem).
(function () {
  var page = document.querySelector('#view-systeminfo .page-sw');
  if (!page) return;
  var card = document.createElement('div');
  card.className = 'card bk-card';
  page.appendChild(card);
  var css = document.createElement('style');
  css.textContent =
    '#view-systeminfo .page-sw .bk-card { flex: 0 0 440px; display: flex; flex-direction: column; gap: 10px; min-height: 0; }' +
    '#view-systeminfo .bk-sum { font-size: 16px; line-height: 1.4; color: #8f8f99; }' +
    '#view-systeminfo .bk-btn { height: 56px; border-radius: 14px; border: none; background: #2b2b35; color: #fff; font: 600 18px "IBM Plex Sans", sans-serif; padding: 0 16px; }' +
    '#view-systeminfo .bk-btn:active { transform: scale(.97); }' +
    '#view-systeminfo .bk-btn:disabled { opacity: .4; }' +
    '#view-systeminfo .bk-btn.sure { background: rgba(232,93,117,.9); }' +
    '#view-systeminfo .bk-lab { font: 500 14px "IBM Plex Mono", monospace; letter-spacing: .08em; text-transform: uppercase; color: #8C8C93; margin-top: 6px; }' +
    '#view-systeminfo .bk-list { display: flex; flex-direction: column; gap: 8px; overflow-y: auto; min-height: 0; }' +
    '#view-systeminfo .bk-row { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 14px; background: #23232b; }' +
    '#view-systeminfo .bk-row .tx { flex: 1; min-width: 0; } #view-systeminfo .bk-row b { display: block; font-weight: 600; font-size: 17px; }' +
    '#view-systeminfo .bk-row small { display: block; font-size: 14px; color: #8f8f99; }' +
    '#view-systeminfo .bk-row .bk-btn { height: 48px; font-size: 16px; flex: none; }' +
    '#view-systeminfo .bk-empty { font-size: 16px; color: #8f8f99; }' +
    // liste kaydırma çubuğu: uygulamanın geri kalanıyla aynı ince koyu çubuk (tarayıcının beyaz çubuğu değil)
    '#view-systeminfo .bk-list { scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.18) transparent; }' +
    '#view-systeminfo .bk-list::-webkit-scrollbar { width: 6px; } #view-systeminfo .bk-list::-webkit-scrollbar-track { background: transparent; }' +
    '#view-systeminfo .bk-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.18); border-radius: 3px; }' +
    // haftalık otomatik yedek anahtarı
    '#view-systeminfo .bk-auto { display: flex; align-items: center; gap: 14px; padding: 12px 14px; border-radius: 14px; background: #23232b; margin: 4px 0 10px; }' +
    '#view-systeminfo .bk-auto .tx { flex: 1; min-width: 0; } #view-systeminfo .bk-auto b { display: block; font-weight: 600; font-size: 17px; }' +
    '#view-systeminfo .bk-auto small { display: block; font-size: 14px; color: #8f8f99; margin-top: 2px; }' +
    '#view-systeminfo .bk-tg { position: relative; width: 56px; height: 32px; flex: none; border: 0; border-radius: 16px; background: #3a3a44; cursor: pointer; transition: background .2s ease; }' +
    '#view-systeminfo .bk-tg i { position: absolute; top: 4px; left: 4px; width: 24px; height: 24px; border-radius: 50%; background: #c9c9ce; transition: transform .2s ease, background .2s ease; }' +
    '#view-systeminfo .bk-tg.on { background: color-mix(in srgb, #F2A65A 55%, #3a3a44); } #view-systeminfo .bk-tg.on i { transform: translateX(24px); background: #F2A65A; }';
  document.head.appendChild(css);

  var st = null;
  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function toast(m) { if (window.showToast) showToast(m, 3200); }
  function draw() {
    var h = '<div class="card-title">' + esc(tr('Yedekleme')) + '</div>';
    if (!st) { card.innerHTML = h + '<div class="bk-sum">…</div>'; return; }
    var sm = st.summary;
    h += '<div class="bk-sum">' + esc(tr('Ayarlar, {a} radyo istasyonu, {b} favori şarkı, kumanda tuşları ve eşleşmiş cihazlar tek dosyada.', { a: sm.stations, b: sm.favorites })) + '</div>';
    var au = st.auto || {};
    var when = function (ts) { return new Date(ts * 1000).toLocaleString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); };
    h += '<div class="bk-auto"><div class="tx"><b>' + esc(tr('Haftalık otomatik yedek')) + '</b><small>' +
      esc(au.last ? tr('Son otomatik yedek: {a} · {b}', { a: when(au.last), b: au.disk || '' }) : tr('Takılı diske (SSD öncelikli) haftada bir; son 4 otomatik yedek saklanır.')) +
      '</small></div><button class="bk-tg' + (au.enabled !== false ? ' on' : '') + '" data-auto="1" aria-label="' + esc(tr('Haftalık otomatik yedek')) + '"><i></i></button></div>';
    if (!st.targets.length) h += '<div class="bk-empty">' + esc(tr('Yedek almak için USB bellek ya da SSD tak. Telefona indirmek için web kumandayı kullan.')) + '</div>';
    st.targets.forEach(function (t) { h += '<button class="bk-btn" data-save="' + esc(t.id) + '">' + esc(tr('{a} diskine yedekle', { a: (t.kind === 'usb' ? 'USB · ' : '') + t.name })) + '</button>'; });
    if (st.backups.length) {
      h += '<div class="bk-lab">' + esc(tr('Disklerdeki yedekler')) + '</div><div class="bk-list">';
      st.backups.slice(0, 8).forEach(function (x) {
        h += '<div class="bk-row"><div class="tx"><b class="no-i18n">' + esc(new Date(x.created * 1000).toLocaleString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) +
          '</b><small class="no-i18n">' + esc(x.disk + ' · v' + x.version + (x.auto ? ' · ' + tr('otomatik') : '')) + '</small></div><button class="bk-btn" data-restore="' + esc(x.path) + '">' + esc(tr('Geri yükle')) + '</button></div>';
      });
      h += '</div>';
    }
    card.innerHTML = h;
  }
  function load() { fetch('/api/backup').then(function (r) { return r.json(); }).then(function (v) { st = v; draw(); }).catch(function () {}); }
  card.addEventListener('click', function (e) {
    var s = e.target.closest('[data-save]'), r = e.target.closest('[data-restore]'), au = e.target.closest('[data-auto]');
    if (au) {
      var on = !au.classList.contains('on');
      au.classList.toggle('on', on);
      fetch('/api/settings/backup', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: on }) })
        .then(load).catch(function () { load(); });
      return;
    }
    if (s) {
      s.disabled = true;
      fetch('/api/backup/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: s.dataset.save }) })
        .then(function (x) { return x.json().then(function (d) { if (!x.ok) throw new Error(d.error || 'Hata'); return d; }); })
        .then(function (d) { toast(tr('Yedek alındı: {a}', { a: d.disk })); load(); })
        .catch(function (err) { toast(tr(err.message)); load(); });
    } else if (r) {
      if (!r.__sure) {                      // iki dokunuşla onay
        r.__sure = true; r.classList.add('sure'); r.textContent = tr('Emin misin?');
        setTimeout(function () { if (r.isConnected) load(); }, 5000);
        return;
      }
      r.disabled = true;
      fetch('/api/backup/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: r.dataset.restore }) })
        .then(function (x) { return x.json().then(function (d) { if (!x.ok) throw new Error(d.error || 'Hata'); return d; }); })
        .then(function () { toast(tr('Yedek geri yüklendi; cihaz yeniden başlıyor…')); setTimeout(function () { location.reload(); }, 9000); })
        .catch(function (err) { toast(tr(err.message)); load(); });
    }
  });
  var view = document.getElementById('view-systeminfo');
  new MutationObserver(function () { if (view.classList.contains('active')) load(); }).observe(view, { attributes: true, attributeFilter: ['class'] });
  Live.on('storage', function () { if (view.classList.contains('active')) load(); });
  document.addEventListener('langchange', draw);
  draw();
})();
