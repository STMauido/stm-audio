  // Bluetooth müzik ekranı: telefondan çalan şarkı (AVRCP), ilerleme, kontroller (/api/bt/player/*).
  const screenEl = $('screen');
  const connLabel = $('connLabel');
  const titleEl = $('trackTitle');
  const artistEl = $('trackArtist');
  const albumEl = $('trackAlbum');
  const fmtRow = __VIEW.querySelector('.info .fmt-row');
  const fill = $('progressFill');
  const timeElapsed = $('timeElapsed');
  const timeTotal = $('timeTotal');
  const playIcon = $('playIcon');
  const playBtn = $('playBtn');

  let bt = null;
  let posBase = 0, posAt = 0;        // son bilinen konum (ms) ve o anın zamanı (çalarken ileri sayılır)

  function fmt(ms) {
    if (ms == null || ms < 0) return '--:--';
    const s = Math.floor(ms / 1000);
    return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  }
  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }

  function connected() { return bt && bt.devices.find(d => d.connected && d.audio); }

  function tickProgress() {
    const now = bt && bt.now;
    if (!now || !now.duration_ms) { fill.style.width = '0%'; timeElapsed.textContent = '--:--'; timeTotal.textContent = '--:--'; return; }
    let pos = posBase + (now.status === 'playing' ? Date.now() - posAt : 0);
    pos = Math.min(pos, now.duration_ms);
    fill.style.width = (pos / now.duration_ms * 100) + '%';
    timeElapsed.textContent = fmt(pos);
    timeTotal.textContent = fmt(now.duration_ms);
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) tickProgress(); }, 1000);

  function render() {
    const dev = connected();
    screenEl.classList.toggle('no-connection', !dev);
    if (!dev) return;
    const now = bt.now || {};
    const playing = now.status === 'playing';
    connLabel.textContent = playing || bt.streaming ? dev.name + '’dan çalıyor' : dev.name + ' bağlı';
    const title = now.title || 'Telefonda müzik başlatın';
    if (window.Marquee) Marquee.set(titleEl, title); else titleEl.textContent = title;
    artistEl.textContent = now.artist || (now.title ? '' : 'Ses bu cihazdan çalınacak');
    albumEl.textContent = now.album && now.album !== now.title ? now.album : '';
    fmtRow.innerHTML = (now.codec ? '<span class="chip">' + esc(now.codec) + '</span>' : '') + '<span class="chip">A2DP</span>';
    playIcon.innerHTML = playing ? '<path d="M8 5h4v14H8zM13 5h4v14h-4z"/>' : '<path d="M7 5l13 7-13 7z"/>';
    playBtn.setAttribute('aria-label', playing ? 'Duraklat' : 'Oynat');
    tickProgress();
  }

  function command(cmd) {
    fetch('/api/bt/player/' + cmd, { method: 'POST' }).then(r => r.json()).then(s => {
      if (s && s.devices) { bt = s; render(); }
    }).catch(() => {});
  }
  playBtn.addEventListener('click', () => command(bt && bt.now && bt.now.status === 'playing' ? 'pause' : 'play'));
  $('prevBtn').addEventListener('click', () => command('previous'));
  $('nextBtn').addEventListener('click', () => command('next'));

  let wasStreaming = false;
  Live.on('bt', s => {
    const prevPos = bt && bt.now && bt.now.position_ms;
    bt = s;
    if (s.now && s.now.position_ms != null && s.now.position_ms !== prevPos) { posBase = s.now.position_ms; posAt = Date.now(); }
    render();
    // telefonda müzik başlayınca: ana sayfa ya da web radyodaysan bu ekrana geç
    if (s.streaming && !wasStreaming) {
      const cur = document.body.querySelector('.view.active');   // body.: derleme 'document.' seçicilerini bu sayfayla sınırlar
      if (cur && (cur.id === 'view-home' || cur.id === 'view-webradio')) showView('btmedia');
    }
    wasStreaming = s.streaming;
  });

  // ekran açılınca başlık ölçülerini yeniden hesapla (gizliyken ölçülemez)
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active') && window.Marquee) setTimeout(() => Marquee.refresh(titleEl), 350);
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('homeBtn').addEventListener('click', () => showView('home'));
  $('connPill').addEventListener('click', () => showView('bluetooth'));
  $('goToBtSettings').addEventListener('click', () => showView('bluetooth'));
  $('btSettingsBtn').addEventListener('click', () => showView('bluetooth'));
  $('radioBtn').addEventListener('click', () => showView('webradio'));   // radyo sayfası açılınca radyo çalar, telefon duraklar
