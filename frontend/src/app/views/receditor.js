  // Ses Düzenleyici (radyo kayıtları): liste + düzenleyici (backend/rec_editor.py). Ana sayfadaki "Ses Düzenleyici" kartından açılır.
  // Ses dalgası arka uçta bir kez özetlenir (saniyede 20 bayt); burada yalnız o özet çizilir, ses tarayıcıda çözülmez.
  // Çizim yalnız bir şey değişince yapılır (sürekli dönen animasyon yok). Dinleme radyo / müzikle aynı oynatıcıdan.
  const screenEl = $('screen');
  const listEl = $('list'), emptyEl = $('empty');
  const ov = $('ov'), wv = $('wv'), wvWrap = $('wvWrap');
  const PPS = 20;                                   // tepe değeri / saniye (rec_editor.PEAKS_PER_S)
  const HANDLE_HIT = 36;                            // tutamaca dokunma payı (px)
  const accRgb = () => getComputedStyle(document.documentElement).getPropertyValue('--accent-rgb').trim() || '242,166,90';   // tema rengi (tuval CSS değişkeni okuyamaz)
  const ICON_WAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 12h1M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0"/></svg>';
  const ICON_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>';
  const ICON_RENAME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  const ICON_EDIT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12"/></svg>';

  let items = [], cur = null, peaks = null;
  let t0 = 0, t1 = 1;                               // görünen pencere (sn)
  let sel = { s: 0, e: 1 }, removed = [], undo = [];
  let playing = false, pos = null, drawQ = false, sureDel = null, sureLeave = null;
  // imleç: dinlemenin başlayacağı yer (çalarken çalan yer). pmode: 'cursor' (imleçten sona) | 'sel' (yalnız seçim)
  let cursor = 0, pmode = null, holdUntil = 0, seekT = 0;
  const RULER = 30;                                 // üstteki zaman cetveli: dokun / sürükle = imleci oraya al (sar)

  function toast(m, ms) { if (window.showToast) showToast(m, ms || 2800); }
  function fmt(t, dec) {
    t = Math.max(0, t || 0);
    const m = Math.floor(t / 60), s = t - m * 60;
    return m + ':' + (dec ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0'));
  }
  function size(b) { return b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : (b / 1e6).toFixed(1).replace('.', ',') + ' MB'; }
  function when(ts) {
    const d = new Date(ts * 1000);
    return d.toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'tr-TR', { day: 'numeric', month: 'short' }) + ' ' +
      String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function api(path, body) {
    return fetch('/api/receditor' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }));
  }

  // ---------------------------------------------------------------- liste
  function loadList() {
    api('').then(d => { items = d.items || []; renderList(); }).catch(() => {});
  }
  function renderList() {
    $('title').textContent = T('Ses Düzenleyici');
    $('sub').textContent = items.length ? T('{n} kayıt', { n: items.length }) : '';
    emptyEl.style.display = items.length ? 'none' : '';
    listEl.style.display = items.length ? '' : 'none';
    listEl.innerHTML = items.map((x, i) =>
      '<div class="rec-row" data-i="' + i + '"><button class="rec-delete" data-a="del">' + ICON_TRASH + '<span>' + T('Sil') + '</span></button>' +
      '<div class="rec-slide"><div class="rec-ic' + (x.cover ? ' cov' : '') + '"' + (x.cover ? ' style="background-image:url(&quot;/api/receditor/cover?disk=' +
        encodeURIComponent(x.disk) + '&amp;name=' + encodeURIComponent(x.name) + '&amp;s=' + x.size + '&quot;)"' : '') + '>' + (x.cover ? '' : ICON_WAVE) + '</div>' +
      '<div class="rec-txt"><div class="rec-name no-i18n"></div><div class="rec-meta no-i18n">' +
      x.disk + ' · ' + fmt(x.duration) + ' · ' + size(x.size) + ' · ' + when(x.mtime) + '</div></div>' +
      '<button class="btn" data-a="ren">' + ICON_RENAME + '<span>' + T('Yeniden adlandır') + '</span></button>' +
      '<button class="btn primary" data-a="edit">' + ICON_EDIT + '<span>' + T('Düzenle') + '</span></button></div></div>').join('');
    openRow = null;
    listEl.querySelectorAll('.rec-name').forEach((el, i) => { el.textContent = items[i].name.replace(/\.[^.]+$/, ''); });
  }
  // ---- satırı sola kaydır: arkadaki Sil düğmesi açılır (aynı anda tek satır açık); dikey hareket listeyi kaydırır
  const OPEN_X = -150;
  let openRow = null, sw = null, swallowClick = false;
  function setX(slide, x, anim) {
    slide.classList.toggle('drag', !anim); slide.style.transform = x ? 'translateX(' + x + 'px)' : '';
    const row = slide.parentNode;
    clearTimeout(row._swT);
    if (x) row.classList.add('sw'); else row._swT = setTimeout(() => row.classList.remove('sw'), anim ? 240 : 0);   // kapanınca gizle
  }
  function closeRow() { if (openRow) { setX(openRow.querySelector('.rec-slide'), 0, true); openRow = null; } }
  listEl.addEventListener('pointerdown', e => {
    const slide = e.target.closest('.rec-slide');
    if (!slide) return;
    const row = slide.parentNode;
    sw = { row, slide, x0: e.clientX, y0: e.clientY, base: openRow === row ? OPEN_X : 0, mode: null, id: e.pointerId, x: 0 };
  });
  listEl.addEventListener('pointermove', e => {
    if (!sw || e.pointerId !== sw.id) return;
    const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
    if (!sw.mode) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
      sw.mode = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'h' : 'v';
      if (sw.mode === 'v') { sw = null; return; }
      if (openRow && openRow !== sw.row) closeRow();
      try { sw.slide.setPointerCapture(e.pointerId); } catch (err) {}
    }
    let x = sw.base + dx;
    if (x > 0) x = 0;
    if (x < OPEN_X) x = OPEN_X + (x - OPEN_X) * 0.3;          // sınırdan sonra direnç
    sw.x = x; setX(sw.slide, x, false);
  });
  function swEnd(e) {
    if (!sw || e.pointerId !== sw.id) return;
    const s0 = sw; sw = null;
    if (s0.mode !== 'h') return;
    swallowClick = true; setTimeout(() => { swallowClick = false; }, 350);
    if (s0.x < OPEN_X / 2) { setX(s0.slide, OPEN_X, true); openRow = s0.row; }
    else { setX(s0.slide, 0, true); if (openRow === s0.row) openRow = null; }
  }
  listEl.addEventListener('pointerup', swEnd);
  listEl.addEventListener('pointercancel', e => { if (sw && e.pointerId === sw.id) { setX(sw.slide, sw.base, true); sw = null; } });
  listEl.addEventListener('click', e => {
    if (swallowClick) { e.stopPropagation(); return; }
    const b = e.target.closest('[data-a]'), row = e.target.closest('.rec-row');
    if (!row) return;
    if (openRow && (openRow !== row || !b || b.dataset.a !== 'del')) { closeRow(); return; }   // açık satır varken dokunuş: önce kapat
    if (!b) return;
    const x = items[+row.dataset.i];
    if (b.dataset.a === 'edit') { openEditor(x); return; }
    if (b.dataset.a === 'ren') { openRename(x); return; }
    if (b.dataset.a === 'del') {
      openRow = null;
      api('/delete', { disk: x.disk, name: x.name }).then(d => { items = d.items || []; renderList(); toast(T('Kayıt silindi')); })
        .catch(err => toast(T(err.message)));
    }
  });

  // ---------------------------------------------------------------- yeniden adlandır (ekran klavyesi kutuya dokununca / açılınca gelir)
  const ren = $('ren'), renA = $('renArtist'), renT = $('renTitle'), renImg = $('renImg'), renRes = $('renRes');
  let renItem = null, renHasCover = false, coverSel = null, covers = [], searchSeq = 0;   // coverSel: null (değişmez) | 'none' | {url}
  function esc(t) { const d = document.createElement('div'); d.textContent = t == null ? '' : t; return d.innerHTML; }
  function setImg(url) { renImg.style.backgroundImage = url ? 'url("' + url.replace(/"/g, '%22') + '")' : ''; renImg.classList.toggle('has', !!url); }
  function curCoverUrl(x) { return '/api/receditor/cover?disk=' + encodeURIComponent(x.disk) + '&name=' + encodeURIComponent(x.name) + '&t=' + Date.now(); }
  function resMsg(t) { renRes.innerHTML = '<div class="msg">' + esc(t) + '</div>'; }
  function renderCovers() {
    if (!covers.length) { resMsg(T('Kapak bulunamadı. Sanatçı ve şarkı adını kontrol edip yeniden arayın.')); return; }
    renRes.innerHTML = (renHasCover || coverSel ? '<div class="rc none' + (coverSel === 'none' ? ' sel' : '') + '" data-c="none"><i>' + esc(T('Kapak yok')) + '</i><span></span></div>' : '') +
      covers.map((c, i) => '<div class="rc' + (coverSel && coverSel.url === c.url ? ' sel' : '') + '" data-c="' + i + '"><i style="background-image:url(&quot;' +
        esc(c.thumb) + '&quot;)"></i><span class="no-i18n">' + esc(c.album || c.title) + '</span></div>').join('');
  }
  function searchCovers() {
    const a = renA.value.trim(), t = renT.value.trim();
    if (!a && !t) { resMsg(T('Önce sanatçı ve şarkı adını yazın.')); return; }
    const my = ++searchSeq;
    resMsg(T('Kapak aranıyor…'));
    fetch('/api/receditor/covers?artist=' + encodeURIComponent(a) + '&title=' + encodeURIComponent(t)).then(r => r.json())
      .then(d => { if (my !== searchSeq || !renItem) return; covers = d.items || []; renderCovers(); })
      .catch(() => { if (my === searchSeq) resMsg(T('Arama yapılamadı (internet bağlantısı?)')); });
  }
  renRes.addEventListener('click', e => {
    const c = e.target.closest('.rc');
    if (!c) return;
    if (c.dataset.c === 'none') { coverSel = 'none'; setImg(''); }
    else { const x = covers[+c.dataset.c]; coverSel = { url: x.url }; setImg(x.thumb); }
    renderCovers();
  });
  $('renFind').addEventListener('click', searchCovers);
  function openRename(x) {
    renItem = x; renHasCover = false; coverSel = null; covers = []; searchSeq++;
    const stem = x.name.split('/').pop().replace(/\.[^.]+$/, ''), i = stem.indexOf(' - ');
    renA.value = i > 0 ? stem.slice(0, i) : '';                // adı "Sanatçı - Şarkı" ise ikiye böl
    renT.value = i > 0 ? stem.slice(i + 3) : stem;
    $('renExt').textContent = (x.name.match(/\.[^.]+$/) || [''])[0];
    $('renErr').textContent = '';
    setImg('');
    resMsg(T('Sanatçı ve şarkı adını yazıp "Kapak ara"ya dokunun.'));
    ren.classList.add('on');
    // dosyadaki etiketler ve kapak; ikisi de yazılıysa kapak kendiliğinden aranır
    fetch('/api/receditor/tags?disk=' + encodeURIComponent(x.disk) + '&name=' + encodeURIComponent(x.name)).then(r => r.json())
      .then(t => {
        if (renItem !== x) return;
        if (t.artist || t.title) { renA.value = t.artist || ''; renT.value = t.title || ''; }
        if (t.cover) { renHasCover = true; setImg(curCoverUrl(x)); }
        else if (renA.value.trim() && renT.value.trim()) searchCovers();
      }).catch(() => {});
    setTimeout(() => { const f = renA.value ? renT : renA; f.focus(); const n = f.value.length; f.setSelectionRange(n, n); }, 60);
  }
  function closeRename() {
    ren.classList.remove('on'); renItem = null; searchSeq++;
    renA.blur(); renT.blur(); if (window.OSK && OSK.isOpen()) OSK.close();
  }
  function doRename() {
    if (!renItem) return;
    const a = renA.value.trim(), t = renT.value.trim();
    if (!a && !t) { $('renErr').textContent = T('Geçerli bir ad yazın'); return; }
    const x = renItem, ok = $('renOk');
    ok.disabled = true; ok.textContent = T('Kaydediliyor…');
    api('/rename', { disk: x.disk, name: x.name, artist: a, title: t,
                     cover_url: coverSel && coverSel.url || null, cover_remove: coverSel === 'none' })
      .then(d => { items = d.items || []; renderList(); closeRename(); toast(T('Kaydedildi')); if (x.browsed) Browser.reload(); })
      .catch(err => { $('renErr').textContent = T(err.message); })
      .finally(() => { ok.disabled = false; ok.textContent = T('Kaydet'); });
  }
  ren.querySelectorAll('[data-clr]').forEach(b => b.addEventListener('click', () => { const f = $(b.dataset.clr); f.value = ''; f.focus(); }));
  $('renCancel').addEventListener('click', closeRename);
  $('renOk').addEventListener('click', doRename);
  renA.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); renT.focus(); } });   // Enter: sonraki satır
  renT.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); searchCovers(); } });  // Enter: kapak ara
  ren.addEventListener('pointerdown', e => { if (e.target === ren) closeRename(); });

  // ---------------------------------------------------------------- Gözat: disklerdeki her şarkı (yalnız kayıtlar değil)
  // Klasörlerde gezilir; şarkı satırında "Yeniden adlandır" (sanatçı / şarkı adı / kapak) ve "Düzenle" (dalga, kesme).
  // Klasörün içindeyken "Klasöre kapak ekle": bir kapak klasördeki bütün şarkılara gömülür (CD kopyaları için).
  const FOLDER_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  const DISK_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h.01M11 14h6"/></svg>';
  const TAG_EXT = /\.(mp3|aac|flac|m4a)$/i;
  const Browser = (() => {
    const st = document.createElement('style');
    st.textContent =
      '#view-receditor .h-browse { margin-left: auto; height: 50px; padding: 0 20px; border-radius: 14px; border: 1px solid rgba(var(--accent-rgb),.45); background: rgba(var(--accent-rgb),.1);' +
      '  color: var(--text); font: 500 17px "IBM Plex Sans", sans-serif; display: flex; align-items: center; gap: 10px; cursor: pointer; }' +
      '#view-receditor .h-browse svg { width: 22px; height: 22px; color: var(--accent); }' +
      '#view-receditor .screen.editing .h-browse { display: none; }' +
      '#view-receditor .brw { display: none; flex: 1; min-height: 0; flex-direction: column; gap: 10px; }' +
      '#view-receditor .screen.browsing .brw { display: flex; }' +
      '#view-receditor .screen.browsing .rec-list, #view-receditor .screen.browsing .empty { display: none !important; }' +
      '#view-receditor .brw-bar { display: flex; align-items: center; gap: 12px; flex: none; }' +
      '#view-receditor .brw-crumb { flex: 1; min-width: 0; font-size: 18px; color: var(--accent); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '#view-receditor .brw-list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding-right: 6px; }' +
      '#view-receditor .brw-dir { display: flex; align-items: center; gap: 16px; padding: 0 18px; min-height: 64px; border-radius: 14px; background: rgba(255,255,255,.04);' +
      '  border: 1px solid rgba(255,255,255,.06); font-size: 19px; cursor: pointer; flex: none; }' +
      '#view-receditor .brw-dir svg { width: 26px; height: 26px; color: var(--accent); flex: none; }' +
      '#view-receditor .brw-dir span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }' +
      '#view-receditor .brw-dir small { color: var(--text-3); font-size: 15px; }' +
      '#view-receditor .brw-empty { padding: 30px 6px; color: var(--text-3); font-size: 17px; }';
    document.head.appendChild(st);
    const btn = document.createElement('button');
    btn.className = 'h-browse';
    btn.innerHTML = FOLDER_IC + '<span></span>';
    __VIEW.querySelector('.header').appendChild(btn);
    const el = document.createElement('div');
    el.className = 'brw';
    el.innerHTML = '<div class="brw-bar"><div class="brw-crumb no-i18n"></div><button class="btn brw-cover"></button></div><div class="brw-list"></div>';
    listEl.parentNode.appendChild(el);
    const crumb = el.querySelector('.brw-crumb'), list = el.querySelector('.brw-list'), coverBtn = el.querySelector('.brw-cover');
    let open = false, disk = null, path = '', roots = [], files = [], seq = 0;
    function label() { btn.lastChild.textContent = T(open ? 'Kayıtlar' : 'Gözat'); }
    function dname(id) { const r = roots.find(x => x.id === id); return r ? (r.kind === 'internal' ? T('Dahili Hafıza') : r.label) : id; }
    function load() {
      const my = ++seq;
      const q = disk ? '?disk=' + encodeURIComponent(disk) + '&path=' + encodeURIComponent(path) : '';
      list.innerHTML = '<div class="brw-empty">' + esc(T('Yükleniyor…')) + '</div>';
      coverBtn.style.display = 'none';
      crumb.textContent = disk ? dname(disk) + (path ? ' / ' + path.split('/').join(' / ') : '') : T('Diskler');
      $('title').textContent = T('Gözat');
      $('sub').textContent = '';
      fetch('/api/receditor/browse' + q).then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; })).then(d => {
        if (my !== seq) return;
        if (!disk) {
          roots = d.roots || [];
          list.innerHTML = roots.map(r => '<div class="brw-dir" data-disk="' + esc(r.id) + '">' + DISK_IC + '<span class="no-i18n">' + esc(dname(r.id)) + '</span>' +
            (r.free != null ? '<small class="no-i18n">' + esc(size(r.free)) + ' ' + esc(T('boş')) + '</small>' : '') + '</div>').join('') ||
            '<div class="brw-empty">' + esc(T('Takılı disk yok')) + '</div>';
          return;
        }
        files = d.files || [];
        coverBtn.style.display = files.some(f => TAG_EXT.test(f.name)) ? '' : 'none';
        coverBtn.textContent = T('Klasöre kapak ekle');
        list.innerHTML = (d.dirs || []).map(x => '<div class="brw-dir" data-dir="' + esc(x.name) + '">' + FOLDER_IC + '<span class="no-i18n">' + esc(x.name) + '</span></div>').join('') +
          files.map((f, i) => '<div class="rec-row" data-f="' + i + '"><div class="rec-slide"><div class="rec-ic">' + ICON_WAVE + '</div>' +
            '<div class="rec-txt"><div class="rec-name no-i18n">' + esc(f.name.replace(/\.[^.]+$/, '')) + '</div><div class="rec-meta no-i18n">' +
            esc(f.name.split('.').pop().toUpperCase() + ' · ' + size(f.size) + ' · ' + when(f.mtime)) + '</div></div>' +
            (TAG_EXT.test(f.name) ? '<button class="btn" data-a="ren">' + ICON_RENAME + '<span>' + esc(T('Yeniden adlandır')) + '</span></button>' : '') +
            '<button class="btn primary" data-a="edit">' + ICON_EDIT + '<span>' + esc(T('Düzenle')) + '</span></button></div></div>').join('') ||
          '<div class="brw-empty">' + esc(T('Bu klasörde ses dosyası ya da alt klasör yok')) + '</div>';
      }).catch(err => { if (my === seq) list.innerHTML = '<div class="brw-empty">⚠ ' + esc(T(err.message)) + '</div>'; });
    }
    function show() { open = true; screenEl.classList.add('browsing'); label(); load(); }
    function hide() { open = false; screenEl.classList.remove('browsing'); label(); renderList(); }
    function back() {
      if (disk && path) { path = path.split('/').slice(0, -1).join('/'); load(); }
      else if (disk) { disk = null; path = ''; load(); }
      else hide();
    }
    btn.addEventListener('click', () => { if (open) hide(); else show(); });
    list.addEventListener('click', e => {
      const dk = e.target.closest('[data-disk]'), dr = e.target.closest('[data-dir]'), b = e.target.closest('[data-a]'), row = e.target.closest('[data-f]');
      if (dk) { disk = dk.dataset.disk; path = ''; load(); return; }
      if (dr) { path = (path ? path + '/' : '') + dr.dataset.dir; load(); return; }
      if (!b || !row) return;
      const f = files[+row.dataset.f];
      if (b.dataset.a === 'ren') { openRename({ disk: disk, name: f.path, browsed: true }); return; }
      fetch('/api/receditor/info?disk=' + encodeURIComponent(disk) + '&name=' + encodeURIComponent(f.path)).then(r => r.json())
        .then(x => { if (x.name) { screenEl.classList.remove('browsing'); open = false; label(); openEditor(Object.assign(x, { browsed: true })); } })
        .catch(() => toast(T('Dosya açılamadı')));
    });
    coverBtn.addEventListener('click', () => FolderCover.open(disk, path, crumb.textContent));
    label();
    return { show, back, reload: () => { if (open) load(); }, isOpen: () => open };
  })();

  // ---- klasöre kapak: sanatçı + albüm adıyla ara, seçilen kapak klasördeki bütün şarkılara gömülür
  const FolderCover = (() => {
    const el = document.createElement('div');
    el.className = 'ren';
    el.innerHTML = '<div class="ren-card"><div class="ren-head"><div class="ren-title"></div><div class="ren-btns"><button class="btn fc-cancel"></button>' +
      '<button class="btn primary fc-ok"></button></div></div><div class="ren-note no-i18n fc-note"></div>' +
      '<div class="ren-body"><div class="ren-cov"><div class="ren-img fc-img">' + ICON_WAVE + '</div><button class="btn ren-find fc-find"><span></span></button></div>' +
      '<div class="ren-fields"><label class="ren-lbl fc-la"></label><div class="ren-field"><input class="fc-a" type="text" autocomplete="off" spellcheck="false" maxlength="80"></div>' +
      '<label class="ren-lbl fc-lb"></label><div class="ren-field"><input class="fc-b" type="text" autocomplete="off" spellcheck="false" maxlength="80"></div></div></div>' +
      '<div class="ren-res fc-res"></div><div class="ren-err no-i18n fc-err"></div></div>';
    screenEl.appendChild(el);
    const q = c => el.querySelector(c);
    let target = null, list = [], pick = null, seq = 0, count = 0;
    function msg(t) { q('.fc-res').innerHTML = '<div class="msg">' + esc(t) + '</div>'; }
    function search() {
      const a = q('.fc-a').value.trim(), b = q('.fc-b').value.trim();
      if (!a && !b) { msg(T('Önce sanatçı ve albüm adını yazın.')); return; }
      const my = ++seq; msg(T('Kapak aranıyor…'));
      fetch('/api/receditor/covers?kind=album&artist=' + encodeURIComponent(a) + '&title=' + encodeURIComponent(b)).then(r => r.json()).then(d => {
        if (my !== seq) return; list = d.items || [];
        if (!list.length) { msg(T('Kapak bulunamadı. Sanatçı ve albüm adını kontrol edip yeniden arayın.')); return; }
        q('.fc-res').innerHTML = list.map((c, i) => '<div class="rc' + (pick === c ? ' sel' : '') + '" data-i="' + i + '"><i style="background-image:url(&quot;' + esc(c.thumb) +
          '&quot;)"></i><span class="no-i18n">' + esc(c.album || c.title) + '</span></div>').join('');
      }).catch(() => { if (my === seq) msg(T('Arama yapılamadı (internet bağlantısı?)')); });
    }
    q('.fc-res').addEventListener('click', e => {
      const c = e.target.closest('.rc'); if (!c) return;
      pick = list[+c.dataset.i];
      const img = q('.fc-img'); img.style.backgroundImage = 'url("' + pick.thumb.replace(/"/g, '%22') + '")'; img.classList.add('has');
      q('.fc-res').querySelectorAll('.rc').forEach(x => x.classList.toggle('sel', x === c));
      q('.fc-ok').disabled = false;
    });
    q('.fc-find').addEventListener('click', search);
    q('.fc-b').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
    function close() { el.classList.remove('on'); seq++; if (window.OSK && OSK.isOpen()) OSK.close(); }
    q('.fc-cancel').addEventListener('click', close);
    el.addEventListener('pointerdown', e => { if (e.target === el) close(); });
    q('.fc-ok').addEventListener('click', () => {
      if (!pick || !target) return;
      const ok = q('.fc-ok'); ok.disabled = true; ok.textContent = T('Kaydediliyor…');
      fetch('/api/receditor/folder_cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ disk: target.disk, path: target.path, cover_url: pick.url }) })
        .then(r => r.json().then(d => { if (!r.ok || d.error) throw new Error(d.error || 'Hata'); return d; }))
        .then(d => { close(); toast(T('{n} şarkıya kapak eklendi', { n: d.done }) + (d.failed ? ' · ' + T('{n} şarkıya yazılamadı', { n: d.failed }) : '') + (d.skipped ? ' · ' + T('çalan şarkı atlandı') : ''), 4000); })
        .catch(err => { q('.fc-err').textContent = T(err.message); ok.disabled = false; ok.textContent = T('Kapağı ekle'); });
    });
    return { open(disk, path, label) {
      target = { disk, path }; list = []; pick = null; seq++;
      q('.ren-title').textContent = T('Klasöre kapak ekle');
      q('.fc-cancel').textContent = T('Vazgeç'); q('.fc-ok').textContent = T('Kapağı ekle'); q('.fc-ok').disabled = true;
      q('.fc-find span').textContent = T('Kapak ara'); q('.fc-la').textContent = T('Sanatçı'); q('.fc-lb').textContent = T('Albüm');
      q('.fc-note').textContent = label; q('.fc-err').textContent = '';
      const img = q('.fc-img'); img.style.backgroundImage = ''; img.classList.remove('has');
      q('.fc-a').value = ''; q('.fc-b').value = '';
      msg(T('Sanatçı ve albüm adını yazıp "Kapak ara"ya dokunun.'));
      el.classList.add('on');
      fetch('/api/receditor/folder?disk=' + encodeURIComponent(disk) + '&path=' + encodeURIComponent(path)).then(r => r.json()).then(d => {
        if (!target || target.path !== path) return;
        count = d.count || 0;
        q('.fc-note').textContent = label + ' · ' + T('{n} şarkı', { n: count }) + ' · ' + T('{n} kapaklı', { n: d.covered || 0 });
        q('.fc-a').value = d.artist || ''; q('.fc-b').value = d.album || '';
        if ((d.artist || d.album)) search();
      }).catch(() => {});
    } };
  })();

  // ---------------------------------------------------------------- düzenleyici
  function openEditor(x) {
    cur = x; peaks = null; removed = []; undo = []; playing = false; pos = null; pmode = null;
    const d = x.duration || 1;
    t0 = 0; t1 = d;
    sel = { s: d * 0.25, e: d * 0.75 };
    cursor = sel.s;
    screenEl.classList.add('editing');
    wvWrap.classList.remove('ready');
    $('loadBar').style.width = '0%';
    $('loadText').textContent = T('Ses dalgası hazırlanıyor…');
    $('title').textContent = x.name.split('/').pop().replace(/\.[^.]+$/, '');
    sizeCanvases();
    renderInfo(); request();
    fetchPeaks();
  }
  function closeEditor() {
    if (playing) api('/stop', {}).catch(() => {});
    const back = cur && cur.browsed;
    cur = null; peaks = null; playing = false;
    screenEl.classList.remove('editing');
    loadList();
    if (back) Browser.show();                     // Gözat'tan açılmıştı: o klasöre dön
  }
  function fetchPeaks() {
    const x = cur;
    fetch('/api/receditor/peaks?disk=' + encodeURIComponent(x.disk) + '&name=' + encodeURIComponent(x.name))
      .then(r => {
        if (cur !== x) return;
        if (r.status === 202) return;                        // hesaplanıyor: 'rec_peaks' gelince tekrar
        if (!r.ok) throw new Error();
        return r.arrayBuffer().then(b => { if (cur !== x) return; peaks = new Uint8Array(b); wvWrap.classList.add('ready'); request(); });
      })
      .catch(() => { $('loadText').textContent = T('Kayıt okunamadı'); });
  }
  Live.on('rec_peaks', m => {
    if (!cur || m.disk !== cur.disk || m.name !== cur.name) return;
    if (m.error) { $('loadText').textContent = T('Kayıt okunamadı'); return; }
    $('loadBar').style.width = Math.round((m.progress || 0) * 100) + '%';
    if (m.progress >= 1) fetchPeaks();
  });

  function sizeCanvases() {
    [ov, wv].forEach(c => { const w = c.parentNode.clientWidth, h = c.parentNode.clientHeight; if (w && c.width !== w) c.width = w; if (h && c.height !== h) c.height = h; });
  }

  // kaldırılan bölümler (birleştirilmiş, sıralı) ve tutulacaklar
  function merge(list) {
    const a = list.map(r => [Math.max(0, r[0]), Math.min(cur.duration, r[1])]).filter(r => r[1] - r[0] > 0.05).sort((x, y) => x[0] - y[0]);
    const out = [];
    a.forEach(r => { const l = out[out.length - 1]; if (l && r[0] <= l[1] + 0.01) l[1] = Math.max(l[1], r[1]); else out.push(r.slice()); });
    return out;
  }
  function keepList() {
    const out = []; let t = 0;
    removed.forEach(r => { if (r[0] > t) out.push([t, r[0]]); t = Math.max(t, r[1]); });
    if (t < cur.duration) out.push([t, cur.duration]);
    return out.filter(r => r[1] - r[0] >= 0.2);
  }
  function resultLen() { return keepList().reduce((a, r) => a + r[1] - r[0], 0); }
  function isRemoved(t) { return removed.some(r => t >= r[0] && t < r[1]); }

  function renderInfo() {
    if (!cur) return;
    $('tS').textContent = fmt(sel.s, 1);
    $('tE').textContent = fmt(sel.e, 1);
    $('tSel').textContent = fmt(sel.e - sel.s, 1);
    $('sub').textContent = cur.disk + ' · ' + T('Süre') + ' ' + fmt(cur.duration) + (removed.length ? '  →  ' + T('Sonuç') + ' ' + fmt(resultLen()) : '');
    $('undoBtn').disabled = !undo.length;
    $('saveBtn').disabled = !removed.length;
    const selPlay = playing && pmode === 'sel', curPlay = playing && pmode !== 'sel';
    $('playBtn').querySelector('span').textContent = T(selPlay ? 'Durdur' : 'Seçimi dinle');
    $('playBtn').querySelector('svg').innerHTML = selPlay ? '<rect x="6" y="6" width="12" height="12" rx="2"/>' : '<path d="M7 5l13 7-13 7z"/>';
    $('cPlay').querySelector('svg').innerHTML = curPlay ? '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>' : '<path d="M7 5l13 7-13 7z"/>';
    renderPos();
  }
  function renderPos() {
    if (!cur) return;
    $('tPos').textContent = fmt(cursor, 1);
    $('tDur').textContent = '/ ' + fmt(cur.duration);
  }

  // ---------------------------------------------------------------- çizim (istek üzerine, kare başına en çok bir kez)
  function request() { if (!drawQ) { drawQ = true; requestAnimationFrame(() => { drawQ = false; draw(); }); } }
  function peakAt(a, b) {
    if (!peaks) return 0;
    let i0 = Math.floor(a * PPS), i1 = Math.max(i0 + 1, Math.ceil(b * PPS));
    i0 = Math.max(0, i0); i1 = Math.min(peaks.length, i1);
    let m = 0; for (let i = i0; i < i1; i++) if (peaks[i] > m) m = peaks[i];
    return m / 255;
  }
  function x2t(x, w, a, b) { return a + x / w * (b - a); }
  function t2x(t, w, a, b) { return (t - a) / (b - a) * w; }
  function niceStep(span) { const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800]; return steps.find(s => span / s <= 9) || 3600; }
  function draw() {
    if (!cur) return;
    const d = cur.duration;
    // genel bakış
    let g = ov.getContext('2d'), W = ov.width, H = ov.height;
    g.clearRect(0, 0, W, H);
    for (let x = 0; x < W; x++) {
      const a = x2t(x, W, 0, d), b = x2t(x + 1, W, 0, d), v = peakAt(a, b), h = Math.max(1, v * (H - 8));
      g.fillStyle = isRemoved((a + b) / 2) ? 'rgba(229,72,77,.45)' : (a >= sel.s && b <= sel.e ? 'rgba(' + accRgb() + ',.8)' : 'rgba(200,200,210,.45)');
      g.fillRect(x, (H - h) / 2, 1, h);
    }
    const wx0 = t2x(t0, W, 0, d), wx1 = t2x(t1, W, 0, d);
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2;
    g.strokeRect(Math.max(1, wx0), 1, Math.max(4, wx1 - wx0 - 1), H - 2);
    g.fillStyle = '#fff'; g.fillRect(t2x(cursor, W, 0, d), 0, 2, H);

    // ana ses dalgası
    g = wv.getContext('2d'); W = wv.width; H = wv.height;
    const top = RULER, mid = top + (H - top) / 2, amp = (H - top) / 2 - 6;
    g.clearRect(0, 0, W, H);
    // zaman cetveli
    const step = niceStep(t1 - t0);
    g.fillStyle = 'rgba(255,255,255,.04)'; g.fillRect(0, 0, W, top);
    g.font = '12px "IBM Plex Mono", monospace'; g.fillStyle = 'rgba(255,255,255,.5)';
    for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
      const x = Math.round(t2x(t, W, t0, t1));
      g.fillRect(x, top - 7, 1, 7);
      g.fillText(fmt(t, step < 1), x + 4, 18);
    }
    // seçim alanı
    const sx = t2x(sel.s, W, t0, t1), ex = t2x(sel.e, W, t0, t1);
    g.fillStyle = 'rgba(' + accRgb() + ',.13)'; g.fillRect(sx, top, ex - sx, H - top);
    // dalga
    for (let x = 0; x < W; x += 2) {
      const a = x2t(x, W, t0, t1), b = x2t(x + 2, W, t0, t1), c = (a + b) / 2, v = peakAt(a, b), h = Math.max(1, v * amp);
      g.fillStyle = isRemoved(c) ? 'rgba(229,72,77,.35)' : (c >= sel.s && c <= sel.e ? 'rgb(' + accRgb() + ')' : 'rgba(215,215,222,.7)');
      g.fillRect(x, mid - h, 1.4, h * 2);
    }
    // kaldırılan bölümler: kırmızı örtü + üstte kırmızı şerit
    removed.forEach(r => {
      const a = t2x(r[0], W, t0, t1), b = t2x(r[1], W, t0, t1);
      if (b < 0 || a > W) return;
      g.fillStyle = 'rgba(229,72,77,.14)'; g.fillRect(a, top, b - a, H - top);
      g.fillStyle = 'rgba(229,72,77,.85)'; g.fillRect(a, top, b - a, 4);
    });
    // tutamaçlar
    [sx, ex].forEach(x => {
      if (x < -20 || x > W + 20) return;
      g.fillStyle = 'rgb(' + accRgb() + ')'; g.fillRect(x - 1.5, top, 3, H - top);
      g.beginPath(); g.arc(x, H - 22, 15, 0, 6.2832); g.fill();
      g.fillStyle = '#1a1208'; g.fillRect(x - 4, H - 29, 2, 14); g.fillRect(x + 2, H - 29, 2, 14);
    });
    // imleç / çalma konumu: beyaz çizgi + cetvelde üçgen ve süre
    if (cursor >= t0 && cursor <= t1) {
      const cx = t2x(cursor, W, t0, t1);
      g.fillStyle = playing ? '#fff' : 'rgba(255,255,255,.75)';
      g.fillRect(cx - 1, top, 2, H - top);
      g.beginPath(); g.moveTo(cx - 9, 0); g.lineTo(cx + 9, 0); g.lineTo(cx, 12); g.closePath(); g.fill();
      const lbl = fmt(cursor, 1); g.font = '600 13px "IBM Plex Mono", monospace';
      const lw = g.measureText(lbl).width + 12, lx = Math.min(W - lw - 2, Math.max(2, cx + 8));
      g.fillStyle = 'rgba(255,255,255,.92)'; g.fillRect(lx, 13, lw, 17);
      g.fillStyle = '#111'; g.fillText(lbl, lx + 6, 26);
    }
  }

  // ---------------------------------------------------------------- dokunma: tutamaç sürükle / pencereyi kaydır / dokununca yakın tutamaç oraya
  let drag = null;
  wv.addEventListener('pointerdown', e => {
    if (!cur || !peaks) return;
    const r = wv.getBoundingClientRect(), x = (e.clientX - r.left) * wv.width / r.width;
    const sx = t2x(sel.s, wv.width, t0, t1), ex = t2x(sel.e, wv.width, t0, t1);
    const ds = Math.abs(x - sx), de = Math.abs(x - ex);
    const y = (e.clientY - r.top) * wv.height / r.height;
    let mode = 'pan';
    if (y < RULER + 6) mode = 'cur';                           // cetvel: imleç (sar)
    else if (Math.min(ds, de) < HANDLE_HIT) mode = ds <= de ? 's' : 'e';
    if (mode === 'cur') { cursor = Math.max(0, Math.min(cur.duration, x2t(x, wv.width, t0, t1))); holdUntil = Date.now() + 1e9; renderPos(); request(); }
    drag = { mode, x0: x, t0, t1, moved: false, id: e.pointerId };
    try { wv.setPointerCapture(e.pointerId); } catch (err) {}
  });
  wv.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const r = wv.getBoundingClientRect(), x = (e.clientX - r.left) * wv.width / r.width;
    if (Math.abs(x - drag.x0) > 6) drag.moved = true;
    if (!drag.moved) return;
    const t = x2t(x, wv.width, t0, t1);
    if (drag.mode === 'cur') { cursor = Math.max(0, Math.min(cur.duration, t)); renderPos(); request(); return; }
    if (drag.mode === 's') sel.s = Math.max(0, Math.min(sel.e - 0.2, t));
    else if (drag.mode === 'e') sel.e = Math.min(cur.duration, Math.max(sel.s + 0.2, t));
    else {
      const dt = (x - drag.x0) / wv.width * (drag.t1 - drag.t0), span = drag.t1 - drag.t0;
      t0 = Math.max(0, Math.min(cur.duration - span, drag.t0 - dt)); t1 = t0 + span;
    }
    renderInfo(); request();
  });
  wv.addEventListener('pointerup', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (drag.mode === 'cur') { drag = null; seekTo(cursor, true); return; }
    if (!drag.moved) {                                         // dokunuş: yakın tutamaç oraya gelir
      const t = x2t(drag.x0, wv.width, t0, t1);
      if (Math.abs(t - sel.s) <= Math.abs(t - sel.e)) sel.s = Math.max(0, Math.min(sel.e - 0.2, t));
      else sel.e = Math.min(cur.duration, Math.max(sel.s + 0.2, t));
      renderInfo(); request();
    }
    drag = null;
  });
  wv.addEventListener('pointercancel', () => { if (drag && drag.mode === 'cur') holdUntil = 0; drag = null; });
  // genel bakış: dokunulan yer pencerenin ortasına gelir
  function ovSeek(e) {
    if (!cur) return;
    const r = ov.getBoundingClientRect(), t = (e.clientX - r.left) / r.width * cur.duration, span = t1 - t0;
    t0 = Math.max(0, Math.min(cur.duration - span, t - span / 2)); t1 = t0 + span; request();
  }
  let ovDown = false;
  ov.style.touchAction = 'none';
  ov.addEventListener('pointerdown', e => { ovDown = true; try { ov.setPointerCapture(e.pointerId); } catch (err) {} ovSeek(e); });
  ov.addEventListener('pointermove', e => { if (ovDown) ovSeek(e); });
  ov.addEventListener('pointerup', () => { ovDown = false; });

  function zoom(f) {
    if (!cur) return;
    const span = Math.max(4, Math.min(cur.duration, (t1 - t0) * f));
    const c = (sel.s >= t0 && sel.s <= t1) ? (f < 1 ? (sel.s + sel.e) / 2 : (t0 + t1) / 2) : (t0 + t1) / 2;
    t0 = Math.max(0, Math.min(cur.duration - span, c - span / 2)); t1 = t0 + span; request();
  }
  $('zoomIn').addEventListener('click', () => zoom(0.5));
  $('zoomOut').addEventListener('click', () => zoom(2));

  // ince ayar: dokun = bir adım, basılı tut = tekrar
  let rep = null;
  function nudge(btn) {
    const [h, v] = btn.dataset.n.split(':'), dv = +v;
    if (h === 's') sel.s = Math.max(0, Math.min(sel.e - 0.2, sel.s + dv));
    else sel.e = Math.min(cur.duration, Math.max(sel.s + 0.2, sel.e + dv));
    const t = h === 's' ? sel.s : sel.e, span = t1 - t0;      // tutamaç görünür kalsın
    if (t < t0 || t > t1) { t0 = Math.max(0, Math.min(cur.duration - span, t - span / 2)); t1 = t0 + span; }
    renderInfo(); request();
  }
  __VIEW.querySelectorAll('[data-n]').forEach(b => {
    b.addEventListener('pointerdown', () => {
      if (!cur) return;
      nudge(b); clearInterval(rep);
      const start = Date.now();
      rep = setInterval(() => { if (Date.now() - start > 400) nudge(b); }, 90);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => b.addEventListener(t, () => clearInterval(rep)));
  });

  // ---------------------------------------------------------------- işlemler
  function pushUndo() { undo.push(removed.map(r => r.slice())); if (undo.length > 50) undo.shift(); }
  $('cutBtn').addEventListener('click', () => {
    if (!cur) return;
    pushUndo(); removed = merge(removed.concat([[sel.s, sel.e]]));
    renderInfo(); request();
  });
  $('keepBtn').addEventListener('click', () => {
    if (!cur) return;
    pushUndo(); removed = merge(removed.concat([[0, sel.s], [sel.e, cur.duration]]));
    t0 = Math.max(0, sel.s - (sel.e - sel.s) * 0.1); t1 = Math.min(cur.duration, sel.e + (sel.e - sel.s) * 0.1);
    renderInfo(); request();
  });
  $('undoBtn').addEventListener('click', () => { if (undo.length) { removed = undo.pop(); renderInfo(); request(); } });
  function stopPlay() { api('/stop', {}).catch(() => {}); playing = false; pos = null; pmode = null; renderInfo(); request(); }
  function startPlay(mode, start, end) {
    playing = true; pmode = mode; pos = cursor = start; holdUntil = Date.now() + 900; renderInfo(); request();
    api('/play', { disk: cur.disk, name: cur.name, start: start, end: end })
      .catch(err => { playing = false; pos = null; pmode = null; renderInfo(); request(); toast(T(err.message)); });
  }
  $('playBtn').addEventListener('click', () => {
    if (!cur) return;
    if (playing) { stopPlay(); return; }
    startPlay('sel', sel.s, sel.e);
  });
  $('cPlay').addEventListener('click', () => {
    if (!cur) return;
    if (playing) { stopPlay(); return; }
    startPlay('cursor', cursor >= cur.duration - 0.5 ? 0 : cursor, null);
  });
  // sar: çalarken o noktadan devam eder (arka uç kesmeden atlar); dururken yalnız imleç gider. Arka arkaya dokunuşlar birikir.
  function seekTo(t, now) {
    cursor = Math.max(0, Math.min(cur.duration - 0.2, t));
    const span = t1 - t0;                                     // imleç görünür kalsın
    if (cursor < t0 || cursor > t1) { t0 = Math.max(0, Math.min(cur.duration - span, cursor - span * 0.3)); t1 = t0 + span; }
    renderPos(); request();
    if (!playing) { holdUntil = 0; return; }
    holdUntil = Date.now() + 1e9; clearTimeout(seekT);
    seekT = setTimeout(() => {
      holdUntil = Date.now() + 900;
      api('/play', { disk: cur.disk, name: cur.name, start: cursor, end: pmode === 'sel' ? Math.max(sel.e, cursor + 0.5) : null }).catch(() => {});
    }, now ? 0 : 280);
  }
  __VIEW.querySelectorAll('[data-sk]').forEach(b => b.addEventListener('click', () => { if (cur) seekTo(cursor + +b.dataset.sk); }));
  // imleci seçimin başı / sonu yap ("şarkı burada bitiyor")
  $('markS').addEventListener('click', () => {
    if (!cur) return;
    sel.s = Math.min(cursor, cur.duration - 0.2);
    if (sel.e < sel.s + 0.2) sel.e = Math.min(cur.duration, sel.s + 10);
    renderInfo(); request(); toast(T('Başlangıç: {t}', { t: fmt(sel.s, 1) }), 1600);
  });
  $('markE').addEventListener('click', () => {
    if (!cur) return;
    sel.e = Math.max(cursor, 0.2);
    if (sel.s > sel.e - 0.2) sel.s = Math.max(0, sel.e - 10);
    renderInfo(); request(); toast(T('Bitiş: {t}', { t: fmt(sel.e, 1) }), 1600);
  });
  Live.on('rec_preview', m => {
    if (!cur) return;
    if (!m.playing) { if (playing) { playing = false; pos = null; pmode = null; renderInfo(); request(); } return; }
    if (m.disk !== cur.disk || m.name !== cur.name) return;
    playing = true; pos = m.pos;
    if (Date.now() < holdUntil) return;                      // sarma sürüyor: eski konum imleci geri çekmesin
    cursor = m.pos;
    const span = t1 - t0;                                     // çalarken pencere imleci izler
    if (cursor > t1 - span * 0.04 || cursor < t0) { t0 = Math.max(0, Math.min(cur.duration - span, cursor - span * 0.1)); t1 = t0 + span; }
    renderPos(); request();
  });
  $('saveBtn').addEventListener('click', () => {
    if (!cur || !removed.length) return;
    const keep = keepList();
    if (!keep.length) { toast(T('Kaydedilecek bölüm kalmadı')); return; }
    if (playing) { playing = false; pos = null; }
    $('busy').classList.add('on'); $('busyText').textContent = T('Kaydediliyor…'); $('busyBar').style.width = '5%';
    api('/save', { disk: cur.disk, name: cur.name, keep: keep })
      .catch(err => { $('busy').classList.remove('on'); toast(T(err.message)); });
  });
  Live.on('rec_edit', j => {
    if (!$('busy').classList.contains('on')) return;
    $('busyBar').style.width = Math.round(100 * (j.done || 0) / Math.max(1, j.total + 1)) + '%';
    if (!j.finished) return;
    $('busy').classList.remove('on');
    if (j.error) { toast(T(j.error)); return; }
    toast(T('Kaydedildi') + ': ' + j.name.replace(/\.[^.]+$/, ''), 3600);
    removed = []; undo = [];
    closeEditor();
  });

  // ---------------------------------------------------------------- gezinme
  function leaveGuard(go) {                                   // kaydedilmemiş değişiklik: ikinci dokunuşta çık
    if (cur && removed.length && sureLeave !== go) {
      sureLeave = go; toast(T('Değişiklikler kaydedilmedi; çıkmak için tekrar dokunun'), 3200);
      setTimeout(() => { if (sureLeave === go) sureLeave = null; }, 4000);
      return false;
    }
    sureLeave = null; return true;
  }
  $('backBtn').addEventListener('click', () => {
    if (cur) { if (leaveGuard('back')) closeEditor(); return; }
    if (Browser.isOpen()) { Browser.back(); return; }
    showView('home');
  });
  $('homeBtn').addEventListener('click', () => { if (leaveGuard('home')) showView('home'); });
  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) { if (!cur) loadList(); else { sizeCanvases(); request(); } }
    else if (playing) { api('/stop', {}).catch(() => {}); playing = false; pos = null; }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('langchange', () => { if (cur) renderInfo(); else renderList(); });
  Live.on('recorder', s => { if (!s.active && __VIEW.classList.contains('active') && !cur) loadList(); });
