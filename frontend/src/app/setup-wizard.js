// ---------------------------------------------------------------- İlk açılış sihirbazı (cihaz ekranı)
// Cihaz ilk kez açıldığında (settings general.setup_done = false): dil -> internet -> ses çıkışı -> ana ekran görünümü ->
// temel hareketler. Wi-Fi / Bluetooth adımı ilgili ayar sayfasını açar; o sırada altta "Kuruluma dön" düğmesi durur.
// Ayar dosyası olan (önceden kurulmuş) cihazlarda kendiliğinden açılmaz (backend/settings_store._migrate);
// Genel Ayarlar > Arayüz > "Kurulum sihirbazını aç" ile yeniden açılır (window.SetupWizard.open()).
(function () {
  fetch('/icons/brand/stm-audio-wordmark.svg').then(function (r) { return r.ok ? r.text() : ''; }).then(function (t) {   // STM.audio yazısı (çizim)
    if (!t) return; window.__suWordmark = t.replace(/<title>[^<]*<\/title>/, '');
    document.querySelectorAll('#setup .su-brand').forEach(function (e) { e.innerHTML = window.__suWordmark; });
  }).catch(function () {});
  if (window.REMOTE) return;
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function api(path, body, method) {
    return fetch(path, body ? { method: method || 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
      .then(function (r) { return r.json().then(function (d) { if (!r.ok) throw new Error(d.error || d.detail || 'Hata'); return d; }); });
  }
  var STEPS = ['lang', 'net', 'audio', 'style', 'done'];
  var step = 0, open = false, wifi = null, audio = null, general = null, home = null;

  var css = document.createElement('style');
  css.textContent =
    '#setup { position: absolute; inset: 0; z-index: 960; display: none; flex-direction: column; color: #F5F4F1; font-family: "IBM Plex Sans", system-ui, sans-serif;' +
    '  background: radial-gradient(ellipse at 20% 0%, rgba(var(--accent-rgb),.16), transparent 55%), radial-gradient(ellipse at 90% 100%, rgba(90,120,200,.14), transparent 50%), #0b0b0d; }' +
    '#setup.on { display: flex; }' +
    '#setup .su-top { display: flex; align-items: center; justify-content: space-between; padding: 30px 56px 0; }' +
    '#setup .su-brand { font: 600 22px "Space Grotesk", sans-serif; color: #F5F4F1; --wm-audio: var(--accent); line-height: 0; }' +
    '#setup .su-brand svg { display: block; height: 24px; width: auto; }' +
    '#setup .su-dots { display: flex; gap: 8px; } #setup .su-dots i { width: 10px; height: 10px; border-radius: 5px; background: #3a3a44; transition: all .25s ease; }' +
    '#setup .su-dots i.on { width: 30px; background: var(--accent); } #setup .su-dots i.done { background: #8a6a45; }' +
    '#setup .su-body { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 0 80px; text-align: center; gap: 14px; }' +
    '#setup h1 { margin: 0; font: 600 40px "Space Grotesk", sans-serif; } #setup .su-sub { margin: 0; font-size: 20px; color: #B8B8BF; max-width: 760px; line-height: 1.5; }' +
    '#setup .su-opts { display: flex; gap: 22px; margin-top: 22px; flex-wrap: wrap; justify-content: center; }' +
    '#setup .su-opt { width: 280px; min-height: 190px; padding: 22px 18px; border-radius: 26px; border: 2px solid rgba(255,255,255,.08); background: rgba(255,255,255,.05); color: #F5F4F1;' +
    '  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; font: 600 22px "Space Grotesk", sans-serif; cursor: pointer; transition: border-color .2s ease, background .2s ease; }' +
    '#setup .su-opt small { font: 400 15px "IBM Plex Sans", sans-serif; color: #9a9aa4; line-height: 1.4; }' +
    '#setup .su-opt.on { border-color: var(--accent); background: rgba(var(--accent-rgb),.12); }' +
    '#setup .su-opt:active { transform: scale(.97); }' +
    '#setup .su-opt img { width: 86px; height: 86px; } #setup .su-opt svg { width: 64px; height: 64px; color: var(--accent); }' +
    '#setup .su-opt .pv { width: 220px; height: auto; border-radius: 12px; }' +
    '#setup .su-state { display: flex; align-items: center; gap: 14px; margin-top: 18px; padding: 18px 26px; border-radius: 20px; background: rgba(255,255,255,.05); font-size: 21px; }' +
    '#setup .su-state .dot { width: 14px; height: 14px; border-radius: 50%; background: #E5484D; } #setup .su-state.ok .dot { background: #4ACB7E; }' +
    '#setup .su-act { margin-top: 10px; height: 60px; padding: 0 30px; border-radius: 16px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.07); color: #F5F4F1; font: 600 19px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#setup .su-tips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 18px; max-width: 1080px; }' +
    '#setup .su-tip { padding: 20px; border-radius: 20px; background: rgba(255,255,255,.05); text-align: left; } #setup .su-tip b { display: block; font-size: 19px; margin: 10px 0 6px; }' +
    '#setup .su-tip span { font-size: 16px; color: #9a9aa4; line-height: 1.45; } #setup .su-tip svg { width: 40px; height: 40px; color: var(--accent); }' +
    '#setup .su-nav { display: flex; justify-content: space-between; align-items: center; padding: 0 56px 34px; }' +
    '#setup .su-nav button { height: 64px; min-width: 180px; padding: 0 30px; border-radius: 18px; border: 0; font: 600 20px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#setup .su-back { background: rgba(255,255,255,.07); color: #C9C9CE; } #setup .su-next { background: var(--accent); color: #1a1208; }' +
    '#setup .su-nav button:active { transform: scale(.96); } #setup .su-back.hide { visibility: hidden; }' +
    '#setup-return { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); z-index: 955; display: none; height: 62px; padding: 0 30px; border: 0; border-radius: 31px;' +
    '  background: var(--accent); color: #1a1208; font: 600 19px "IBM Plex Sans", system-ui, sans-serif; box-shadow: 0 12px 30px rgba(0,0,0,.5); cursor: pointer; }' +
    '#setup-return.on { display: block; }';
  document.head.appendChild(css);

  var box = document.createElement('div');
  box.id = 'setup';
  document.body.appendChild(box);
  var ret = document.createElement('button');
  ret.id = 'setup-return';
  document.body.appendChild(ret);

  var ICON = {
    wired: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="12" cy="14" r="4"/><circle cx="12" cy="7" r="1"/></svg>',
    bt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7l10 10-5 5V2l5 5L7 17"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v14M6 11l6 6 6-6"/><path d="M4 21h16"/></svg>',
    edge: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18"/><path d="M14 7l-5 5 5 5"/><path d="M9 12h12"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8 2 2 0 1 1-2.8 2.8 1.6 1.6 0 0 0-2.8 1.2 2 2 0 0 1-4 0 1.6 1.6 0 0 0-2.8-1.2 2 2 0 1 1-2.8-2.8A1.6 1.6 0 0 0 3.3 12 2 2 0 0 1 3.3 8a1.6 1.6 0 0 0 1.2-2.8 2 2 0 1 1 2.8-2.8A1.6 1.6 0 0 0 10 3.3a2 2 0 0 1 4 0 1.6 1.6 0 0 0 2.8 1.2 2 2 0 1 1 2.8 2.8 1.6 1.6 0 0 0 1.2 2.8 2 2 0 0 1 0 4 1.6 1.6 0 0 0-1.4 1z"/></svg>',
  };
  function pv(kind) {                                     // ana ekran önizlemesi (kartlar / simgeler)
    var s = '<svg class="pv" viewBox="0 0 160 90"><rect width="160" height="90" rx="8" fill="#0d1626"/>', c = ['#3b7fe6', '#ec9440', '#9166ea', '#ea4444', '#e04a6c', '#22be6b'];
    if (kind === 'cards') c.slice(0, 5).forEach(function (x, i) { s += '<rect x="' + (8 + i * 30) + '" y="22" width="26" height="50" rx="5" fill="' + x + '"/>'; });
    else for (var i = 0; i < 12; i++) s += '<rect x="' + (17 + (i % 6) * 22) + '" y="' + (22 + Math.floor(i / 6) * 30) + '" width="16" height="16" rx="4.5" fill="' + c[i % 6] + '"/>';
    return s + '</svg>';
  }

  function render() {
    var id = STEPS[step], h = '';
    if (id === 'lang') {
      var lg = (general && general.language) || 'tr';
      h = '<h1>' + tr('Hoş geldiniz') + '</h1><p class="su-sub">' + tr('Birkaç adımda cihazınızı hazırlayalım. Önce dili seçin.') + '</p>' +
        '<div class="su-opts">' +
        '<button class="su-opt' + (lg === 'tr' ? ' on' : '') + '" data-lang="tr"><img src="icons/flags/tr.svg" alt="">Türkçe</button>' +
        '<button class="su-opt' + (lg === 'en' ? ' on' : '') + '" data-lang="en"><img src="icons/flags/en.svg" alt="">English</button></div>';
    } else if (id === 'net') {
      var ok = wifi && (wifi.connected || (wifi.ethernet && wifi.ethernet.connected));
      h = '<h1>' + tr('İnternet bağlantısı') + '</h1><p class="su-sub">' + tr('Web radyo, güncellemeler ve uygulamalar için internet gerekir.') + '</p>' +
        '<div class="su-state' + (ok ? ' ok' : '') + '"><span class="dot"></span><span>' +
        (!wifi ? tr('Bağlantı denetleniyor…') : ok ? tr('Bağlı: {a}', { a: wifi.connected ? wifi.ssid : tr('Kablolu ağ') }) : tr('İnternete bağlı değil')) + '</span></div>' +
        '<button class="su-act" data-go="wifi">' + tr(ok ? 'Wi-Fi ayarlarını aç' : 'Wi-Fi ağına bağlan') + '</button>';
    } else if (id === 'audio') {
      var cur = audio && audio.output ? audio.output.preferred || audio.output.current : 'dac';
      var sp = audio && audio.output && audio.output.speaker;
      h = '<h1>' + tr('Ses nereden çıksın?') + '</h1><p class="su-sub">' + tr('Daha sonra Ayarlar > Ses bölümünden değiştirebilirsiniz.') + '</p>' +
        '<div class="su-opts">' +
        '<button class="su-opt' + (cur !== 'bt' ? ' on' : '') + '" data-out="dac">' + ICON.wired + tr('Kablolu çıkış') + '<small>' + tr('Amfi ya da hoparlör ses kartının çıkışına bağlı') + '</small></button>' +
        '<button class="su-opt' + (cur === 'bt' ? ' on' : '') + '" data-out="bt">' + ICON.bt + tr('Bluetooth hoparlör') + '<small>' +
        (sp ? tr('Bağlı: {a}', { a: sp.name }) : tr('Önce hoparlörü eşleştirin')) + '</small></button></div>' +
        (cur === 'bt' && !sp ? '<button class="su-act" data-go="bluetooth">' + tr('Bluetooth hoparlörü eşleştir') + '</button>' : '');
    } else if (id === 'style') {
      var st = (home && home.tile_style) || 'cards';
      h = '<h1>' + tr('Ana ekran görünümü') + '</h1><p class="su-sub">' + tr('Uygulamalar büyük kartlar ya da telefondaki gibi simgeler olarak gösterilsin.') + '</p>' +
        '<div class="su-opts"><button class="su-opt' + (st === 'cards' ? ' on' : '') + '" data-style="cards">' + pv('cards') + tr('Kartlar') + '</button>' +
        '<button class="su-opt' + (st === 'icons' ? ' on' : '') + '" data-style="icons">' + pv('icons') + tr('Simgeler') + '</button></div>';
    } else {
      h = '<h1>' + tr('Hazırsınız') + '</h1><p class="su-sub">' + tr('Birkaç ipucu:') + '</p><div class="su-tips">' +
        '<div class="su-tip">' + ICON.down + '<b>' + tr('Kontrol paneli') + '</b><span>' + tr('Ekranın en üstünden aşağı çekin: Wi-Fi, Bluetooth, parlaklık, uyku zamanlayıcısı.') + '</span></div>' +
        '<div class="su-tip">' + ICON.edge + '<b>' + tr('Geri') + '</b><span>' + tr('Herhangi bir sayfada ekranın sol ya da sağ kenarından içeri çekin.') + '</span></div>' +
        '<div class="su-tip">' + ICON.menu + '<b>' + tr('Ayarlar') + '</b><span>' + tr('Ana ekranın sağ üstündeki dişliden; Genel Ayarlar\'dan alttan kaydırarak açmayı da seçebilirsiniz.') + '</span></div></div>';
    }
    box.innerHTML = '<div class="su-top"><span class="su-brand no-i18n">' + (window.__suWordmark || 'STM.audio') + '</span><div class="su-dots">' +
      STEPS.map(function (_, i) { return '<i class="' + (i === step ? 'on' : i < step ? 'done' : '') + '"></i>'; }).join('') + '</div></div>' +
      '<div class="su-body">' + h + '</div>' +
      '<div class="su-nav"><button class="su-back' + (step === 0 ? ' hide' : '') + '">' + tr('Geri') + '</button>' +
      '<button class="su-next">' + tr(step === STEPS.length - 1 ? 'Başla' : 'İleri') + '</button></div>';
  }

  function load() {
    return Promise.all([
      api('/api/wifi/summary').then(function (v) { wifi = v; }).catch(function () {}),
      api('/api/audio').then(function (v) { audio = v; }).catch(function () {}),
      api('/api/settings/general').then(function (v) { general = v; }).catch(function () {}),
      api('/api/settings/home').then(function (v) { home = v; }).catch(function () {}),
    ]).then(function () { if (open) render(); });
  }
  function show() { open = true; box.classList.add('on'); ret.classList.remove('on'); render(); load(); }
  function hide() { open = false; box.classList.remove('on'); }

  box.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.classList.contains('su-next')) {
      if (step === STEPS.length - 1) {
        hide();
        api('/api/settings/general', { setup_done: true }).catch(function () {});
        if (window.showView) showView('home');
        return;
      }
      step++; render(); load(); return;
    }
    if (b.classList.contains('su-back')) { step = Math.max(0, step - 1); render(); return; }
    if (b.dataset.lang) {
      general = Object.assign(general || {}, { language: b.dataset.lang }); render();
      api('/api/settings/general', { language: b.dataset.lang }).catch(function () {});
      return;
    }
    if (b.dataset.style) {
      home = Object.assign(home || {}, { tile_style: b.dataset.style }); render();
      api('/api/settings/home', { tile_style: b.dataset.style }).catch(function () {});
      return;
    }
    if (b.dataset.out) {
      var want = b.dataset.out, sp = audio && audio.output && audio.output.speaker;
      if (want === 'bt' && !sp) {                          // hoparlör yok: önce eşleştirme
        audio = audio || {}; audio.output = Object.assign({}, audio.output, { preferred: 'bt' }); render();
        return;
      }
      api('/api/audio/output', { output: want }).then(function (v) { audio = v; render(); })
        .catch(function (err) { if (window.showToast) showToast(tr(err.message), 3200); });
      return;
    }
    if (b.dataset.go) {                                     // ayar sayfasına geç; altta "Kuruluma dön"
      hide();
      if (window.showView) showView(b.dataset.go);
      ret.textContent = tr('Kuruluma dön');
      ret.classList.add('on');
    }
  });
  ret.addEventListener('click', function () { show(); });
  document.addEventListener('langchange', function () { if (open) render(); if (ret.classList.contains('on')) ret.textContent = tr('Kuruluma dön'); });
  if (window.Live) {
    Live.on('bt', function () { if (open && STEPS[step] === 'audio') load(); });
    Live.on('wifi', function () { if (open && STEPS[step] === 'net') load(); });
  }

  window.SetupWizard = { open: function () { step = 0; show(); } };
  var again = document.querySelector('#view-screensettings #setupAgain');
  if (again) again.addEventListener('click', function () { window.SetupWizard.open(); });
  // ilk açılış: kurulum yapılmamışsa arayüz yerleşince aç
  setTimeout(function () {
    api('/api/settings/general').then(function (g) { general = g; if (g.setup_done === false) { step = 0; show(); } }).catch(function () {});
  }, 1500);
})();
