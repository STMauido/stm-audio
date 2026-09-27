  // Bekleme ekranı: saat/tarih, dokununca uyan, "Kapat" ile geri sayımlı sistem kapatma.
  const dayNames = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const monthNames = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const OFF_COUNTDOWN_S = 5;

  function updateClock() {
    const now = new Date();
    const f = window.ClockFmt;
    const p = f ? f.parts(now) : { hh: String(now.getHours()).padStart(2, '0'), mm: String(now.getMinutes()).padStart(2, '0') };
    $('clock').innerHTML = p.hh + '<span class="colon">:</span>' + p.mm + (p.ampm ? '<span style="font-size:.35em;margin-left:.25em">' + p.ampm + '</span>' : '');
    $('date').textContent = f ? f.longDate(now, true) : dayNames[now.getDay()] + ', ' + now.getDate() + ' ' + monthNames[now.getMonth()];
  }
  document.addEventListener('clockfmt', () => { if (clockTimer) updateClock(); });
  // Genel Ayarlar > Bekleme > Bekleme Ekranı: saati / tarihi göster, saat boyutu
  let look = { show_time: true, show_date: true, standby_clock_size: 208 };
  function applyLook(v) {
    Object.assign(look, v || {});
    $('clock').style.display = look.show_time !== false ? '' : 'none';
    $('date').style.display = look.show_date !== false ? '' : 'none';
    const px = +look.standby_clock_size || 208;
    $('clock').style.fontSize = px + 'px';
    $('date').style.fontSize = Math.max(15, Math.round(px * 0.095)) + 'px';
  }
  fetch('/api/settings/screen').then(r => r.json()).then(applyLook).catch(() => {});
  Live.on('settings', s => { if (s.section === 'screen') applyLook(s.values); });
  let clockTimer = null;
  new MutationObserver(() => {
    const active = __VIEW.classList.contains('active');
    if (active && !clockTimer) { updateClock(); clockTimer = setInterval(updateClock, 5000); }
    if (!active && clockTimer) { clearInterval(clockTimer); clockTimer = null; cancelOff(); }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  function wake() {
    fetch('/api/standby', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"active":false}' })
      .then(r => r.json())
      .then(s => {
        // önizleme (Genel Ayarlar > Önizle): bekleme gerçekten açık değildi, geldiğin sayfaya dön
        if (!s.active && __VIEW.classList.contains('active')) showView(window.__standbyPreviewFrom || 'home');
        window.__standbyPreviewFrom = null;
      })
      .catch(() => showView('home'));
  }

  // ---- kapat: geri sayım, iptal, şimdi ----
  const confirmEl = $('offConfirm');
  const countEl = $('offCount');
  const noteEl = $('offNote');
  let offTimer = null, remaining = 0;

  function cancelOff() {
    clearInterval(offTimer);
    offTimer = null;
    confirmEl.classList.remove('open');
  }
  async function powerOff() {
    clearInterval(offTimer);
    offTimer = null;
    countEl.textContent = '…';
    noteEl.textContent = 'Kapanıyor. Ekran karardıktan sonra güç düğmesiyle tekrar açabilirsin.';
    try {
      const r = await fetch('/api/system/power', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"poweroff"}',
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        noteEl.textContent = '⚠ ' + (d.error || 'Kapatılamadı');
      }
    } catch (e) { /* kapanırken bağlantı kopabilir */ }
  }
  $('offBtn').addEventListener('click', e => {
    e.stopPropagation();
    remaining = OFF_COUNTDOWN_S;
    countEl.textContent = remaining;
    noteEl.textContent = 'Tekrar açmak için cihazın güç düğmesine basın.';
    confirmEl.classList.add('open');
    clearInterval(offTimer);
    offTimer = setInterval(() => {
      remaining -= 1;
      countEl.textContent = remaining;
      if (remaining <= 0) powerOff();
    }, 1000);
  });
  $('offCancel').addEventListener('click', e => { e.stopPropagation(); cancelOff(); });
  $('offNow').addEventListener('click', e => { e.stopPropagation(); powerOff(); });
  confirmEl.addEventListener('click', e => e.stopPropagation());   // onay açıkken dokunmak uyandırmasın

  // Ekranın boş bir yerine dokununca uyan
  __VIEW.querySelector('.screen').addEventListener('click', wake);
