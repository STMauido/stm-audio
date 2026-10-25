  // Ayarlar > Saat: internetten otomatik güncelleme (NTP), elle saat/tarih, 12-24 saat, tarih biçimi, zaman dilimi.
  // Sistem saati backend üzerinden (timedatectl, /api/clock); biçimler /api/settings/clock (app/clock-format.js).
  const screenEl = $('screen');
  const autoSync = $('autoSync');
  const statusEl = __VIEW.querySelector('.sync-status span:last-child');
  const syncDot = __VIEW.querySelector('.sync-status .dot');
  const manualTime = $('manualTime'), manualDate = $('manualDate');
  const note = $('appliedNote');
  const tzList = $('tzList');
  let st = null, fmt = { hour_format: '24', date_format: 'dmy' };
  let editing = false;          // elle ayar alanına dokunuldu: alanları canlı saatle ezme

  const style = document.createElement('style');
  style.textContent =
    '#view-clocksettings .sync-name { font-size: 17px; }' +
    '#view-clocksettings .sync-desc { font-size: 14px; }' +
    '#view-clocksettings .clock-date { font-size: 20px; }' +
    '#view-clocksettings .sync-status { font-size: 14px; }' +
    '#view-clocksettings .t-chip { font-size: 16px; padding: 10px 16px; }' +
    '#view-clocksettings .section-name { font-size: 13px; }' +
    '#view-clocksettings { --clock: var(--accent); }' +          /* tasarımda tanımsız: anahtar açıkken gri kalıyordu */
    '#view-clocksettings .tz-list { max-height: 262px; overflow-y: auto; padding-right: 4px; }' +
    '#view-clocksettings .tz-list::-webkit-scrollbar { width: 6px; }' +
    '#view-clocksettings .tz-list::-webkit-scrollbar-track { background: transparent; }' +
    '#view-clocksettings .tz-list::-webkit-scrollbar-thumb { background: rgba(255,255,255,.18); border-radius: 3px; }' +
    '#view-clocksettings .tz-name { font-size: 17px; }' +
    '#view-clocksettings .tz-offset { font-size: 15px; }' +
    '#view-clocksettings .field input { font-size: 20px; }' +
    '#view-clocksettings .apply-btn { font-size: 17px; min-height: 50px; }' +
    '#view-clocksettings .applied-note.err { color: var(--accent); }';
  document.head.appendChild(style);

  function pad(n) { return String(n).padStart(2, '0'); }
  function tick() {
    const now = new Date();
    $('liveClock').textContent = window.ClockFmt ? ClockFmt.time(now, true) : now.toLocaleTimeString('tr-TR');
    $('liveDate').textContent = window.ClockFmt ? ClockFmt.longDate(now) : '';
    if (!editing) {
      manualTime.value = pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
      manualDate.value = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    }
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) tick(); }, 1000);

  function render() {
    if (st) {
      autoSync.checked = st.ntp;
      screenEl.classList.toggle('auto-sync', st.ntp);
      statusEl.textContent = st.ntp ? (st.synced ? 'Senkronize' + (st.server ? ' · ' + st.server : '') : 'İnternet saati bekleniyor…')
        : 'Elle ayarlanıyor' + (st.rtc ? ' · kart saati (RTC) korur' : '');
      if (syncDot) syncDot.style.background = st.ntp && st.synced ? '' : 'var(--accent)';
      tzList.innerHTML = st.zones.map(z => '<div class="tz-row' + (z.tz === st.timezone ? ' active' : '') + '" data-tz="' + z.tz + '">' +
        '<span class="tz-name">' + z.name + '</span><span class="tz-offset">' + z.offset + '</span></div>').join('');
    }
    __VIEW.querySelectorAll('#hourFormatChips .t-chip').forEach(c => c.classList.toggle('active', c.dataset.val === String(fmt.hour_format)));
    __VIEW.querySelectorAll('#dateFormatChips .t-chip').forEach(c => c.classList.toggle('active', c.dataset.val === fmt.date_format));
    tick();
  }
  function showNote(text, err) {
    note.lastChild.textContent = ' ' + text;
    note.classList.toggle('err', !!err);
    note.classList.add('show');
    clearTimeout(note.__t);
    note.__t = setTimeout(() => note.classList.remove('show'), err ? 5000 : 2200);
  }
  function call(path, body) {
    return fetch('/api/clock/' + path, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(d => { st = d; render(); return d; });
  }
  function load() {
    fetch('/api/clock').then(r => r.json()).then(d => { st = d; render(); }).catch(() => {});
    fetch('/api/settings/clock').then(r => r.json()).then(v => { fmt = v; render(); }).catch(() => {});
  }
  function saveFmt(patch) {
    Object.assign(fmt, patch);
    render();
    fetch('/api/settings/clock', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) }).catch(() => {});
  }

  autoSync.addEventListener('change', () => call('ntp', { on: autoSync.checked })
    .catch(e => { autoSync.checked = !autoSync.checked; showNote(e.message, true); }));
  [manualTime, manualDate].forEach(el => el.addEventListener('focus', () => { editing = true; }));
  $('applyBtn').addEventListener('click', () => {
    call('time', { date: manualDate.value, time: manualTime.value })
      .then(() => { editing = false; showNote('Saat ayarlandı'); })
      .catch(e => showNote(e.message, true));
  });
  __VIEW.querySelectorAll('#hourFormatChips .t-chip').forEach(c => c.addEventListener('click', () => saveFmt({ hour_format: c.dataset.val })));
  __VIEW.querySelectorAll('#dateFormatChips .t-chip').forEach(c => c.addEventListener('click', () => saveFmt({ date_format: c.dataset.val })));
  tzList.addEventListener('click', e => {
    const row = e.target.closest('.tz-row');
    if (row) call('timezone', { timezone: row.dataset.tz }).catch(err => showNote(err.message, true));
  });
  Live.on('settings', s => { if (s.section === 'clock') { fmt = s.values; render(); } });

  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) { editing = false; load(); }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
