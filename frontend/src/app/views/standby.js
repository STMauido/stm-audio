  // Bekleme ekranı: saat/tarih, dokununca uyan; aşağıdan yukarı kaydırınca geri sayımlı kapatma paneli (İptal / Şimdi Kapat).
  const dayNames = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const monthNames = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const OFF_COUNTDOWN_S = 5;

  // saat: Genel Ayarlar > Ekran > Bekleme Ekranı'nda seçilen stil (app/standby-clocks.js); saniyede bir güncellenir
  let look = { show_time: true, show_date: true, standby_clock_size: 208, standby_clock_style: 'classic' };
  let clockUi = null;
  function mountClock() {
    if (!window.StandbyClocks) return;
    clockUi = StandbyClocks.mount($('sbcHost'), look.standby_clock_style || 'classic',
      { size: +look.standby_clock_size || 208, showTime: look.show_time !== false, showDate: look.show_date !== false });
  }
  function updateClock() { if (clockUi) clockUi.update(); }
  function applyLook(v) {
    Object.assign(look, v || {});
    mountClock();
  }
  document.addEventListener('clockfmt', () => { if (clockTimer) mountClock(); });
  fetch('/api/settings/screen').then(r => r.json()).then(applyLook).catch(() => {});
  Live.on('settings', s => { if (s.section === 'screen') applyLook(s.values); });
  let clockTimer = null;
  new MutationObserver(() => {
    const active = __VIEW.classList.contains('active');
    if (active && !clockTimer) { mountClock(); clockTimer = setInterval(updateClock, 1000); }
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

  const cardEl = confirmEl.querySelector('.off-card');
  function cancelOff() {
    clearInterval(offTimer);
    offTimer = null;
    confirmEl.classList.remove('open', 'drag');
    confirmEl.style.opacity = ''; cardEl.style.transform = '';
  }
  const titleEl = $('offTitle');
  async function powerOff(action) {
    const reboot = action === 'reboot';
    clearInterval(offTimer);
    offTimer = null;
    countEl.textContent = '…';
    titleEl.textContent = reboot ? 'Yeniden başlatılıyor…' : 'Sistem kapanıyor';
    noteEl.textContent = reboot ? 'Birkaç saniye içinde yeniden açılacak.' : 'Kapanıyor. Ekran karardıktan sonra güç düğmesiyle tekrar açabilirsin.';
    try {
      const r = await fetch('/api/system/power', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: reboot ? 'reboot' : 'poweroff' }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        noteEl.textContent = '⚠ ' + (d.error || (reboot ? 'Yapılamadı' : 'Kapatılamadı'));
      }
    } catch (e) { /* kapanırken bağlantı kopabilir */ }
  }
  function openOff() {
    confirmEl.classList.remove('drag');
    confirmEl.style.opacity = ''; cardEl.style.transform = '';
    remaining = OFF_COUNTDOWN_S;
    countEl.textContent = remaining;
    titleEl.textContent = 'Sistem kapanıyor';
    noteEl.textContent = 'Tekrar açmak için cihazın güç düğmesine basın.';
    confirmEl.classList.add('open');
    clearInterval(offTimer);
    offTimer = setInterval(() => {
      remaining -= 1;
      countEl.textContent = remaining;
      if (remaining <= 0) powerOff();
    }, 1000);
  }
  // aşağıdan yukarı kaydır: kart parmağı izleyerek alttan yükselir; yarısını geçince (ya da hızlı fiskede) açılır, geçmezse iner
  const screenEl = __VIEW.querySelector('.screen');
  let sw = null, ate = false;
  function cardTravel() { return cardEl.offsetHeight || 720; }
  screenEl.addEventListener('pointerdown', e => {
    if (confirmEl.classList.contains('open') || e.target.closest('.off-confirm')) return;
    sw = { id: e.pointerId, x0: e.clientX, y0: e.clientY, on: false, p: 0, track: [[performance.now(), e.clientY]] };
  });
  screenEl.addEventListener('pointermove', e => {
    if (!sw || e.pointerId !== sw.id) return;
    const up = sw.y0 - e.clientY, side = Math.abs(e.clientX - sw.x0);
    if (!sw.on) {
      if (up > 14 && up > side) { sw.on = true; confirmEl.classList.add('drag'); try { screenEl.setPointerCapture(e.pointerId); } catch (err) { /* yok */ } }
      else return;
    }
    sw.track.push([performance.now(), e.clientY]); if (sw.track.length > 6) sw.track.shift();
    const T = cardTravel();
    sw.p = Math.max(0, Math.min(1, up / T));
    confirmEl.style.opacity = sw.p;
    cardEl.style.transform = 'translateY(' + Math.round((1 - sw.p) * T) + 'px)';
  });
  function swEnd(e, cancelled) {
    if (!sw || (e && e.pointerId !== sw.id)) return;
    const s = sw; sw = null;
    if (!s.on) return;
    ate = true; setTimeout(() => { ate = false; }, 400);      // kaydırmanın sonundaki "click" ekranı uyandırmasın
    const now = performance.now(), pts = s.track.concat([[now, e ? e.clientY : s.track[s.track.length - 1][1]]]).filter(p => now - p[0] <= 100);
    const v = pts.length > 1 ? (pts[pts.length - 1][1] - pts[0][1]) / Math.max(16, pts[pts.length - 1][0] - pts[0][0]) : 0;   // px/ms, eksi: yukarı
    if (!cancelled && (s.p > 0.32 || v < -0.6)) openOff();          // tam ekran kart: ekranın üçte biri yeter
    else cancelOff();
  }
  screenEl.addEventListener('pointerup', e => swEnd(e, false));
  screenEl.addEventListener('pointercancel', e => swEnd(e, true));
  $('offCancel').addEventListener('click', e => { e.stopPropagation(); cancelOff(); });
  $('offNow').addEventListener('click', e => { e.stopPropagation(); powerOff(); });
  $('offReboot').addEventListener('click', e => { e.stopPropagation(); powerOff('reboot'); });
  confirmEl.addEventListener('click', e => e.stopPropagation());   // onay açıkken dokunmak uyandırmasın

  // Ekranın boş bir yerine dokununca uyan
  screenEl.addEventListener('click', () => { if (!ate && !confirmEl.classList.contains('open')) wake(); });
