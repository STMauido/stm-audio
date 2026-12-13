/* Kumanda tuşlarının ekrandaki karşılıkları (backend remote.py "remote" olayı gönderir).
   - Gezinme: yön tuşları turuncu odak çerçevesini yöndeki en yakın öğeye taşır, Tamam o öğeye "dokunur".
     Neyin içinde gezinileceği sayfaya göre: açık liste / pencere varsa onun öğeleri; web radyoda favori şeridi;
     ana ekranda uygulama kutucukları; diğer sayfalarda görünen düğmeler.
   - Liste: sayfanın listesini (istasyonlar, sıradakiler, oynatma listesi) açar / kapatır.
   - Geri: önce açık liste / pencereyi kapatır; sonra ayar alt sayfalarından Ayarlar menüsüne, diğerlerinden ana sayfaya.
   - Ana sayfa, sayfa kısayolları, rakamla istasyon seçerken büyük rakam. */
(function () {
  var style = document.createElement('style');
  style.textContent =
    '#remote-toast { position: absolute; left: 50%; top: 42%; transform: translate(-50%, -50%) scale(.96); z-index: 960;' +
    '  padding: 18px 34px; border-radius: 22px; background: rgba(12,12,16,.88); border: 1px solid rgba(255,255,255,.14);' +
    '  color: #F5F4F1; font: 500 26px "IBM Plex Sans", system-ui, sans-serif; opacity: 0; pointer-events: none;' +
    '  transition: opacity .2s ease, transform .2s ease; box-shadow: 0 20px 60px rgba(0,0,0,.6); text-align: center; }' +
    '#remote-toast.show { opacity: 1; transform: translate(-50%, -50%) scale(1); }' +
    '#remote-toast .big { display: block; font: 600 96px "Space Grotesk", sans-serif; line-height: 1; }' +
    '#remote-toast .small { display: block; font-size: 18px; opacity: .7; margin-top: 8px; }' +
    // kumanda odağı
    // çerçeve öğenin İÇİNE çizilir: düğmeyle aynı genişlikte, listede kenarlardan kesilmez
    '.rm-focus { outline: none !important; box-shadow: inset 0 0 0 3px var(--accent) !important;' +
    '  background-color: rgba(var(--accent-rgb),.12) !important; }';
  document.head.appendChild(style);
  var toast = document.createElement('div');
  toast.id = 'remote-toast';
  document.body.appendChild(toast);
  var timer = null;
  function show(html, ms) {
    toast.innerHTML = html;
    toast.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(function () { toast.classList.remove('show'); }, ms || 1600);
  }

  window.showToast = function (text, ms) { show(text, ms || 2200); };   // diğer ekranlar da kullanır

  var SETTINGS_PAGES = ['wifi', 'bluetooth', 'screensettings', 'clocksettings', 'spectrum', 'storage', 'systeminfo',
    'audiosettings', 'remote', 'keyboard'];
  function activeView() { return document.querySelector('.view.active'); }
  function current() { var v = activeView(); return v ? v.id.replace('view-', '') : null; }
  function closeOverlays() {
    var was = (window.Viz && window.Viz.isOpen()) || (window.Saver && window.Saver.isOpen());
    if (window.Viz) window.Viz.hide();
    if (window.Saver) window.Saver.hide();
    if (window.OSK) window.OSK.close();
    return was;
  }

  // ---------------------------------------------------------------- odak / gezinme
  var focused = null;
  function visible(el) {
    if (!el || el.disabled) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && el.offsetParent !== null;
  }
  // şu an gezinilecek öğeler (en üstteki bağlama göre)
  function candidates() {
    var v = activeView();
    if (!v) return [];
    var sel;
    var osk = document.getElementById('osk');
    if (osk && osk.classList.contains('open')) {
      // ekran klavyesi açık: tuşlar arasında gezin, Tamam o tuşa basar
      return Array.prototype.filter.call(osk.querySelectorAll('.kb-key, .kb-dismiss'), visible);
    }
    if (v.querySelector('.modal-overlay.open')) {
      sel = '.modal-overlay.open .folder-row[data-path], .modal-overlay.open button';
    } else if (v.querySelector('.queue-panel.open')) {
      sel = '.queue-panel.open .queue-item, .queue-panel.open .video-card';     // sadece listenin satırları
    } else if (v.id === 'view-webradio') {
      sel = '#favoritesStrip .fav-preset';
    } else if (v.id === 'view-home') {
      sel = '.app-tile';
    } else if (v.id === 'view-settingsmenu') {
      sel = '.menu-tile';
    } else {
      sel = 'button, .fn-cell, .tz-row, .folder-row, input[type=checkbox]';
    }
    return Array.prototype.filter.call(v.querySelectorAll(sel), function (el) {
      if (el.matches('input[type=checkbox]')) return visible(el.closest('label') || el);
      return visible(el);
    });
  }
  function setFocus(el) {
    if (focused) focused.classList.remove('rm-focus');
    focused = el;
    if (!el) return;
    var target = el.matches('input[type=checkbox]') ? (el.closest('label') || el) : el;
    target.classList.add('rm-focus');
    if (target !== el) focused = target, target.__input = el;
    try { target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }); } catch (e) { /* eski tarayıcı */ }
  }
  function startItem(list) {
    // ilk odak: seçili / çalan öğe varsa o, yoksa ilki
    return list.find(function (el) { return el.matches('.active, .playing, .current'); }) || list[0];
  }
  // yöndeki en yakın öğe (ana yönde uzaklık + yan kayma cezası)
  function neighbour(list, from, dir) {
    var a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    var best = null, bestScore = Infinity;
    list.forEach(function (el) {
      if (el === from) return;
      var b = el.getBoundingClientRect(), bx = b.left + b.width / 2, by = b.top + b.height / 2;
      var dx = bx - ax, dy = by - ay, main, side;
      if (dir === 'left') { main = -dx; side = Math.abs(dy); }
      else if (dir === 'right') { main = dx; side = Math.abs(dy); }
      else if (dir === 'up') { main = -dy; side = Math.abs(dx); }
      else { main = dy; side = Math.abs(dx); }
      if (main <= 4) return;
      var score = main + side * 2.5;
      if (score < bestScore) { bestScore = score; best = el; }
    });
    return best;
  }
  function nav(key) {
    if (closeOverlays()) return;                        // spektrum / ekran koruyucu açıktı: sadece kapat
    if (key === 'list') return toggleList();
    if (key === 'favorites') return openFavorites();
    var list = candidates();
    // şarkı / istasyon listesi dikeydir: sol-sağ bir şey yapmaz (video listesi ızgara: dört yön)
    var v = activeView();
    if ((key === 'left' || key === 'right') && v && v.querySelector('.queue-panel.open .queue-item')) return;
    if (!list.length) return;
    if (!focused || list.indexOf(focused) < 0 || !document.body.contains(focused)) {
      setFocus(startItem(list));
      if (key !== 'ok') return;                         // ilk basış sadece odağı gösterir
    }
    if (key === 'ok') {
      var el = focused.__input || focused;
      if (el.matches('.kb-key[data-action="backspace"]')) {
        el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
        return;
      }
      el.click();
      // tıklamadan sonra liste yenilenebilir: odak kaybolmasın diye kısa süre sonra tazele
      setTimeout(function () { var l = candidates(); if (focused && l.indexOf(focused) < 0) setFocus(null); }, 400);
      return;
    }
    var next = neighbour(list, focused, key);
    // listenin başında / sonunda: sol/sağda ve yukarı/aşağıda başa sar
    if (!next) next = (key === 'right' || key === 'down') ? list[0] : list[list.length - 1];
    setFocus(next);
  }
  function toggleList() {
    var v = activeView();
    if (!v) return;
    var panel = v.querySelector('.queue-panel');
    if (panel && panel.classList.contains('open')) {
      var hide = v.querySelector('#hideQueueBtn');
      if (hide) hide.click(); else panel.classList.remove('open');
    } else {
      var btn = v.querySelector('#queueBtn, #playlistBtn');
      if (btn) btn.click(); else return;
      var all = v.querySelector('#tabAll');           // Liste tuşu: her zaman "Tümü" (Favoriler tuşu ayrı)
      if (all) all.click();
    }
    setFocus(null);
    setTimeout(function () { var l = candidates(); if (l.length) setFocus(startItem(l)); }, 350);
  }
  // Favoriler tuşu: sayfanın listesini Favoriler sekmesiyle aç (web radyo / MP3); başka sayfadaysa web radyonun favorileri
  function openFavorites() {
    var v = activeView();
    if (!v || !v.querySelector('#tabFavorites')) {
      showView('webradio');
      setTimeout(openFavorites, 450);
      return;
    }
    var panel = v.querySelector('.queue-panel');
    if (panel && !panel.classList.contains('open')) {
      var btn = v.querySelector('#queueBtn, #playlistBtn');
      if (btn) btn.click();
    }
    v.querySelector('#tabFavorites').click();
    setFocus(null);
    setTimeout(function () { var l = candidates(); if (l.length) setFocus(startItem(l)); }, 350);
  }
  function back() {
    closeOverlays();
    var v = activeView();
    var modal = v && v.querySelector('.modal-overlay.open');
    if (modal) { modal.classList.remove('open'); setFocus(null); return; }
    var panel = v && v.querySelector('.queue-panel.open');
    if (panel) { toggleList(); return; }
    setFocus(null);
    showView(SETTINGS_PAGES.indexOf(current()) >= 0 ? 'settingsmenu' : 'home');
  }
  // ekrana dokunulunca kumanda odağı kaybolur; sayfa değişince de
  document.addEventListener('pointerdown', function (e) { if (e.isTrusted) setFocus(null); }, true);
  new MutationObserver(function () {
    var v = activeView();
    if (focused && (!v || !v.contains(focused))) setFocus(null);
  })
    .observe(document.body, { attributes: true, subtree: true, attributeFilter: ['class'] });

  // ---------------------------------------------------------------- arama tuşu
  // Web Radyo / MP3 / Video: listeyi aç, arama kutusunu seç (klavye kendiliğinden açılır); diğer sayfalarda Web Radyo
  function search() {
    // klavye zaten açıksa Arama tuşu onu kapatır (sonuçlarda gezinmek için); kapatıp yeniden açmaz
    if (window.OSK && window.OSK.isOpen()) {
      window.OSK.close();
      if (document.activeElement) document.activeElement.blur();
      return;
    }
    closeOverlays();
    var v = activeView();
    var input = v && v.querySelector('#queueSearchInput');
    if (!input) { showView('webradio'); setTimeout(search, 450); return; }
    var panel = v.querySelector('.queue-panel');
    if (panel && !panel.classList.contains('open')) {
      var btn = v.querySelector('#queueBtn, #playlistBtn');
      if (btn) btn.click();
    }
    setTimeout(function () { input.focus(); setFocus(null); }, 350);
  }

  // ---------------------------------------------------------------- rakamlarla yazma (eski telefon usulü)
  var T9 = { '1': '.,?!1', '2': 'abcç2', '3': 'def3', '4': 'ghığ4', '5': 'jkl5', '6': 'mnoö6', '7': 'pqrsş7',
    '8': 'tuvü8', '9': 'wxyz9', '0': ' 0' };
  var t9 = { key: null, idx: 0, at: 0 };
  function t9Type(d) {
    if (!window.OSK || !window.OSK.isOpen()) return;
    var set = T9[d]; if (!set) return;
    var now = Date.now(), again = d === t9.key && now - t9.at < 1100;
    t9.idx = again ? (t9.idx + 1) % set.length : 0;
    t9.key = d; t9.at = now;
    window.OSK.type(set[t9.idx], again);
  }
  // klavye açık mı: backend rakamları istasyon seçimi yerine yazmaya yönlendirsin
  var typing = null;
  setInterval(function () {
    var on = !!(window.OSK && window.OSK.isOpen());
    if (on === typing) return;
    typing = on;
    fetch('/api/remote/typing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: on }) })
      .catch(function () {});
  }, 400);

  // ---------------------------------------------------------------- alttan çekme hareketi (backend/edge_gesture.py)
  // Açık sayfa ekranın ortasına doğru küçülüp kaybolur, arkadan ana ekran gelir. Uygulama penceresi açıksa backend
  // kapatmadan önce ekran görüntüsünü verir: görüntü önde gösterilir, pencere kapanınca ("homefx-go") küçülür.
  var FX = { duration: 340, easing: 'cubic-bezier(.4,0,.2,1)' };
  var SHRINK = [{ transform: 'scale(1)', opacity: 1, borderRadius: '0px' },
                { transform: 'scale(.4)', opacity: 0, borderRadius: '40px' }];
  var snapImg = null, snapTimer = null;
  function homeFxGo() {
    clearTimeout(snapTimer);
    var img = snapImg;
    snapImg = null;
    if (!img) return;
    var a = img.animate(SHRINK, Object.assign({ fill: 'forwards' }, FX));
    a.onfinish = function () { img.remove(); };
  }
  function homeFx(e) {
    if (e.fx === 'snap' && e.src) {
      var img = new Image();
      img.src = e.src;
      img.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:2147483000;pointer-events:none;' +
        'box-shadow:0 20px 60px rgba(0,0,0,.6);';
      (img.decode ? img.decode() : Promise.resolve()).then(function () {
        if (snapImg) snapImg.remove();
        document.body.appendChild(img);
        snapImg = img;
        showView('home');
        snapTimer = setTimeout(homeFxGo, 2500);          // "pencere kapandı" haberi gelmezse de küçül
      }).catch(function () { showView('home'); });
      return;
    }
    var v = document.querySelector('.view.active');
    if (!v || v.id === 'view-home') { showView('home'); return; }
    var a = v.animate(SHRINK, Object.assign({ fill: 'forwards' }, FX));
    a.onfinish = function () { showView('home'); setTimeout(function () { a.cancel(); }, 500); };
  }

  Live.on('remote', function (e) {
    if (window.REMOTE) return;                        // kumanda tuşlarını yalnız cihazın ekranı işler (iki kez çalışmasın)
    if (!e || !e.action || e.__seen) return;
    e.__seen = true;                                  // Live.on son olayı yeniden çağırabilir: bir kez işle
    // Spektrum tuşu: spektrum + tema seçici; spektrum açıkken yön / Tamam / Geri temayı seçer (app/viz.js)
    if (e.action === 'spectrum') {
      if (window.Viz && !Viz.remoteSpectrum()) show(T('Çalan bir şey yok'), 1800);
      return;
    }
    if (window.Viz && Viz.isOpen() && (e.action === 'nav' || e.action === 'back') && Viz.remoteKey(e.action === 'back' ? 'back' : e.key)) return;
    if (e.action === 'nav') nav(e.key);
    else if (e.action === 'search') search();
    else if (e.action === 't9') t9Type(e.digit);
    else if (e.action === 'home') {
      closeOverlays(); setFocus(null);
      if (e.fx && Math.abs(Date.now() / 1000 - (e.t || 0)) < 5) homeFx(e); else showView('home');
    }
    else if (e.action === 'homefx-go') homeFxGo();
    else if (e.action === 'back') { if (window.OSK && window.OSK.isOpen()) window.OSK.erase(); else back(); }   // klavye açıkken Geri = sil
    else if (e.action === 'view') { closeOverlays(); setFocus(null); showView(e.view); }
    else if (e.action === 'digits') show('<span class="big">' + e.value + '</span><span class="small">istasyon</span>', 2200);
    else if (e.action === 'toast') {
      // cihazda emoji yazı tipi yok: simgeler SVG olarak çizilir
      var MOON = '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-6px;margin-right:10px"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
      var box = document.createElement('span'); box.textContent = e.text;
      show((e.icon === 'moon' ? MOON : '') + box.innerHTML, 2000);
    }
  });
})();
