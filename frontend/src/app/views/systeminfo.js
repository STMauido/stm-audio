  // Sistem ekranı: canlı göstergeler (/api/system), donanım bilgileri, güncelleme kontrolü,
  // geri sayımlı yeniden başlat / kapat (/api/system/power). Tasarım: system-info.html
  const TEMP_WARN = 65, TEMP_BAD = 80;   // °C
  const COUNTDOWN_S = 10;
  let timer = null;

  // ------------------------------------------------------------ canlı göstergeler
  function gb(bytes) { return (bytes / 1073741824).toFixed(1); }
  function meter(fillId, valId, pct, text, level) {
    const fill = $(fillId), val = $(valId);
    if (fill) {
      fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
      fill.className = 'meter-fill' + (level ? ' ' + level : '');
    }
    if (val) val.textContent = text;
  }
  function level(pct, warn, bad) { return pct >= bad ? 'bad' : pct >= warn ? 'warn' : ''; }
  function uptimeText(s) {
    const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    return (d ? d + 'g ' : '') + h + 's ' + String(m).padStart(2, '0') + 'dk';
  }

  // Yavaşlatma durumu "Donanım" kartının açıklama satırında gösterilir
  const throttleSub = __VIEW.querySelector('.hw-card .card-note');
  function throttleText(t, mhz) {
    const freq = mhz ? ' · ' + mhz + ' MHz' : '';
    if (!t) return 'Yavaşlatma durumu okunamadı' + freq;
    if (t.now.includes('undervoltage')) return '⚠ Düşük voltaj! Güç kaynağını kontrol et' + freq;
    if (t.now.includes('throttled') || t.now.includes('freq_capped')) return '⚠ Aşırı ısınma: işlemci yavaşlatıldı' + freq;
    if (t.now.includes('soft_temp_limit')) return '⚠ Sıcaklık sınırında' + freq;
    if (t.since_boot.length) return 'Şu an normal · açılıştan beri yavaşlama oldu' + freq;
    return 'Normal, yavaşlatma yok' + freq;
  }

  // Satır başlığına göre değer yaz (tasarımdaki sabit metinleri gerçek değerlerle değiştirir)
  function setRow(rowSel, keySel, valSel, label, value, newLabel) {
    __VIEW.querySelectorAll(rowSel).forEach(row => {
      const k = row.querySelector(keySel);
      if (k && k.textContent.trim() === label) {
        if (newLabel) k.textContent = newLabel;
        row.querySelector(valSel).textContent = value;
      }
    });
  }
  const setInfo = (label, value, newLabel) => setRow('.info-row', '.k', '.v', label, value, newLabel);
  const setSpec = (label, value) => setRow('.spec-item', '.spec-lbl', '.spec-val', label, value);

  let wifiName = null;
  function render(s) {
    const t = s.temp_c;
    meter('tempFill', 'tempVal', t, t.toFixed(1) + '°C', t >= TEMP_BAD ? 'bad' : t >= TEMP_WARN ? 'warn' : 'good');
    if (throttleSub) throttleSub.textContent = 'CM5 · ' + throttleText(s.throttled, s.cpu_freq_mhz);
    if (s.cpu_percent !== null) meter('cpuFill', 'cpuVal', s.cpu_percent, Math.round(s.cpu_percent) + '%', level(s.cpu_percent, 70, 90));
    const ram = s.memory.used / s.memory.total * 100;
    meter('ramFill', 'ramVal', ram, gb(s.memory.used) + ' / ' + gb(s.memory.total) + ' GB', level(ram, 75, 90));
    const disk = s.storage.used / s.storage.total * 100;
    meter('storFill', 'storVal', disk, gb(s.storage.used) + ' / ' + gb(s.storage.total) + ' GB', level(disk, 80, 95));

    // depolama bloğu: başlık ve NVMe satırı
    const storBlock = $('storVal') && $('storVal').closest('.meter-block');
    if (storBlock) {
      storBlock.querySelector('.meter-label').textContent = 'Depolama (' + s.storage_kind + ')';
      const sub = storBlock.querySelector('.meter-sub');
      if (sub) sub.textContent = 'Harici M.2 NVMe SSD: ' + (s.nvme ? 'takılı' : 'takılı değil');
    }
    const ramBlock = $('ramVal') && $('ramVal').closest('.meter-block');
    const ramSub = ramBlock && ramBlock.querySelector('.meter-sub');
    if (ramSub) ramSub.textContent = 'LPDDR4X · ' + Math.round(s.memory.total / 1073741824) + ' GB';

    setSpec('Ağ', wifiName ? 'Wi-Fi · ' + wifiName : 'Bağlı değil');
    setSpec('Ses Çıkışı', s.audio_device || '—');
    setSpec('Bluetooth', s.bluetooth);

    setInfo('Uygulama Sürümü', 'v' + s.app_version);
    setInfo('İşletim Sistemi', s.os);
    setInfo('Çekirdek', s.kernel);
    setInfo('Node.js', s.python, 'Python');
    setInfo('Python', s.python);
    setInfo('Ana Bilgisayar Adı', s.hostname);
    setInfo('Çalışma Süresi', uptimeText(s.uptime_s));
  }

  function refresh() {
    fetch('/api/wifi/summary').then(r => r.json()).then(w => { wifiName = w.connected ? w.ssid : null; }).catch(() => {});
    fetch('/api/system').then(r => r.json()).then(render).catch(() => {
      if (throttleSub) throttleSub.textContent = 'Sunucuya ulaşılamadı';
    });
  }

  // ------------------------------------------------------------ yazılım güncellemesi (GitHub, app/update-ui.js)
  const checkBtn = $('checkUpdateBtn');
  const applyBtn = $('applyUpdateBtn');
  const updateText = __VIEW.querySelector('.update-text');
  function setUpdateText(text, hasUpdates) {
    updateText.innerHTML = '<span class="dot"></span>' + text;
    updateText.classList.toggle('has-updates', !!hasUpdates);
  }
  function renderUpdate(u) {
    if (!u) return;
    const st = u.status || {};
    if (st.running) setUpdateText('Güncelleniyor · %' + (st.percent || 0), true);
    else if (u.available) setUpdateText('Yeni sürüm: v' + u.latest.version, true);
    else if (u.error) setUpdateText('Denetlenemedi', true);
    else setUpdateText('Yazılım güncel · v' + u.current, false);
    applyBtn.disabled = !u.available && !st.running;
    checkBtn.disabled = !!u.checking;
    checkBtn.textContent = u.checking ? 'Denetleniyor…' : 'Güncellemeleri Denetle';
  }
  Live.on('update', renderUpdate);
  checkBtn.addEventListener('click', () => {
    if (window.UpdateUI) window.UpdateUI.open();
    fetch('/api/update/check', { method: 'POST' }).catch(() => {});
  });
  applyBtn.addEventListener('click', () => { if (window.UpdateUI) window.UpdateUI.open(); });

  // ------------------------------------------------------------ yeniden başlat / kapat (geri sayım)
  const modal = $('powerModal');
  const ring = $('powerRing');
  const countEl = $('powerCount');
  const titleEl = $('powerTitle');
  const noteEl = $('powerNote');
  const nowBtn = $('powerNow');
  const RING_C = 2 * Math.PI * 75;
  let countdown = null, remaining = 0, action = null;

  function closeModal() {
    clearInterval(countdown);
    countdown = null;
    modal.classList.remove('open');
  }
  function setNote(text, isError) {
    noteEl.textContent = text;
    noteEl.classList.toggle('error', !!isError);
  }
  function drawCount() {
    countEl.textContent = remaining;
    ring.style.strokeDashoffset = RING_C * (1 - remaining / COUNTDOWN_S);
  }
  async function execute() {
    clearInterval(countdown);
    countdown = null;
    nowBtn.disabled = true;
    titleEl.textContent = action === 'reboot' ? 'Yeniden başlatılıyor…' : 'Kapatılıyor…';
    setNote(action === 'reboot' ? 'Birkaç saniye içinde yeniden açılacak.' : 'Kapandıktan sonra fişi çekebilirsin.');
    try {
      const r = await fetch('/api/system/power', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
      });
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        titleEl.textContent = 'Yapılamadı';
        setNote(d.error || 'Hata ' + r.status, true);
        nowBtn.disabled = false;
      }
    } catch (e) {
      // Sistem kapanırken bağlantı kopabilir: bu beklenen bir durum
    }
  }
  function startCountdown(kind) {
    action = kind;
    remaining = COUNTDOWN_S;
    modal.classList.toggle('shutdown', kind === 'poweroff');
    titleEl.textContent = kind === 'reboot' ? 'Yeniden başlatılıyor' : 'Kapatılıyor';
    setNote(kind === 'reboot' ? 'Radyo çalıyorsa açılışta kaldığı yerden devam eder.' : 'Cihaz kapanacak.');
    nowBtn.textContent = kind === 'reboot' ? 'Şimdi Başlat' : 'Şimdi Kapat';
    nowBtn.disabled = false;
    ring.style.transition = 'none';
    drawCount();
    void ring.getBoundingClientRect();
    ring.style.transition = '';
    modal.classList.add('open');
    clearInterval(countdown);
    countdown = setInterval(() => {
      remaining -= 1;
      drawCount();
      if (remaining <= 0) execute();
    }, 1000);
  }
  $('restartBtn').addEventListener('click', () => startCountdown('reboot'));
  $('shutdownBtn').addEventListener('click', () => startCountdown('poweroff'));
  $('powerCancel').addEventListener('click', closeModal);
  nowBtn.addEventListener('click', execute);

  // ------------------------------------------------------------ bölümler: soldaki listeden seçilir (Genel Ayarlar ile aynı düzen)
  const pager = $('pager');
  const pages = Array.from(pager.querySelectorAll('.page'));
  const sideNav = $('sideNav');
  let currentPage = 0;
  const NAV_ICON = {
    hardware: '<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>',
    health: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    software: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    backup: '<path d="M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z"/><path d="M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    dac: '<path d="M2 12c2-6 4-6 5 0s3 6 5 0 3-6 5 0 3 6 5 0"/>',
    remote: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  };
  sideNav.innerHTML = pages.map((p, i) => '<button class="sn-btn" data-i="' + i + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (NAV_ICON[p.dataset.page] || '') + '</svg><span>' + p.dataset.title + '</span></button>').join('');
  const navBtns = Array.from(sideNav.children);
  sideNav.addEventListener('click', e => { const b = e.target.closest('.sn-btn'); if (b) goToPage(+b.dataset.i); });
  function goToPage(n) {
    currentPage = Math.max(0, Math.min(pages.length - 1, n));
    pages.forEach((p, i) => p.classList.toggle('on', i === currentPage));
    navBtns.forEach((b, i) => b.classList.toggle('active', i === currentPage));
    $('pageSub').textContent = pages[currentPage].dataset.title;
    if (pages[currentPage].classList.contains('page-3')) loadRemote();   // Telefondan Kontrol
  }

  // ------------------------------------------------------------ uzaktan erişim: adresler + eşleşmiş cihazlar
  const raList = $('raList');
  function ago(t) {
    if (!t) return '—';
    const s = Math.max(0, Date.now() / 1000 - t);
    if (s < 90) return 'az önce';
    if (s < 3600) return Math.round(s / 60) + ' dk önce';
    if (s < 86400) return Math.round(s / 3600) + ' saat önce';
    return Math.round(s / 86400) + ' gün önce';
  }
  function dateTr(t) {
    return t ? new Date(t * 1000).toLocaleDateString(window.I18N ? I18N.locale() : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  }
  const esc = t => { const d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; };
  const DEV_ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/></svg>';
  const PC_ICON = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
  const PC_RE = /bilgisayar|windows|mac|linux|pc|laptop|dizüstü/i;
  function renderRemote(d) {
    $('raUrls').innerHTML = (d.urls || []).map(u => '<div class="ra-url">' + esc(u) + '</div>').join('');
    const cl = d.clients || [];
    $('raCount').textContent = cl.length ? '· ' + cl.length : '';
    raList.innerHTML = cl.length ? cl.map(c =>
      '<div class="ra-dev" data-id="' + esc(c.id) + '"><div class="ic">' + (PC_RE.test(c.name) ? PC_ICON : DEV_ICON) + '</div>' +
      '<div class="tx"><div class="nm">' + esc(c.name) + '</div>' +
      '<div class="mt">Son bağlantı: ' + ago(c.seen) + ' · Eşleşme: ' + dateTr(c.since) + '</div></div>' +
      '<button class="rm">Kaldır</button></div>').join('')
      : '<div class="ra-empty">Henüz eşleşmiş cihaz yok.<br>Soldaki adresi telefonda açarak başla.</div>';
  }
  function renderFirmware(d) {
    $('raFwVer').textContent = d && d.version ? 'v' + d.version : 'Yayında sürüm yok';
    $('raFwMeta').textContent = d && d.version ? 'Yayın: ' + dateTr(d.date) + ' · ' + (d.size / 1048576).toFixed(2) + ' MB'
      : 'firmware.bin yükleyin ya da kumanda klasöründe tools/yayinla.sh çalıştırın';
  }
  function loadRemote() {
    fetch('/api/remote-access').then(r => r.json()).then(renderRemote).catch(() => {});
    fetch('/api/remote/firmware').then(r => r.json()).then(renderFirmware).catch(() => {});
  }
  $('raFwBtn').addEventListener('click', () => $('raFwFile').click());
  $('raFwFile').addEventListener('change', e => {           // bilgisayarda derlenen firmware.bin
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    fetch('/api/remote/firmware', { method: 'POST', body: f }).then(r => r.json()).then(d => {
      if (d.error) throw new Error(d.error);
      renderFirmware(d);
      if (window.showToast) window.showToast('Kumanda yazılımı v' + d.version + ' yayında');
    }).catch(err => { if (window.showToast) window.showToast(err.message || 'Yüklenemedi'); });
  });
  raList.addEventListener('click', e => {
    const b = e.target.closest('.rm');
    if (!b) return;
    if (!b.classList.contains('confirm')) {                     // ikinci dokunuşla onay
      raList.querySelectorAll('.rm.confirm').forEach(x => { x.classList.remove('confirm'); x.textContent = 'Kaldır'; });
      b.classList.add('confirm'); b.textContent = 'Emin misin?';
      clearTimeout(b.__t); b.__t = setTimeout(() => { b.classList.remove('confirm'); b.textContent = 'Kaldır'; }, 4000);
      return;
    }
    const row = b.closest('.ra-dev');
    fetch('/api/clients/' + encodeURIComponent(row.dataset.id), { method: 'DELETE' })
      .then(() => { if (window.showToast) window.showToast(row.querySelector('.nm').textContent + ' kaldırıldı'); loadRemote(); })
      .catch(loadRemote);
  });
  Live.on('clients', () => { if (pages[currentPage] && pages[currentPage].classList.contains('page-3')) loadRemote(); });

  // ------------------------------------------------------------ sayfa açık/kapalı
  function onVisibility() {
    const active = __VIEW.classList.contains('active');
    if (active && !timer) { refresh(); timer = setInterval(refresh, 2000); goToPage(0); }
    if (!active && timer) { clearInterval(timer); timer = null; closeModal(); }
  }
  new MutationObserver(onVisibility).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  // İlk açılışta sahte değerler görünmesin
  if (throttleSub) throttleSub.textContent = 'CM5';
  fetch('/api/update').then(r => r.json()).then(renderUpdate).catch(() => setUpdateText('Denetlenmedi', false));

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
