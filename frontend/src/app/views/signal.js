  // Ses Yolu: çalan şeyin cihazın içinden geçtiği yol. Kaynak (biçim, hız, bit) -> İşleme (EQ, oda düzeltmesi, ReplayGain)
  // -> Çıkış (DAC'a giden PCM hızı) -> Port (DAC Pro analog / Bluetooth hoparlör). BitPerfect: ses DAC'a hiç değiştirilmeden
  // gidiyor mu (Müzik Çalar için backend/music.py _audio_path hesaplar; diğer kaynaklarda burada EQ / çıkıştan çıkarılır).
  // Veri: Live 'music' / 'radio' / 'bt' / 'airplay' / 'spconnect' / 'levels' + 4 sn'de bir /api/audio ve /api/room.
  const scr = $('screen');
  let music = null, radio = null, bt = null, airplay = null, spc = null, audio = null, room = null, dacHw = null, nextTitle = null, nextKey = null;
  let mode = 'detail';
  try { if (localStorage.getItem('signalMode') === 'simple') mode = 'simple'; } catch (e) { /* varsayılan: ayrıntılı */ }

  const LOSSLESS = ['FLAC', 'WAV', 'ALAC', 'AIFF', 'AIF', 'APE', 'WV', 'DSF', 'DFF', 'M4A_ALAC'];
  const fmtTime = s => { if (s == null || !isFinite(s)) return '0:00'; s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const khz = r => r ? (r % 1000 ? (r / 1000).toFixed(1) : String(r / 1000)) + ' kHz' : null;
  const bitTxt = b => !b ? null : b === 'f' ? '32-bit float' : /^\d+$/.test(b) ? b + '-bit' : b;
  const esc = t => { const d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; };
  const set = (id, v) => { const el = $(id); if (el) el.textContent = v == null || v === '' ? '' : v; };

  // ---------------------------------------------------------------- Ayrıntılar aç / kapa
  const detBtn = $('detBtn');
  function applyMode() {
    scr.classList.toggle('detail', mode === 'detail');
    detBtn.classList.toggle('on', mode === 'detail');
  }
  detBtn.addEventListener('click', () => {
    mode = mode === 'detail' ? 'simple' : 'detail';
    try { localStorage.setItem('signalMode', mode); } catch (e2) { /* yoksa bu oturumda kalır */ }
    applyMode();
  });
  applyMode();

  // ---------------------------------------------------------------- seviye sütunları (L / R, -48 .. 0 dBFS) + kanal başına tepe çizgisi
  const pct = db => Math.max(0, Math.min(100, (db + 48) / 48 * 100));
  const cols = [$('colL'), $('colR')], hold = [{ v: -90, at: 0 }, { v: -90, at: 0 }];
  let peakHold = -90, peakAt = 0;
  Live.on('levels', s => {
    if (!__VIEW.classList.contains('active') || !s) return;
    const now = Date.now(), lv = [s.l, s.r], pv = [s.pl != null ? s.pl : s.l, s.pr != null ? s.pr : s.r];
    cols.forEach((el, i) => {
      el.firstChild.style.height = pct(lv[i] != null ? lv[i] : -90) + '%';
      const h = hold[i];
      if (pv[i] >= h.v || now - h.at > 1500) { h.v = pv[i]; h.at = now; }
      el.lastChild.style.bottom = 'calc(' + pct(h.v) + '% - 3px)';
    });
    scr.style.setProperty('--lvl', (pct(Math.max(lv[0] || -90, lv[1] || -90)) / 100).toFixed(2));
    const pk = Math.max(s.pl || -90, s.pr || -90);
    if (pk >= peakHold || now - peakAt > 2500) { peakHold = pk; peakAt = now; }
    set('pkVal', peakHold > -80 ? peakHold.toFixed(1) + ' dB' : '—');
    $('hot').classList.toggle('on', peakHold > -1);
  });

  // dinamik: son ~10 sn'de tepe ile ortalama (RMS) seviye farkının ortalaması (sessiz anlar sayılmaz).
  // kırpılma: şarkı boyunca seviyenin 0 dBFS'ye dayandığı an sayısı (yeniden saymak için önce -1 dB altına inmeli)
  const dyn = [];
  let trackKey = null, clips = 0, armed = true, dynAt = 0;
  // denge: şarkı boyunca sol ve sağ kanalın ortalama gücü (sessiz anlar sayılmaz); fark = 10·log10(sağ / sol)
  let balL = 0, balR = 0, balN = 0;
  function balReset() { balL = balR = balN = 0; set('balVal', '—'); $('balDot').style.left = '50%'; $('balBox').classList.remove('off'); }
  Live.on('levels', s => {
    if (!__VIEW.classList.contains('active') || !s || s.l == null) return;
    const rms = Math.max(s.l, s.r), pk = Math.max(s.pl, s.pr);
    if (rms > -50) { dyn.push(pk - rms); if (dyn.length > 300) dyn.shift(); balL += Math.pow(10, s.l / 10); balR += Math.pow(10, s.r / 10); balN++; }
    if (armed && pk >= -0.1) { armed = false; clips++; set('clipVal', String(clips)); $('clipBox').classList.add('on'); }
    else if (pk < -1) armed = true;
    const now = Date.now();
    if (now - dynAt > 1000 && dyn.length > 30) { dynAt = now; set('dynVal', (dyn.reduce((a, b) => a + b, 0) / dyn.length).toFixed(1) + ' dB'); balShow(); }
  });
  function balShow() {
    if (balN < 30 || !balL || !balR) return;
    const d = 10 * Math.log10(balR / balL), a = Math.abs(d);
    set('balVal', a < 0.25 ? T('orta') : (d > 0 ? 'R +' : 'L +') + a.toFixed(1));
    $('balDot').style.left = 'calc(' + (50 + Math.max(-6, Math.min(6, d)) / 6 * 50) + '% + ' + (-Math.max(-6, Math.min(6, d)) / 6 * 13).toFixed(1) + 'px)';
    $('balBox').classList.toggle('off', a >= 3);
  }

  // ---------------------------------------------------------------- işleme eğrisi (RBJ ikinci derece süzgeçlerin toplam tepkisi)
  const FS = 48000;
  function biquadDb(type, f0, gain, Q, f) {
    if (!type || type === 'off' || Math.abs(gain) < 0.01) return 0;
    const A = Math.pow(10, gain / 40), w0 = 2 * Math.PI * Math.min(f0, FS * 0.45) / FS, cs = Math.cos(w0), al = Math.sin(w0) / (2 * Math.max(Q, 0.05));
    let b, a;
    if (type === 'peak') { b = [1 + al * A, -2 * cs, 1 - al * A]; a = [1 + al / A, -2 * cs, 1 - al / A]; }
    else {
      const sq = 2 * Math.sqrt(A) * al;
      if (type === 'lowshelf') {
        b = [A * ((A + 1) - (A - 1) * cs + sq), 2 * A * ((A - 1) - (A + 1) * cs), A * ((A + 1) - (A - 1) * cs - sq)];
        a = [(A + 1) + (A - 1) * cs + sq, -2 * ((A - 1) + (A + 1) * cs), (A + 1) + (A - 1) * cs - sq];
      } else {
        b = [A * ((A + 1) + (A - 1) * cs + sq), -2 * A * ((A - 1) + (A + 1) * cs), A * ((A + 1) + (A - 1) * cs - sq)];
        a = [(A + 1) - (A - 1) * cs + sq, 2 * ((A - 1) - (A + 1) * cs), (A + 1) - (A - 1) * cs - sq];
      }
    }
    const w = 2 * Math.PI * f / FS, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    const num = Math.pow(b[0] + b[1] * c1 + b[2] * c2, 2) + Math.pow(b[1] * s1 + b[2] * s2, 2);
    const den = Math.pow(a[0] + a[1] * c1 + a[2] * c2, 2) + Math.pow(a[1] * s1 + a[2] * s2, 2);
    return 10 * Math.log10(Math.max(1e-12, num / den));
  }
  // Grafik ve parametrik bölümler ayrı. Oda düzeltmesi parametrik bantlara yazılır (backend/room.py apply): kullanıcı bantları
  // sonradan değiştirdiyse düzeltme artık etkili değildir, "uygulandı" kaydına değil gerçek bantlara bakılır.
  function roomLive() {
    if (!(room && room.applied && audio && audio.peq && audio.peq.enabled)) return false;
    const want = (room.applied_bands || []).filter(b => Math.abs(b.gain) >= 0.01), have = audio.peq.bands || [];
    return want.length > 0 && want.every((b, i) => have[i] && Math.abs(have[i].f - b.f) < 1 && Math.abs(have[i].gain - b.gain) < 0.06);
  }
  const eqSecs = () => audio && audio.eq && audio.eq.enabled ? (audio.eq.bands || []).map((g, k) => ['peak', 31.25 * Math.pow(2, k), g, 1.41]) : [];
  const peqSecs = () => audio && audio.peq && audio.peq.enabled ? (audio.peq.bands || []).map(b => [b.type, b.f, b.gain, b.q]) : [];
  const N = 241, freqAt = i => 20 * Math.pow(1000, i / (N - 1));
  const respond = fl => Array.from({ length: N }, (_, i) => fl.reduce((d, q) => d + biquadDb(q[0], q[1], q[2], q[3], freqAt(i)), 0));
  let curveKey = null, cur = { eq: [], peq: [], tot: [], max: 0, maxF: 0 };
  function drawCurve() {
    const e = eqSecs(), p = peqSecs(), key = JSON.stringify([e, p]);
    $('eqCurve').classList.toggle('on', e.length + p.length > 0);
    if (key === curveKey) return;
    curveKey = key;
    cur = { eq: respond(e), peq: respond(p) };
    cur.tot = cur.eq.map((v, i) => v + cur.peq[i]);
    cur.max = Math.max(0, ...cur.tot);
    cur.maxF = freqAt(cur.tot.indexOf(Math.max(...cur.tot)));
    const lim = Math.max(6, Math.ceil(Math.max(...cur.tot.map(Math.abs)) / 3) * 3);    // ölçek: en az ±6 dB
    const pts = cur.tot.map((d, i) => (i / (N - 1) * 220).toFixed(1) + ' ' + (26 - d / lim * 22).toFixed(1));
    $('eqPath').setAttribute('d', 'M' + pts.join(' L'));
    $('eqFill').setAttribute('d', 'M0 26 L' + pts.join(' L') + ' L220 26 Z');
  }
  // kalan pay = ön kazanç kısması - en yüksek artış; eksiyse tam seviyeye dayanan müzik o frekansta kırpılabilir
  const preampDb = () => audio && audio.eq ? +audio.eq.preamp_db || 0 : 0;
  const headroom = () => -preampDb() - cur.max;

  // ---------------------------------------------------------------- büyük eğri
  const sgn = (v, n) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(n == null ? 1 : n);
  let preBefore = null;                    // otomatiğe geçmeden önceki elle ön kazanç ("Geri al" için)
  function drawBig() {
    const eqOn = eqSecs().length > 0, peqOn = peqSecs().length > 0, pre = preampDb(), room_ = headroom();
    const W = 1104, H = 330, L = 46, B = 26, top = Math.max(6, Math.ceil(Math.max(cur.max, -pre) / 6) * 6);
    const low = Math.min(-6, Math.floor(Math.min(...cur.tot, ...cur.eq, ...cur.peq) / 6) * 6);
    const X = i => L + i / (N - 1) * (W - L), Y = d => 10 + (top - d) / (top - low) * (H - B - 14);
    const xf = f => X(Math.log10(f / 20) / 3 * (N - 1));
    const line = (ys, c, w) => '<path d="M' + ys.map((d, i) => X(i).toFixed(1) + ' ' + Y(d).toFixed(1)).join(' L') + '" style="stroke:' + c + ';stroke-width:' + w + '"/>';
    let h = '<defs><clipPath id="sgOver"><rect x="0" y="0" width="' + W + '" height="' + Y(-pre).toFixed(1) + '"/></clipPath></defs>';
    for (let d = low; d <= top; d += 6) h += '<line class="' + (d ? 'g' : 'z') + '" x1="' + L + '" x2="' + W + '" y1="' + Y(d) + '" y2="' + Y(d) + '"/><text x="' + (L - 8) + '" y="' + (Y(d) + 4) + '" text-anchor="end">' + sgn(d, 0) + '</text>';
    [[20, '20'], [50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k'], [20000, '20k']].forEach(([f, t], k, all) => {
      h += '<line class="g" x1="' + xf(f) + '" x2="' + xf(f) + '" y1="10" y2="' + (H - B) + '"/><text x="' + xf(f) + '" y="' + (H - 6) + '" text-anchor="' + (k === all.length - 1 ? 'end' : 'middle') + '">' + t + '</text>';
    });
    const area = 'M' + X(0) + ' ' + Y(0) + ' L' + cur.tot.map((d, i) => X(i).toFixed(1) + ' ' + Y(d).toFixed(1)).join(' L') + ' L' + X(N - 1) + ' ' + Y(0) + ' Z';
    h += '<path d="' + area + '" style="fill:rgba(240,168,71,.13);stroke:none"/>';
    if (room_ < -0.05) h += '<path d="' + area + '" clip-path="url(#sgOver)" style="fill:rgba(255,90,79,.5);stroke:none"/>';
    if (eqOn) h += line(cur.eq, '#5AA9FF', 2);
    if (peqOn) h += line(cur.peq, '#C58BFF', 2);
    h += line(cur.tot, '#F0A847', 3.5);
    h += '<line class="lim" x1="' + L + '" x2="' + W + '" y1="' + Y(-pre) + '" y2="' + Y(-pre) + '"/><text class="limt" x="' + (L + 8) + '" y="' + (Y(-pre) + 18) + '">' + esc(T('güvenli sınır')) + '</text>';
    $('cvSvg').innerHTML = h;
    $('lgEq').classList.toggle('off', !eqOn); $('lgPeq').classList.toggle('off', !peqOn);
    set('lgPeqT', T(roomLive() ? 'Oda düzeltmesi' : 'Parametrik EQ'));
    const bad = room_ < -0.05, auto = audio && audio.eq && audio.eq.preamp_auto;
    $('cv').className = 'cv ' + (bad ? 'bad' : 'ok');
    set('cvMax', sgn(cur.max) + ' dB' + (cur.max > 0.05 ? ' · ' + (cur.maxF >= 1000 ? (cur.maxF / 1000).toFixed(1) + ' kHz' : Math.round(cur.maxF) + ' Hz') : ''));
    set('cvPre', sgn(pre) + ' dB'); set('cvOver', sgn(room_) + ' dB');
    const safe = Math.ceil(cur.max * 4) / 4 + 1;                        // audio_dsp.effective_preamp ile aynı hesap
    set('cvMsg', bad ? T('Yüksek sesli bölümlerde ses kırpılabilir. Otomatik ön kazanç bunu önler; ses kısılır, farkı ses düğmesinden açabilirsiniz:') + ' ' + sgn(-(safe + pre)) + ' dB'
      : eqOn || peqOn ? T('Ekolayzır sesi sınırın üstüne çıkarmıyor.') : T('Ekolayzır kapalı, ses değiştirilmiyor.'));
    const fix = $('cvFix');
    fix.style.display = (bad && !auto) || (auto && preBefore != null) ? '' : 'none';
    fix.className = auto ? '' : 'pri';
    fix.textContent = auto ? T('Geri al') + ' (' + sgn(preBefore || 0) + ' dB)' : T('Otomatik ön kazanç') + ' (' + sgn(-safe) + ' dB)';
  }
  function openCurve() { drawCurve(); drawBig(); $('cvBg').classList.add('on'); }
  function closeCurve() { $('cvBg').classList.remove('on'); }
  $('cvFix').addEventListener('click', () => {
    const toAuto = !audio.eq.preamp_auto, body = toAuto ? { preamp_auto: true } : { preamp_auto: false, preamp_db: preBefore };
    const prev = audio.eq.preamp_manual;
    fetch('/api/audio/eq', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(a => { audio = a; preBefore = toAuto ? prev : null; render(); drawBig(); })
      .catch(() => set('cvMsg', T('Ayar değiştirilemedi.')));
  });
  $('cvX').addEventListener('click', closeCurve);
  $('cvBg').addEventListener('click', e => { if (e.target === $('cvBg')) closeCurve(); });
  $('cvEq').addEventListener('click', () => { closeCurve(); audioPage('eq')(); });
  $('cvPeq').addEventListener('click', () => { closeCurve(); audioPage('peq')(); });

  // ---------------------------------------------------------------- ikinci sayfa: bugünkü dinleme + şarkı bilgisi
  let page = 1, today = null, info = null;
  function setPage(n) {
    page = n;
    scr.classList.toggle('pg2', n === 2);
    [...$('tabs').children].forEach((b, i) => b.classList.toggle('on', i === n - 1));
    if (n === 2) { loadPage2(); renderPage2(); }
  }
  [...$('tabs').children].forEach((b, i) => b.addEventListener('click', () => setPage(i + 1)));
  PageSwipe(scr, { next: () => setPage(2), prev: () => setPage(1), ignore: '.pop-bg',
    enabled: () => !$('popBg').classList.contains('on') && !$('cvBg').classList.contains('on') });
  function loadPage2() {
    const get = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
    Promise.all([get('/api/listening/today'), get('/api/music/track-info')]).then(([d, i]) => { today = d; info = i; renderPage2(); });
  }
  const dur = s => { const m = Math.floor((s || 0) / 60), h = Math.floor(m / 60); return h ? h + ' ' + T('sa') + ' ' + (m % 60) + ' ' + T('dk') : m + ' ' + T('dk'); };
  const QUAL = [['hires', 'Hi-Res', '#39D3A8'], ['cd', 'CD kalitesi', '#5AA9FF'], ['lossy', 'Sıkıştırılmış', '#F0A847']];
  const SRC = { radio: 'Web Radyo', music: 'Müzik Çalar', bt: 'Bluetooth', spotify: 'Spotify Connect', airplay: 'AirPlay' };
  function renderPage2() {
    if (page !== 2) return;
    const d = today || { seconds: 0, tracks: 0, sources: {}, quality: {}, best: null }, q = d.quality, all = d.seconds || 1;
    set('tdTime', dur(d.seconds)); set('tdTracks', String(d.tracks)); set('tdRadio', dur(d.sources.radio));
    $('tdBar').innerHTML = QUAL.filter(x => q[x[0]] > 0).map(x => '<i style="flex:' + (q[x[0]] / all).toFixed(4) + ' 0 0;background:' + x[2] + '"></i>').join('');
    $('tdLeg').innerHTML = QUAL.map(x => '<span><i style="background:' + x[2] + '"></i>' + esc(T(x[1])) + '<b>%' + Math.round((q[x[0]] || 0) / all * 100) + '</b></span>').join('');
    set('tdSrc', Object.entries(d.sources).sort((a, b) => b[1] - a[1]).map(([k, v]) => T(SRC[k] || k) + ' ' + dur(v)).join('  ·  ') || '—');
    const b = d.best;
    set('tdBest', b ? [b.q === 'lossy' ? (b.kbps ? b.kbps + ' kbps' : null) : (b.bits || '') + '-bit / ' + khz(b.rate), b.fmt, b.title].filter(Boolean).join(' · ') : '—');

    const c = current();
    if (!c) { set('tiH', T('ŞARKI BİLGİSİ')); $('tiRows').innerHTML = '<div class="ti"><span class="k">' + esc(T('Şu an çalan bir şey yok')) + '</span></div>'; return; }
    let rows;
    if (c.kind === 'music') {
      const t = info && info.file === c.file ? info : {}, raw = c.rate && c.dur ? c.rate * (/^\d+$/.test(c.bits) ? +c.bits : 16) * (c.ch || 2) * c.dur / 8 : 0;
      rows = [['Albüm', c.album], ['Albüm sanatçısı', t.album_artist], ['Yıl', t.year], ['Müzik türü', t.genre], ['Besteci', t.composer],
        ['Parça no', t.track ? t.track + (t.disc ? ' · CD ' + t.disc : '') : null],
        ['Sıkıştırma', raw && c.size ? T('ham sesin') + ' %' + Math.round(c.size / raw * 100) : null]];
    } else {
      const st = c.kind === 'radio' ? radio.station || {} : {};
      rows = [[c.kind === 'radio' ? 'İstasyon' : 'Albüm', c.album], ['Müzik türü', st.genre], ['Biçim', c.fmt + (c.hls && c.fmt !== 'HLS' ? ' · HLS' : '')],
        ['Bit hızı', c.bitrate ? Math.round(c.bitrate / 1000) + ' kbps' : null], ['Örnekleme', khz(c.rate)],
        ['Bağlı', c.kind === 'radio' && rh.up ? dur((Date.now() - rh.since) / 1000) : null], ['Giriş', c.kind === 'radio' ? null : c.input]];
    }
    set('tiH', T(c.kind === 'radio' ? 'YAYIN BİLGİSİ' : 'ŞARKI BİLGİSİ'));
    $('tiRows').innerHTML = rows.filter(r => r[1]).slice(0, 7).map(r => '<div class="ti"><span class="k">' + esc(T(r[0])) + '</span><span class="v no-i18n">' + esc(r[1]) + '</span></div>').join('');
  }

  // ---------------------------------------------------------------- radyo yayın sağlığı: bağlı kalınan süre ve kopmalar (istasyon başına).
  // Durum her zaman izlenir (sayfa kapalıyken de), böylece sayfa açıldığında geçmiş kopmalar da görünür.
  const rh = { id: null, since: 0, drops: 0, lastDrop: 0, up: false };
  function trackRadio(s) {
    if (!s || !s.desired) { rh.id = null; rh.up = false; return; }
    const id = s.station ? s.station.id : null, now = Date.now();
    if (id !== rh.id) { rh.id = id; rh.drops = 0; rh.lastDrop = 0; rh.up = false; }
    if (s.state === 'play' && !s.connecting) { if (!rh.up) { rh.up = true; rh.since = now; } }
    else if (rh.up) { rh.up = false; rh.drops++; rh.lastDrop = now; }
  }
  const ago = ms => { const m = Math.floor(ms / 60000); return m < 1 ? T('az önce') : m < 60 ? m + ' ' + T('dk önce') : Math.floor(m / 60) + ' ' + T('sa önce'); };
  function paintHealth(c) {
    const el = $('cHealth');
    el.classList.toggle('on', c.kind === 'radio');
    if (c.kind !== 'radio') return;
    let cls = '', txt;
    if (radio.error) { cls = 'bad'; txt = T('Hata') + ': ' + radio.error; }
    else if (!rh.up) { cls = 'warn'; txt = T(radio.retrying ? 'Yeniden bağlanıyor…' : 'Bağlanıyor…'); }
    else {
      txt = T('Bağlı') + ' ' + fmtTime((Date.now() - rh.since) / 1000);
      if (rh.drops) { cls = Date.now() - rh.lastDrop < 600000 ? 'warn' : ''; txt += '\n' + rh.drops + ' ' + T('kopma') + ' · ' + T('son') + ' ' + ago(Date.now() - rh.lastDrop); }
    }
    el.className = 'health on' + (cls ? ' ' + cls : '');
    set('cHealthT', txt);
  }

  // ---------------------------------------------------------------- hangi kaynak çalıyor
  function current() {
    if (spc && spc.playing) return { kind: 'spotify', label: 'Spotify Connect', title: spc.title, artist: spc.artist, album: spc.album, art: spc.art,
      fmt: 'OGG Vorbis', rate: 44100, bits: '16', ch: 2, bitrate: (spc.bitrate || 320) * 1000, lossy: true, dur: spc.duration ? spc.duration / 1000 : null,
      pos: spc.position != null ? (spc.position / 1000 + (spc.at && !spc.paused ? Date.now() / 1000 - spc.at : 0)) : null, input: 'Spotify Connect' };
    if (airplay && airplay.playing) return { kind: 'airplay', label: 'AirPlay', title: airplay.title, artist: airplay.artist, album: airplay.album,
      art: airplay.art ? '/api/airplay/cover?t=' + encodeURIComponent(airplay.title || '') : null,
      fmt: 'ALAC', rate: 44100, bits: '16', ch: 2, lossy: false, input: 'AirPlay' + (airplay.client ? ' · ' + airplay.client : '') };
    if (bt && bt.streaming && bt.now) return { kind: 'bt', label: 'Bluetooth', title: bt.now.title, artist: bt.now.artist, album: bt.now.album,
      fmt: 'SBC / AAC', rate: 44100, bits: '16', ch: 2, lossy: true, dur: bt.now.duration ? bt.now.duration / 1000 : null,
      pos: bt.now.position != null ? bt.now.position / 1000 : null, playing: bt.now.status === 'playing',
      input: (bt.devices || []).filter(d => d.connected).map(d => d.name)[0] || 'Telefon' };
    if (music && music.active && music.song && (music.state === 'play' || music.state === 'pause')) {
      const s = music.song;
      return { kind: 'music', label: 'Müzik Çalar', title: s.title, artist: s.artist, album: s.album, art: '/api/music/cover?file=' + encodeURIComponent(s.file),
        fmt: s.format || '?', rate: music.samplerate, bits: music.bits, ch: music.channels, bitrate: music.bitrate ? music.bitrate * 1000 : null,
        lossy: LOSSLESS.indexOf(String(s.format).toUpperCase()) < 0, size: music.size, dur: s.duration,
        pos: music.elapsed != null ? music.elapsed + (music.state === 'play' ? Date.now() / 1000 - music.at : 0) : null,
        playing: music.state === 'play', input: music.cd ? 'Ses CD\'si' : music.dlna ? 'DLNA (ağ)' : 'Dahili çalar', file: s.file, pos_i: s.pos,
        bp: music.bitperfect, bpWhy: music.bitperfect_reason, rg: music.replaygain, dacRate: music.dac_rate };
    }
    if (radio && radio.desired) {
      const st = radio.station || {};
      return { kind: 'radio', label: 'Web Radyo', title: radio.title || st.name || radio.stream_name, artist: radio.title ? radio.artist : '',
        album: st.name || radio.stream_name || '', art: st.logo || null,
        fmt: (radio.codec || 'Akış').toUpperCase(), rate: radio.samplerate, bits: radio.bits, ch: radio.channels,
        bitrate: radio.bitrate ? radio.bitrate * 1000 : null, lossy: !/FLAC/i.test(radio.codec || ''), playing: radio.state === 'play',
        input: 'İnternet yayını', hls: /m3u8/i.test(st.url || '') };
    }
    return null;
  }

  // ---------------------------------------------------------------- çizim
  let shownArt = null;
  function setArt(url) {
    if (url === shownArt) return;
    shownArt = url;
    const cov = $('cover');
    cov.classList.remove('has'); cov.style.backgroundImage = '';
    if (!url) return;
    const img = new Image();
    img.onload = () => {
      if (shownArt !== url) return;
      const css = "url('" + url.replace(/'/g, '%27') + "')";
      cov.style.backgroundImage = css; cov.classList.add('has');
    };
    img.src = url;
  }
  function render() {
    const c = current();
    scr.classList.toggle('idle', !c);
    set('srcChip', c ? T(c.label) : '—');
    if (!c) { renderPage2(); return; }
    set('tTitle', c.title || '—'); set('tArtist', c.artist || '');
    set('tAlbum', c.album ? (c.artist ? '  ·  ' : '') + c.album : '');
    setArt(c.art);

    // kalite etiketi
    const hires = (c.rate && c.rate > 48000) || (c.bits && +c.bits >= 24);
    set('qLabel', T(c.lossy ? 'Kayıplı sıkıştırma' : hires ? 'Hi-Res' : 'CD kalitesi'));
    // büyük yazı: kayıplıda kbps, kayıpsızda bit / kHz
    const big = c.lossy && c.bitrate ? [Math.round(c.bitrate / 1000), 'kbps']
      : c.rate ? [(c.bits && /^\d+$/.test(c.bits) ? c.bits + ' / ' : '') + (c.rate % 1000 ? (c.rate / 1000).toFixed(1) : c.rate / 1000), 'kHz'] : null;
    $('qBig').innerHTML = big ? esc(big[0]) + '<small>' + big[1] + '</small>' : '';
    set('qSpec', [c.fmt, khz(c.rate), bitTxt(c.bits), c.ch ? c.ch + ' ch' : null].filter(Boolean).join(' · '));

    // işleme durumu (/api/audio)
    const eqOn = !!(audio && audio.eq && audio.eq.enabled), peqOn = !!(audio && audio.peq && audio.peq.enabled);
    const roomOn = roomLive(), outCur = audio && audio.output ? audio.output.current : 'dac';
    const toBt = outCur === 'bt', anyDsp = eqOn || peqOn;
    const rg = c.kind === 'music' ? !!c.rg : false;

    // DAC'ın gerçek hızı (hw_params); Bluetooth çıkışında ya da DAC kapalıyken bilinmez
    const dacRate = toBt ? null : (dacHw && dacHw.rate) || (c.kind === 'music' ? c.dacRate : null), conv = !!(dacRate && c.rate && dacRate !== c.rate);

    // BitPerfect: müzikte backend söyler; diğerlerinde EQ / çıkıştan
    let bp, why;
    if (c.kind === 'music') { bp = !!c.bp; why = c.bpWhy; }
    else if (toBt) { bp = false; why = 'Bluetooth hoparlöre sıkıştırılarak gidiyor'; }
    else if (anyDsp) { bp = false; why = 'Ekolayzır / oda düzeltmesi açık'; }
    else if (conv) { bp = false; why = 'Örnekleme hızı dönüştürülüyor'; }
    else { bp = true; why = null; }
    scr.classList.toggle('proc', !bp);
    set('vText', T(bp ? 'Saf sinyal' : 'İşlenmiş sinyal'));
    set('vWhy', bp ? T(c.lossy ? 'Çözülen ses DAC\'a değiştirilmeden gidiyor' : 'Ses DAC\'a bit bit aynen gidiyor') : why ? T(why) : '');

    // zincir: kaynak
    set('cSrc', c.hls && c.fmt !== 'HLS' ? c.fmt + ' · HLS' : c.fmt);
    set('cSrcS1', khz(c.rate) || '');
    set('cSrcS2', bitTxt(c.bits) || '');
    paintHealth(c);
    const key = c.kind + '|' + (c.title || '') + '|' + (c.artist || '');
    if (key !== trackKey) { trackKey = key; clips = 0; armed = true; dyn.length = 0; set('clipVal', '0'); $('clipBox').classList.remove('on'); set('dynVal', '—'); balReset(); }
    // işleme
    set('cProc', anyDsp || rg ? T('İşleniyor') : T('İşlem yok'));
    const pre = audio && audio.eq ? audio.eq.preamp_db : null;
    const subs = [['EQ', eqOn], ['PEQ', peqOn], [T('Oda'), roomOn], ['RG', rg]];
    $('cProcSubs').innerHTML = subs.map(s => '<span class="tag' + (s[1] ? ' on' : '') + '">' + esc(s[0]) + '</span>').join('');
    if (anyDsp && pre) set('cProc', T('İşleniyor') + ' ' + (pre > 0 ? '+' : '') + pre + ' dB');     // ön kazanç başlığın yanında
    drawCurve();
    $('nProc').className = 'node' + (anyDsp || rg ? ' act' : ' skip') + (anyDsp && headroom() < -0.05 ? ' clipr' : '');
    // çıkış
    set('cOut', toBt ? T('Bluetooth') : 'PCM');
    set('cOutS1', conv ? khz(c.rate).replace(' kHz', '') + ' → ' + khz(dacRate) : khz(dacRate || c.rate) || '');
    set('cOutS2', conv ? T('hız dönüşümü') : dacRate ? T('giriş = çıkış') : '');
    // port
    set('cPort', toBt ? T('Hoparlör') : 'DAC Pro');
    set('cPortS1', toBt ? ((audio.output.speaker && (audio.output.speaker.name || audio.output.speaker.address)) || T('Bluetooth hoparlör')) : T('analog çıkış'));

    // ayrıntılar
    set('dRate', c.bitrate ? (c.bitrate >= 1e6 ? (c.bitrate / 1e6).toFixed(2) + ' Mbps' : Math.round(c.bitrate / 1000) + ' kbps') : '—');
    set('dSize', c.size ? (c.size >= 1048576 ? (c.size / 1048576).toFixed(1) + ' MB' : Math.round(c.size / 1024) + ' KB') : '—');
    set('dInput', T(c.input || '—'));
    const filt = audio && audio.dac && audio.dac.filters ? (audio.dac.filters.find(f => f.id === audio.dac.filter) || {}).name : null;
    set('dFilter', toBt ? '—' : (filt ? T(filt) : '—'));

    // sıradaki
    $('nextRow').style.display = c.kind === 'music' ? '' : 'none';
    if (c.kind === 'music') loadNext(c);
    renderPage2();
    tick();
  }
  function tick() {
    const c = current();
    if (!c) return;
    const dur = c.dur, pos = c.pos;
    if (c.kind === 'radio') paintHealth(c);
    set('tEl', fmtTime(pos)); set('tTot', dur ? fmtTime(dur) : '—');
    $('progFill').style.width = dur && pos != null ? Math.min(100, pos / dur * 100) + '%' : '0%';
    const playing = c.playing !== false;
    scr.classList.toggle('paused', !playing);
    $('cover').classList.toggle('spin', playing && c.kind !== 'radio');
    $('playIco').innerHTML = playing ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) tick(); }, 500);

  // sıradaki şarkı: kuyruk sürümü / şarkı değişince bir kez sorulur
  function loadNext(c) {
    const key = (music.queue_version || '') + '|' + c.file;
    if (key === nextKey) { set('nextTitle', nextTitle || '—'); return; }
    nextKey = key;
    fetch('/api/music/queue').then(r => r.json()).then(q => {
      const items = q.items || [], i = items.findIndex(s => s.file === c.file);
      const n = i >= 0 ? items[i + 1] || (music.repeat ? items[0] : null) : null;
      nextTitle = n ? (n.title || '') + (n.artist ? ' · ' + n.artist : '') : null;
      if (nextKey === key) set('nextTitle', nextTitle || '—');
    }).catch(() => {});
  }

  // ---------------------------------------------------------------- işleme bilgisi: sayfa açıkken 4 sn'de bir
  function poll() {
    Promise.all([
      fetch('/api/audio').then(r => r.json()).catch(() => null),
      fetch('/api/room').then(r => r.json()).catch(() => null),
      fetch('/api/audio/path').then(r => r.ok ? r.json() : null).catch(() => null),
    ]).then(([a, r, h]) => { if (a) audio = a; if (r) room = r; dacHw = h; render(); });
    if (page === 2) loadPage2();
    fetch('/api/viz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":true}' }).catch(() => {});   // seviyeler gelsin
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) poll(); }, 4000);
  window.__viewShowCallbacks.signal = () => { closePop(); closeCurve(); setPage(1); poll(); render(); };

  // ---------------------------------------------------------------- canlı durum
  Live.on('music', s => { music = s; if (__VIEW.classList.contains('active')) render(); });
  Live.on('radio', s => { radio = s; trackRadio(s); if (__VIEW.classList.contains('active')) render(); });
  Live.on('bt', s => { bt = s; if (__VIEW.classList.contains('active')) render(); });
  Live.on('airplay', s => { airplay = s; if (__VIEW.classList.contains('active')) render(); });
  Live.on('spconnect', s => { spc = s; if (__VIEW.classList.contains('active')) render(); });

  // ---------------------------------------------------------------- düğmeler
  const post = path => fetch('/api/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }).catch(() => {});
  function transport(cmd) {
    const c = current();
    if (!c) return;
    if (c.kind === 'music') return post('music/' + (cmd === 'toggle' ? 'toggle' : cmd));
    if (c.kind === 'radio') return post(cmd === 'toggle' ? 'radio/stop' : 'radio/' + cmd);
    if (c.kind === 'bt') return fetch('/api/bt/player/' + (cmd === 'prev' ? 'previous' : cmd === 'toggle' ? (c.playing ? 'pause' : 'play') : cmd), { method: 'POST' }).catch(() => {});
    if (c.kind === 'spotify') return post('spconnect/' + cmd);
  }
  $('prevBtn').addEventListener('click', () => transport('prev'));
  $('nextBtn').addEventListener('click', () => transport('next'));
  $('playBtn').addEventListener('click', () => transport('toggle'));
  $('homeBtn').addEventListener('click', () => { closePop(); closeCurve(); showView('home'); });

  // ---------------------------------------------------------------- durağa dokununca: kısa açıklama + ilgili ayara kısayol
  const srcView = c => c.kind === 'music' ? 'music' : c.kind === 'radio' ? 'webradio' : c.kind === 'bt' ? 'btmedia' : null;
  const audioPage = pg => () => { window.__audioPage = pg; window.__audioBack = 'signal'; showView('audiosettings'); };
  function popFor(id) {
    const c = current();
    if (!c) return null;
    if (id === 'nSrc') {
      let d = c.kind === 'music' ? T('Dosya diskten okunup çözülüyor. FLAC, WAV gibi kayıpsız biçimler sesi kayıt edildiği gibi taşır; MP3, AAC gibi kayıplı biçimler yer kazanmak için bazı ayrıntıları atar.')
        : c.kind === 'radio' ? T('İnternet yayını. Yukarıdaki satır bu istasyona bağlı kalınan süreyi ve kopmaları gösterir.') + ' ' +
          T(c.hls ? 'Bu istasyon HLS kullanıyor: araya giren reklam parçaları kısa kopmalara yol açabilir. Kopmalar sıksa istasyonun doğrudan (MP3/AAC) adresini deneyin.' : 'Doğrudan akış: HLS yayınlara göre genelde daha kararlıdır.')
        : T('Ses telefondan / uygulamadan cihaza aktarılıyor; biçimi gönderen taraf belirler.');
      const v = srcView(c);
      return { t: 'Kaynak', d, b: v ? [[T('Kaynağa git'), () => showView(v), true]] : [] };
    }
    if (id === 'nOut') return { t: 'Çıkış',
      d: T('Ses, DAC\'ın anladığı PCM biçimine çevrilir. Kaynak ile çıkış hızı aynıysa hız dönüşümü yapılmaz. DAC filtresi, sesin analog dalgaya çevrilirken nasıl yumuşatılacağını seçer.'),
      b: [[T('DAC ayarları'), audioPage('dac'), true]] };
    return { t: 'Varış', d: T('Sesin son durağı: DAC Pro\'nun analog çıkışı ya da bağlı Bluetooth hoparlör. Bluetooth\'a giderken ses yeniden sıkıştırılır.'),
      b: [[T('Çıkışı değiştir'), () => showView('bluetooth'), true]] };
  }
  let popNode = null;
  function closePop() { $('popBg').classList.remove('on'); if (popNode) popNode.classList.remove('sel'); popNode = null; }
  __VIEW.querySelectorAll('.node').forEach(n => n.addEventListener('click', () => {
    if (n.id === 'nProc' && audio) return openCurve();
    const p = popFor(n.id);
    if (!p) return;
    closePop();
    popNode = n; n.classList.add('sel');
    $('popIco').innerHTML = n.querySelector('.knob').innerHTML;
    set('popT', T(p.t));
    set('popD', p.d);
    $('popB').innerHTML = '';
    p.b.forEach(([label, fn, pri]) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (pri) b.className = 'pri';
      b.addEventListener('click', () => { closePop(); fn(); });
      $('popB').appendChild(b);
    });
    const x = document.createElement('button');
    x.textContent = T('Kapat');
    x.addEventListener('click', closePop);
    $('popB').appendChild(x);
    $('popBg').classList.add('on');
  }));
  $('popBg').addEventListener('click', e => { if (e.target === $('popBg')) closePop(); });
  $('cover').addEventListener('click', () => { const c = current(); if (c) showView(c.kind === 'music' ? 'music' : c.kind === 'radio' ? 'webradio' : c.kind === 'bt' ? 'btmedia' : 'home'); });
