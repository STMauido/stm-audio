/* Kapak akışı (Web Radyo ve Müzik Çalar listesi, app/list-layout.js'deki 3. dizilim): kapaklar 3B dizilir, ortadaki büyük;
   yanlara kaydırarak ya da oklarla gezilir, ortadakine dokununca çalar. Alttaki kaydırıcı listede hızlı gezdirir; tutarken
   parmağın üstünde o satırın baş harfi görünür. Veri listenin kendi satırlarından (.queue-item) okunur: dokunuş o satıra
   iletilir, yani çalma / seçme mantığı listeyle aynı kalır. Görünürde yalnız ortadakinin iki yanındaki ~6 kapak çizilir. */
(function () {
  var SPAN = 8;                                   // ortadakinin her yanında çizilen kapak
  var css =
    '.llf { position: relative; flex: 1; min-height: 0; display: none; flex-direction: column; overflow: hidden; user-select: none; -webkit-user-select: none; }' +
    '.queue-panel.llf-on:not(.sorting):not(.selmode) .llf { display: flex; }' +
    '.queue-panel.llf-on:not(.sorting):not(.selmode) #queueList { display: none !important; }' +
    '.llf-stage { position: relative; flex: 1; min-height: 0; perspective: 900px; perspective-origin: 50% 40%; touch-action: none; }' +
    '.llf-card { position: absolute; left: 50%; top: 0; border-radius: 10px; background: #18181d center / cover no-repeat;' +
    '  transition: transform .38s cubic-bezier(.2,.75,.25,1), filter .38s; will-change: transform;' +
    '  -webkit-box-reflect: below 3px linear-gradient(transparent 64%, rgba(255,255,255,.26));' +
    '  box-shadow: 0 16px 36px rgba(0,0,0,.55); display: flex; align-items: center; justify-content: center;' +
    '  color: #fff; font: 700 54px "IBM Plex Sans", sans-serif; overflow: hidden; }' +
    '.llf.drag .llf-card { transition: none; }' +
    '.llf-card.side { filter: brightness(.55); }' +
    '.llf-card .llf-play { position: absolute; right: 12px; bottom: 12px; width: 56px; height: 56px; border-radius: 50%; background: rgba(0,0,0,.62);' +
    '  display: none; align-items: center; justify-content: center; box-shadow: 0 4px 14px rgba(0,0,0,.4); }' +
    '.llf-card.center .llf-play { display: flex; }' +
    '.llf-card.playing.center .llf-play { background: var(--llf-accent); }' +
    // favori kalbi: yalnız ortadaki kapağın sağ üstünde; dokununca çalmaz, listedeki satırın kalp düğmesine iletilir
    '.llf-card .llf-fav { position: absolute; right: 12px; top: 12px; width: 56px; height: 56px; border-radius: 50%; border: none; padding: 0;' +
    '  background: rgba(0,0,0,.62); color: #fff; display: none; align-items: center; justify-content: center; box-shadow: 0 4px 14px rgba(0,0,0,.4); z-index: 2; }' +
    '.llf-card.center .llf-fav { display: flex; }' +
    '.llf-fav svg { width: 28px; height: 28px; fill: none; }' +
    '.llf-fav.on { color: var(--llf-accent); }' +
    '.llf-fav.on svg { fill: var(--llf-accent); }' +
    '.llf-fav:active { scale: .86; }' +
    // buzlu cam: arkadaki kapaklar bulanık görünür, ince açık kenar çizgisi
    '.llf-nav { position: absolute; top: 0; width: 76px; height: 200px; border-radius: 38px; border: 1.5px solid rgba(255,255,255,.32);' +
    '  background: rgba(255,255,255,.12); -webkit-backdrop-filter: blur(14px) saturate(1.3); backdrop-filter: blur(14px) saturate(1.3);' +
    '  box-shadow: inset 0 1px 0 rgba(255,255,255,.25), 0 8px 22px rgba(0,0,0,.35);' +
    '  color: var(--llf-accent); display: flex; align-items: center; justify-content: center; z-index: 200; padding: 0; }' +
    '.llf-nav:active { background: rgba(255,255,255,.24); border-color: rgba(255,255,255,.5); }' +
    '.llf-nav.prev { left: 4px; } .llf-nav.next { right: 4px; } .llf-nav svg { width: 40px; height: 40px; }' +
    '.llf-meta { flex: none; text-align: center; padding: 6px 70px 0; min-height: 62px; }' +
    '.llf-title { font: 700 23px "IBM Plex Sans", sans-serif; color: #F5F4F1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '.llf-sub { font-size: 17px; color: #9A9AA2; margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '.llf-bar { flex: none; position: relative; display: flex; align-items: center; gap: 18px; padding: 10px 14px 8px 20px; }' +
    '.llf-range { flex: 1; -webkit-appearance: none; appearance: none; height: 44px; background: transparent; margin: 0; --p: 0%; }' +
    '.llf-range::-webkit-slider-runnable-track { height: 4px; border-radius: 2px;' +
    '  background: linear-gradient(to right, var(--llf-accent) var(--p), #3A3A42 var(--p)); }' +
    '.llf-range::-webkit-slider-thumb { -webkit-appearance: none; width: 26px; height: 26px; margin-top: -11px; border-radius: 50%; background: var(--llf-accent);' +
    '  box-shadow: 0 2px 8px rgba(0,0,0,.5); }' +
    '.llf-count { flex: none; font: 500 16px "IBM Plex Mono", monospace; color: #8C8C93; min-width: 92px; text-align: right; }' +
    '.llf-bubble { position: absolute; bottom: 52px; width: 70px; height: 70px; margin-left: -35px; border-radius: 50% 50% 50% 8px; transform: rotate(-45deg);' +
    '  background: var(--llf-accent); color: #111; display: none; align-items: center; justify-content: center;' +
    '  box-shadow: 0 8px 22px rgba(0,0,0,.5); pointer-events: none; z-index: 300; }' +
    '.llf-bubble span { transform: rotate(45deg); font: 700 34px "IBM Plex Sans", sans-serif; }' +
    '.llf.scrub .llf-bubble { display: flex; }' +
    // dokunuş geri bildirimi: basılıyken kapak içeri çöker, bırakınca yaylanır ve tema renginde parlar (scale: konumu bozmaz)
    '.llf-card { transition: transform .38s cubic-bezier(.2,.75,.25,1), filter .38s, scale .12s ease; }' +
    '.llf-card.press { scale: .93; }' +
    '.llf-card.tap { animation: llfTap .55s cubic-bezier(.3,1.5,.5,1); }' +
    '@keyframes llfTap { 0% { scale: .93; } 45% { scale: 1.05; } 100% { scale: 1; } }' +
    // parlama kapağın içinde (3B katmanda dışa çizilen gölge görünmüyor): tema renginde halka + kısa beyaz ışık
    '.llf-card::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0;' +
    '  box-shadow: inset 0 0 0 5px var(--llf-accent), inset 0 0 40px color-mix(in srgb, var(--llf-accent) 70%, transparent); background: rgba(255,255,255,.28); }' +
    '.llf-card.tap::after { animation: llfFlash .6s ease-out; }' +
    '@keyframes llfFlash { 0% { opacity: 0; } 25% { opacity: 1; } 100% { opacity: 0; } }' +
    '.llf-card.tap .llf-play { animation: llfPlay .55s ease; background: var(--llf-accent); }' +
    '@keyframes llfPlay { 40% { transform: scale(1.35); } }' +
    '.llf-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #8C8C93; font-size: 19px; }';
  var st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  var PLAY = '<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff"><path d="M8 5.5v13l11-6.5z"/></svg>';
  var ARROW = function (d) { return '<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>'; };

  function itemData(el) {
    var th = el.querySelector('.q-thumb'), img = th && th.querySelector('img'), bg = th ? th.style.background || th.style.backgroundImage : '';
    var url = img && img.getAttribute('src') || ((/url\(['"]?([^'")]+)['"]?\)/.exec(bg) || [])[1] || '');
    var t = el.querySelector('.q-title'), a = el.querySelector('.q-artist'), fb = el.querySelector('.q-fav-btn:not(.q-dl)');
    if (fb && getComputedStyle(fb).display === 'none') fb = null;      // DLNA'da kalp gizli: kapakta da olmasın
    return { favBtn: fb, fav: !!fb && fb.classList.contains('favorited'), el: el, title: t ? t.textContent.trim() : '', sub: a ? a.textContent.trim() : '', url: url,
      text: th && !url ? th.textContent.trim() : '', color: th && !url ? getComputedStyle(th).backgroundColor : '', playing: el.classList.contains('playing') };
  }
  function letter(s) {
    var c = (s || '').trim().charAt(0);
    return c ? c.toLocaleUpperCase('tr') : '#';
  }

  function attach(view, list, page) {
    var panel = list.closest('.queue-panel') || list.parentElement;
    var box = document.createElement('div');
    box.className = 'llf';
    box.style.setProperty('--llf-accent', page.accent);
    box.innerHTML = '<div class="llf-stage"><button class="llf-nav prev" aria-label="Önceki">' + ARROW('M15 5l-7 7 7 7') + '</button>' +
      '<button class="llf-nav next" aria-label="Sonraki">' + ARROW('M9 5l7 7-7 7') + '</button><div class="llf-empty" hidden></div></div>' +
      '<div class="llf-meta"><div class="llf-title no-i18n"></div><div class="llf-sub no-i18n"></div></div>' +
      '<div class="llf-bar"><input class="llf-range" type="range" min="0" max="0" value="0" step="1"><span class="llf-count no-i18n">0 / 0</span>' +
      '<div class="llf-bubble"><span class="no-i18n"></span></div></div>';
    list.after(box);
    var stage = box.querySelector('.llf-stage'), range = box.querySelector('.llf-range'), count = box.querySelector('.llf-count');
    var bubble = box.querySelector('.llf-bubble'), bubbleT = bubble.querySelector('span'), empty = box.querySelector('.llf-empty');
    var titleEl = box.querySelector('.llf-title'), subEl = box.querySelector('.llf-sub');
    var items = [], cur = 0, frac = 0, on = false, cards = {}, S = 200, top = 10, busy = 0, playingKey = null;

    function size() {
      var w = stage.clientWidth, h = stage.clientHeight;
      S = Math.max(80, Math.min(h * 0.66, w * 0.30));
      top = Math.max(4, (h - S * 1.22) / 2);
      var nh = Math.round(S * 0.72);                   // oklar dikey: kapağın yaklaşık dörtte üçü boyunda, ortasına hizalı
      box.querySelectorAll('.llf-nav').forEach(function (b) { b.style.height = nh + 'px'; b.style.top = (top + S / 2 - nh / 2) + 'px'; });
    }
    function place(el, p) {
      // klasik kapak akışı: ortadaki düz ve önde; yandakiler ~72° dönmüş, birbirine yakın dizili. Ortadan yana geçerken
      // kapak dönerek (sayfa çevirir gibi) yer değiştirir: konum ve açı p ile sürekli değişir.
      var a = Math.min(Math.abs(p), 1), s = p < 0 ? -1 : 1, far = Math.max(0, Math.abs(p) - 1);
      var tx = s * (a * S * 0.60 + far * S * 0.17), ry = -s * a * 72, tz = S * 0.10 * (1 - a) - a * S * 0.35 - far * 6;
      el.style.transform = 'translateX(' + tx.toFixed(1) + 'px) translateZ(' + tz.toFixed(1) + 'px) rotateY(' + ry.toFixed(1) + 'deg)';
      el.style.zIndex = String(100 - Math.round(Math.abs(p) * 10));
      el.classList.toggle('center', Math.abs(p) < 0.5);
      el.classList.toggle('side', Math.abs(p) >= 0.5);
    }
    function card(i) {
      var c = cards[i];
      if (c) return c;
      var d = items[i];
      c = document.createElement('div');
      c.className = 'llf-card' + (d.playing ? ' playing' : '');
      c.dataset.i = i;
      c.style.width = c.style.height = S + 'px';
      c.style.marginLeft = (-S / 2) + 'px';
      c.style.top = top + 'px';
      if (d.url) c.style.backgroundImage = 'url("' + d.url.replace(/"/g, '%22') + '")';
      else if (page.view === 'view-music') c.style.backgroundImage = 'url("icons/brand/stm-audio-cover.svg")';
      else { c.textContent = d.text || letter(d.title); if (d.color) c.style.backgroundColor = d.color; }
      if (page.view === 'view-webradio' && d.url) c.style.backgroundColor = '#fff';
      var pl = document.createElement('div');
      pl.className = 'llf-play';
      pl.innerHTML = PLAY;
      c.appendChild(pl);
      if (d.favBtn) {
        var fv = document.createElement('button');
        fv.className = 'llf-fav' + (d.fav ? ' on' : '');
        fv.setAttribute('aria-label', 'Favori');
        fv.setAttribute('aria-pressed', String(d.fav));
        fv.innerHTML = d.favBtn.innerHTML;
        fv.addEventListener('click', function (e) {
          e.stopPropagation();
          fv.classList.toggle('on');
          d.favBtn.click();
        });
        c.appendChild(fv);
      }
      stage.appendChild(c);
      cards[i] = c;
      return c;
    }
    function render() {
      if (!on) return;
      var n = items.length;
      empty.hidden = n > 0;
      if (!n) {
        Object.keys(cards).forEach(function (k) { cards[k].remove(); delete cards[k]; });
        empty.textContent = (list.querySelector('.queue-empty') || {}).textContent || (window.T ? T('Liste boş') : 'Liste boş');
        titleEl.textContent = subEl.textContent = ''; count.textContent = '0 / 0'; range.max = 0;
        return;
      }
      cur = Math.max(0, Math.min(n - 1, cur));
      var pos = cur + frac, lo = Math.max(0, Math.floor(pos) - SPAN), hi = Math.min(n - 1, Math.ceil(pos) + SPAN);
      Object.keys(cards).forEach(function (k) { if (k < lo || k > hi) { cards[k].remove(); delete cards[k]; } });
      for (var i = lo; i <= hi; i++) place(card(i), i - pos);
      var d = items[Math.max(0, Math.min(n - 1, Math.round(pos)))];
      titleEl.textContent = d.title; subEl.textContent = d.sub;
      count.textContent = (Math.round(pos) + 1) + ' / ' + n;
      range.max = n - 1;
      if (!box.classList.contains('scrub')) range.value = Math.round(pos);
      range.style.setProperty('--p', (n > 1 ? range.value / (n - 1) * 100 : 0) + '%');
    }
    function rebuild() {
      Object.keys(cards).forEach(function (k) { cards[k].remove(); delete cards[k]; });
      size();
      render();
    }
    function load(follow) {
      var els = Array.prototype.slice.call(list.querySelectorAll('.queue-item'));
      var old = items[cur] && items[cur].title;
      items = els.map(itemData);
      var pk = null;
      items.forEach(function (d, i) { if (d.playing) pk = i; });
      if (follow || (pk !== null && pk !== playingKey && !busy)) { if (pk !== null) cur = pk; }
      else if (old) { var k = items.findIndex(function (d) { return d.title === old; }); if (k >= 0) cur = k; }
      playingKey = pk;
      rebuild();
    }
    var lt = null;
    new MutationObserver(function () { clearTimeout(lt); lt = setTimeout(function () { if (on) load(false); }, 150); })
      .observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    if (window.ResizeObserver) new ResizeObserver(function () { if (on) rebuild(); }).observe(stage);

    function go(i) { cur = Math.max(0, Math.min(items.length - 1, i)); frac = 0; render(); }
    box.querySelector('.prev').addEventListener('click', function (e) { e.stopPropagation(); go(cur - 1); });
    box.querySelector('.next').addEventListener('click', function (e) { e.stopPropagation(); go(cur + 1); });

    // sürükleme: kapaklar parmağı izler; kısa dokunuş: ortadakine -> çal, yandakine -> ortaya getir
    var drag = null;
    stage.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.llf-nav, .llf-fav') || !items.length) return;
      drag = { id: e.pointerId, x: e.clientX, moved: false, t: performance.now() };
      var pc = e.target.closest('.llf-card');
      if (pc && +pc.dataset.i === cur) { pc.classList.add('press'); drag.card = pc; }
      busy++;
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* yok */ }
    });
    stage.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 10) return;
      drag.moved = true;
      if (drag.card) drag.card.classList.remove('press');
      box.classList.add('drag');
      frac = Math.max(-cur, Math.min(items.length - 1 - cur, -dx / (S * 0.5)));
      render();
    });
    function end(e) {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      var d = drag; drag = null; busy = Math.max(0, busy - 1);
      if (d.card) d.card.classList.remove('press');
      box.classList.remove('drag');
      if (d.moved) {
        var v = frac / Math.max(1, (performance.now() - d.t) / 1000);      // hızlı fiske biraz daha ileri götürür
        go(Math.round(cur + frac + Math.max(-4, Math.min(4, v * 0.25))));
        return;
      }
      var c = e && document.elementFromPoint(e.clientX, e.clientY), cd = c && c.closest('.llf-card');
      if (!cd) return;
      var i = +cd.dataset.i;
      if (i === cur && items[i]) {                                           // listenin kendi dokunuşu: çal
        cd.classList.remove('tap'); void cd.offsetWidth; cd.classList.add('tap');
        setTimeout(function () { cd.classList.remove('tap'); }, 600);
        items[i].el.click();
      }
      else go(i);
    }
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', function () { if (drag) { if (drag.card) drag.card.classList.remove('press'); drag = null; busy = Math.max(0, busy - 1); box.classList.remove('drag'); frac = 0; render(); } });

    // kaydırıcı: tutarken baş harf balonu parmağın üstünde
    function bubbleAt() {
      var n = items.length, r = range.getBoundingClientRect(), br = box.querySelector('.llf-bar').getBoundingClientRect();
      var t = n > 1 ? range.value / (n - 1) : 0;
      bubble.style.left = (r.left - br.left + 13 + t * (r.width - 26)) + 'px';
      bubbleT.textContent = items[+range.value] ? letter(items[+range.value].title) : '';
    }
    range.addEventListener('pointerdown', function () { busy++; box.classList.add('scrub'); bubbleAt(); });
    range.addEventListener('input', function () { cur = +range.value; frac = 0; render(); bubbleAt(); });
    function scrubEnd() { if (box.classList.contains('scrub')) { box.classList.remove('scrub'); busy = Math.max(0, busy - 1); render(); } }
    range.addEventListener('pointerup', scrubEnd);
    range.addEventListener('pointercancel', scrubEnd);
    range.addEventListener('change', scrubEnd);

    return {
      setOn: function (v) {
        on = !!v;
        panel.classList.toggle('llf-on', on);
        if (on) requestAnimationFrame(function () { load(true); });
      },
    };
  }
  window.CoverFlow = { attach: attach };
})();
