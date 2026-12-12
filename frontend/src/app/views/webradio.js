  // Web radyo ekranı: gerçek istasyonlar (/api/radio) + canlı durum (Live 'radio').
  const translations = {
    tr: {
      onAir: 'CANLI YAYIN', live: 'CANLI', sleepTimer: 'Uyku zamanlayıcısı (30 dk)',
      toggleWaveform: 'Görselleştiriciyi göster/gizle', previousStation: 'Önceki istasyon',
      nextStation: 'Sonraki istasyon', play: 'Oynat', pause: 'Durdur', favorite: 'Favori',
      stations: 'İstasyonlar', hideStations: 'İstasyonları gizle', all: 'Tümü', favorites: 'Favoriler',
      searchPlaceholder: 'İstasyon veya tür ara…', clearSearch: 'Aramayı temizle',
      favoriteThisStation: 'Bu istasyonu favorile', stationsWord: 'istasyon',
      noMatchingSongs: 'Eşleşen istasyon yok', noFavoritesYet: 'Henüz favori istasyon yok',
      webRadio: 'Web Radyo', nowPlaying: 'Şimdi çalıyor: ', connecting: 'Bağlanıyor…',
      reconnecting: 'Yayın koptu · yeniden bağlanıyor…', stopped: 'Durduruldu',
      noInfo: 'Yayın bilgisi yok', chooseStation: 'Bir istasyon seçin', offline: 'Sunucuya bağlanılamıyor',
    },
    en: {
      onAir: 'ON AIR', live: 'LIVE', sleepTimer: 'Sleep timer (30 min)', toggleWaveform: 'Toggle visualizer',
      previousStation: 'Previous station', nextStation: 'Next station', play: 'Play', pause: 'Stop',
      favorite: 'Favorite', stations: 'Stations', hideStations: 'Hide stations', all: 'All',
      favorites: 'Favorites', searchPlaceholder: 'Search stations or genres…', clearSearch: 'Clear search',
      favoriteThisStation: 'Favorite this station', stationsWord: 'stations',
      noMatchingSongs: 'No matching stations', noFavoritesYet: 'No favorite stations yet',
      webRadio: 'Web Radio', nowPlaying: 'Now playing: ', connecting: 'Connecting…',
      reconnecting: 'Stream lost · reconnecting…', stopped: 'Stopped', noInfo: 'No stream info',
      chooseStation: 'Choose a station', offline: 'Cannot reach server',
    },
  };
  let currentLang = 'tr';
  function t(key) {
    return (translations[currentLang] && translations[currentLang][key]) || translations.en[key] || key;
  }

  // ------------------------------------------------------------ elemanlar
  const titleEl = __VIEW.querySelector('.info .title');
  const artistEl = __VIEW.querySelector('.info .artist');
  const fmtRow = __VIEW.querySelector('.info .fmt-row');
  const art = __VIEW.querySelector('.art');
  const freqNum = art.querySelector('.freq .num');
  const freqUnit = art.querySelector('.freq .unit');
  const playBtn = $('playBtn');
  const playIcon = $('playIcon');
  const favBtn = $('favBtn');
  const visContainer = $('liveVisualizer');
  const liveElapsedEl = $('liveElapsed');
  const queuePanel = $('queuePanel');
  const queueList = $('queueList');
  const queueCountEl = $('queueCount');
  const queueEmpty = $('queueEmpty');
  const searchWrap = $('queueSearch');
  const searchInput = $('queueSearchInput');
  const favoritesStripEl = $('favoritesStrip');
  const favIconSvg = (__VIEW.querySelector('.q-fav-btn') || {}).innerHTML || '♥';

  // Logo varsa: kapak penceresini doldurur, renkli zemin/halkalar gizlenir;
  // arka plandaki bulanık ışık da logodan oluşur. Logo yoksa tasarımdaki renkler kalır.
  const style = document.createElement('style');
  style.textContent =
    '#view-webradio .art.has-logo { background: #fff; }' +
    '#view-webradio .art.has-logo::after, #view-webradio .art.has-logo .rings, #view-webradio .art.has-logo .freq { display: none; }' +
    '#view-webradio .art-logo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: none; }' +
    '#view-webradio .art.has-logo .art-logo { display: block; }' +
    '#view-webradio .art.has-logo.wide-logo .art-logo { object-fit: contain; padding: 28px; }' +
    '#view-webradio .queue-item .q-info { flex: 1; }' +   // kalp düğmesi her satırda sağa yaslansın
    '#view-webradio .info .title, #view-webradio .info .album, #view-webradio .info .artist { white-space: nowrap; overflow: hidden; min-width: 0; max-width: 100%; }' +
    '#view-webradio .info .artist { display: flex; }' +
    '#view-webradio .info .album { display: none; }' +
    '#view-webradio .page-title { position: absolute; top: 24px; left: 92px; height: 54px; z-index: 20; display: flex; align-items: center;' +
    '  font: 500 22px "Space Grotesk", sans-serif; color: var(--text-2); white-space: nowrap; pointer-events: none; }' +
    '#view-webradio .info .artist .np-lbl { flex: none; white-space: pre; }' +
    '#view-webradio .info .artist .np-lbl:empty { display: none; }' +
    '#view-webradio .info .artist .np-val { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; }';
  document.head.appendChild(style);

  const artLogo = document.createElement('img');
  artLogo.className = 'art-logo';
  artLogo.alt = '';
  art.appendChild(artLogo);
  // Kare olmayan logolar kırpılmasın (kenarlarda boşlukla ortalanır)
  artLogo.addEventListener('load', () => {
    const ratio = artLogo.naturalWidth / artLogo.naturalHeight;
    art.classList.toggle('wide-logo', ratio > 1.25 || ratio < 0.8);
  });
  const bgAmbient = __VIEW.querySelector('.bg-ambient');
  // Tam Ekran Kapak düzeninde logonun net, büyük hali (bulanık arka planın üstünde; app/player-layout.js gösterir)
  const bgLogoEl = document.createElement('div');
  bgLogoEl.className = 'bg-logo';
  bgAmbient.after(bgLogoEl);
  let bgLogo = null;   // arka planda şu an hangi logo var (gereksiz yeniden bulanıklaştırmayı önler)

  let stations = [];
  let state = null;
  let currentTab = 'all';

  // ------------------------------------------------------------ yardımcılar
  function esc(s) { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; }
  function initials(name) {
    return name.split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toLocaleUpperCase('tr');
  }
  const PALETTE = ['#F2A65A', '#5B9BD9', '#B98BF0', '#4ECB71', '#F26CA7', '#E85D75', '#7B8CDE', '#D4A85C', '#3FC5C0', '#FF8A65'];
  function colorFor(id) {
    let h = 0;
    for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return PALETTE[h % PALETTE.length];
  }
  function fmt(s) {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(sec).padStart(2, '0');
  }
  async function api(path, body) {
    const r = await fetch('/api/' + path, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || ('Hata ' + r.status));
    return data;
  }
  function currentStation() {
    const id = state && state.station && state.station.id;
    return stations.find(s => s.id === id) || (state && state.station) || null;
  }

  // ------------------------------------------------------------ görselleştirici (tasarımdaki gibi)
  for (let i = 0; i < 48; i++) {
    const bar = document.createElement('span');
    bar.style.animationDuration = (0.6 + Math.random() * 0.8).toFixed(2) + 's';
    bar.style.animationDelay = (Math.random() * -1.4).toFixed(2) + 's';
    bar.style.height = (20 + Math.random() * 80) + '%';
    visContainer.appendChild(bar);
  }

  // ------------------------------------------------------------ şimdi çalıyor
  // uzun yazı alt satıra kaymaz, tek satırda kayar (Müzik Çalar'daki gibi); aynı yazı yeniden kurulmaz
  // sayfa adı ana sayfa düğmesinin yanında (istasyonun türü biliniyorsa yanına eklenir)
  const pageTitle = document.createElement('div');
  pageTitle.className = 'page-title no-i18n';
  $('homeBtn').after(pageTitle);
  // "Şimdi çalıyor:" sabit durur, yalnız şarkı bilgisi kayar
  artistEl.innerHTML = '<span class="np-lbl"></span><span class="np-val"></span>';
  const npLbl = artistEl.querySelector('.np-lbl'), npVal = artistEl.querySelector('.np-val');
  function setStatus(text, label) {
    npLbl.textContent = label || '';
    setLine(npVal, text);
  }
  function setLine(el, text) {
    if (el.__text === text) return;
    el.__text = text;
    if (window.Marquee) Marquee.set(el, text); else el.textContent = text;
  }
  function isOn() { return !!(state && state.desired); }

  // Bazı radyolar şarkı yerine kendi adını gönderir ("KRAL POP - KRAL POP"): tekrarı ayıkla
  function songLine(st) {
    const norm = s => (s || '').toLocaleLowerCase('tr').replace(/[^a-z0-9ğüşöçı]/g, '');
    let artist = state.artist, title = state.title;
    if (!title) return null;
    if (artist && norm(artist) === norm(title)) artist = null;
    const name = norm(st && st.name);
    if (!artist && name && norm(title) === name) return null;
    return (artist ? artist + ' - ' : '') + title;
  }

  // kapak görünümü (shell/cover-fx.js): logoya basılı tut -> seçici (Müzik Çalar'dakiyle aynı görünümler, ayrı seçim)
  const coverFx = CoverFx({ view: __VIEW, screen: __VIEW.querySelector('.screen'), art, key: 'radio_cover_style',
    bg: () => art.classList.contains('has-logo') && artLogo.src
      ? "#fff url('" + artLogo.src.replace(/'/g, "\\'") + "') center / " + (art.classList.contains('wide-logo') ? '76%' : 'cover') + ' no-repeat'
      : getComputedStyle(art).background,
    playing: () => !!(state && isOn() && state.state === 'play') });

  // ---------------------------------------------------------------- Sanatçı kartı (Bilgi düğmesi)
  // Yayının gönderdiği "sanatçı – şarkı" bilgisinden sanatçı aranır (Vikipedi; backend/lyrics.py, Müzik Çalar'daki kartla aynı
  // kaynak): fotoğraf, kısa tanım, tarihçe. Kart açıkken şarkı değişirse yeni sanatçıya geçer.
  const infoBtn = document.createElement('button');
  infoBtn.className = 'icon-btn';
  infoBtn.id = 'radioInfoBtn';
  infoBtn.setAttribute('aria-label', 'Sanatçı bilgisi');
  infoBtn.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>';
  $('favBtn').parentNode.insertBefore(infoBtn, $('favBtn'));
  const infoCard = document.createElement('div');
  infoCard.id = 'radioInfoCard';
  infoCard.innerHTML =
    '<div class="ri-head"><div class="ri-ht"><div class="ri-title no-i18n"></div><div class="ri-sub no-i18n"></div></div>' +
    '<button class="ri-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
    '<div class="ri-body"><div class="ri-img"></div><div class="ri-col"><div class="ri-name no-i18n"></div><div class="ri-desc no-i18n"></div><div class="ri-text no-i18n"></div><div class="ri-src"></div></div></div>';
  (__VIEW.querySelector('.screen') || __VIEW).appendChild(infoCard);
  const infoStyle = document.createElement('style');
  infoStyle.textContent =
    '#view-webradio #radioInfoCard { position: absolute; inset: 18px; z-index: 40; display: none; flex-direction: column; gap: 14px; padding: 22px 26px 24px; border-radius: 24px;' +
    '  background: #101014; border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 90px rgba(0,0,0,.7); }' +
    '#view-webradio #radioInfoCard.open { display: flex; }' +
    '#view-webradio .ri-head { display: flex; align-items: center; gap: 16px; flex: none; }' +
    '#view-webradio .ri-ht { flex: 1; min-width: 0; }' +
    '#view-webradio .ri-title { font: 600 28px "Space Grotesk", sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .ri-sub { font-size: 18px; color: #8C8C93; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .ri-close { width: 60px; height: 60px; flex: none; border-radius: 16px; border: none; background: #24242b; color: #fff; display: flex; align-items: center; justify-content: center; }' +
    '#view-webradio .ri-body { flex: 1; min-height: 0; display: flex; gap: 26px; }' +
    '#view-webradio .ri-img { flex: 0 0 400px; border-radius: 18px; background: #1a1a1f center 20% / cover no-repeat; display: none; }' +
    '#view-webradio .ri-img.on { display: block; }' +
    '#view-webradio .ri-col { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 10px; overflow-y: auto; padding-right: 6px; scrollbar-width: none; }' +
    '#view-webradio .ri-col::-webkit-scrollbar { display: none; }' +
    '#view-webradio .ri-name { font: 600 34px "Space Grotesk", sans-serif; }' +
    '#view-webradio .ri-desc { font-size: 19px; color: var(--accent); margin-top: -4px; }' +
    '#view-webradio .ri-text { font-size: 20px; line-height: 1.55; color: #C9C9CE; white-space: pre-line; }' +
    '#view-webradio .ri-src { font-size: 14px; color: #6f6f78; margin-top: auto; padding-top: 8px; }' +
    '#view-webradio #radioInfoBtn { color: var(--text); }';
  document.head.appendChild(infoStyle);
  let infoKey = null;
  function infoLoad() {
    const st = currentStation(), set = (c, t) => { infoCard.querySelector(c).textContent = t || ''; };
    const artist = (state && state.artist) || '', title = (state && state.title) || '';
    set('.ri-title', st ? st.name : T('Web Radyo'));
    set('.ri-sub', title ? (artist ? artist + ' — ' : '') + title : T('Şarkı bilgisi yok'));
    const key = artist + '|' + (artist ? '' : title);
    if (key === infoKey) return;
    infoKey = key;
    infoCard.querySelector('.ri-img').classList.remove('on');
    set('.ri-name', artist || title); set('.ri-desc', ''); set('.ri-src', '');
    if (!artist && !title) { set('.ri-text', T('Bu istasyon şarkı bilgisi göndermiyor.')); return; }
    set('.ri-text', T('Sanatçı bilgisi aranıyor…'));
    fetch('/api/music/artist?name=' + encodeURIComponent(artist) + '&alt=' + encodeURIComponent(title)).then(r => r.json()).then(a => {
      if (key !== infoKey) return;
      if (!a.found) {
        set('.ri-text', T(a.error === 'busy' ? 'Bilgi servisi şu an cevap vermiyor.' : a.error ? 'Bilgi alınamadı: internet bağlantısı yok' : 'Bu sanatçı hakkında bilgi bulunamadı'));
        if (a.error) infoKey = null;                // geçici hata: bir sonraki açılışta yeniden dene
        return;
      }
      set('.ri-name', a.name); set('.ri-desc', a.description ? a.description.charAt(0).toLocaleUpperCase('tr') + a.description.slice(1) : '');
      set('.ri-text', a.text); set('.ri-src', T('Kaynak: Vikipedi'));
      const img = infoCard.querySelector('.ri-img');
      if (a.image) { img.style.backgroundImage = "url('" + a.image.replace(/'/g, '%27') + "')"; img.classList.add('on'); }
      infoCard.querySelector('.ri-col').scrollTop = 0;
    }).catch(() => { if (key === infoKey) { set('.ri-text', T('Bilgi alınamadı: internet bağlantısı yok')); infoKey = null; } });
  }
  infoBtn.addEventListener('click', () => { infoCard.classList.add('open'); infoLoad(); });
  infoCard.querySelector('.ri-close').addEventListener('click', () => infoCard.classList.remove('open'));

  // ---------------------------------------------------------------- Geçmiş kartı (backend/radio_history.py)
  // Radyoda çalan son şarkılar, saatiyle: "az önce ne çalmıştı?". Kart açıkken yeni şarkı gelince başa eklenir.
  const histBtn = document.createElement('button');
  histBtn.className = 'icon-btn';
  histBtn.id = 'radioHistBtn';
  histBtn.setAttribute('aria-label', 'Çalan şarkılar');
  histBtn.innerHTML = '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7.5V12l3 2"/></svg>';
  infoBtn.parentNode.insertBefore(histBtn, infoBtn);
  const histCard = document.createElement('div');
  histCard.id = 'radioHistCard';
  histCard.innerHTML = '<div class="ri-head"><div class="ri-ht"><div class="ri-title">Çalan Şarkılar</div><div class="ri-sub" id="rhSub"></div></div>' +
    '<button class="rh-clear">Temizle</button>' +
    '<button class="ri-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
    '<div class="rh-list"></div>';
  infoCard.parentNode.appendChild(histCard);
  const histStyle = document.createElement('style');
  histStyle.textContent =
    '#view-webradio #radioHistCard { position: absolute; inset: 18px; z-index: 40; display: none; flex-direction: column; gap: 14px; padding: 22px 26px 24px; border-radius: 24px;' +
    '  background: #15151a; box-shadow: 0 30px 80px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.07); }' +
    '#view-webradio #radioHistCard.open { display: flex; }' +
    '#view-webradio #radioHistBtn { color: var(--text); }' +
    '#view-webradio .rh-clear { height: 60px; padding: 0 22px; flex: none; border-radius: 16px; border: none; background: #24242b; color: #C9C9CE; font: 600 18px "IBM Plex Sans", sans-serif; }' +
    '#view-webradio .rh-clear.sure { background: #E5484D; color: #fff; }' +
    '#view-webradio .rh-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; scrollbar-width: none; }' +
    '#view-webradio .rh-list::-webkit-scrollbar { display: none; }' +
    '#view-webradio .rh-day { font: 500 14px "IBM Plex Mono", monospace; letter-spacing: .08em; text-transform: uppercase; color: #8C8C93; padding: 8px 4px 2px; }' +
    '#view-webradio .rh-row { display: flex; align-items: center; gap: 18px; padding: 12px 18px; border-radius: 16px; background: #1e1e25; flex: none; }' +
    '#view-webradio .rh-time { font: 500 19px "IBM Plex Mono", monospace; color: var(--accent); flex: none; width: 62px; }' +
    '#view-webradio .rh-tx { flex: 1; min-width: 0; }' +
    '#view-webradio .rh-song { font-size: 21px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rh-artist { font-size: 17px; color: #C9C9CE; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rh-st { font-size: 16px; color: #8C8C93; flex: none; max-width: 260px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rh-empty { font-size: 20px; color: #8C8C93; padding: 30px 4px; }';
  document.head.appendChild(histStyle);
  let hist = [], histSure = null;
  const esc2 = v => { const e = document.createElement('div'); e.textContent = v == null ? '' : v; return e.innerHTML; };
  function histRender() {
    const loc = window.I18N ? I18N.locale() : 'tr-TR', today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString();
    let day = null;
    const html = hist.map(x => {
      const d = new Date(x.t * 1000), key = d.toDateString();
      let head = '';
      if (key !== day) {
        day = key;
        head = '<div class="rh-day' + (key === today || key === yest ? '' : ' no-i18n') + '">' +
          esc2(key === today ? T('Bugün') : key === yest ? T('Dün') : d.toLocaleDateString(loc, { day: 'numeric', month: 'long', weekday: 'long' })) + '</div>';
      }
      return head + '<div class="rh-row no-i18n"><span class="rh-time">' + d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' }) + '</span>' +
        '<div class="rh-tx"><div class="rh-song">' + esc2(x.title) + '</div>' + (x.artist ? '<div class="rh-artist">' + esc2(x.artist) + '</div>' : '') + '</div>' +
        '<span class="rh-st">' + esc2(x.station) + '</span></div>';
    }).join('');
    histCard.querySelector('.rh-list').innerHTML = html || '<div class="rh-empty">' + esc2(T('Henüz kayıt yok. Radyo çalarken şarkı adı gönderen istasyonların şarkıları burada birikir.')) + '</div>';
    $('rhSub').textContent = hist.length ? T('Son {n} şarkı', { n: hist.length }) : '';
    const c = histCard.querySelector('.rh-clear');
    c.textContent = T(histSure ? 'Emin misin?' : 'Temizle'); c.classList.toggle('sure', !!histSure); c.style.display = hist.length ? '' : 'none';
  }
  function histLoad() { fetch('/api/radio/history?limit=200').then(r => r.json()).then(d => { hist = d.items || []; histRender(); }).catch(() => {}); }
  histBtn.addEventListener('click', () => { infoCard.classList.remove('open'); histCard.classList.add('open'); histSure = null; histRender(); histLoad(); });
  histCard.querySelector('.ri-close').addEventListener('click', () => histCard.classList.remove('open'));
  histCard.querySelector('.rh-clear').addEventListener('click', () => {
    if (!histSure) { histSure = setTimeout(() => { histSure = null; histRender(); }, 5000); histRender(); return; }     // iki dokunuşla onay
    clearTimeout(histSure); histSure = null;
    fetch('/api/radio/history', { method: 'DELETE' }).then(() => { hist = []; histRender(); }).catch(() => {});
  });
  Live.on('radio_history', m => {
    if (m.cleared) hist = []; else if (m.item) { hist.unshift(m.item); hist.length = Math.min(hist.length, 200); }
    if (histCard.classList.contains('open')) histRender();
  });
  document.addEventListener('langchange', () => { if (histCard.classList.contains('open')) histRender(); });

  // ---------------------------------------------------------------- Dünya Radyoları kartı (backend/station_dir.py, radio-browser.info)
  // Şeridin sonundaki "+" açar: seçilen ülkenin en çok dinlenenleri, türe / ada göre süzme. Satıra ya da "Dinle"ye dokununca
  // istasyon listeye EKLENMEDEN çalar (kendi listesi değişmez); "Ekle" kalıcı olarak listeye alır.
  const findCard = document.createElement('div');
  findCard.id = 'radioFindCard';
  findCard.innerHTML = '<div class="ri-head"><div class="ri-ht"><div class="ri-title">Dünya Radyoları</div><div class="ri-sub" id="rfSub"></div></div>' +
    '<button class="ri-close" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
    '<div class="rf-bar"><input type="search" id="rfQ" maxlength="60" autocomplete="off" placeholder="İstasyon adı yaz (ör. Kral, Jazz, BBC)">' +
    '<button class="rf-cty no-i18n" id="rfCty"></button></div>' +
    '<div class="rf-tags" id="rfTags"></div><div class="rf-list" id="rfList"></div>' +
    '<div class="rf-cpick" id="rfCpick"><div class="ri-head"><div class="ri-ht"><div class="ri-title">Ülke seç</div><div class="ri-sub" id="rfCsub"></div></div>' +
    '<button class="ri-close" id="rfCclose" aria-label="Kapat"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg></button></div>' +
    '<div class="rf-bar"><input type="search" id="rfCq" maxlength="40" autocomplete="off" placeholder="Ülke adı yaz"></div><div class="rf-cgrid no-i18n" id="rfCgrid"></div></div>';
  infoCard.parentNode.appendChild(findCard);
  const findStyle = document.createElement('style');
  findStyle.textContent =
    '#view-webradio #radioFindCard { position: absolute; inset: 18px; z-index: 40; display: none; flex-direction: column; gap: 12px; padding: 20px 26px 22px; border-radius: 24px;' +
    '  background: #15151a; box-shadow: 0 30px 80px rgba(0,0,0,.6), inset 0 1px 0 rgba(255,255,255,.07); }' +
    '#view-webradio #radioFindCard.open { display: flex; }' +
    '#view-webradio .rf-bar { display: flex; gap: 12px; flex: none; }' +
    '#view-webradio .rf-bar input { flex: 1; min-width: 0; height: 58px; padding: 0 18px; border-radius: 16px; border: 1px solid rgba(255,255,255,.1); background: #0d0d11; color: #F5F4F1; font: 500 20px "IBM Plex Sans", sans-serif; outline: none; }' +
    '#view-webradio .rf-bar input:focus { border-color: var(--accent); }' +
    '#view-webradio .rf-seg { display: flex; flex: none; padding: 4px; border-radius: 16px; background: #0d0d11; }' +
    '#view-webradio .rf-seg button { height: 50px; padding: 0 20px; border: none; border-radius: 12px; background: transparent; color: #8C8C93; font: 600 17px "IBM Plex Sans", sans-serif; }' +
    '#view-webradio .rf-seg button.on { background: #2b2b35; color: #F5F4F1; }' +
    '#view-webradio .rf-cty { flex: none; height: 58px; display: flex; align-items: center; gap: 12px; padding: 0 18px 0 10px; border: none; border-radius: 16px; background: #0d0d11; color: #F5F4F1; font: 600 18px "IBM Plex Sans", sans-serif; max-width: 340px; }' +
    '#view-webradio .rf-cty span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rf-cc { flex: none; min-width: 44px; height: 38px; padding: 0 6px; border-radius: 10px; background: #2b2b35; display: flex; align-items: center; justify-content: center; font: 700 15px "IBM Plex Mono", monospace; letter-spacing: .5px; color: #C9C9CE; }' +
    '#view-webradio .rf-cty svg { flex: none; color: #8C8C93; }' +
    '#view-webradio .rf-cpick { position: absolute; inset: 0; z-index: 2; display: none; flex-direction: column; gap: 12px; padding: 20px 26px 22px; border-radius: 24px; background: #15151a; }' +
    '#view-webradio .rf-cpick.open { display: flex; }' +
    '#view-webradio .rf-cgrid { flex: 1; min-height: 0; overflow-y: auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; align-content: start; scrollbar-width: none; }' +
    '#view-webradio .rf-cgrid::-webkit-scrollbar { display: none; }' +
    '#view-webradio .rf-cgrid button { height: 64px; display: flex; align-items: center; gap: 12px; padding: 0 12px; border: none; border-radius: 14px; background: #1e1e25; color: #F5F4F1; font: 500 17px "IBM Plex Sans", sans-serif; text-align: left; min-width: 0; }' +
    '#view-webradio .rf-cgrid button.on { box-shadow: inset 0 0 0 2px var(--accent); }' +
    '#view-webradio .rf-cgrid button:active { transform: scale(.97); }' +
    '#view-webradio .rf-cgrid .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }' +
    '#view-webradio .rf-cgrid .tx b { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rf-cgrid .tx small { font-size: 14px; color: #8C8C93; }' +
    '#view-webradio .rf-cgrid .sep { grid-column: 1 / -1; height: 1px; background: rgba(255,255,255,.08); margin: 4px 0; }' +
    '#view-webradio .rf-row { cursor: pointer; }' +
    '#view-webradio .rf-row.temp { box-shadow: inset 0 0 0 2px var(--accent); }' +
    '#view-webradio .rf-tags { display: flex; gap: 8px; flex: none; overflow-x: auto; scrollbar-width: none; touch-action: pan-x; }' +
    '#view-webradio .rf-tags::-webkit-scrollbar { display: none; }' +
    '#view-webradio .rf-tags button { flex: none; height: 46px; padding: 0 18px; border: none; border-radius: 999px; background: #23232b; color: #C9C9CE; font: 500 17px "IBM Plex Sans", sans-serif; }' +
    '#view-webradio .rf-tags button.on { background: var(--accent); color: #17130d; font-weight: 600; }' +
    '#view-webradio .rf-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; scrollbar-width: none; }' +
    '#view-webradio .rf-list::-webkit-scrollbar { display: none; }' +
    '#view-webradio .rf-row { display: flex; align-items: center; gap: 16px; padding: 10px 14px; border-radius: 16px; background: #1e1e25; flex: none; }' +
    '#view-webradio .rf-row.playing { box-shadow: inset 0 0 0 2px var(--accent); }' +
    '#view-webradio .rf-logo { width: 56px; height: 56px; flex: none; border-radius: 13px; display: flex; align-items: center; justify-content: center; font: 700 19px "Space Grotesk", sans-serif; color: #fff; background: #333 center/contain no-repeat; }' +
    '#view-webradio .rf-tx { flex: 1; min-width: 0; }' +
    '#view-webradio .rf-name { font-size: 21px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rf-meta { font-size: 16px; color: #8C8C93; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
    '#view-webradio .rf-btn { height: 52px; padding: 0 20px; flex: none; border: none; border-radius: 14px; background: #2b2b35; color: #F5F4F1; font: 600 17px "IBM Plex Sans", sans-serif; }' +
    '#view-webradio .rf-btn.main { background: var(--accent); color: #17130d; }' +
    '#view-webradio .rf-btn.rm { background: rgba(232,93,117,.16); color: #E85D75; }' +
    '#view-webradio .rf-btn:disabled { opacity: .4; }' +
    '#view-webradio .rf-btn:active { transform: scale(.96); }' +
    '#view-webradio .rf-ok { font-size: 16px; color: #4ECB71; flex: none; }' +
    '#view-webradio .rf-more { height: 56px; flex: none; border: none; border-radius: 16px; background: #23232b; color: #F5F4F1; font: 600 18px "IBM Plex Sans", sans-serif; }' +
    '#view-webradio .rf-note { font-size: 20px; color: #8C8C93; padding: 26px 4px; }' +
    '#view-webradio .rf-src { font-size: 14px; color: #6f6f78; text-align: center; padding: 8px 0 2px; flex: none; }' +
    '#view-webradio .fav-add .fav-logo { background: none; box-shadow: none; border-radius: 0; color: #F5F4F1; }';
  document.head.appendChild(findStyle);
  // tür düğmeleri: Türk istasyonlarında etiketler dağınık (İngilizce + Türkçe), bu yüzden bir tür birkaç etiketi birlikte arar
  const RF_TAGS = [['', 'Popüler'], ['pop', 'Pop'], ['rock', 'Rock'], ['jazz|caz', 'Caz'], ['classical|klasik', 'Klasik'], ['news|haber|talk', 'Haber'], ['folk|türkü|halk', 'Türkü'],
    ['arabesk|damar', 'Arabesk'], ['slow|love|romantik', 'Slow'], ['dance|house|electronic|club', 'Dans'], ['oldies|80s|90s|nostalji', 'Nostalji'], ['chillout|lounge|ambient', 'Dinlendirici']];
  $('rfTags').innerHTML = RF_TAGS.map((x, i) => '<button class="' + (i ? '' : 'on') + '" data-tag="' + x[0] + '">' + x[1] + '</button>').join('');
  const RF = { q: '', country: 'TR', tag: '', items: [], offset: 0, more: false, seq: 0, mine: {}, countries: null };   // mine: bu oturumda eklenenler (uuid -> istasyon kimliği): "Kaldır" yalnız onlarda
  try { const c = localStorage.getItem('radio_dir_country'); if (c !== null && /^([A-Z]{2})?$/.test(c)) RF.country = c; } catch (e) {}
  // ülke adı: tarayıcının kendi sözlüğünden (seçili arayüz dilinde); bulunamazsa dizindeki İngilizce ad
  function ctyName(code, fallback) {
    if (!code) return T('Tüm dünya');
    try { return new Intl.DisplayNames([window.I18N ? I18N.locale() : 'tr-TR'], { type: 'region' }).of(code) || fallback || code; } catch (e) { return fallback || code; }
  }
  const GLOBE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
  function ctyBadge(code) { return '<i class="rf-cc">' + (code ? esc(code) : GLOBE) + '</i>'; }
  function ctyBtn() {
    $('rfCty').innerHTML = ctyBadge(RF.country) + '<span>' + esc(ctyName(RF.country)) + '</span>' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';
  }
  ctyBtn();
  function ctyRender() {
    const q = $('rfCq').value.trim().toLocaleLowerCase(), list = RF.countries || [];
    const name = c => ctyName(c.code, c.name);
    const cell = (code, label, count) => '<button data-c="' + code + '" class="' + (code === RF.country ? 'on' : '') + '">' + ctyBadge(code) +
      '<span class="tx"><b>' + esc(label) + '</b>' + (count ? '<small>' + esc(T('{n} istasyon', { n: count })) + '</small>' : '') + '</span></button>';
    const hit = c => !q || name(c).toLocaleLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q;
    let html = '';
    if (!q) {                                  // üstte: Türkiye, tüm dünya ve en çok istasyonu olanlar
      const tr = list.find(c => c.code === 'TR');
      html += cell('TR', ctyName('TR'), tr && tr.count) + cell('', T('Tüm dünya'), 0);
      list.filter(c => c.code !== 'TR').slice(0, 10).forEach(c => { html += cell(c.code, name(c), c.count); });
      html += '<div class="sep"></div>';
    }
    const loc = window.I18N ? I18N.locale() : 'tr-TR';
    list.filter(hit).slice().sort((a, b) => name(a).localeCompare(name(b), loc)).forEach(c => { html += cell(c.code, name(c), c.count); });
    $('rfCgrid').innerHTML = html || '<div class="rf-note">' + esc(T('Eşleşen ülke yok')) + '</div>';
    $('rfCsub').textContent = list.length ? T('{n} ülke', { n: list.length }) : '';
  }
  function ctyOpen() {
    $('rfCq').value = '';
    $('rfCpick').classList.add('open');
    $('rfCgrid').scrollTop = 0;
    if (RF.countries) { ctyRender(); return; }
    $('rfCgrid').innerHTML = '<div class="rf-note">' + esc(T('Yükleniyor…')) + '</div>';
    fetch('/api/radio/directory/countries').then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(d => { RF.countries = d.items || []; ctyRender(); })
      .catch(e => { $('rfCgrid').innerHTML = '<div class="rf-note">' + esc(T(e.message)) + '</div>'; });
  }
  function ctyClose() { $('rfCpick').classList.remove('open'); $('rfCq').blur(); if (window.OSK) OSK.close(); }
  function rfToast(m) { if (window.showToast) showToast(m, 3200); }       // kart açıkken sayfadaki hata satırı arkada kalır
  function rfNote(text) { $('rfList').innerHTML = '<div class="rf-note">' + esc(text) + '</div>'; $('rfSub').textContent = ''; }
  function rfRender() {
    const el = $('rfList'), cur = isOn() && state.station ? state.station.id : null, curUuid = isOn() && state.station ? state.station.uuid : null;
    if (!RF.items.length) { rfNote(T('Eşleşen istasyon bulunamadı.')); return; }
    el.innerHTML = RF.items.map((it, i) => {
      const meta = [it.tags.slice(0, 3).join(', '), it.codec && it.bitrate ? it.codec + ' ' + it.bitrate + ' kbps' : it.codec, RF.country ? '' : it.country].filter(Boolean).join(' · ');
      const sid = RF.mine[it.uuid];
      const btns = sid ? '<span class="rf-ok">' + esc(T('Eklendi')) + '</span><button class="rf-btn" data-a="play" data-i="' + i + '">' + esc(T('Çal')) + '</button><button class="rf-btn rm" data-a="rm" data-i="' + i + '">' + esc(T('Kaldır')) + '</button>'
        : it.added ? '<span class="rf-ok">' + esc(T('Listende')) + '</span><button class="rf-btn" data-a="play" data-i="' + i + '">' + esc(T('Çal')) + '</button>'
        : '<button class="rf-btn" data-a="listen" data-i="' + i + '">' + esc(T('Dinle')) + '</button><button class="rf-btn main" data-a="add" data-i="' + i + '">' + esc(T('Ekle')) + '</button>';
      return '<div class="rf-row no-i18n' + (sid && sid === cur ? ' playing' : '') + (curUuid && curUuid === it.uuid ? ' temp' : '') + '" data-i="' + i + '"><div class="rf-logo" style="background-color:' + colorFor(it.uuid) + '">' + esc(initials(it.name)) + '</div>' +
        '<div class="rf-tx"><div class="rf-name">' + esc(it.name) + '</div><div class="rf-meta">' + esc(meta || '—') + '</div></div>' + btns + '</div>';
    }).join('') + (RF.more ? '<button class="rf-more">' + esc(T('Daha fazla göster')) + '</button>' : '') +
      '<div class="rf-src">' + esc(T('Kaynak: radio-browser.info açık istasyon dizini')) + '</div>';
    // logo: dizindeki adres çoğu kez sitenin küçük simgesi, bazen de ölü; yüklenirse baş harflerin yerine geçer
    el.querySelectorAll('.rf-row').forEach((row, i) => {
      const it = RF.items[i], box = row.querySelector('.rf-logo');
      if (!it.favicon) return;
      const im = new Image();
      im.onload = () => { if (box.isConnected && im.naturalWidth > 1) { box.textContent = ''; box.style.backgroundColor = '#fff'; box.style.backgroundImage = "url('" + it.favicon.replace(/'/g, '%27') + "')"; } };
      im.src = it.favicon;
    });
    $('rfSub').textContent = T('{n} istasyon', { n: RF.items.length }) + (RF.more ? '+' : '') + ' · ' + T('dokununca listeye eklemeden çalar');
  }
  function rfLoad(more) {
    const seq = ++RF.seq, keep = more ? $('rfList').scrollTop : 0;
    if (!more) rfNote(T('Aranıyor…'));
    fetch('/api/radio/directory?q=' + encodeURIComponent(RF.q) + '&country=' + RF.country + '&tag=' + encodeURIComponent(RF.tag) + '&offset=' + (more ? RF.offset : 0))
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(d => { if (seq !== RF.seq) return; RF.items = more ? RF.items.concat(d.items) : d.items; RF.offset = d.offset; RF.more = d.more; rfRender(); $('rfList').scrollTop = keep; })
      .catch(e => { if (seq === RF.seq) { if (more) rfToast(T(e.message)); else rfNote(T(e.message)); } });
  }
  function findOpen() {
    infoCard.classList.remove('open'); histCard.classList.remove('open');
    findCard.classList.add('open');
    if (!RF.items.length) rfLoad();
  }
  function findClose() { $('rfCpick').classList.remove('open'); findCard.classList.remove('open'); $('rfQ').blur(); $('rfCq').blur(); if (window.OSK) OSK.close(); }
  findCard.querySelector('.ri-close').addEventListener('click', findClose);
  let rfT = null;
  $('rfQ').addEventListener('input', e => { const v = e.target.value.trim(); clearTimeout(rfT); rfT = setTimeout(() => { if (v !== RF.q) { RF.q = v; rfLoad(); } }, 600); });
  $('rfQ').addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(rfT); const v = e.target.value.trim(); if (v !== RF.q) { RF.q = v; rfLoad(); } e.target.blur(); } });
  $('rfCty').addEventListener('click', ctyOpen);
  $('rfCclose').addEventListener('click', ctyClose);
  let rfCt = null;
  $('rfCq').addEventListener('input', () => { clearTimeout(rfCt); rfCt = setTimeout(ctyRender, 250); });
  $('rfCgrid').addEventListener('click', e => {
    const b = e.target.closest('button[data-c]'); if (!b) return;
    ctyClose();
    if (b.dataset.c === RF.country) return;
    RF.country = b.dataset.c;
    try { localStorage.setItem('radio_dir_country', RF.country); } catch (err) {}
    ctyBtn(); rfLoad();
  });
  $('rfTags').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.classList.contains('on')) return;
    Array.from($('rfTags').children).forEach(x => x.classList.toggle('on', x === b));
    RF.tag = b.dataset.tag; rfLoad();
  });
  $('rfList').addEventListener('click', e => {
    if (e.target.closest('.rf-more')) { rfLoad(true); return; }
    const row = e.target.closest('.rf-row'), b = e.target.closest('.rf-btn');
    if (!b && !row) return;
    const it = RF.items[+(b || row).dataset.i]; if (!it) return;
    const a = b ? b.dataset.a : (it.added ? 'play' : 'listen');            // satırın boş yerine dokunmak = Dinle / Çal
    if (b) b.disabled = true;
    const keep = $('rfList').scrollTop, done = () => { rfRender(); $('rfList').scrollTop = keep; };
    if (a === 'listen') {                               // listeye eklemeden çal
      fetch('/api/radio/directory/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uuid: it.uuid }) })
        .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
        .then(st => { applyState(st); done(); })
        .catch(err => { rfToast(T(err.message)); done(); });
      return;
    }
    if (a === 'rm') {                                   // bu oturumda eklenen istasyonu geri çıkar
      fetch('/api/radio/stations/' + encodeURIComponent(RF.mine[it.uuid]), { method: 'DELETE' })
        .then(r => { if (!r.ok) throw new Error('Silinemedi'); delete RF.mine[it.uuid]; it.added = false; done(); })
        .catch(err => { rfToast(T(err.message)); done(); });
      return;
    }
    fetch('/api/radio/directory/add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ uuid: it.uuid, play: a !== 'add' }) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(st => { if (!it.added) RF.mine[it.uuid] = st.id; it.added = true; done(); })
      .catch(err => { rfToast(T(err.message)); done(); });
  });
  document.addEventListener('langchange', () => { if (findCard.classList.contains('open') && RF.items.length) rfRender(); });

  function renderNowPlaying() {
    const st = currentStation();
    const on = isOn();
    const playing = on && state.state === 'play';
    coverFx.render();
    if (infoCard.classList.contains('open')) infoLoad();          // şarkı değişti: kart yeni sanatçıya geçsin
    if (findCard.classList.contains('open') && RF.items.length) {
      const cur = on && st ? st.id : null;
      const curUuid = on && st ? st.uuid : null;
      findCard.querySelectorAll('.rf-row').forEach((row, i) => {
        const it = RF.items[i];
        row.classList.toggle('playing', !!(it && RF.mine[it.uuid] && RF.mine[it.uuid] === cur));
        row.classList.toggle('temp', !!(it && curUuid && curUuid === it.uuid));
      });
    }

    setLine(titleEl, st ? st.name : t('webRadio'));
    pageTitle.textContent = t('webRadio') + (st && st.genre ? ' · ' + st.genre : '');

    let line, label = '';
    if (!state) line = t('offline');
    else if (!on) line = state.message ? '⚠ ' + T(state.message) : (st ? t('stopped') : t('chooseStation'));
    else if (state.message) line = '⚠ ' + T(state.message);                 // ör. "İnternet bağlantısı bekleniyor…"
    else if (state.retrying) line = t('reconnecting');
    else if (!playing) line = t('connecting');
    else if ((line = songLine(st))) label = t('nowPlaying');
    else line = t('noInfo');
    setStatus(line, label);

    // format çipleri: sadece bilinen değerler
    const chips = [];
    if (playing) {
      if (state.codec) chips.push(state.codec);
      if (state.bitrate) chips.push(state.bitrate + ' kbps');
      if (state.channels) chips.push(state.channels === 1 ? 'Mono' : 'Stereo');
      if (state.samplerate) chips.push((state.samplerate / 1000).toLocaleString(window.I18N ? I18N.locale() : 'tr-TR', { maximumFractionDigits: 1 }) + ' kHz');
    }
    fmtRow.innerHTML = chips.map(c => '<span class="chip">' + esc(c) + '</span>').join('');

    // kapak alanı: logo varsa logo, yoksa baş harfler
    const logo = logoOf(st);
    art.classList.toggle('has-logo', !!logo);
    if (logo) {
      if (artLogo.getAttribute('src') !== logo) artLogo.src = logo;
    } else {
      freqNum.textContent = st ? initials(st.name) : '—';
      freqUnit.textContent = t('webRadio').toLocaleUpperCase('tr');
    }
    // arka plan: logo varsa bulanık logo, yoksa tasarımdaki renkler
    if (bgLogo !== (logo || null)) {
      bgLogo = logo || null;
      bgAmbient.style.background = logo ? "url('" + logo + "') center/cover no-repeat" : '';
      bgLogoEl.style.backgroundImage = logo ? "url('" + logo + "')" : '';
      bgLogoEl.classList.toggle('has', !!logo);
    }

    playIcon.innerHTML = on ? '<path d="M8 5h4v14H8zM13 5h4v14h-4z"/>' : '<path d="M7 5l13 7-13 7z"/>';
    playIcon.style.marginLeft = on ? '0' : '3px';   // üçgen görsel olarak ortalı dursun
    playBtn.setAttribute('aria-label', on ? t('pause') : t('play'));
    playBtn.classList.toggle('spinning', !!on);                // çalarken çemberde dönen buzlu yay
    visContainer.classList.toggle('paused', !playing);
    __VIEW.querySelectorAll('.eq-bars').forEach(el => el.classList.toggle('eq-paused', !playing));

    const fav = !!(st && st.favorite);
    favBtn.classList.toggle('active', fav);
    favBtn.setAttribute('aria-pressed', String(fav));

    // listede ve favori şeridinde çalan istasyonu işaretle
    queueList.querySelectorAll('.queue-item').forEach(el => el.classList.toggle('playing', !!st && el.dataset.id === st.id));
    favoritesStripEl.querySelectorAll('.fav-preset').forEach(el => el.classList.toggle('active', !!st && el.dataset.id === st.id));
    tickElapsed();
  }

  // dizinden geçici çalınan istasyonun logosu internetteki bir adres: çoğu kez sitenin minik simgesi ya da ölü bağlantı.
  // Önce arkada yüklenir; yeterince büyükse (>= 48 px) gösterilir, değilse baş harfler kalır.
  const tempLogos = {};
  function logoOf(st) {
    if (!st || !st.logo) return null;
    if (!st.temp) return st.logo;
    const ok = tempLogos[st.logo];
    if (ok === undefined) {
      tempLogos[st.logo] = null;
      const im = new Image();
      im.onload = () => { tempLogos[st.logo] = im.naturalWidth >= 48; renderNowPlaying(); };
      im.onerror = () => { tempLogos[st.logo] = false; };
      im.src = st.logo;
    }
    return ok ? st.logo : null;
  }

  function tickElapsed() {
    const since = state && state.desired && state.started_at;
    liveElapsedEl.textContent = since ? fmt(Date.now() / 1000 - since) : '00:00';
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) tickElapsed(); }, 1000);

  // ------------------------------------------------------------ istasyon listesi
  function thumbStyle(st) {
    return st.logo
      ? "background:#fff url('" + st.logo + "') center/cover no-repeat;"
      : 'background:' + colorFor(st.id) + ';display:flex;align-items:center;justify-content:center;' +
        'font-family:\'Space Grotesk\',sans-serif;font-weight:600;font-size:20px;color:#fff;';
  }

  // ------------------------------------------------------------ sıralama (tutamaktan sürükle-bırak)
  // Telefon kumandasındaki (/m) Ayarlar > İstasyonlar > Sırala ile aynı: yeni sıra PUT /api/radio/order.
  const HANDLE_SVG = '<svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/>' +
    '<circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
  const sortStyle = document.createElement('style');
  sortStyle.textContent =
    '#view-webradio .q-handle { display: none; width: 44px; height: 56px; margin: -8px 0; flex: none; align-items: center; justify-content: center;' +
    '  color: var(--text-3); touch-action: none; cursor: grab; }' +
    '#view-webradio .queue-panel.sorting .q-handle { display: flex; }' +
    '#view-webradio .queue-panel.sorting .q-index, #view-webradio .queue-panel.sorting .q-fav-btn,' +
    '#view-webradio .queue-panel.sorting .eq-bars, #view-webradio .queue-panel.sorting .q-live-pill { display: none !important; }' +
    '#view-webradio .queue-panel.sorting .queue-item { cursor: default; border: 1px solid transparent; }' +
    '#view-webradio .queue-panel.sorting .queue-tabs, #view-webradio .queue-panel.sorting .queue-search { opacity: .35; pointer-events: none; }' +
    '#view-webradio .queue-item.dragging { position: relative; z-index: 5; background: #232329 !important; border-color: var(--accent) !important;' +
    '  box-shadow: 0 14px 30px rgba(0,0,0,.55); }' +
    '#view-webradio .sort-btn { display: inline-flex; align-items: center; gap: 8px; height: 44px; padding: 0 16px; border-radius: 12px;' +
    '  border: 1px solid var(--border); background: transparent; color: var(--text-2); font-size: 16px; font-weight: 600; cursor: pointer; }' +
    '#view-webradio .sort-btn.on { background: var(--accent); border-color: var(--accent); color: #1a1208; }';
  document.head.appendChild(sortStyle);
  let sorting = false, drag = null;
  const sortBtn = document.createElement('button');
  sortBtn.className = 'sort-btn';
  const SORT_LABEL = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>Sırala';
  sortBtn.innerHTML = SORT_LABEL;
  queueCountEl.before(sortBtn);
  function setSorting(on) {
    sorting = on;
    queuePanel.classList.toggle('sorting', on);
    sortBtn.classList.toggle('on', on);
    sortBtn.innerHTML = on ? 'Bitti' : SORT_LABEL;
    if (!on) selEnd();
    if (on) {                                     // tüm liste, arama temiz
      currentTab = 'all'; tabAll.classList.add('active'); tabFav.classList.remove('active');
      searchInput.value = ''; if (window.OSK) window.OSK.close();
      filterStations();
    }
  }
  sortBtn.addEventListener('click', e => { e.stopPropagation(); setSorting(!sorting); });

  function rows() { return Array.from(queueList.querySelectorAll('.queue-item')); }
  function dragStart(y, handle) {
    const item = handle.closest('.queue-item');
    drag = { item, startY: y, off: 0, lastY: y, scroll: 0, raf: null };
    item.classList.add('dragging');
  }
  function dragMove(y) {
    if (!drag) return;
    drag.lastY = y;
    drag.off = y - drag.startY;
    const it = drag.item, prev = it.previousElementSibling, next = it.nextElementSibling;
    if (drag.off < 0 && prev && prev.classList.contains('queue-item')) {
      const h = prev.offsetHeight;
      if (-drag.off > h / 2) { queueList.insertBefore(it, prev); drag.startY -= h; drag.off += h; }
    } else if (drag.off > 0 && next && next.classList.contains('queue-item')) {
      const h = next.offsetHeight;
      if (drag.off > h / 2) { queueList.insertBefore(next, it); drag.startY += h; drag.off -= h; }
    }
    it.style.transform = 'translateY(' + drag.off + 'px)';
    // liste kenarına yaklaşınca kendiliğinden kaydır
    const r = queueList.getBoundingClientRect(), edge = 70;
    drag.scroll = y < r.top + edge ? -(r.top + edge - y) / 5 : y > r.bottom - edge ? (y - (r.bottom - edge)) / 5 : 0;
    if (drag.scroll && !drag.raf) drag.raf = requestAnimationFrame(autoScroll);
  }
  function autoScroll() {
    if (!drag) return;
    drag.raf = null;
    if (!drag.scroll) return;
    const before = queueList.scrollTop;
    queueList.scrollTop += drag.scroll;
    drag.startY -= queueList.scrollTop - before;     // kaydırılan kadar başlangıç da kayar
    dragMove(drag.lastY);
  }
  function dragEnd() {
    if (!drag) return;
    const it = drag.item;
    drag = null;
    it.classList.remove('dragging');
    it.style.transform = '';
    const ids = rows().map(el => el.dataset.id);
    if (ids.join(',') === stations.map(st => st.id).join(',')) return;
    stations.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    rows().forEach((el, i) => { const n = el.querySelector('.q-index'); if (n) n.textContent = i + 1; });
    fetch('/api/radio/order', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) })
      .then(r => { if (!r.ok) throw new Error(); if (window.showToast) window.showToast('Sıralama kaydedildi'); })
      .catch(() => { if (window.showToast) window.showToast('Sıralama kaydedilemedi'); loadStations(); });
  }
  // dokunmatik: dokunma olayları (parmak dikey kayınca işaretçi olayları iptal edilir); fare için mouse olayları
  queueList.addEventListener('touchstart', e => {
    const h = sorting && e.target.closest('.q-handle');
    if (!h) return;
    e.preventDefault(); e.stopPropagation();
    dragStart(e.touches[0].clientY, h);
  }, { passive: false });
  queueList.addEventListener('touchmove', e => { if (drag) { e.preventDefault(); dragMove(e.touches[0].clientY); } }, { passive: false });
  queueList.addEventListener('touchend', e => { if (drag) { e.preventDefault(); dragEnd(); } }, { passive: false });
  queueList.addEventListener('touchcancel', dragEnd);
  queueList.addEventListener('mousedown', e => {
    const h = sorting && e.target.closest('.q-handle');
    if (h) { e.preventDefault(); dragStart(e.clientY, h); }
  });
  document.addEventListener('mousemove', e => { if (drag) dragMove(e.clientY); });
  document.addEventListener('mouseup', () => dragEnd());

  // ------------------------------------------------------------ seçip silme (Sırala kipinde istasyona basılı tut)
  // Basılı tutunca seçim açılır: satırlara dokunarak tek tek seçilir ya da "Tümünü seç"; "Sil" iki dokunuşla onaylanır.
  const selStyle = document.createElement('style');
  selStyle.textContent =
    '#view-webradio .q-check { display: none; width: 30px; height: 30px; flex: none; border-radius: 50%; border: 2px solid var(--text-3);' +
    '  align-items: center; justify-content: center; }' +
    '#view-webradio .queue-panel.selecting .q-check { display: flex; }' +
    '#view-webradio .queue-panel.selecting .q-handle { display: none; }' +
    '#view-webradio .queue-item.selected .q-check { background: var(--accent); border-color: var(--accent); }' +
    '#view-webradio .queue-item.selected .q-check::after { content: ""; width: 12px; height: 7px; margin-top: -3px; border: solid #111;' +
    '  border-width: 0 0 3px 3px; transform: rotate(-45deg); }' +
    '#view-webradio .queue-panel.selecting .queue-item { cursor: pointer; }' +
    '#view-webradio .queue-item.selected { background: rgba(var(--accent-rgb),.10) !important; }' +
    // alttaki çubuk Müzik Çalar'ın seçim çubuğuyla (q-selbar) aynı görünümde
    '#view-webradio .sel-bar { position: absolute; left: 18px; right: 18px; bottom: 16px; z-index: 6; display: none; align-items: center; gap: 12px; padding: 12px 14px;' +
    '  border-radius: 16px; background: rgba(22,22,26,.97); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 16px 40px rgba(0,0,0,.55); }' +
    '#view-webradio .queue-panel.selecting .sel-bar { display: flex; }' +
    '#view-webradio .queue-panel.selecting .queue-list { padding-bottom: 96px; }' +
    '#view-webradio .queue-panel.selecting .sort-btn { opacity: .35; pointer-events: none; }' +
    '#view-webradio .sel-bar .sel-n { flex: 1; font-size: 18px; color: #F5F4F1; padding-left: 4px; white-space: nowrap; }' +
    '#view-webradio .sel-bar button { height: 52px; padding: 0 20px; border-radius: 13px; border: 1px solid rgba(255,255,255,.16); background: #1d1d22;' +
    '  color: #F5F4F1; font: 500 17px "IBM Plex Sans", sans-serif; white-space: nowrap; }' +
    '#view-webradio .sel-bar .sel-del { background: #E5484D; border-color: #E5484D; color: #fff; font-weight: 600; }' +
    '#view-webradio .sel-bar .sel-del.sure { background: #ff2d2d; border-color: #fff; }' +
    '#view-webradio .sel-bar button:disabled { opacity: .4; }' +
    '#view-webradio .sort-hint { font-size: 15px; color: var(--text-3); white-space: nowrap; display: none; }' +
    '#view-webradio .queue-panel.sorting:not(.selecting) .sort-hint { display: inline; }';
  document.head.appendChild(selStyle);
  const sortHint = document.createElement('span');
  sortHint.className = 'sort-hint';
  sortHint.textContent = T('Silmek için istasyona basılı tutun');
  sortBtn.before(sortHint);
  const selBar = document.createElement('div');
  selBar.className = 'sel-bar';
  selBar.innerHTML = '<span class="sel-n"></span><button class="sel-all"></button><button class="sel-cancel"></button><button class="sel-del"></button>';
  queuePanel.appendChild(selBar);
  const selN = selBar.querySelector('.sel-n'), selAllBtn = selBar.querySelector('.sel-all'), selDelBtn = selBar.querySelector('.sel-del');
  selBar.querySelector('.sel-cancel').textContent = T('Vazgeç');
  let sel = null, delBusy = false, delSure = null, lpFired = false;
  function selRender() {
    const n = sel ? sel.size : 0;
    selN.textContent = n + ' ' + T('seçili');
    selAllBtn.textContent = n === stations.length && n ? T('Seçimi kaldır') : T('Tümünü seç');
    clearTimeout(delSure); delSure = null;
    selDelBtn.classList.remove('sure');
    selDelBtn.textContent = T('Sil') + (n ? ' (' + n + ')' : '');
    selDelBtn.disabled = !n || delBusy;
  }
  function selStart(item) {
    sel = new Set();
    queuePanel.classList.add('selecting');
    if (window.OSK) window.OSK.close();
    if (item) selToggle(item); else selRender();
  }
  function selEnd() {
    sel = null;
    queuePanel.classList.remove('selecting');
    queueList.querySelectorAll('.queue-item.selected').forEach(el => el.classList.remove('selected'));
    selRender();
  }
  function selToggle(item) {
    const id = item.dataset.id;
    if (sel.has(id)) sel.delete(id); else sel.add(id);
    item.classList.toggle('selected', sel.has(id));
    selRender();
  }
  selAllBtn.addEventListener('click', () => {
    const all = sel.size !== stations.length;
    sel = new Set(all ? stations.map(st => st.id) : []);
    rows().forEach(el => el.classList.toggle('selected', all));
    selRender();
  });
  selBar.querySelector('.sel-cancel').addEventListener('click', selEnd);
  selDelBtn.addEventListener('click', async () => {
    if (!sel || !sel.size || delBusy) return;
    if (!delSure) {                                                  // ilk dokunuş: onay iste
      selDelBtn.classList.add('sure');
      selDelBtn.textContent = T('Emin misiniz? Tekrar dokunun');
      delSure = setTimeout(selRender, 4000);
      return;
    }
    const ids = Array.from(sel);
    delBusy = true; selRender();
    let ok = 0;
    for (const id of ids) {
      try { const r = await fetch('/api/radio/stations/' + encodeURIComponent(id), { method: 'DELETE' }); if (r.ok) ok++; } catch (e) { /* ağ hatası: sayılmaz */ }
    }
    delBusy = false;
    selEnd();
    await loadStations();
    if (window.showToast) window.showToast(ok === ids.length ? ok + ' ' + T('istasyon silindi') : ok + ' / ' + ids.length + ' ' + T('istasyon silindi'));
  });
  // basılı tutma: yalnız Sırala kipinde, sürükleme tutamağı dışında; parmak kayarsa iptal
  let lp = null;
  function lpStart(e, x, y) {
    if (!sorting || sel || delBusy || e.target.closest('.q-handle')) return;
    const item = e.target.closest('.queue-item'); if (!item) return;
    lp = { x, y, t: setTimeout(() => { lp = null; lpFired = true; selStart(item); setTimeout(() => { lpFired = false; }, 700); }, 550) };
  }
  function lpMove(x, y) { if (lp && Math.hypot(x - lp.x, y - lp.y) > 12) lpCancel(); }
  function lpCancel() { if (lp) { clearTimeout(lp.t); lp = null; } }
  queueList.addEventListener('touchstart', e => lpStart(e, e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  queueList.addEventListener('touchmove', e => lpMove(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  queueList.addEventListener('touchend', lpCancel);
  queueList.addEventListener('touchcancel', lpCancel);
  queueList.addEventListener('mousedown', e => lpStart(e, e.clientX, e.clientY));
  queueList.addEventListener('mousemove', e => lpMove(e.clientX, e.clientY));
  queueList.addEventListener('mouseup', lpCancel);
  queueList.addEventListener('contextmenu', e => { if (sorting) e.preventDefault(); });
  selRender();

  function renderList() {
    queueList.querySelectorAll('.queue-item').forEach(el => el.remove());
    stations.forEach((st, i) => {
      const item = document.createElement('div');
      item.className = 'queue-item' + (st.favorite ? ' favorited' : '');
      item.dataset.id = st.id;
      item.innerHTML =
        '<span class="q-index">' + (i + 1) + '</span>' +
        '<span class="q-handle" aria-label="Sürükle">' + HANDLE_SVG + '</span>' +
        '<div class="q-thumb" style="' + thumbStyle(st) + '">' + (st.logo ? '' : esc(initials(st.name))) + '</div>' +
        '<div class="q-info"><span class="q-title">' + esc(st.name) + '</span>' +
        '<span class="q-artist">' + esc(st.genre || t('webRadio')) + '</span></div>' +
        '<div class="eq-bars"><span></span><span></span><span></span><span></span><span></span></div>' +
        '<span class="q-dur">' + esc(st.codec || '') + '</span>' +
        '<span class="q-live-pill"><span class="dot"></span>' + t('live') + '</span>' +
        '<button class="q-fav-btn' + (st.favorite ? ' favorited' : '') + '" aria-pressed="' + st.favorite + '" aria-label="' +
        t('favoriteThisStation') + '">' + favIconSvg + '</button>';
      item.insertAdjacentHTML('afterbegin', '<span class="q-check"></span>');
      if (sel && sel.has(st.id)) item.classList.add('selected');
      item.addEventListener('click', () => {
        if (lpFired) { lpFired = false; return; }               // basılı tutmanın ardından gelen tıklama
        if (sel) selToggle(item); else if (!sorting) playStation(st.id);
      });
      item.querySelector('.q-fav-btn').addEventListener('click', e => { e.stopPropagation(); toggleFavorite(st.id); });
      queueList.insertBefore(item, queueEmpty);
    });
    queueCountEl.textContent = stations.length + ' ' + t('stationsWord');
    filterStations();
  }

  function filterStations() {
    const q = searchInput.value.trim().toLocaleLowerCase('tr');
    searchWrap.classList.toggle('has-value', q.length > 0);
    let visible = 0;
    queueList.querySelectorAll('.queue-item').forEach(item => {
      const st = stations.find(s => s.id === item.dataset.id);
      const text = (st.name + ' ' + (st.genre || '')).toLocaleLowerCase('tr');
      const match = (!q || text.includes(q)) && (currentTab === 'all' || st.favorite);
      item.style.display = match ? '' : 'none';
      if (match) visible++;
    });
    queueEmpty.textContent = currentTab === 'favorites' ? t('noFavoritesYet') : t('noMatchingSongs');
    queueEmpty.style.display = visible === 0 ? 'block' : 'none';
  }

  // Alt şerit: favori istasyonlar (en çok 20; hiç favori yoksa ilk 12 istasyon). Sığmayanlar için şerit
  // parmakla sağa-sola kaydırılır; o yönde başka istasyon varsa kenarda ok görünür (oka dokununca da kayar).
  const favWrap = document.createElement('div');
  favWrap.className = 'fav-wrap';
  favoritesStripEl.parentNode.insertBefore(favWrap, favoritesStripEl);
  favWrap.appendChild(favoritesStripEl);
  const ARROW = d => '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="' + d + '"/></svg>';
  const arrowL = document.createElement('button'), arrowR = document.createElement('button');
  arrowL.className = 'fav-arrow left'; arrowL.innerHTML = ARROW('M15 6l-6 6 6 6'); arrowL.setAttribute('aria-label', 'Önceki favoriler');
  arrowR.className = 'fav-arrow right'; arrowR.innerHTML = ARROW('M9 6l6 6-6 6'); arrowR.setAttribute('aria-label', 'Sonraki favoriler');
  favWrap.append(arrowL, arrowR);
  // "Dünya Radyoları": şeridin sağında sabit durur (Dünya Radyoları kartını açar); şerit onun önünde biter
  const addBtn = document.createElement('button');
  addBtn.className = 'fav-preset fav-add';
  addBtn.innerHTML = '<span class="fav-logo"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg></span><span class="fav-name">Dünya Radyoları</span>';
  addBtn.addEventListener('click', () => findOpen());
  favWrap.appendChild(addBtn);
  const favStyle = document.createElement('style');
  favStyle.textContent =
    '#view-webradio .fav-wrap { position: relative; flex: none; z-index: 1; }' +
    '#view-webradio .favorites-strip { justify-content: flex-start; overflow-x: auto; scroll-behavior: smooth;' +
    '  scrollbar-width: none; padding: 12px 0 2px; touch-action: pan-x; overscroll-behavior-x: contain; }' +
    '#view-webradio .favorites-strip::-webkit-scrollbar { display: none; }' +
    // ekranda tam 6 favori: şerit sağdaki "Dünya Radyoları" düğmesi ve ok boşluğundan önce biter (yarım kutucuk kalmaz),
    // kaydırma hep bir kutucuğun başında durur
    // solda da okun durduğu boşluk: kaydırınca sol ok favorilerin üstüne binmez (sağdaki gibi ayırıcı gibi durur)
    '#view-webradio .favorites-strip { gap: 10px; margin-left: 38px; margin-right: 192px; scroll-snap-type: x mandatory; }' +
    '#view-webradio .favorites-strip .fav-preset { flex: none; width: calc((100% - 50px) / 6); padding: 13px 8px 12px; gap: 8px; border-radius: 16px; scroll-snap-align: start; }' +
    '#view-webradio .favorites-strip .fav-logo { width: 62px; height: 62px; font-size: 20px; }' +
    '#view-webradio .favorites-strip .fav-name { font-size: 15.5px; }' +
    // az favori varken ortada dursun
    '#view-webradio .favorites-strip .fav-preset:first-child { margin-left: auto; }' +
    '#view-webradio .favorites-strip .fav-preset:last-child { margin-right: auto; }' +
    '#view-webradio .fav-arrow { position: absolute; top: 12px; bottom: 2px; width: 30px; border: none; border-radius: 12px;' +
    '  display: flex; align-items: center; justify-content: center; color: #F5F4F1; cursor: pointer; z-index: 2;' +
    '  background: rgba(12,12,16,.78); box-shadow: 0 0 18px 6px rgba(0,0,0,.45); opacity: 0; pointer-events: none; transition: opacity .2s ease; }' +
    '#view-webradio .fav-arrow.left { left: 0; background: rgba(255,255,255,.06); box-shadow: none; }' +
    '#view-webradio .fav-arrow.right { right: 154px; background: rgba(255,255,255,.06); box-shadow: none; }' +
    '#view-webradio .fav-add { position: absolute; right: 0; top: 12px; bottom: 2px; width: 144px; z-index: 3; padding: 13px 8px 12px; gap: 8px; border-radius: 16px;' +
    '  background: #1b1b21; border-color: rgba(255,255,255,.14); -webkit-backdrop-filter: none; backdrop-filter: none; }' +
    // dünya simgesi: arkasında yuvarlak zemin yok, simge kutunun tamamını kullanır (belirgin olsun)
    '#view-webradio .fav-add .fav-logo { width: 62px; height: 62px; }' +
    '#view-webradio .fav-add .fav-logo svg { width: 56px; height: 56px; }' +
    '#view-webradio .fav-add .fav-name { font-size: 15.5px; color: #F5F4F1; }' +
    '#view-webradio .fav-arrow.show { opacity: 1; pointer-events: auto; }';
  document.head.appendChild(favStyle);
  function updateArrows() {
    const el = favoritesStripEl;
    arrowL.classList.toggle('show', el.scrollLeft > 4);
    arrowR.classList.toggle('show', el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }
  favoritesStripEl.addEventListener('scroll', updateArrows, { passive: true });
  // oka dokununca bir sayfa (6 kutucuk) kayar
  arrowL.addEventListener('click', () => { favoritesStripEl.scrollLeft -= favoritesStripEl.clientWidth + 10; });
  arrowR.addEventListener('click', () => { favoritesStripEl.scrollLeft += favoritesStripEl.clientWidth + 10; });
  new MutationObserver(() => {
    if (!__VIEW.classList.contains('active')) return;
    setTimeout(updateArrows, 50);
    if (window.Marquee) setTimeout(() => [titleEl, npVal].forEach(el => { if (el.__text != null) Marquee.refresh(el); }), 350);
  })
    .observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  function renderFavoritesStrip() {
    favoritesStripEl.innerHTML = '';
    const favs = stations.filter(s => s.favorite);
    (favs.length ? favs.slice(0, 20) : stations.slice(0, 12)).forEach(st => {
      const btn = document.createElement('button');
      btn.className = 'fav-preset';
      btn.dataset.id = st.id;
      btn.innerHTML =
        '<span class="fav-logo" style="' + (st.logo ? 'background:#fff url(\'' + st.logo + '\') center/cover no-repeat;' : 'background:' + colorFor(st.id) + ';') + '">' +
        (st.logo ? '' : esc(initials(st.name))) + '</span>' +
        '<span class="fav-name">' + esc(st.name) + '</span>';
      btn.addEventListener('click', () => playStation(st.id));
      favoritesStripEl.appendChild(btn);
    });
    // çalan istasyon görünür olsun
    const act = favoritesStripEl.querySelector('.fav-preset.active');
    if (act) act.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    setTimeout(updateArrows, 50);
  }

  function renderAll() { renderList(); renderFavoritesStrip(); renderNowPlaying(); }

  // ------------------------------------------------------------ işlemler
  function showError(msg) {
    setStatus('⚠ ' + msg);
  }
  // Komut sonrası sunucunun döndürdüğü durumu hemen uygula (canlı bildirimi bekleme)
  function applyState(s) { if (s && 'desired' in s) { state = s; renderNowPlaying(); } }
  async function command(path, body) {
    try { applyState(await api(path, body || {})); } catch (e) { showError(e.message); }
  }
  function playStation(id) { return command('radio/play', { id }); }
  async function toggleFavorite(id) {
    const st = stations.find(s => s.id === id);
    if (!st) {                                          // dizinden geçici çalınan: kalp önce listeye ekler, sonra favori yapar
      const cur = state && state.station;
      if (!cur || !cur.temp || cur.id !== id) return;
      try { await api('radio/favorite', { id, favorite: true }); if (window.showToast) window.showToast(T('Listeye ve favorilere eklendi')); }
      catch (e) { if (window.showToast) window.showToast('⚠ ' + T(e.message)); else showError(e.message); }
      return;
    }
    try {
      const updated = await api('radio/favorite', { id, favorite: !st.favorite });
      st.favorite = updated.favorite;
      renderAll();
    } catch (e) { if (window.showToast) window.showToast('⚠ ' + e.message); else showError(e.message); }
  }

  playBtn.addEventListener('click', () => command(isOn() ? 'radio/stop' : 'radio/play'));
  $('prevBtn').addEventListener('click', () => command('radio/prev'));
  $('nextBtn').addEventListener('click', () => command('radio/next'));
  favBtn.addEventListener('click', () => { const st = currentStation(); if (st) toggleFavorite(st.id); });

  // Görselleştirici aç/kapa
  const waveBtn = $('waveBtn');
  waveBtn.addEventListener('click', () => {
    const on = waveBtn.getAttribute('aria-pressed') !== 'true';
    waveBtn.setAttribute('aria-pressed', String(on));
    waveBtn.classList.toggle('active', on);
    visContainer.style.visibility = on ? '' : 'hidden';
  });

  // Uyku zamanlayıcısı (backend'de sayar): her basış Kapalı → 15 → 30 → 60 → 90 dk → Kapalı.
  // Süre dolunca ses yavaşça kısılır, radyo durur, sistem beklemeye geçer.
  const sleepBtn = $('sleepBtn');
  const sleepBadge = $('sleepBadge');
  let sleepState = { minutes: 0, ends_at: null };
  function renderSleep() {
    const on = !!sleepState.ends_at;
    sleepBtn.classList.toggle('active', on);
    sleepBtn.setAttribute('aria-pressed', String(on));
    if (!on) { sleepBadge.textContent = ''; return; }
    const left = Math.max(0, Math.round(sleepState.ends_at - Date.now() / 1000));
    sleepBadge.textContent = fmt(left);
  }
  sleepBtn.addEventListener('click', () => {
    fetch('/api/sleep/cycle', { method: 'POST' }).then(r => r.json()).then(s => { sleepState = s; renderSleep(); }).catch(() => {});
  });
  Live.on('sleep', s => { sleepState = s; renderSleep(); });
  setInterval(() => { if (sleepState.ends_at && __VIEW.classList.contains('active')) renderSleep(); }, 1000);

  // Radyo kaydı (backend/recorder.py): yayın takılı diske (USB / SSD) olduğu gibi yazılır; istasyon değişince durur
  const recBtn = $('recBtn'), recBadge = $('recBadge'), recTime = $('recTime');
  let rec = null;
  function renderRec() {
    const on = !!(rec && rec.active);
    recBtn.classList.toggle('active', on);
    recBtn.setAttribute('aria-pressed', String(on));
    recBadge.classList.toggle('on', on);
    if (on) recTime.textContent = fmt(Math.max(0, Date.now() / 1000 - rec.current.started_at));
  }
  recBtn.addEventListener('click', () => {
    recBtn.classList.add('busy');
    fetch('/api/recorder/' + (rec && rec.active ? 'stop' : 'start'), { method: 'POST' })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Kayıt yapılamadı'); return d; }))
      .then(s => {
        if (s.active && !(rec && rec.active)) showToast(T('Kayıt başladı') + ' · ' + s.current.disk, 2600);
        rec = s; renderRec();
      })
      .catch(e => showToast(T(e.message), 3600))
      .finally(() => recBtn.classList.remove('busy'));
  });
  Live.on('recorder', s => {
    const was = rec && rec.active;
    rec = s; renderRec();
    if (was && !s.active) {                       // kayıt bitti: nereye kaydedildiğini ya da neden durduğunu söyle
      if (s.error) showToast(T(s.error), 4200);
      else if (s.last) showToast(T('Kayıt kaydedildi') + ': ' + s.last.disk + ' › ' + s.last.name, 4200);
    }
  });
  fetch('/api/recorder').then(r => r.json()).then(s => { rec = s; renderRec(); }).catch(() => {});
  setInterval(() => { if (rec && rec.active && __VIEW.classList.contains('active')) renderRec(); }, 1000);

  // İstasyon paneli, arama, sekmeler (tasarımdaki gibi)
  $('queueBtn').addEventListener('click', () => queuePanel.classList.add('open'));
  $('hideQueueBtn').addEventListener('click', () => { queuePanel.classList.remove('open'); setSorting(false); if (window.OSK) window.OSK.close(); });
  searchInput.addEventListener('input', filterStations);
  $('queueClearBtn').addEventListener('click', () => { searchInput.value = ''; filterStations(); searchInput.focus(); });
  const tabAll = $('tabAll'), tabFav = $('tabFavorites');
  tabAll.addEventListener('click', () => { currentTab = 'all'; tabAll.classList.add('active'); tabFav.classList.remove('active'); filterStations(); });
  tabFav.addEventListener('click', () => { currentTab = 'favorites'; tabFav.classList.add('active'); tabAll.classList.remove('active'); filterStations(); });

  // ------------------------------------------------------------ dil
  function applyLanguage(lang) {
    if (!translations[lang]) return;
    currentLang = lang;
    __VIEW.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.getAttribute('data-i18n')); });
    __VIEW.querySelectorAll('[data-i18n-aria]').forEach(el => el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria'))));
    __VIEW.querySelectorAll('[data-i18n-placeholder]').forEach(el => el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder'))));
    renderAll();
  }
  window.setAppLanguage = applyLanguage;

  // ------------------------------------------------------------ veri
  async function loadStations() {
    try {
      const data = await api('radio');
      stations = data.stations;
      if (!state) state = data.state;
      renderAll();
    } catch (e) { showError(t('offline')); }
  }

  Live.on('radio', s => {
    const prevId = state && state.station && state.station.id;
    state = s;
    // istasyon listede yoksa (ör. başka ekrandan eklendi) listeyi yenile
    // (dizinden geçici çalınan istasyon listede hiç olmaz: onda yenileme yok)
    if (s.station && !s.station.temp && !stations.some(x => x.id === s.station.id)) loadStations();
    else renderNowPlaying();
    // yeni istasyona geçildiyse listede görünür yap
    if (s.station && s.station.id !== prevId) {
      const el = queueList.querySelector('.queue-item[data-id="' + s.station.id + '"]');
      if (el && queuePanel.classList.contains('open')) el.scrollIntoView({ block: 'nearest' });
    }
  });

  // istasyon eklendi / silindi / sıralandı / logo değişti (telefon kumandası /m): listeyi yenile
  Live.on('stations', () => { if (!drag && !delBusy) loadStations(); });   // sürüklerken / silerken liste yenilenmesin

  let radioCfg = { autoplay_page: true };
  fetch('/api/settings/radio').then(r => r.json()).then(v => { radioCfg = v; }).catch(() => {});
  Live.on('settings', s => { if (s.section === 'radio') radioCfg = s.values; });

  // Sayfa açılınca: listeyi yenile; radyo çalmıyorsa son istasyonu başlat
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) {
      // son istasyonu kendiliğinden çal (Ayarlar > Genel Ayarlar > Oynatma'dan kapatılabilir; web kumandadan bakınca çalmaz)
      loadStations().then(() => { if (state && !state.desired && radioCfg.autoplay_page !== false && !window.REMOTE) command('radio/play'); });
    } else {
      queuePanel.classList.remove('open');
      setSorting(false);
    }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  // Başlangıç: sahte verileri temizle
  queueList.querySelectorAll('.queue-item').forEach(el => el.remove());
  fmtRow.innerHTML = '';
  applyLanguage(currentLang);
  loadStations();

  $('homeBtn').addEventListener('click', () => showView('home'));
