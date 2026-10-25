  // FM Radyo: bu cihazda FM alıcı donanımı / desteği yok. Tasarım dosyasındaki sahte frekans ve istasyonlar yerine
  // (tasarımın demo betiği bu dosya varken çalışmaz) "FM alıcı bağlı değil" bilgisi ve Web Radyo'ya geçiş gösterilir.
  // FM alıcı desteği eklenince bu dosya gerçek arayüzle değiştirilir.
  const screenEl = __VIEW.querySelector('.screen');
  const style = document.createElement('style');
  style.textContent =
    '#view-fmradio .fm-none { position: absolute; inset: 0; z-index: 10; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px;' +
    '  background: #0b0b0d; color: #F5F4F1; font-family: "IBM Plex Sans", system-ui, sans-serif; text-align: center; padding: 0 160px; }' +
    '#view-fmradio .fm-none .ic { width: 110px; height: 110px; border-radius: 30px; display: flex; align-items: center; justify-content: center;' +
    '  background: linear-gradient(165deg, #35ad70, #19653f); box-shadow: 0 14px 30px rgba(0,0,0,.45); }' +
    '#view-fmradio .fm-none .ic svg { width: 60px; height: 60px; color: #fff; }' +
    '#view-fmradio .fm-none h2 { margin: 6px 0 0; font: 600 30px "Space Grotesk", sans-serif; }' +
    '#view-fmradio .fm-none p { margin: 0; max-width: 640px; font-size: 19px; line-height: 1.5; color: #B8B8BF; }' +
    '#view-fmradio .fm-none button { margin-top: 10px; height: 60px; padding: 0 30px; border: 0; border-radius: 16px; background: var(--accent); color: #1a1208;' +
    '  font: 600 19px "IBM Plex Sans", system-ui, sans-serif; cursor: pointer; }' +
    '#view-fmradio .fm-none button:active { transform: scale(.96); }' +
    '#view-fmradio .home-btn { z-index: 20; }';
  document.head.appendChild(style);
  const box = document.createElement('div');
  box.className = 'fm-none';
  box.innerHTML = '<div class="ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M7 8l10-5"/><circle cx="15.5" cy="14" r="2.5"/><path d="M6.5 12h4M6.5 15h4"/></svg></div>' +
    '<h2>' + T('FM alıcı bağlı değil') + '</h2>' +
    '<p>' + T('Bu cihazda FM radyo alıcısı yok. İnternet radyolarını Web Radyo\'dan dinleyebilirsin.') + '</p>' +
    '<button id="fmGoRadio">' + T('Web Radyo\'ya git') + '</button>';
  screenEl.appendChild(box);
  $('fmGoRadio').addEventListener('click', () => showView('webradio'));
  $('homeBtn').addEventListener('click', () => showView('home'));
  document.addEventListener('langchange', () => {
    box.querySelector('h2').textContent = T('FM alıcı bağlı değil');
    box.querySelector('p').textContent = T('Bu cihazda FM radyo alıcısı yok. İnternet radyolarını Web Radyo\'dan dinleyebilirsin.');
    $('fmGoRadio').textContent = T('Web Radyo\'ya git');
  });
