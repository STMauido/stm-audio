/* VU metre / spektrum: müzik çalarken tam ekran gösterge (radyo, MP3, Bluetooth).
   Açılır: ekrana ayarlanan süre dokunulmazsa (Ayarlar > Spektrum) ya da ana ekranda sağdan sola kaydırınca.
   Kapanır: ekrana dokununca ya da çalma durunca. Sağa/sola kaydırmak temayı değiştirir.
   Temalar: /meters (PeppyMeter 1280x720 resimleri + meters.json), "bar" = SpectrumEngine çubukları.
   Seviyeler backend'den gelir (Live 'levels', levels.py); açıkken /api/viz ile haber verilir. */
(function () {
  // çubuk (linear) temaların meters.txt koordinatları 800x480 için yazılmış, resimler 1280x720: ölçekle
  var LIN_SX = 1280 / 800, LIN_SY = 720 / 480;
  // ibreli temalarda da kadran merkezinin DİKEY konumu 480 yüksekliğe göre (yatay konum ve ibre mesafesi doğru)
  var CIRC_SY = 720 / 480;
  // bazı temalarda ibrenin alt ucu kadranın dışında görünür: bu y'nin altı gizlenir
  var NEEDLE_CLIP = { emerald: 505, tube: 505 };
  var MODE_MAP = { black: 'black-white', 'white-red-needle': 'white-red' };   // tasarım adı -> meters.json
  var ORDER = ['amp-gold', 'amp-black-white', 'amp-black-blue', 'amp-emerald', 'amp-orange', 'amp-crystal',
    'gold', 'black', 'blue', 'dash', 'emerald', 'gas', 'orange', 'red', 'tube', 'vertical-linear', 'white-red-needle', 'bar',
    'fire',                                       // Alev (app/fire-viz.js, WebGL)
    'fireplace',                                  // Şömine (app/fireplace-viz.js, WebGL: kor yatağı fotoğrafı + alevler)
    'neon-green', 'neon-blue', 'dolphin',         // Yeşil Damla, Mavi Neon, Yunus (app/bar-viz.js, Canvas 2D)
    'meadow', 'ocean', 'rain-glass',              // Çayır, Okyanus, Yağmurlu Cam (app/bar-viz.js)
    'drop-peak',                                  // Düşen Peak (app/bar-viz.js)
    'silver',                                     // Gümüş Çubuk (app/bar-viz.js)
    'terrain', 'dotmatrix', 'abyss',              // Yeşil Dağlar, Nokta Matris, Derin Su (app/bar-viz.js)
    'silk',                                       // İpek Dalga (app/bar-viz.js)
    // Buz Kristali (app/ice-viz.js): canvas görselleştirici, 8 mod
    'ice-kristal', 'ice-duman', 'ice-halka', 'ice-sarkit', 'ice-tunel', 'ice-yildirim', 'ice-aurora', 'ice-kure'];
  var MODE_NAMES = { bar: 'Çubuk', black: 'Siyah', blue: 'Mavi', dash: 'Kesikli', emerald: 'Zümrüt', gas: 'Gaz', gold: 'Altın',
    orange: 'Turuncu', red: 'Kırmızı', tube: 'Tüp', 'vertical-linear': 'Dikey Doğrusal', 'white-red-needle': 'Beyaz-Kırmızı İbre',
    'amp-gold': 'Altın Amfi', 'amp-black-white': 'Siyah Amfi', 'amp-black-blue': 'Mavi Amfi', 'amp-emerald': 'Zümrüt Amfi',
    'amp-orange': 'Turuncu Amfi', 'amp-crystal': 'Kristal' };
  var ICE_NAMES = { kristal: 'Kristal', duman: 'Duman', halka: 'Dalga Halkaları', sarkit: 'Sarkıtlar', tunel: 'Kar Tüneli',
    yildirim: 'Yıldırım', aurora: 'Aurora', kure: 'Küre' };
  Object.keys(ICE_NAMES).forEach(function (k) { MODE_NAMES['ice-' + k] = 'Buz · ' + ICE_NAMES[k]; });
  MODE_NAMES.fire = 'Alev';
  MODE_NAMES.fireplace = 'Şömine';
  MODE_NAMES['neon-green'] = 'Yeşil Damla';
  MODE_NAMES['neon-blue'] = 'Mavi Neon';
  MODE_NAMES.dolphin = 'Yunus';
  MODE_NAMES.meadow = 'Çayır';
  MODE_NAMES.ocean = 'Okyanus';
  MODE_NAMES['rain-glass'] = 'Yağmurlu Cam';
  MODE_NAMES['drop-peak'] = 'Düşen Peak';
  MODE_NAMES.silver = 'Gümüş Çubuk';
  MODE_NAMES.terrain = 'Yeşil Dağlar';
  MODE_NAMES.dotmatrix = 'Nokta Matris';
  MODE_NAMES.abyss = 'Derin Su';
  MODE_NAMES.silk = 'İpek Dalga';

  var cfg = { enabled: true, mode: 'gold', when: 'idle', delay_s: 30, bars: 48, segments: 22, fall_speed: 4, side_meters: true,
    ice_palette: 'ice', ice_sens: 1.2, ice_auto: false, fire_sens: 1.2, fire_speed: 1, fire_height: 1, fire_sparks: true };
  var ice = null;              // IceViz (Buz Kristali modları)
  var fire = null;             // FireViz (Alev)
  var barv = null;             // BarViz (Yeşil Damla / Mavi Neon)
  var meters = null;           // meters.json
  var open = false;
  var engine = null;           // SpectrumEngine (Çubuk modu)
  var needles = [];            // {el, def} ibreli temalar
  var info = null;             // amfi temaları: {def, art, title, artist, time, rate} (kapak + yazılar)
  var linear = [];             // {el, def, horizontal}
  var levels = { l: -90, r: -90, pl: -90, pr: -90, bands: [] };
  var shown = { l: 0, r: 0 };  // ibre konumu (0..1), balistik yumuşatma
  var raf = null, keepTimer = null;

  // ---------------------------------------------------------------- katman
  var style = document.createElement('style');
  style.textContent =
    'html.viz-on .view { visibility: hidden; }' +
    '#viz-overlay { position: absolute; inset: 0; z-index: 900; background: #000; opacity: 0; pointer-events: none;' +
    '  transition: opacity .35s ease; overflow: hidden; touch-action: none; }' +
    '#viz-overlay.open { opacity: 1; pointer-events: auto; }' +
    '#viz-overlay.closing { pointer-events: auto; }' +
    '#viz-overlay .vz-stage { position: absolute; left: 0; top: 0; width: 1280px; height: 720px; }' +
    '#viz-overlay img { position: absolute; user-select: none; -webkit-user-drag: none; pointer-events: none; }' +
    '#viz-overlay .vz-needle { will-change: transform; }' +
    '#viz-overlay .vz-clip { position: absolute; overflow: hidden; }' +
    '#viz-overlay .vz-clip img { position: absolute; left: 0; top: 0; }' +
    '#viz-overlay .vz-spec { position: absolute; inset: 0; display: flex; gap: 24px; padding: 90px 40px 40px; box-sizing: border-box;' +
    '  background: radial-gradient(circle at 50% 30%, #15151c, #050507 70%); }' +
    '#viz-overlay .vz-spec canvas { flex: 1; min-width: 0; height: 100%; }' +
    // Buz Kristali: tam ekran canvas (yazı yok)
    '#viz-overlay .vz-ice { position: absolute; inset: 0; background: #02060f; }' +
    '#viz-overlay .vz-ice canvas { position: absolute; inset: 0; width: 1280px; height: 720px; }' +
    '#viz-overlay .vz-meter { width: 44px; display: flex; flex-direction: column; align-items: center; }' +
    '#viz-overlay .vz-title { position: absolute; left: 0; right: 0; top: 22px; text-align: center; color: rgba(255,255,255,.75);' +
    '  font: 500 22px "IBM Plex Sans", system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 60px;' +
    '  text-shadow: 0 2px 6px rgba(0,0,0,.8); pointer-events: none; }' +
    '#viz-overlay .vz-toast { position: absolute; left: 50%; bottom: 30px; transform: translateX(-50%); padding: 10px 22px; border-radius: 999px;' +
    '  background: rgba(0,0,0,.65); color: #fff; font: 500 20px "IBM Plex Sans", system-ui, sans-serif; opacity: 0; transition: opacity .3s; pointer-events: none; }' +
    '#viz-overlay .vz-toast.show { opacity: 1; }' +
    // konum noktaları (üstte): kaç tema olduğunu ve hangisinde olunduğunu gösterir; yalnız tema değiştirilince kısa süre görünür
    '#viz-overlay .vz-pos { position: absolute; left: 50%; top: 64px; transform: translateX(-50%); z-index: 4; display: flex; align-items: center; gap: 7px;' +
    '  padding: 9px 14px; border-radius: 999px; background: rgba(8,8,11,.55); opacity: 0; transition: opacity .35s ease; pointer-events: none; }' +
    '#viz-overlay .vz-pos.show { opacity: 1; }' +
    '#viz-overlay .vz-pos i { width: 7px; height: 7px; border-radius: 50%; background: rgba(255,255,255,.3); transition: width .2s ease, background .2s ease; }' +
    '#viz-overlay .vz-pos i.on { width: 22px; border-radius: 4px; background: var(--accent); }' +
    // amfi temaları: kapak ve yazılar (konumlar temanın meters.txt'sinden)
    '#viz-overlay .vz-art { position: absolute; background: #15151a center/cover no-repeat; overflow: hidden; }' +
    '#viz-overlay .vz-art.empty { background: radial-gradient(circle at 50% 40%, #2a2a33, #0d0d11 75%); }' +
    '#viz-overlay .vz-art.logo { background-color: #fff; background-size: contain; }' +
    '#viz-overlay .vz-art svg { position: absolute; left: 50%; top: 50%; width: 38%; height: 38%; transform: translate(-50%,-50%); opacity: .35; display: none; }' +
    '#viz-overlay .vz-art.empty svg { display: block; }' +
    '#viz-overlay .vz-txt { position: absolute; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.15;' +
    '  font-family: "IBM Plex Sans", system-ui, sans-serif; pointer-events: none; }' +
    '#viz-overlay .vz-txt.digi { font-family: "IBM Plex Mono", monospace; font-weight: 500; }' +
    '#viz-overlay.amp .vz-title { display: none; }' +
    // tema seçici: basılı tutunca açılır, önizlemeler yatay kayar, dokunulan seçilir
    '#viz-overlay .vz-pick { position: absolute; inset: 0; z-index: 5; background: rgba(6,6,9,.94); opacity: 0; pointer-events: none;' +
    '  transition: opacity .25s ease; display: flex; flex-direction: column; justify-content: center; }' +
    '#viz-overlay .vz-pick.open { opacity: 1; pointer-events: auto; }' +
    '#viz-overlay .vz-pick-head { text-align: center; color: rgba(255,255,255,.55); font: 500 18px "IBM Plex Sans", system-ui, sans-serif; margin-bottom: 14px; }' +
    '#viz-overlay .vz-strip { display: flex; gap: 36px; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; touch-action: pan-x;' +
    '  padding: 16px 230px; scrollbar-width: none; }' +
    '#viz-overlay .vz-strip::-webkit-scrollbar { display: none; }' +
    '#viz-overlay .vz-card { flex: none; width: 820px; scroll-snap-align: center; display: flex; flex-direction: column; align-items: center; gap: 16px;' +
    '  transform: scale(.82); opacity: .45; transition: transform .2s ease, opacity .2s ease; }' +
    '#viz-overlay .vz-card.center { transform: scale(1); opacity: 1; }' +
    '#viz-overlay .vz-card .th { width: 820px; height: 461px; border-radius: 14px; background: #000 center/cover no-repeat;' +
    '  box-shadow: 0 12px 40px rgba(0,0,0,.6); border: 2px solid rgba(255,255,255,.08); }' +
    '#viz-overlay .vz-card.current .th { border-color: #F26CA7; }' +
    '#viz-overlay .vz-card .nm { color: #fff; font: 600 24px "IBM Plex Sans", system-ui, sans-serif; }' +
    '#viz-overlay .vz-card.current .nm::after { content: " · " var(--sel-txt, "seçili"); color: #F26CA7; font-weight: 500; }' +
    '#viz-overlay .vz-dots { display: flex; justify-content: center; gap: 10px; margin-top: 18px; }' +
    '#viz-overlay .vz-dots i { width: 9px; height: 9px; border-radius: 50%; background: rgba(255,255,255,.25); transition: all .2s ease; }' +
    '#viz-overlay .vz-dots i.on { background: #fff; width: 26px; border-radius: 5px; }' +
    // SpectrumEngine yan göstergeleri (spectrum-engine.js'in önerdiği stil)
    '#viz-overlay .se-meter-label { display:block; font-size:14px; color:#8C8C93; text-align:center; margin-bottom:6px; font-family:"IBM Plex Mono",monospace; }' +
    '#viz-overlay .se-meter-track { position:relative; flex:1; width:100%; overflow:hidden; }' +
    '#viz-overlay .se-meter-fill { position:absolute; inset:0; background:linear-gradient(to top,#3B82F6 0%,#E8484A 100%); }' +
    '#viz-overlay .se-meter-mask { position:absolute; left:0; right:0; top:0; background:#0a0a0e; border-bottom:1px solid rgba(0,0,0,.35); transition:height .03s linear; }' +
    '#viz-overlay .se-meter-tick { position:absolute; left:0; right:0; display:flex; align-items:center; justify-content:center;' +
    '  font-family:"IBM Plex Mono",monospace; font-size:11px; color:rgba(255,255,255,.85); transform:translateY(-50%); z-index:2; text-shadow:0 1px 2px rgba(0,0,0,.8); }';
  document.head.appendChild(style);

  var overlay = document.createElement('div');
  overlay.id = 'viz-overlay';
  overlay.innerHTML = '<div class="vz-stage"></div><div class="vz-title"></div><div class="vz-toast"></div><div class="vz-pos"></div>' +
    '<div class="vz-pick"><div class="vz-pick-head">Kaydırarak gez, beğendiğine dokun</div><div class="vz-strip"></div><div class="vz-dots"></div></div>';
  document.body.appendChild(overlay);
  var stage = overlay.querySelector('.vz-stage');
  var titleEl = overlay.querySelector('.vz-title');
  var toastEl = overlay.querySelector('.vz-toast');
  var pick = overlay.querySelector('.vz-pick'), strip = pick.querySelector('.vz-strip'), dots = pick.querySelector('.vz-dots');

  function loadMeters() {
    if (meters) return Promise.resolve(meters);
    return fetch('/meters/meters.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (m) { meters = m; return m; });
  }
  function img(src, x, y, dir) {
    var i = new Image();
    i.src = '/meters/' + (dir || '') + src;
    i.style.left = (x || 0) + 'px';
    i.style.top = (y || 0) + 'px';
    return i;
  }

  // ---------------------------------------------------------------- tema kurulumu
  function build(mode) {
    if (engine) { engine.destroy(); engine = null; }
    if (ice) { ice.destroy(); ice = null; }
    if (fire) { fire.destroy(); fire = null; }
    if (barv) { barv.destroy(); barv = null; }
    stage.innerHTML = '';
    needles = []; linear = []; info = null;
    overlay.classList.remove('amp');
    if (mode === 'bar') return buildSpectrum();
    if (String(mode).indexOf('ice-') === 0) return buildIce(mode.slice(4));
    if (mode === 'fire') return buildFire();
    if (mode === 'neon-green' || mode === 'neon-blue') return buildBarViz(mode === 'neon-blue' ? 'blue' : 'green');
    if (['fireplace', 'dolphin', 'meadow', 'ocean', 'rain-glass', 'drop-peak', 'silver', 'terrain', 'dotmatrix', 'abyss', 'silk'].indexOf(mode) >= 0) return buildBarViz(mode);
    var def = meters && meters[MODE_MAP[mode] || mode];
    if (!def) return buildSpectrum();
    // amfi (1280x720 "genişletilmiş") temaları: ölçek yok, ibre / çubuk konumu göstergenin köşesine göre
    var nat = !!def.native, dir = def.dir || '';
    var mx = nat ? def['meter.x'] : 0, my = nat ? def['meter.y'] : 0;
    if (nat) {
      overlay.classList.add('amp');
      stage.appendChild(img(def['screen.bgr'], 0, 0, dir));
    }
    stage.appendChild(img(def['bgr.filename'], def['meter.x'], def['meter.y'], dir));
    if (def['meter.type'] === 'circular') {
      ['left', 'right'].forEach(function (side) {
        var n = img(def['indicator.filename'], 0, 0, dir);
        n.className = 'vz-needle';
        var clipY = nat ? null : NEEDLE_CLIP[MODE_MAP[mode] || mode];
        n.onload = function () {
          // ibre resminin merkezi, kadran merkezinden "distance" kadar uzakta durur ve merkez etrafında döner
          n.style.left = (mx + def[side + '.origin.x'] - n.naturalWidth / 2) + 'px';
          n.style.top = (nat ? my + def[side + '.origin.y'] : def[side + '.origin.y'] * CIRC_SY) - n.naturalHeight / 2 + 'px';
        };
        if (clipY) {
          var layer = document.createElement('div');
          layer.style.cssText = 'position:absolute;inset:0;clip-path:inset(0 0 ' + (720 - clipY) + 'px 0);';
          layer.appendChild(n);
          stage.appendChild(layer);
        } else {
          stage.appendChild(n);
        }
        needles.push({ el: n, def: def, side: side });
      });
      if (def['fgr.filename']) stage.appendChild(img(def['fgr.filename'], def['meter.x'], def['meter.y'], dir));
    } else {
      var vertical = def.direction === 'bottom-top';
      ['left', 'right'].forEach(function (side) {
        var clip = document.createElement('div');
        clip.className = 'vz-clip';
        var ind = img(def['indicator.filename'], 0, 0, dir);
        clip.appendChild(ind);
        ind.onload = function () {
          clip.__x = nat ? mx + def[side + '.x'] : Math.round(def[side + '.x'] * LIN_SX);
          clip.__y = nat ? my + def[side + '.y'] : Math.round(def[side + '.y'] * LIN_SY);
          clip.style.left = clip.__x + 'px';
          clip.style.top = clip.__y + 'px';
          clip.style.width = ind.naturalWidth + 'px';
          clip.style.height = ind.naturalHeight + 'px';
          clip.__w = ind.naturalWidth; clip.__h = ind.naturalHeight;
        };
        stage.appendChild(clip);
        linear.push({ el: clip, img: ind, def: def, side: side, vertical: vertical, native: nat });
      });
    }
    if (nat) { buildInfo(def); updateInfo(); }        // kapak ve yazılar göstergenin üstünde
  }

  // ---------------------------------------------------------------- amfi temaları: kapak + yazılar
  var NOTE_SVG = '<svg viewBox="0 0 24 24" fill="#fff"><path d="M9 18V5l12-2v13" fill="none" stroke="#fff" stroke-width="1.6"/>' +
    '<circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
  function rgb(c, fb) { return Array.isArray(c) && c.length >= 3 ? 'rgb(' + c.slice(0, 3).join(',') + ')' : fb; }
  var WEIGHT = { bold: 700, regular: 400, light: 300 };
  function txt(def, key, digi) {
    var pos = def[key + '.pos'];
    if (!Array.isArray(pos)) return null;
    var style = pos[2] || 'regular';
    var el = document.createElement('div');
    el.className = 'vz-txt' + (digi ? ' digi' : '');
    var size = digi ? (def['font.size.digi'] || 30) : (def['font.size.' + style] || 24);
    var maxw = def[key + '.maxwidth'] || (key === 'playinfo.samplerate' ? 150 : 0) || def['playinfo.maxwidth'] || (digi ? 260 : 500);
    el.style.cssText = 'left:' + pos[0] + 'px;top:' + pos[1] + 'px;font-size:' + size + 'px;max-width:' + maxw + 'px;' +
      'font-weight:' + (digi ? 500 : WEIGHT[style] || 400) + ';color:' +
      // ses biçimi: kendi rengi yoksa temanın biçim simgesi rengi (ör. altın temada krem zeminde koyu)
      rgb(def[key + '.color'], rgb(key === 'playinfo.samplerate' && def['playinfo.type.color'], rgb(def['font.color'], '#ddd'))) + ';';
    // playinfo.center: başlık / sanatçı, verilen genişlik içinde ortalanır
    if (!digi && def['playinfo.center'] && /^playinfo\.(title|artist|album)$/.test(key)) {
      el.style.width = maxw + 'px'; el.style.textAlign = 'center';
    }
    el.__size = size;
    stage.appendChild(el);
    return el;
  }
  // kısa bilgi yazıları (ses biçimi, süre) kutusuna sığmazsa yazı küçülür (en fazla %40)
  function fit(el, text) {
    if (el.textContent === text) return;
    el.textContent = text;
    var size = el.__size;
    el.style.fontSize = size + 'px';
    while (el.scrollWidth > el.clientWidth + 1 && size > el.__size * 0.6) { size -= 1; el.style.fontSize = size + 'px'; }
  }
  function buildInfo(def) {
    info = { def: def };
    var ap = def['albumart.pos'], ad = def['albumart.dimension'];
    if (Array.isArray(ap) && Array.isArray(ad)) {
      var a = document.createElement('div');
      a.className = 'vz-art empty';
      a.style.cssText = 'left:' + ap[0] + 'px;top:' + ap[1] + 'px;width:' + ad[0] + 'px;height:' + ad[1] + 'px;';
      a.innerHTML = NOTE_SVG;
      stage.appendChild(a);
      info.art = a;
    }
    info.title = txt(def, 'playinfo.title');
    info.artist = txt(def, 'playinfo.artist');
    info.album = txt(def, 'playinfo.album');
    info.rate = txt(def, 'playinfo.samplerate');
    info.time = txt(def, 'time.remaining', true);
  }
  // çalan kaynağın bilgisi: {title, artist, album, art, logo, rate, remaining}
  function current() {
    if (window.VIZ_APP) {                                   // uygulama penceresi: çalan şarkı (Media Session) ya da uygulama adı
      var mt = media.app && media.app.meta;
      return mt && mt.title ? { title: mt.title, artist: mt.artist || window.VIZ_APP, album: mt.album || '', art: mt.art || null }
        : { title: window.VIZ_APP, artist: '', album: '' };
    }
    var b = media.bt, m = media.music, r = media.radio, a = media.airplay, sc = media.spconnect;
    if (sc && sc.playing) return { title: sc.title || 'Spotify', artist: sc.artist || '', album: sc.album || '', art: sc.art || null,
      remaining: sc.duration ? (sc.duration - sc.position) / 1000 - (Date.now() / 1000 - sc.at) : null };
    if (a && a.playing) return { title: a.title || 'AirPlay', artist: a.artist || '', album: a.album || '', art: a.art || null };
    if (b && b.streaming && b.now) return { title: b.now.title || 'Bluetooth', artist: b.now.artist || '', album: b.now.album || '' };
    if (m && m.active && m.state === 'play' && m.song) {
      var s = m.song, left = null;
      if (s.duration && m.elapsed != null) left = s.duration - (m.elapsed + (Date.now() / 1000 - (m.at || Date.now() / 1000)));
      return { title: s.title || '', artist: s.artist || '', album: s.album || '',
        art: s.file ? '/api/music/cover?file=' + encodeURIComponent(s.file) : null, remaining: left };
    }
    if (r) {
      var st = r.station ? r.station.name : 'Radyo';
      var rate = [];
      if (r.samplerate) rate.push((r.samplerate / 1000).toString().replace('.', ',') + ' kHz');
      if (r.bitrate) rate.push(r.bitrate + 'k');
      return { title: r.title || st, artist: r.title ? (r.artist || st) : '', album: r.title ? st : '',
        logo: r.station && r.station.logo, rate: rate.join(' · ') };
    }
    return {};
  }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function updateInfo() {
    if (!info) return;
    var c = current();
    if (info.title) info.title.textContent = c.title || '';
    if (info.artist) info.artist.textContent = c.artist || '';
    if (info.album) info.album.textContent = c.album || '';
    if (info.rate) fit(info.rate, c.rate || '');
    if (info.time) {
      // şarkı: kalan süre; radyo / Bluetooth: saat
      if (c.remaining != null && c.remaining >= 0) {
        var t = Math.floor(c.remaining);
        info.time.textContent = '-' + Math.floor(t / 60) + ':' + two(t % 60);
      } else {
        var d = new Date();
        info.time.textContent = two(d.getHours()) + ':' + two(d.getMinutes());
      }
    }
    if (info.art) {
      var url = c.art || c.logo || null;
      if (url === info.artUrl) return;
      info.artUrl = url;
      var a = info.art;
      a.classList.toggle('logo', !!c.logo && !c.art);
      if (!url) { a.classList.add('empty'); a.style.backgroundImage = ''; return; }
      var probe = new Image();                   // kapak yoksa (404) boş kapak kalır
      probe.onload = function () { if (info && info.art === a && info.artUrl === url) { a.classList.remove('empty'); a.style.backgroundImage = "url('" + url.replace(/'/g, "\\'") + "')"; } };
      probe.onerror = function () { if (info && info.art === a) { a.classList.add('empty'); a.style.backgroundImage = ''; } };
      probe.src = url;
    }
  }
  function buildBarViz(kind) {
    var wrap = document.createElement('div');
    wrap.className = 'vz-ice';                    // aynı tam ekran kutu
    wrap.style.background = '#000';
    stage.appendChild(wrap);
    try {
      barv = kind === 'fireplace' ? (window.FireplaceViz ? FireplaceViz.create(wrap) : null) : (window.BarViz ? BarViz.create(wrap, kind) : null);
    } catch (e) { barv = null; }
  }
  function buildFire() {
    var wrap = document.createElement('div');
    wrap.className = 'vz-ice';                    // aynı tam ekran kutu
    wrap.style.background = '#050302';
    stage.appendChild(wrap);
    if (!window.FireViz) return;
    try {
      fire = FireViz.create(wrap, { sens: cfg.fire_sens, speed: cfg.fire_speed, height: cfg.fire_height, sparks: cfg.fire_sparks });
    } catch (e) { fire = null; }
  }
  function buildIce(id) {
    var wrap = document.createElement('div');
    wrap.className = 'vz-ice';
    wrap.innerHTML = '<canvas></canvas>';
    stage.appendChild(wrap);
    if (!window.IceViz) return;
    ice = IceViz.create(wrap.querySelector('canvas'), {
      mode: id, palette: cfg.ice_palette, sens: cfg.ice_sens, auto: cfg.ice_auto,
      // otomatik mod geçişinde ekrana yazı çıkmaz
    });
  }
  function buildSpectrum() {
    var wrap = document.createElement('div');
    wrap.className = 'vz-spec';
    wrap.innerHTML = '<div class="vz-meter" id="vzMeterL"></div><canvas></canvas><div class="vz-meter" id="vzMeterR"></div>';
    stage.appendChild(wrap);
    if (!window.SpectrumEngine) return;
    engine = SpectrumEngine.create({
      canvas: wrap.querySelector('canvas'), leftMeter: wrap.querySelector('#vzMeterL'), rightMeter: wrap.querySelector('#vzMeterR'),
      bars: cfg.bars, segments: cfg.segments, fallSpeed: cfg.fall_speed, sideMeters: cfg.side_meters, demo: false,
    });
    engine.start();
  }

  // ---------------------------------------------------------------- çizim
  // dBFS -> gösterge (0..1): -32 dBFS = en sol, -4 dBFS = en sağ (radyo/pop ortalaması -11..-14 -> %65-75)
  function vuFrac(db) { return Math.max(0, Math.min(1, (db + 32) / 28)); }
  function frame() {
    raf = requestAnimationFrame(frame);
    ['l', 'r'].forEach(function (ch) {
      var target = vuFrac(levels[ch]);
      var k = target > shown[ch] ? 0.6 : 0.22;       // hızlı yüksel, biraz daha yavaş düş (hafif ibre ataleti)
      shown[ch] += (target - shown[ch]) * k;
    });
    needles.forEach(function (n) {
      var v = n.side === 'left' ? shown.l : shown.r;
      var a0 = n.def['start.angle'], a1 = n.def['stop.angle'];
      var angle = -(a0 + (a1 - a0) * v);
      n.el.style.transform = 'rotate(' + angle.toFixed(2) + 'deg) translateY(' + (-n.def.distance) + 'px)';
    });
    linear.forEach(function (m) {
      if (!m.el.__w) return;
      var v = m.side === 'left' ? shown.l : shown.r;
      var reg = m.def['position.regular'] || 0, over = m.def['position.overload'] || 0;
      var sc = m.native ? 1 : m.vertical ? LIN_SY : LIN_SX;
      var wReg = (m.def['step.width.regular'] || 0) * sc, wOver = (m.def['step.width.overload'] || m.def['step.width.regular'] || 0) * sc;
      var steps = Math.round(v * (reg + over));
      var px = Math.min(steps, reg) * wReg + Math.max(0, steps - reg) * wOver;
      if (m.vertical) {
        px = Math.min(px, m.el.__h);
        m.el.style.top = (m.el.__y + m.el.__h - px) + 'px';
        m.el.style.height = px + 'px';
        m.img.style.top = (px - m.el.__h) + 'px';
      } else {
        m.el.style.width = Math.min(px, m.el.__w) + 'px';
      }
    });
  }
  Live.on('levels', function (s) {
    levels = s;
    if (ice && open) ice.feed(s);
    if (fire && open) fire.feed(s);
    if (barv && open) barv.feed(s);
    if (engine && open) {
      engine.feedBars(s.bands || []);
      engine.feedStereo(Math.max(0, (s.pl + 60) / 60), Math.max(0, (s.pr + 60) / 60));
    }
  });

  // ---------------------------------------------------------------- aç / kapa
  var media = { radio: null, music: null, bt: null, app: null, airplay: null, spconnect: null };
  function nowPlaying() {
    if (window.VIZ_APP) { var mt = media.app && media.app.meta; return mt && mt.title ? (mt.artist ? mt.artist + ' — ' : '') + mt.title : window.VIZ_APP; }
    var b = media.bt, m = media.music, r = media.radio, a = media.airplay, sc = media.spconnect;
    if (sc && sc.playing) return sc.title ? (sc.artist ? sc.artist + ' — ' : '') + sc.title : 'Spotify';
    if (a && a.playing) return a.title ? (a.artist ? a.artist + ' — ' : '') + a.title : 'AirPlay' + (a.client ? ' · ' + a.client : '');
    if (b && b.streaming && b.now) return b.now.title ? (b.now.artist ? b.now.artist + ' — ' : '') + b.now.title : 'Bluetooth';
    if (m && m.active && m.state === 'play' && m.song) return (m.song.artist ? m.song.artist + ' — ' : '') + m.song.title;
    if (r && r.desired && r.state === 'play') {
      var st = r.station ? r.station.name : 'Radyo';
      return r.title ? st + ' · ' + (r.artist ? r.artist + ' — ' : '') + r.title : st;
    }
    return null;
  }
  function playing() { return nowPlaying() !== null; }

  var touching = 0;                     // ekranda parmak var mı (kendiliğinden açılma beklesin)
  document.addEventListener('touchstart', function (e) { touching = e.touches.length; }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) { touching = e.touches.length; }, { capture: true, passive: true });
  document.addEventListener('touchcancel', function () { touching = 0; }, { capture: true, passive: true });
  function show(reason) {
    if (open || !playing()) return false;
    // kendiliğinden açılış (boşta / çalma başladı): parmak ekrandayken ya da sağ kenar kaydırması sürerken açılmasın
    var auto = reason === 'idle' || reason === 'always';
    if (auto && (touching || (window.MediaEdge && MediaEdge.busy()))) return false;
    if (auto && document.querySelector('#lyricsCard.open, #radioInfoCard.open, #homeWallPick.open, .cover-pick.open')) return false;      // şarkı sözleri okunurken / seçim kartı açıkken kendiliğinden açılmasın
    if (window.MediaEdge) MediaEdge.cancel();
    if (media.app && media.app.active && !window.VIZ_APP) return false;  // YouTube açık (viz.html'de değil)
    loadMeters().catch(function () {}).then(function () {
      if (open) return;
      open = true;
      build(cfg.mode);
      titleEl.textContent = nowPlaying() || '';
      overlay.classList.add('open');
      // Spektrum açılınca (geçiş bittikten sonra) alttaki sayfayı çizdirme: kat kat sayfa (bulanık arka plan, kartlar) her karede
      // yeniden birleştirilip spektrumun kare hızını düşürüyordu (ana sayfanın üstünde 60 yerine ~35 kare/sn).
      clearTimeout(overlay.__hideT);
      overlay.__hideT = setTimeout(function () { if (open) document.documentElement.classList.add('viz-on'); }, 600);
      if (window.OSK) window.OSK.close();
      ping(); keepTimer = setInterval(ping, 3000);
      if (!raf) raf = requestAnimationFrame(frame);
    });
    return true;
  }
  function hide() {
    if (!open) return;
    open = false;
    closePicker();
    posEl.classList.remove('show');
    clearTimeout(overlay.__hideT);
    document.documentElement.classList.remove('viz-on');
    overlay.classList.remove('open');
    clearInterval(keepTimer);
    fetch('/api/viz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":false}' }).catch(function () {});
    setTimeout(function () {
      if (open) return;
      cancelAnimationFrame(raf); raf = null;
      if (engine) { engine.destroy(); engine = null; }
      if (ice) { ice.destroy(); ice = null; }
      if (fire) { fire.destroy(); fire = null; }
      if (barv) { barv.destroy(); barv = null; }
      stage.innerHTML = '';
    }, 400);
    idleSince = Date.now();
    // uygulama penceresindeki spektrum: kapanınca pencere de kapanır, uygulamaya dönülür
    if (window.VIZ_APP) fetch('/api/apps/viz/close', { method: 'POST' }).catch(function () {});
  }
  function ping() {
    fetch('/api/viz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":true}' }).catch(function () {});
  }
  function toast(t) {
    toastEl.textContent = t;
    toastEl.classList.add('show');
    clearTimeout(toastEl.__t);
    toastEl.__t = setTimeout(function () { toastEl.classList.remove('show'); }, 1600);
  }

  var posEl = overlay.querySelector('.vz-pos');
  function showPos(ms) {
    var cur = ORDER.indexOf(cfg.mode);
    if (posEl.children.length !== ORDER.length) posEl.innerHTML = ORDER.map(function () { return '<i></i>'; }).join('');
    for (var k = 0; k < posEl.children.length; k++) posEl.children[k].classList.toggle('on', k === cur);
    posEl.classList.add('show');
    clearTimeout(posEl.__t);
    posEl.__t = setTimeout(function () { posEl.classList.remove('show'); }, ms || 2200);
  }

  function setMode(next) {
    cfg.mode = next;
    build(next);
    toast(T(MODE_NAMES[next] || next));
    showPos();
    fetch('/api/settings/spectrum', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: next }) })
      .catch(function () {});
  }

  // ---------------------------------------------------------------- tema seçici (basılı tut)
  var picking = false, pickIdx = 0;
  function openPicker() {
    picking = true;
    pickIdx = Math.max(0, ORDER.indexOf(cfg.mode));
    strip.innerHTML = ORDER.map(function (m) {
      return '<div class="vz-card' + (m === cfg.mode ? ' current' : '') + '" data-mode="' + m + '">' +
        '<div class="th" style="background-image:url(\'/meters/thumbs/' + m + '.jpg?v=2\')"></div>' +
        '<div class="nm">' + (MODE_NAMES[m] || m) + '</div></div>';
    }).join('');
    dots.innerHTML = ORDER.map(function () { return '<i></i>'; }).join('');
    pick.classList.add('open');
    // seçili tema ortada açılsın (yerleşim oturduktan sonra; kaydırma yakalaması eski konumdan kaymasın)
    var i = Math.max(0, ORDER.indexOf(cfg.mode));
    strip.style.scrollSnapType = 'none';
    strip.scrollLeft = i * cardStep();
    for (var k = 0; k < strip.children.length; k++) {                // ortadaki kart hemen işaretli olsun
      strip.children[k].classList.toggle('center', k === i);
      if (dots.children[k]) dots.children[k].classList.toggle('on', k === i);
    }
    requestAnimationFrame(function () {
      strip.scrollLeft = i * cardStep();
      strip.style.scrollSnapType = '';
      markCenter();
    });
  }
  function closePicker() { picking = false; pick.classList.remove('open'); }
  function cardStep() { var c = strip.children[0]; return c ? c.offsetWidth + 36 : 856; }
  function markCenter() {
    var i = Math.round(strip.scrollLeft / cardStep());
    if (!strip.__remoteScroll) pickIdx = Math.max(0, Math.min(ORDER.length - 1, i));
    for (var k = 0; k < strip.children.length; k++) {
      strip.children[k].classList.toggle('center', k === i);
      if (dots.children[k]) dots.children[k].classList.toggle('on', k === i);
    }
  }
  strip.addEventListener('scroll', markCenter, { passive: true });
  // dokunuş (kaydırma değil): kaydırılırsa tarayıcı pointercancel verir, pointerup gelmez
  var px = null, py = null;
  pick.addEventListener('pointerdown', function (e) { px = e.clientX; py = e.clientY; e.stopPropagation(); });
  pick.addEventListener('pointercancel', function () { px = null; });
  pick.addEventListener('pointerup', function (e) {
    e.stopPropagation();
    if (px === null || Math.abs(e.clientX - px) > 15 || Math.abs(e.clientY - py) > 15) { px = null; return; }
    px = null;
    var card = e.target.closest && e.target.closest('.vz-card');
    if (!card) { closePicker(); return; }                  // boş yere dokununca vazgeç
    var i = Array.prototype.indexOf.call(strip.children, card);
    var center = Math.round(strip.scrollLeft / cardStep());
    if (i !== center) { strip.scrollTo({ left: i * cardStep(), behavior: 'smooth' }); }
    closePicker();
    if (card.dataset.mode !== cfg.mode) setMode(card.dataset.mode);
  });

  // katmanda: dokun = kapat, yatay kaydır = tema değiştir, basılı tut = tema seçici
  var sx = null, sy = null, holdT = null, held = false;
  overlay.addEventListener('pointerdown', function (e) {
    sx = e.clientX; sy = e.clientY; held = false;
    clearTimeout(holdT);
    if (cfg.hold_picker !== false) holdT = setTimeout(function () { held = true; openPicker(); }, 600);   // ayar: basılı tut -> seçici
  });
  overlay.addEventListener('pointermove', function (e) {
    if (sx !== null && (Math.abs(e.clientX - sx) > 15 || Math.abs(e.clientY - sy) > 15)) clearTimeout(holdT);
  });
  overlay.addEventListener('pointercancel', function () { clearTimeout(holdT); sx = null; });
  overlay.addEventListener('pointerup', function (e) {
    clearTimeout(holdT);
    if (sx === null || held || picking) { sx = null; return; }  // basılı tutma bitti: seçici açık kalır
    var dx = e.clientX - sx, dy = e.clientY - sy;
    sx = null;
    if (cfg.swipe_change !== false && Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 1.5) {   // ayar: kaydır -> tema
      var i = ORDER.indexOf(cfg.mode);
      setMode(ORDER[(i + (dx < 0 ? 1 : -1) + ORDER.length) % ORDER.length]);
      return;
    }
    if (Math.abs(dx) < 20 && Math.abs(dy) < 20) {
      // kapanırken dokunuş alttaki düğmeye geçmesin
      overlay.classList.add('closing');
      hide();
      setTimeout(function () { overlay.classList.remove('closing'); }, 450);
    }
  });
  ['click', 'touchend', 'mouseup'].forEach(function (ev) {
    overlay.addEventListener(ev, function (e) { e.stopPropagation(); e.preventDefault(); });
  });

  // ---------------------------------------------------------------- tetikleyiciler
  var idleSince = Date.now();
  function activity() { idleSince = Date.now(); }
  document.addEventListener('pointerdown', function (e) { if (!overlay.contains(e.target)) activity(); }, true);
  Live.on('input', activity);                                           // encoder / buton

  // ana ekranda sağdan sola kaydırma: çalan bir şey varsa göstergeyi aç.
  // Dokunma olayları (touchstart/touchend) kullanılır: parmak yatay kayınca tarayıcı işaretçi olayını
  // iptal eder (pointercancel), pointerup hiç gelmez.
  var hx = null, hy = null;
  function swipeStart(x, y, target) {
    var home = document.getElementById('view-home');
    hx = home && home.classList.contains('active') && !overlay.contains(target) ? x : null;
    // sağ kenardan başlayan kaydırma çalan medya sayfasını açar (app/media-edge.js), spektrumu değil
    if (hx !== null && hx > window.innerWidth - (window.MEDIA_EDGE_W || 70)) hx = null;
    // kart sırasının üstünde yatay kaydırma kartları kaydırır (ana sayfa tek sıra), spektrumu açmaz
    if (hx !== null && target && target.closest && target.closest('.app-grid')) hx = null;
    hy = y;
  }
  function swipeEnd(x, y) {
    if (hx === null) return;
    var dx = x - hx, dy = y - hy;
    hx = null;
    // yanlışlıkla açılmasın: ekranın üçte biri kadar uzun, yatay bir kaydırma gerekir; Genel Ayarlar > Arayüz'den kapatılabilir
    if (swipeOn && dx < -SWIPE_MIN && Math.abs(dy) < 110) show('swipe');
  }
  var SWIPE_MIN = 400, swipeOn = true;
  fetch('/api/settings/home').then(function (r) { return r.json(); }).then(function (v) { swipeOn = v.swipe_spectrum !== false; }).catch(function () {});
  if (window.Live) Live.on('settings', function (s) { if (s.section === 'home' && s.values) swipeOn = s.values.swipe_spectrum !== false; });
  document.addEventListener('touchstart', function (e) { var t = e.touches[0]; swipeStart(t.clientX, t.clientY, e.target); }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) { var t = e.changedTouches[0]; swipeEnd(t.clientX, t.clientY); }, { capture: true, passive: true });
  document.addEventListener('mousedown', function (e) { swipeStart(e.clientX, e.clientY, e.target); }, true);
  document.addEventListener('mouseup', function (e) { swipeEnd(e.clientX, e.clientY); }, true);

  // kendiliğinden açılma sadece bu sayfalarda: ana ekran, web radyo, Müzik çalar, Bluetooth müzik
  // (ayar menülerinde, videoda, bekleme ekranında açılmaz)
  var AUTO_VIEWS = ['view-home', 'view-webradio', 'view-music', 'view-btmedia'];
  function blockedView() {
    var v = document.querySelector('.view.active');
    if (v && v.id === 'view-home' && cfg.home_auto === false) return true;   // Ayarlar > Spektrum > Zamanlama: "Ana sayfada açılsın" kapalı
    return !v || AUTO_VIEWS.indexOf(v.id) < 0;
  }
  var lastView = null;
  setInterval(function () {
    // sayfa değişince bekleme süresi baştan sayılır (menüde geçen süre sayılmasın)
    var v = document.querySelector('.view.active');
    var vid = v ? v.id : null;
    if (vid !== lastView) { lastView = vid; idleSince = Date.now(); }
    if (media.app && media.app.active && !window.VIZ_APP) { idleSince = Date.now(); return; }   // uygulama açık: bekleme sayılmasın
    if (open) {
      if (!playing()) { if (!overlay.__stopAt) overlay.__stopAt = Date.now(); if (Date.now() - overlay.__stopAt > 4000) hide(); }
      else { overlay.__stopAt = 0; titleEl.textContent = nowPlaying(); updateInfo(); }
      return;
    }
    if (!cfg.enabled || window.REMOTE || blockedView() || !playing()) return;      // uzaktan modda kendiliğinden açılmaz
    if (document.querySelector('#osk.open')) return;                     // klavye açık: yazı yazılıyor
    if (cfg.when !== 'always' && Date.now() - idleSince >= cfg.delay_s * 1000) show('idle');
  }, 1000);

  var wasPlaying = false;
  function mediaChanged() {
    var p = playing();
    if (p && !wasPlaying && cfg.enabled && !window.REMOTE && cfg.when === 'always' && !blockedView()) setTimeout(function () { show('always'); }, 1500);
    wasPlaying = p;
    if (open) { titleEl.textContent = nowPlaying() || ''; updateInfo(); }
  }
  Live.on('radio', function (s) { media.radio = s; mediaChanged(); });
  Live.on('music', function (s) { media.music = s; mediaChanged(); });
  Live.on('bt', function (s) { media.bt = s; mediaChanged(); });
  Live.on('spconnect', function (s) { media.spconnect = s; mediaChanged(); });     // Spotify Connect (backend/spconnect.py)
  Live.on('airplay', function (s) { media.airplay = s; mediaChanged(); });         // iPhone'dan AirPlay (backend/airplay.py)
  Live.on('app', function (s) {
    media.app = s;
    if (window.VIZ_APP) { if (!s || !s.active) hide(); return; }       // viz.html: uygulama kapandıysa spektrum da kapanır
    if (s && s.active) hide(); idleSince = Date.now();
  });
  Live.on('standby', function (s) { if (s.active) hide(); idleSince = Date.now(); });

  function applyCfg(v) {
    var prevMode = cfg.mode;
    Object.assign(cfg, v || {});
    if (engine) engine.setOptions({ bars: cfg.bars, segments: cfg.segments, fallSpeed: cfg.fall_speed, sideMeters: cfg.side_meters });
    if (ice) ice.setOptions({ palette: cfg.ice_palette, sens: cfg.ice_sens, auto: cfg.ice_auto });
    if (fire) fire.setOptions({ sens: cfg.fire_sens, speed: cfg.fire_speed, height: cfg.fire_height, sparks: cfg.fire_sparks });
    if (open && cfg.mode !== prevMode) build(cfg.mode);
  }
  fetch('/api/settings/spectrum').then(function (r) { return r.json(); }).then(applyCfg).catch(function () {});
  Live.on('settings', function (s) { if (s.section === 'spectrum') applyCfg(s.values); });

  // ---------------------------------------------------------------- kumanda (Spektrum tuşu, yön tuşları, Tamam, Geri)
  // kumandayla seçicideki konum ayrıca tutulur (kaydırma animasyonu bitmeden okunan konum yanıltır)
  function pickerIndex() { return pickIdx; }
  function pickerGo(i) {
    pickIdx = (i + ORDER.length) % ORDER.length;
    strip.__remoteScroll = true;                        // animasyon sırasındaki kaydırma olayları sayacı bozmasın
    clearTimeout(strip.__rsT); strip.__rsT = setTimeout(function () { strip.__remoteScroll = false; }, 600);
    strip.scrollTo({ left: pickIdx * cardStep(), behavior: 'smooth' });
    for (var k = 0; k < strip.children.length; k++) {
      strip.children[k].classList.toggle('center', k === pickIdx);
      if (dots.children[k]) dots.children[k].classList.toggle('on', k === pickIdx);
    }
  }
  function remoteSpectrum() {
    if (picking) { closePicker(); return true; }
    if (open) { openPicker(); return true; }
    if (!show('remote')) return false;                                 // çalan bir şey yok
    setTimeout(function () { if (open) openPicker(); }, 500);         // tema kurulsun, sonra seçici
    return true;
  }
  function remoteKey(key) {
    if (!open) return false;
    if (picking) {
      if (key === 'left' || key === 'right') pickerGo(pickerIndex() + (key === 'right' ? 1 : -1));
      else if (key === 'ok') {
        var m = ORDER[pickerIndex()];
        closePicker();
        if (m && m !== cfg.mode) setMode(m);
      } else if (key === 'back') closePicker();
      return true;                                                    // seçici açıkken diğer tuşlar sayfaya gitmesin
    }
    if (key === 'left' || key === 'right') {
      var i = ORDER.indexOf(cfg.mode);
      setMode(ORDER[(i + (key === 'right' ? 1 : -1) + ORDER.length) % ORDER.length]);
      return true;
    }
    if (key === 'ok') { openPicker(); return true; }
    if (key === 'back') { hide(); return true; }
    return false;
  }

  window.Viz = { show: show, hide: hide, isOpen: function () { return open; }, MODE_NAMES: MODE_NAMES,
    remoteSpectrum: remoteSpectrum, remoteKey: remoteKey,
    // çalan bir şey var ve spektrum açık: ekran koruyucu yerine spektrum devreye girer
    willTakeOver: function () { return cfg.enabled && playing(); } };
})();
