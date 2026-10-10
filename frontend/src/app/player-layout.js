// ---------------------------------------------------------------- çalar görünümü (Web Radyo + Müzik Çalar düzeni)
// Ayar: settings "music".player_layout — classic: kapak ortada, altında ilerleme çubuğu ve düğmeler (ilk tasarım) ·
// side: solda büyük kapak, sağda bilgi, biçim satırı, düğmeler ve en altta ilerleme çubuğu.
// Seçim: Genel Ayarlar > Oynatma > Çalar Görünümü kartı. Düzen yalnız CSS ile değişir (sayfaların DOM'u aynı kalır).
(function () {
  var music = document.querySelector('#view-music .screen'), radio = document.querySelector('#view-webradio .screen');
  var css = document.createElement('style');
  var M = '#view-music .lay-side', R = '#view-webradio .lay-side';
  css.textContent =
    // ---- Müzik Çalar: .top-row ve .progress "contents" olur; çocukları panelin ızgarasına doğrudan yerleşir
    M + ' .panel { width: 1160px; height: 468px; display: grid; grid-template-columns: 524px auto 1fr auto; grid-template-rows: 1fr auto auto auto; gap: 0; row-gap: 20px; align-items: center; }' +
    M + ' .top-row, ' + M + ' .progress, ' + M + ' .time-row { display: contents; }' +
    M + ' .art { grid-column: 1; grid-row: 1 / -1; width: 468px; height: 468px; }' +
    M + ' .info { grid-column: 2 / -1; grid-row: 1; align-self: start; min-width: 0; gap: 8px; padding-top: 6px; }' +
    M + ' .title { font-size: 46px; }' +
    M + ' .album { font-size: 24px; } ' + M + ' .artist { font-size: 21px; }' +
    M + ' .progress-top { grid-column: 2 / -1; grid-row: 2; display: flex; align-items: center; justify-content: flex-start; gap: 12px; }' +
    M + ' .progress-top:has(span:empty) { visibility: hidden; }' +
    M + ' .progress-top::before { content: ""; width: 34px; height: 34px; flex: none; border-radius: 50%; background: #F5F4F1 center / 62% no-repeat' +
    ' url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%230B0B0D\' stroke-width=\'2.4\' stroke-linecap=\'round\'%3E%3Cpath d=\'M2 12h3l2-7 4 14 3-10 2 6h6\'/%3E%3C/svg%3E"); }' +
    M + ' .progress-top span { font-size: 30px !important; color: var(--text) !important; font-family: "IBM Plex Sans", sans-serif; font-weight: 500; }' +
    M + ' .controls-row { grid-column: 2 / -1; grid-row: 3; width: auto; display: flex; align-items: center; justify-content: flex-start; gap: 14px; margin: 0; }' +
    M + ' .transport-center { order: -1; gap: 18px; margin-right: 10px; }' +
    M + ' .transport-center .icon-btn { width: 68px; height: 68px; } ' + M + ' .transport-center .icon-btn svg { width: 46px; height: 46px; }' +
    M + ' .play-big { width: 88px; height: 88px; } ' + M + ' .play-big svg { width: 42px; height: 42px; }' +
    M + ' .side-controls { width: auto; gap: 4px; } ' + M + ' .side-controls.end { gap: 4px; }' +
    M + ' .side-controls .icon-btn { width: 56px; height: 56px; }' +
    M + ' .toggle-btn::after, ' + M + ' #queueBtn::after { display: none; }' +          // düğme altı yazılar bu düzende yok
    M + ' #timeElapsed { grid-column: 2; grid-row: 4; padding-right: 16px; } ' + M + ' #timeTotal { grid-column: 4; grid-row: 4; padding-left: 16px; }' +
    M + ' .track { grid-column: 3; grid-row: 4; }' +
    // ---- Web Radyo
    R + ' .panel { width: 1160px; display: grid; grid-template-columns: 452px 1fr; grid-template-rows: 1fr auto; gap: 0; row-gap: 18px; align-items: center; }' +
    R + ' .top-row { display: contents; }' +
    R + ' .art { grid-column: 1; grid-row: 1 / -1; width: 396px; height: 396px; }' +
    R + ' .info-col { grid-column: 2; grid-row: 1; min-width: 0; }' +
    R + ' .title { font-size: 46px; }' +
    R + ' .controls-row { grid-column: 2; grid-row: 2; width: auto; justify-content: flex-start; gap: 14px; margin: 0; }' +
    R + ' .transport-center { order: -1; gap: 18px; margin-right: 10px; }' +
    R + ' .transport-center .icon-btn { width: 68px; height: 68px; } ' + R + ' .transport-center .icon-btn svg { width: 46px; height: 46px; }' +
    R + ' .play-big { width: 88px; height: 88px; } ' + R + ' .play-big svg { width: 42px; height: 42px; }' +
    R + ' .side-controls { width: auto; gap: 4px; }' +
    // ---- ayar kartı
    '#layoutCard .lo-row { display: flex; gap: 16px; margin-top: 6px; }' +
    '#layoutCard .lo-opt { flex: 1; padding: 14px 14px 12px; border-radius: 16px; border: 2px solid rgba(255,255,255,.10); background: #18181d; color: #fff;' +
    '  display: flex; flex-direction: column; align-items: center; gap: 12px; font: 600 20px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#layoutCard .lo-opt.on { border-color: #6FB1EC; background: #1d2530; }' +
    '#layoutCard .lo-pv { width: 100%; max-width: 330px; }';
  document.head.appendChild(css);

  var current = 'classic';
  function apply(v) {
    current = v === 'side' ? 'side' : 'classic';
    [music, radio].forEach(function (s) { if (s) s.classList.toggle('lay-side', current === 'side'); });
    document.querySelectorAll('#layoutCard .lo-opt').forEach(function (b) { b.classList.toggle('on', b.dataset.layout === current); });
    // kapak süsleri ve CD görseli kapağın yerine göre konumlanır: düzen değişince yeniden yerleşsinler
    window.dispatchEvent(new Event('player-layout'));
  }

  // küçük tel kafes önizlemeler
  function pv(kind) {
    var a = 'rgba(255,255,255,.85)', b = 'rgba(255,255,255,.35)', s = '<svg class="lo-pv" viewBox="0 0 160 90"><rect width="160" height="90" rx="8" fill="#0d0d11"/>';
    if (kind === 'side') s += '<rect x="10" y="14" width="58" height="58" rx="5" fill="#6FB1EC"/><rect x="80" y="16" width="56" height="8" rx="3" fill="' + a + '"/><rect x="80" y="29" width="40" height="5" rx="2.5" fill="' + b + '"/>' +
      '<rect x="80" y="39" width="30" height="5" rx="2.5" fill="' + b + '"/><circle cx="87" cy="57" r="4" fill="' + b + '"/><circle cx="102" cy="57" r="7" fill="none" stroke="' + a + '" stroke-width="1.6"/><circle cx="117" cy="57" r="4" fill="' + b + '"/>' +
      '<rect x="80" y="70" width="70" height="3" rx="1.5" fill="' + b + '"/><rect x="80" y="70" width="26" height="3" rx="1.5" fill="' + a + '"/>';
    else s += '<rect x="26" y="9" width="38" height="38" rx="5" fill="#6FB1EC"/><rect x="74" y="14" width="56" height="8" rx="3" fill="' + a + '"/><rect x="74" y="27" width="40" height="5" rx="2.5" fill="' + b + '"/>' +
      '<rect x="74" y="37" width="30" height="5" rx="2.5" fill="' + b + '"/><rect x="26" y="55" width="108" height="3" rx="1.5" fill="' + b + '"/><rect x="26" y="55" width="40" height="3" rx="1.5" fill="' + a + '"/>' +
      '<circle cx="62" cy="74" r="4" fill="' + b + '"/><circle cx="80" cy="74" r="7" fill="none" stroke="' + a + '" stroke-width="1.6"/><circle cx="98" cy="74" r="4" fill="' + b + '"/>';
    return s + '</svg>';
  }
  var page = document.querySelector('#view-screensettings .page[data-page="playback"]');
  if (page && !document.getElementById('layoutCard')) {
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'layoutCard';
    card.innerHTML = '<div class="card-title">Çalar Görünümü</div><div class="card-note">Web Radyo ve Müzik Çalar sayfalarının düzeni.</div>' +
      '<div class="lo-row"><button class="lo-opt" data-layout="classic">' + pv('classic') + '<span>Klasik</span></button>' +
      '<button class="lo-opt" data-layout="side">' + pv('side') + '<span>Büyük Kapak</span></button></div>';
    page.appendChild(card);
    card.addEventListener('click', function (e) {
      var b = e.target.closest('.lo-opt');
      if (!b) return;
      apply(b.dataset.layout);
      fetch('/api/settings/music', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ player_layout: b.dataset.layout }) }).catch(function () {});
    });
  }
  fetch('/api/settings/music').then(function (r) { return r.json(); }).then(function (v) { apply(v.player_layout); }).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'music' && s.values.player_layout !== current) apply(s.values.player_layout); });
})();
