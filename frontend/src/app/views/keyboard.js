  // Klavye ayarları: boyut + yazma tercihleri. Değişiklikler anında ekran klavyesine
  // uygulanır ve backend'e kaydedilir (/api/settings/keyboard).
  const screenEl = $('screen');
  const chips = Array.from(__VIEW.querySelectorAll('.size-chip[data-scale]'));

  // Anahtar adı -> tasarımdaki satır başlığı (tt-name)
  const TOGGLES = {
    sound: 'Tuş Sesi',
    autoCap: 'Otomatik Büyük Harf',
    keyPop: 'Tuş Büyütme',
    suggest: 'Öneriler',
  };
  const levelRow = $('soundLevelRow');
  const levelChips = Array.from(levelRow.querySelectorAll('[data-level]'));
  const toggleInputs = {};
  __VIEW.querySelectorAll('.toggle-row').forEach(row => {
    const name = row.querySelector('.tt-name').textContent.trim();
    const key = Object.keys(TOGGLES).find(k => TOGGLES[k] === name);
    if (key) toggleInputs[key] = row.querySelector('input[type="checkbox"]');
  });

  // Tuş sesi backend'den çalınır (ui_sound.py): radyo / müzik çalarken DAC onlarda olduğu için duyulmaz
  const soundSub = toggleInputs.sound && toggleInputs.sound.closest('.toggle-row').querySelector('.tt-sub');
  if (soundSub) soundSub.textContent = 'Tuşlara basınca tık sesi (radyo / müzik çalarken duyulmaz)';
  const capSub = toggleInputs.autoCap && toggleInputs.autoCap.closest('.toggle-row').querySelector('.tt-sub');
  if (capSub) capSub.textContent = 'Boş kutuda ve cümle başında ilk harfi büyütür (uygulamalarda da)';

  function render(s) {
    chips.forEach(c => c.classList.toggle('active', parseFloat(c.dataset.scale) === s.scale));
    screenEl.style.setProperty('--kb-scale', s.scale);
    Object.keys(toggleInputs).forEach(k => { toggleInputs[k].checked = !!s[k]; });
    levelChips.forEach(c => c.classList.toggle('active', c.dataset.level === (s.soundLevel || 'mid')));
    levelRow.classList.toggle('disabled', !s.sound);
  }

  let saveTimer = null;
  function update(patch) {
    const s = Object.assign(window.OSK.getSettings(), patch);
    window.OSK.setSettings(s);
    render(s);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      fetch('/api/settings/keyboard', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(s),
      }).catch(() => {});
    }, 300);
  }

  chips.forEach(chip => chip.addEventListener('click', () => update({ scale: parseFloat(chip.dataset.scale) })));
  // seviye seçilince örnek tık çalsın (kayıttan sonra: backend yeni seviyeyi okusun)
  levelChips.forEach(chip => chip.addEventListener('click', () => {
    update({ soundLevel: chip.dataset.level });
    setTimeout(() => fetch('/api/ui/click', { method: 'POST' }).catch(() => {}), 400);
  }));
  Object.keys(toggleInputs).forEach(k => {
    toggleInputs[k].addEventListener('change', () => update({ [k]: toggleInputs[k].checked }));
  });

  // Genel Ayarlar içinde "Klavye" sayfası her göründüğünde güncel ayarları göster
  document.addEventListener('settings-page', e => {
    if (e.detail === 'keyboard') render(window.OSK.getSettings());
  });
  render(window.OSK.getSettings());

  // öneri geçmişini sil (önceki e-posta adresleri / aramalar)
  const histClear = $('kbHistClear');
  histClear.addEventListener('click', () => {
    fetch('/api/keyboard/history', { method: 'DELETE' }).then(r => {
      if (!r.ok) return;
      window.OSK.clearHistory();
      histClear.textContent = T('Silindi');
      setTimeout(() => { histClear.textContent = T('Geçmişi Sil'); }, 1800);
    }).catch(() => {});
  });

  $('backBtn').addEventListener('click', () => showView('settingsmenu'));
  $('homeBtn').addEventListener('click', () => showView('home'));
