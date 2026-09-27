  // Depolama Alanı: M.2 NVMe SSD, USB bellekler (her biri ayrı kart) ve dahili hafıza (eMMC) — /api/storage.
  // Kartlar tasarımdaki kartlardan kopyalanır (simgeler dahil). "Güvenle Çıkar": çalma durur, veri diske yazılır,
  // birim ayrılır; çıkarılmış ama takılı birim "Bağla" ile geri bağlanır.
  const layout = __VIEW.querySelector('.layout');
  const tplCards = Array.from(layout.querySelectorAll('.card'));
  const ICONS = {
    ssd: tplCards[0].querySelector('.dev-icon').innerHTML,
    usb: tplCards[1].querySelector('.dev-icon').innerHTML,
    internal: tplCards[2].querySelector('.dev-icon').innerHTML,
  };
  const EJECT_ICON = (tplCards[1].querySelector('.eject-btn svg') || { outerHTML: '' }).outerHTML;
  const CHECK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';

  const style = document.createElement('style');
  style.textContent =
    '#view-storage .layout { overflow-x: auto; }' +
    '#view-storage .card { min-width: 300px; }' +
    '#view-storage .dev-type { font-size: 15px; }' +
    '#view-storage .dev-name { font-size: 20px; }' +
    '#view-storage .cap-label { font-size: 15px; }' +
    '#view-storage .detail-row, #view-storage .detail-row .k, #view-storage .detail-row .v { font-size: 16px; }' +
    '#view-storage .status-chip { font-size: 14px; }' +
    '#view-storage .eject-btn { font-size: 16px; min-height: 52px; }' +
    '#view-storage .eject-btn.err { color: #F2A65A; }' +
    '#view-storage .empty-msg .e-title { font-size: 18px; }' +
    '#view-storage .empty-msg .e-sub { font-size: 15px; }';
  document.head.appendChild(style);

  let counts = {};            // birim adı -> {songs, videos}

  function esc(t) { const e = document.createElement('div'); e.textContent = t == null ? '' : t; return e.innerHTML; }
  function gb(b) {
    if (b == null) return '—';
    const g = b / 1e9;
    return g >= 100 ? Math.round(g) + ' GB' : g >= 1 ? g.toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB';
  }
  function row(k, v) { return '<div class="detail-row"><span class="k">' + k + '</span><span class="v">' + esc(v) + '</span></div>'; }

  function card(opts) {
    const el = document.createElement('div');
    el.className = 'card' + (opts.off ? ' unmounted' : '');
    let html = '<div class="dev-head"><div class="dev-icon">' + ICONS[opts.icon] + '</div>' +
      '<div class="dev-text"><span class="dev-type">' + esc(opts.type) + '</span><span class="dev-name">' + esc(opts.name) + '</span></div></div>' +
      '<span class="status-chip' + (opts.off ? ' off' : '') + '"><span class="dot"></span>' + esc(opts.status) + '</span>';
    if (opts.empty) {
      html += '<div class="empty-msg"><span class="e-title">' + esc(opts.empty[0]) + '</span><span class="e-sub">' + esc(opts.empty[1]) + '</span></div>';
    }
    if (opts.total) {
      const pct = Math.max(1, Math.round(opts.used / opts.total * 100));
      html += '<div class="cap-track"><div class="cap-fill" style="width:' + pct + '%;"></div></div>' +
        '<div class="cap-label"><span class="used">' + gb(opts.used) + ' kullanıldı</span><span>' + gb(opts.total) + '</span></div>';
    }
    if (opts.rows && opts.rows.length) html += '<div class="detail-list">' + opts.rows.join('') + '</div>';
    if (opts.button) html += '<button class="eject-btn" data-act="' + opts.button.act + '" data-part="' + esc(opts.button.part) + '">' +
      (opts.button.act === 'eject' ? EJECT_ICON + ' ' : '') + esc(opts.button.label) + '</button>';
    el.innerHTML = html;
    return el;
  }

  function contentText(vol) {
    const c = counts[vol];
    if (!c) return null;
    return [c.songs ? c.songs + ' şarkı' : null, c.videos ? c.videos + ' video' : null].filter(Boolean).join(' · ') || 'Müzik / video yok';
  }

  function render(d) {
    layout.innerHTML = '';
    const ssds = d.devices.filter(x => x.kind === 'ssd');
    const usbs = d.devices.filter(x => x.kind !== 'ssd');
    // M.2 SSD
    if (!ssds.length) {
      layout.appendChild(card({ icon: 'ssd', type: 'M.2 NVMe SSD', name: 'Takılı Değil', status: 'Bağlı Değil', off: true,
        empty: ['SSD algılanmadı', 'IO Board M-Key yuvasına takıldığında burada görünecek'] }));
    }
    ssds.concat(usbs).forEach(x => layout.appendChild(deviceCard(x)));
    if (!usbs.length) {
      layout.appendChild(card({ icon: 'usb', type: 'USB Depolama', name: 'Takılı Değil', status: 'Bağlı Değil', off: true,
        empty: ['USB bellek takılı değil', 'Taktığında birkaç saniye içinde burada ve müzik / video listelerinde görünür'] }));
    }
    // dahili hafıza (eMMC, sistem diski)
    const i = d.internal;
    layout.appendChild(card({ icon: 'internal', type: 'Dahili Hafıza', name: 'eMMC ' + gb(i.disk_size), status: 'Sistem Diski',
      total: i.total, used: i.used,
      rows: [row('Boş Alan', gb(i.free)), row('Dosya Sistemi', i.fs_name), row('İçerik', contentText('__internal') || '—'),
             row('Müzik Klasörü', '~/Music · ~/Videos')] }));
  }

  function deviceCard(x) {
    const isSsd = x.kind === 'ssd';
    const type = isSsd ? 'M.2 NVMe SSD' : 'USB Depolama';
    const name = (x.label ? x.label + ' · ' : '') + (x.model || gb(x.disk_size));
    if (!x.mounted) {
      const canMount = !!x.fstype;
      return card({ icon: isSsd ? 'ssd' : 'usb', type, name, status: canMount ? 'Çıkarıldı' : 'Bağlanamaz', off: true,
        empty: canMount ? ['Güvenle çıkarıldı', 'Şimdi çıkarabilirsin; tekrar kullanmak için "Bağla"ya dokun']
                        : ['Biçimlendirilmemiş', 'Bu bölümde tanınan bir dosya sistemi yok'],
        rows: [row('Aygıt', x.dev), row('Boyut', gb(x.size))].concat(x.fs_name ? [row('Dosya Sistemi', x.fs_name)] : []),
        button: canMount ? { act: 'mount', part: x.part, label: 'Bağla' } : null });
    }
    return card({ icon: isSsd ? 'ssd' : 'usb', type, name, status: x.readonly ? 'Bağlı (salt okunur)' : 'Bağlı',
      total: x.total, used: x.used,
      rows: [row('Boş Alan', gb(x.free)), row('Dosya Sistemi', x.fs_name || '—'),
             row('İçerik', contentText(x.volume) || '…'), row('Bağlama Noktası', x.mountpoint), row('Aygıt', x.dev)],
      button: x.managed ? { act: 'eject', part: x.part, label: 'Güvenle Çıkar' } : null });
  }

  layout.addEventListener('click', e => {
    const b = e.target.closest('.eject-btn[data-act]');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    b.disabled = true;
    b.textContent = act === 'eject' ? 'Çıkarılıyor…' : 'Bağlanıyor…';
    fetch('/api/storage/' + act, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ part: b.dataset.part }) })
      .then(r => r.json().then(d => { if (!r.ok) throw new Error(d.error || 'Hata'); return d; }))
      .then(d => { render(d); if (act === 'mount') loadCounts(); })
      .catch(err => { b.disabled = false; b.classList.add('err'); b.textContent = '⚠ ' + err.message; });
  });

  // birimlerdeki şarkı / video sayıları
  function loadCounts() {
    return Promise.all([
      fetch('/api/music/folders').then(r => r.json()).catch(() => null),
      fetch('/api/video/list').then(r => r.json()).catch(() => null),
    ]).then(([m, v]) => {
      const c = {};
      (m && m.groups || []).forEach(g => g.folders.forEach(f => {
        const top = f.path.split('/')[0];
        const key = g.kind === 'internal' ? '__internal' : top;
        if (f.path === top || g.kind === 'internal') {
          c[key] = c[key] || { songs: 0, videos: 0 };
          c[key].songs += f.count;
        }
      }));
      (v && v.items || []).forEach(it => {
        const key = it.id.startsWith('internal/') ? '__internal' : it.id.split('/')[0];
        c[key] = c[key] || { songs: 0, videos: 0 };
        c[key].videos += 1;
      });
      counts = c;
    });
  }

  function load() {
    fetch('/api/storage').then(r => r.json()).then(render).catch(() => {});
  }
  Live.on('storage', () => { if (__VIEW.classList.contains('active')) loadCounts().then(load); });

  new MutationObserver(() => {
    if (__VIEW.classList.contains('active')) { load(); loadCounts().then(load); }
  }).observe(__VIEW, { attributes: true, attributeFilter: ['class'] });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
