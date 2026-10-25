// ---------------------------------------------------------------- Genel Ayarlar > Arayüz > Tema Rengi
// Renk seçilince hemen uygulanır (shell/theme.js) ve settings general.accent'e yazılır; telefon kumandası da aynı rengi alır.
(function () {
  var page = document.querySelector('#view-screensettings .page[data-page="homescreen"]');
  if (!page || !window.Theme) return;
  var css = document.createElement('style');
  css.textContent =
    '#view-screensettings .th-row { display: flex; flex-wrap: wrap; gap: 14px 10px; }' +
    '#view-screensettings .th-opt { flex: 1 0 96px; display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 14px 4px 12px; border-radius: 16px;' +
    '  border: 1px solid transparent; background: transparent; color: var(--text-2); font: 500 15px "IBM Plex Sans", sans-serif; cursor: pointer; }' +
    '#view-screensettings .th-opt i { width: 52px; height: 52px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 0 var(--c); transition: box-shadow .2s ease, transform .15s ease; }' +
    '#view-screensettings .th-opt:active i { transform: scale(.92); }' +
    '#view-screensettings .th-opt.active { background: rgba(255,255,255,.05); border-color: rgba(255,255,255,.12); color: var(--text); }' +
    '#view-screensettings .th-opt.active i { box-shadow: 0 0 0 4px #17171B, 0 0 0 7px var(--c); }';
  document.head.appendChild(css);
  var card = document.createElement('div');
  card.className = 'card';
  card.innerHTML = '<div class="card-title">Tema Rengi</div>' +
    '<div class="card-note">Düğmeler, seçili öğeler, kaydırıcılar ve vurgular bu renkte görünür.</div>' +
    '<div class="th-row">' + Theme.palette.map(function (p) {
      return '<button class="th-opt" data-hex="' + p.hex + '" style="--c:' + p.hex + '"><i></i><span>' + p.name + '</span></button>';
    }).join('') + '</div>';
  var first = page.querySelector('.card');
  if (first) first.after(card); else page.prepend(card);
  function mark() {
    var c = (Theme.current() || '').toUpperCase();
    card.querySelectorAll('.th-opt').forEach(function (b) { b.classList.toggle('active', b.dataset.hex.toUpperCase() === c); });
  }
  card.querySelector('.th-row').addEventListener('click', function (e) {
    var b = e.target.closest('.th-opt'); if (!b) return;
    Theme.apply(b.dataset.hex);
    fetch('/api/settings/general', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accent: b.dataset.hex }) }).catch(function () {});
  });
  document.addEventListener('accentchange', mark);
  mark();
})();
