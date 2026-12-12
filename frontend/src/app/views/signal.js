  // Ses Yolu: çalan şeyin cihazın içinden geçtiği yol. Kaynak (biçim, hız, bit) -> İşleme (EQ, oda düzeltmesi, ReplayGain)
  // -> Çıkış (DAC'a giden PCM hızı) -> Port (DAC Pro analog / Bluetooth hoparlör). BitPerfect: ses DAC'a hiç değiştirilmeden
  // gidiyor mu (Müzik Çalar için backend/music.py _audio_path hesaplar; diğer kaynaklarda burada EQ / çıkıştan çıkarılır).
  // Veri: Live 'music' / 'radio' / 'bt' / 'airplay' / 'spconnect' / 'levels' + 4 sn'de bir /api/audio ve /api/room.
  const scr = $('screen');
  let music = null, radio = null, bt = null, airplay = null, spc = null, audio = null, room = null, nextTitle = null, nextKey = null;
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
  let curveKey = null;
  function drawCurve(eqOn, peqOn, roomOn) {
    const fl = [];
    if (eqOn) (audio.eq.bands || []).forEach((g, k) => fl.push(['peak', 31.25 * Math.pow(2, k), g, 1.41]));
    if (peqOn) (audio.peq.bands || []).forEach(b => fl.push([b.type, b.f, b.gain, b.q]));
    if (roomOn) (room.applied_bands || []).forEach(b => fl.push(['peak', b.f, b.gain, b.q]));
    const key = JSON.stringify(fl);
    $('eqCurve').classList.toggle('on', fl.length > 0);
    if (key === curveKey) return;
    curveKey = key;
    const N = 72, ys = [];
    for (let i = 0; i < N; i++) {
      const f = 20 * Math.pow(1000, i / (N - 1));
      ys.push(fl.reduce((d, q) => d + biquadDb(q[0], q[1], q[2], q[3], f), 0));
    }
    const lim = Math.max(6, Math.ceil(Math.max(...ys.map(Math.abs)) / 3) * 3);    // ölçek: en az ±6 dB
    const pts = ys.map((d, i) => (i / (N - 1) * 220).toFixed(1) + ' ' + (26 - d / lim * 22).toFixed(1));
    $('eqPath').setAttribute('d', 'M' + pts.join(' L'));
    $('eqFill').setAttribute('d', 'M0 26 L' + pts.join(' L') + ' L220 26 Z');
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
    if (!c) return;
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
    const roomOn = !!(room && room.applied), outCur = audio && audio.output ? audio.output.current : 'dac';
    const toBt = outCur === 'bt', anyDsp = eqOn || peqOn || roomOn;
    const rg = c.kind === 'music' ? !!c.rg : false;

    // BitPerfect: müzikte backend söyler; diğerlerinde EQ / çıkıştan
    let bp, why;
    if (c.kind === 'music') { bp = !!c.bp; why = c.bpWhy; }
    else if (toBt) { bp = false; why = 'Bluetooth hoparlöre sıkıştırılarak gidiyor'; }
    else if (anyDsp) { bp = false; why = 'Ekolayzır / oda düzeltmesi açık'; }
    else { bp = true; why = null; }
    scr.classList.toggle('proc', !bp);
    set('vText', T(bp ? 'Saf sinyal' : 'İşlenmiş sinyal'));
    set('vWhy', bp ? T(c.lossy ? 'Çözülen ses DAC\'a değiştirilmeden gidiyor' : 'Ses DAC\'a bit bit aynen gidiyor') : why ? T(why) : '');

    // zincir: kaynak
    set('cSrc', c.hls ? c.fmt + ' · HLS' : c.fmt);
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
    if (eqOn && pre) set('cProc', T('İşleniyor') + ' ' + (pre > 0 ? '+' : '') + pre + ' dB');     // ön kazanç başlığın yanında
    drawCurve(eqOn, peqOn, roomOn);
    $('nProc').className = 'node' + (anyDsp || rg ? ' act' : ' skip');
    // çıkış
    const dacRate = c.kind === 'music' ? c.dacRate : null, outRate = dacRate || c.rate;
    set('cOut', toBt ? T('Bluetooth') : 'PCM');
    set('cOutS1', khz(outRate) || '');
    set('cOutS2', dacRate && c.rate && dacRate !== c.rate ? T('hız dönüşümü') : T('dönüşüm yok'));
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
    ]).then(([a, r]) => { if (a) audio = a; if (r) room = r; render(); });
    fetch('/api/viz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"on":true}' }).catch(() => {});   // seviyeler gelsin
  }
  setInterval(() => { if (__VIEW.classList.contains('active')) poll(); }, 4000);
  window.__viewShowCallbacks.signal = () => { closePop(); poll(); render(); };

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
  $('homeBtn').addEventListener('click', () => { closePop(); showView('home'); });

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
    if (id === 'nProc') return { t: 'İşleme',
      d: T('Ekolayzır, parametrik EQ, oda düzeltmesi ve ReplayGain sesi değiştirir; eğri, açık olanların toplam etkisini gösterir. Hepsi kapalıyken ses DAC\'a dokunulmadan gider.'),
      b: [[T('Grafik EQ'), audioPage('eq'), true], [T('Parametrik EQ'), audioPage('peq')]] };
    if (id === 'nOut') return { t: 'Çıkış',
      d: T('Ses, DAC\'ın anladığı PCM biçimine çevrilir. Kaynak ile çıkış hızı aynıysa hız dönüşümü yapılmaz. DAC filtresi, sesin analog dalgaya çevrilirken nasıl yumuşatılacağını seçer.'),
      b: [[T('DAC ayarları'), audioPage('dac'), true]] };
    return { t: 'Varış', d: T('Sesin son durağı: DAC Pro\'nun analog çıkışı ya da bağlı Bluetooth hoparlör. Bluetooth\'a giderken ses yeniden sıkıştırılır.'),
      b: [[T('Çıkışı değiştir'), () => showView('bluetooth'), true]] };
  }
  let popNode = null;
  function closePop() { $('popBg').classList.remove('on'); if (popNode) popNode.classList.remove('sel'); popNode = null; }
  __VIEW.querySelectorAll('.node').forEach(n => n.addEventListener('click', () => {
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
