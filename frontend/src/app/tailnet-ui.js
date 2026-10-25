// ---------------------------------------------------------------- Sistem > Telefon > İnternetten Erişim (Tailscale, backend/tailnet.py)
// Aç / kapa düğmesi; ilk açılışta Tailscale hesabına giriş karekodu; açıkken dışarıdan bağlanılacak adres.
(function () {
  var view = document.getElementById('view-systeminfo');
  var page = view && view.querySelector('.page-3');
  if (!page) return;
  function tr(s, p) { return window.T ? T(s, p) : s; }
  function esc(t) { var e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  var css = document.createElement('style');
  css.textContent =
    '#view-systeminfo .tn-card .tn-head { display: flex; align-items: center; gap: 16px; }' +
    '#view-systeminfo .tn-card .tn-head > div { flex: 1; min-width: 0; }' +
    '#view-systeminfo .tn-st { display: flex; align-items: center; gap: 10px; font-size: 18px; font-weight: 600; margin-top: 4px; }' +
    '#view-systeminfo .tn-st i { width: 10px; height: 10px; border-radius: 50%; background: #55555C; flex: none; }' +
    '#view-systeminfo .tn-st.on i { background: #4ECB71; } #view-systeminfo .tn-st.wait i { background: #F5B43C; } #view-systeminfo .tn-st.bad i { background: #E85D75; }' +
    '#view-systeminfo .tn-body { margin-top: 16px; display: flex; flex-direction: column; gap: 12px; font-size: 16px; color: var(--text-2); line-height: 1.45; }' +
    '#view-systeminfo .tn-login { display: flex; gap: 22px; align-items: center; }' +
    '#view-systeminfo .tn-login img { width: 190px; height: 190px; border-radius: 14px; background: #fff; flex: none; }' +
    '#view-systeminfo .tn-mono { font-family: "IBM Plex Mono", monospace; font-size: 15px; color: var(--text-3); word-break: break-all; }' +
    '#view-systeminfo .tn-err { color: #E85D75; }';
  document.head.appendChild(css);
  var card = document.createElement('div');
  card.className = 'card ra-card tn-card';
  card.innerHTML = '<div class="tn-head"><div><div class="card-title">İnternetten Erişim</div>' +
    '<div class="card-note" style="margin-bottom:0">Evden uzaktayken telefonla kumanda (Tailscale ile şifreli özel bağlantı; modemde ayar gerekmez).</div>' +
    '<div class="tn-st"><i></i><span></span></div></div>' +
    '<button class="bk-tg" aria-label="İnternetten erişim"><i></i></button></div><div class="tn-body"></div>';
  var first = page.querySelector('.card');
  if (first) first.after(card); else page.appendChild(card);
  var tg = card.querySelector('.bk-tg'), stEl = card.querySelector('.tn-st'), body = card.querySelector('.tn-body');
  var st = null, busy = false, timer = null;

  function steps(url) {
    return '<ol class="ra-steps" style="margin-top:4px">' +
      '<li><span class="n">1</span><span>' + esc(tr('Telefona Tailscale uygulamasını kurun ve aynı hesapla giriş yapın.')) + '</span></li>' +
      '<li><span class="n">2</span><span>' + esc(tr('Telefonun tarayıcısında şu adresi açın:')) + '</span></li>' +
      '</ol><div class="ra-url no-i18n">' + esc(url) + '</div>' +
      '<div>' + esc(tr('Bu adresle ilk bağlanışta cihaz ekranında çıkan 4 haneli kodu girin (bunu evdeyken bir kez yapın).')) + '</div>';
  }
  function render() {
    if (!st) return;
    var on = !!st.on, cls = '', text, html = '';
    tg.style.display = st.installed ? '' : 'none';
    tg.classList.toggle('on', on || st.state === 'NeedsLogin' && !!st.auth_url);
    tg.disabled = busy;
    if (!st.installed) {
      text = tr('Kurulu değil');
      html = '<div>' + esc(tr('Tailscale bu cihazda kurulu değil. Kurulum için terminalde:')) + '</div>' +
        '<div class="tn-mono no-i18n">curl -fsSL https://tailscale.com/install.sh | sh<br>sudo tailscale set --operator=can</div>';
    } else if (st.state === 'Running') {
      cls = 'on'; text = tr('Açık') + (st.user ? ' · ' + st.user : '');
      html = steps(st.url || st.ip_url) + (st.ip_url && st.url !== st.ip_url ? '<div class="tn-mono no-i18n">' + esc(st.ip_url) + '</div>' : '');
    } else if (st.state === 'NeedsLogin' && st.auth_url) {
      cls = 'wait'; text = tr('Hesap girişi bekleniyor');
      html = '<div class="tn-login"><img alt="" src="/api/tailnet/qr?u=' + encodeURIComponent(st.auth_url) + '">' +
        '<div>' + esc(tr('Karekodu telefonla okutun ve Tailscale hesabınızla (Google ile de olur) bu cihazı onaylayın. Onaylayınca kendiliğinden açılır.')) +
        '<div class="tn-mono no-i18n" style="margin-top:10px">' + esc(st.auth_url) + '</div></div></div>';
    } else if (st.state === 'Starting' || busy) {
      cls = 'wait'; text = tr('Bağlanıyor…');
    } else {
      text = tr('Kapalı');
      html = '<div>' + esc(tr('Açınca cihaz yalnız sizin Tailscale hesabınızdaki telefonlardan erişilebilir olur; internete açılmaz.')) + '</div>';
    }
    if (st.error) { cls = 'bad'; html = '<div class="tn-err">' + esc(st.error) + '</div>' + html; }
    stEl.className = 'tn-st ' + cls;
    stEl.querySelector('span').textContent = text;
    if (body.__html !== html) { body.__html = html; body.innerHTML = html; }
  }
  function load() { fetch('/api/tailnet').then(function (r) { return r.json(); }).then(function (d) { st = d; render(); }).catch(function () {}); }
  tg.addEventListener('click', function () {
    if (!st || busy) return;
    var want = !(st.on || st.state === 'NeedsLogin' && st.auth_url);
    busy = true; render();
    fetch('/api/tailnet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: want }) })
      .then(function (r) { return r.json(); }).then(function (d) { if (d && d.installed !== undefined) st = d; })
      .catch(function () {}).then(function () { busy = false; render(); load(); });
  });
  function shown() { return view.classList.contains('active') && page.classList.contains('on'); }
  function sync() {
    if (shown()) { if (!timer) { load(); timer = setInterval(load, 3000); } }
    else if (timer) { clearInterval(timer); timer = null; }
  }
  new MutationObserver(sync).observe(page, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['class'] });
  Live.on('tailnet', function (d) { st = d; render(); });
})();
