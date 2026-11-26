/* Web Radyo ve Müzik Çalar listesi: dizilim seçimi (liste | ızgara | kapak akışı). Izgara, Video listesindeki gibi kartlar:
   büyük kapak / logo, altında ad ve sanatçı / tür. Seçim bu ekranda saklanır (localStorage, sayfa başına).
   Web Radyo'da "Sırala" açıkken liste dizilimine döner (sürükleme satırla yapılır); Müzik'te ızgarada kaydırıp silme kapalı. */
(function () {
  var PAGES = [
    { view: 'view-webradio', key: 'mh_layout_webradio', accent: '#5B9BD9' },
    { view: 'view-music', key: 'mh_layout_music', accent: 'var(--accent)' },
  ];
  var LIST_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1.2" fill="currentColor"/><circle cx="3.5" cy="12" r="1.2" fill="currentColor"/><circle cx="3.5" cy="18" r="1.2" fill="currentColor"/></svg>';
  var GRID_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/></svg>';
  var FLOW_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="8" y="4" width="8" height="14" rx="1.5"/><path d="M5.5 6.5L3 7.5v8l2.5 1M18.5 6.5l2.5 1v8l-2.5 1"/><path d="M9 21h6" stroke-linecap="round"/></svg>';

  var css = '.ll-seg { display: inline-flex; padding: 3px; gap: 3px; border-radius: 12px; border: 1px solid #3A3A42; flex: none; }' +
    '.ll-seg button { width: 50px; height: 40px; border: none; border-radius: 9px; background: transparent; color: #8C8C93;' +
    '  display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; }' +
    '.ll-seg button.on { background: #F5F4F1; color: #0B0B0D; }';
  PAGES.forEach(function (p) {
    var g = '#' + p.view + ' .queue-panel:not(.sorting) .queue-list.grid';
    css +=
      g + ' { display: grid !important; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 18px; align-content: start; }' +
      g + ' > .q-swipe { overflow: visible; }' +
      g + ' .queue-empty { grid-column: 1 / -1; }' +
      g + ' .q-del { display: none !important; }' +
      g + ' .queue-item { position: relative; flex-direction: column; align-items: stretch; gap: 10px; padding: 10px; border-radius: 16px;' +
      '  transform: none !important; min-width: 0; }' +
      g + ' .queue-item.playing { background: color-mix(in srgb, ' + p.accent + ' 14%, transparent); box-shadow: inset 0 0 0 2px color-mix(in srgb, ' + p.accent + ' 55%, transparent); }' +
      g + ' .q-index, ' + g + ' .q-handle, ' + g + ' .eq-bars, ' + g + ' .q-live-pill { display: none !important; }' +
      g + ' .q-thumb { width: 100% !important; height: auto !important; aspect-ratio: 1; border-radius: 12px; font-size: 44px; flex: none; }' +
      g + ' .q-info { width: 100%; min-width: 0; gap: 4px; }' +
      g + ' .q-title { font-size: 17px !important; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      g + ' .q-artist { font-size: 14px !important; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      // süre / biçim: kapağın sol üstünde; kalp: sağ üstünde
      g + ' .q-dur { position: absolute; top: 18px; left: 18px; padding: 3px 8px; border-radius: 7px; background: rgba(0,0,0,.66);' +
      '  color: #fff; font-size: 13px !important; line-height: 1.3; }' +
      g + ' .q-dur:empty { display: none; }' +
      g + ' .q-fav-btn { position: absolute; top: 14px; right: 14px; width: 40px; height: 40px; border-radius: 50%; background: rgba(0,0,0,.55); }' +
      // çalan: kapağın altında küçük ekolayzır
      (p.view === 'view-music' ? '' : g + ' .queue-item.playing .eq-bars { display: flex !important; position: absolute; left: 18px; bottom: 74px; height: 22px;' +
      '  padding: 4px 6px; border-radius: 7px; background: rgba(0,0,0,.6); }');
  });
  // arama kutusu başlığın altında kendi satırında (üst satır sıkışmasın)
  css += '#view-webradio .queue-header, #view-music .queue-header { flex-wrap: wrap; row-gap: 14px; }' +
    '#view-webradio .queue-header .queue-search, #view-music .queue-header .queue-search { order: 10; flex: 1 1 100%; max-width: none; }';
  // kapağı olmayan şarkı: STM.audio logosu (liste ve ızgara; kapak resmi yüklenirse üstünü örter)
  css += '#view-music .queue-item .q-thumb { background: #030616 url("icons/brand/stm-audio-cover.svg") center/cover no-repeat; }';
  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  PAGES.forEach(function (p) {
    var view = document.getElementById(p.view);
    var list = view && view.querySelector('#queueList');
    var count = view && view.querySelector('#queueCount');
    if (!list || !count) return;
    var mode = 'list';
    try { mode = localStorage.getItem(p.key) || 'list'; } catch (e) { /* yok */ }
    if (['list', 'grid', 'flow'].indexOf(mode) < 0) mode = 'list';
    var seg = document.createElement('div');
    seg.className = 'll-seg';
    seg.innerHTML = '<button data-m="list" aria-label="Liste">' + LIST_SVG + '</button><button data-m="grid" aria-label="Izgara">' + GRID_SVG + '</button>' +
      '<button data-m="flow" aria-label="Kapak akışı">' + FLOW_SVG + '</button>';
    count.before(seg);
    var flow = window.CoverFlow ? CoverFlow.attach(view, list, p) : null;
    function apply(m) {
      mode = m;
      list.classList.toggle('grid', m === 'grid');
      if (flow) flow.setOn(m === 'flow');
      seg.querySelectorAll('button').forEach(function (b) { b.classList.toggle('on', b.dataset.m === m); });
      try { localStorage.setItem(p.key, m); } catch (e) { /* yok */ }
    }
    seg.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-m]');
      if (b) { e.stopPropagation(); apply(b.dataset.m); }
    });
    apply(mode);
  });
})();
