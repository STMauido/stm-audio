"""Türkçe arayüzü olmayan web uygulamaları için küçük sözlük (Google Çeviri yerine).

Sayfadaki arayüz yazıları (düğmeler, sekmeler, başlıklar, arama kutusu...) BİREBİR eşleşirse Türkçesiyle değiştirilir;
şarkı / sanatçı adları ve yorumlar dokunulmaz (SKIP içindeki öğeler hiç taranmaz). Sayılı kalıplar (ör. "1,2K plays",
"3 years ago") düzenli ifadeyle çevrilir. Sayfa sonradan değişirse (yeni yüklenen bölümler) MutationObserver yakalar.
Yalnız cihaz dili Türkçeyken eklenir (webapps.py).
"""
import json

SOUNDCLOUD = {
    "dict": {
        # üst çubuk / gezinme
        "Home": "Ana Sayfa", "Feed": "Akış", "Library": "Kitaplık", "Search": "Ara", "Search…": "Ara…",
        "Search for artists, bands, tracks, podcasts": "Sanatçı, grup, şarkı, podcast ara",
        "Sign in": "Giriş yap", "Sign out": "Çıkış yap", "Create account": "Hesap oluştur", "Upload": "Yükle",
        "Settings and more": "Ayarlar ve daha fazlası", "Settings": "Ayarlar", "Notifications": "Bildirimler",
        "Messages": "Mesajlar", "Profile": "Profil", "More": "Daha fazla", "Back": "Geri", "Close": "Kapat",
        "Dismiss": "Kapat", "Cancel": "İptal", "Apply": "Uygula", "Submit": "Gönder", "Clear": "Temizle",
        "Skip to content": "İçeriğe geç", "Go mobile": "Mobil uygulama", "Language:": "Dil:",
        "Now available:": "Yeni:", "Learn More": "Daha fazla bilgi", "Learn more": "Daha fazla bilgi",
        # keşfet / ana sayfa
        "Discover Tracks and Playlists": "Şarkı ve çalma listelerini keşfet",
        "Artists to watch out for": "Takip edilecek sanatçılar", "Trending by genre": "Türe göre popüler",
        "Curated by SoundCloud": "SoundCloud seçkisi", "More of what you like": "Sevdiklerine benzer",
        "Trending tracks on SoundCloud": "SoundCloud'da popüler şarkılar", "Recently Played": "Son çalınanlar",
        "Recently played": "Son çalınanlar", "Charts": "Listeler", "New & Hot": "Yeni ve popüler", "Top 50": "İlk 50",
        "All music genres": "Tüm türler", "All Genres": "Tüm türler", "Who to follow": "Takip önerileri",
        "Listening history": "Dinleme geçmişi",
        # şarkı / oynatıcı
        "Play": "Çal", "Play current": "Çal", "Pause": "Duraklat", "Pause current": "Duraklat", "Like": "Beğen",
        "Liked": "Beğenildi", "Repost": "Yeniden paylaş", "Reposted": "Paylaşıldı", "Share": "Paylaş",
        "Copy Link": "Bağlantıyı kopyala", "Add to Next up": "Sıradakilere ekle", "Next up": "Sıradakiler",
        "Add to playlist": "Çalma listesine ekle", "Hide queue": "Sırayı gizle", "Shuffle": "Karıştır",
        "Repeat": "Tekrarla", "Repeat track": "Şarkıyı tekrarla", "Skip to next": "Sonraki", "Skip to previous": "Önceki",
        "Volume": "Ses", "Buffering": "Yükleniyor", "Unavailable": "Kullanılamıyor", "Write a comment": "Yorum yaz",
        "Comments": "Yorumlar", "View all comments": "Tüm yorumlar", "View all likes": "Tüm beğeniler",
        "View all reposts": "Tüm paylaşımlar", "View all": "Tümünü gör", "Related tracks": "Benzer şarkılar",
        "In playlists": "Çalma listelerinde", "Track stats": "Şarkı istatistikleri", "Playlist stats": "Liste istatistikleri",
        "User stats": "Kullanıcı istatistikleri", "This playlist has no tracks yet": "Bu çalma listesinde henüz şarkı yok",
        "Show more": "Daha fazla göster", "Show less": "Daha az göster", "Added": "Eklendi",
        # profil / kitaplık
        "Follow": "Takip et", "Following": "Takip ediliyor", "Unfollow": "Takibi bırak", "Followers": "Takipçiler",
        "Verified": "Doğrulanmış", "All": "Tümü", "Everything": "Tümü", "Popular tracks": "Popüler şarkılar",
        "Tracks": "Şarkılar", "Albums": "Albümler", "Playlists": "Çalma listeleri", "Reposts": "Paylaşımlar",
        "People": "Kişiler", "Likes": "Beğeniler", "Overview": "Genel bakış", "Stations": "İstasyonlar",
        "History": "Geçmiş", "Liked tracks": "Beğenilen şarkılar", "Recent": "Son eklenen", "Found": "Bulunan",
        # çerez onayı (yalnız düğmeler)
        "I accept": "Kabul ediyorum", "Reject all": "Tümünü reddet", "Reject All": "Tümünü reddet",
        "Manage preferences": "Tercihleri yönet", "Allow All": "Tümüne izin ver", "Confirm My Choices": "Seçimlerimi onayla",
        # sayı ile kelime ayrı yazıldığında ("5" + " likes") yalnız kelime
        "likes": "beğeni", "like": "beğeni", "following": "takip", "followers": "takipçi", "follower": "takipçi",
        "tracks": "şarkı", "track": "şarkı", "plays": "dinlenme", "play": "dinlenme", "comments": "yorum",
        "comment": "yorum", "reposts": "paylaşım", "repost": "paylaşım", "playlists": "çalma listesi",
    },
    # (düzenli ifade, karşılığı) — birim kelimeleri aşağıdaki UNITS ile
    "rules": [
        [r"^([\d.,]+[KM]?) plays?$", "$1 dinlenme"],
        [r"^([\d.,]+[KM]?) followers?$", "$1 takipçi"],
        [r"^([\d.,]+[KM]?) comments?$", "$1 yorum"],
        [r"^([\d.,]+[KM]?) likes?$", "$1 beğeni"],
        [r"^([\d.,]+[KM]?) reposts?$", "$1 paylaşım"],
        [r"^([\d.,+KM]+) tracks?$", "$1 şarkı"],
        [r"^([\d.,+KM]+) playlists?$", "$1 çalma listesi"],
        [r"^([\d.,+KM]+) people$", "$1 kişi"],
        [r"^([\d.,]+[KM]?) following$", "$1 takip"],
        [r"^(\d+|an?) (year|month|week|day|hour|minute|second)s? ago$", "$1 $2 önce"],
        [r"^Posted (\d+|an?) (year|month|week|day|hour|minute|second)s? ago$", "$1 $2 önce paylaşıldı"],
        [r"^Reposted (\d+|an?) (year|month|week|day|hour|minute|second)s? ago$", "$1 $2 önce yeniden paylaşıldı"],
        [r"^Search results for (.*)$", "Arama sonuçları: $1"],
        [r"^Mixed for (.+)$", "$1 için karışık"],
    ],
    "units": {"year": "yıl", "month": "ay", "week": "hafta", "day": "gün", "hour": "saat", "minute": "dakika",
              "second": "saniye", "a": "1", "an": "1"},
    # içerik: şarkı / sanatçı adları, yorumlar — çevrilmez
    "skip": ".soundTitle__title,.soundTitle__username,.trackItem__trackTitle,.trackItem__username,"
            ".playbackSoundBadge__titleLink,.playbackSoundBadge__lightLink,.sc-link-primary,.userBadge__usernameLink,"
            ".playableTile__heading,.playableTile__usernameHeading,.profileHeaderInfo__userName,.commentItem__body,"
            ".truncatedAudioInfo__content,.userStream__header,.soundBadge__title",
}

TR_JS = r"""
((cfg) => {
  if (window.__mediahubTr) return;
  window.__mediahubTr = true;
  const D = cfg.dict, R = cfg.rules.map(r => [new RegExp(r[0]), r[1]]), U = cfg.units, SKIP = cfg.skip;
  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const tr = (s) => {
    const t = s.trim();
    if (!t || t.length > 80) return null;
    if (Object.prototype.hasOwnProperty.call(D, t)) return s.replace(t, D[t]);
    for (const [re, to] of R) {
      const m = t.match(re);
      if (m) return s.replace(t, to.replace(/\$(\d)/g, (_, i) => U[m[+i]] || m[+i] || ''));
    }
    return null;
  };
  const skip = (el) => !el || el.closest('script,style,' + SKIP);
  const doText = (n) => { if (skip(n.parentElement)) return; const v = tr(n.nodeValue); if (v !== null && v !== n.nodeValue) n.nodeValue = v; };
  const doEl = (el) => {
    if (skip(el)) return;
    for (const a of ATTRS) { const v = el.getAttribute(a); if (v) { const t = tr(v); if (t !== null && t !== v) el.setAttribute(a, t); } }
  };
  const walk = (root) => {
    if (root.nodeType === 3) { doText(root); return; }
    if (root.nodeType !== 1) return;
    doEl(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n; while ((n = w.nextNode())) { if (n.nodeType === 3) doText(n); else doEl(n); }
  };
  // değişiklikler biriktirilip kare başına bir kez işlenir (oynatıcının saniyelik sayaç güncellemeleri ucuz kalsın)
  let q = new Set(), sched = false;
  const flush = () => { sched = false; const list = q; q = new Set(); list.forEach(n => { if (n.isConnected) walk(n); }); };
  const mo = new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'childList') m.addedNodes.forEach(n => q.add(n));
      else if (m.type === 'characterData') q.add(m.target);
      else if (m.type === 'attributes') q.add(m.target);
    }
    if (!sched && q.size) { sched = true; requestAnimationFrame(flush); }
  });
  const start = () => {
    if (!document.body) return setTimeout(start, 50);
    walk(document.body);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  };
  start();
})
"""


def tr_js(name):
    cfg = {"soundcloud": SOUNDCLOUD}.get(name)
    return f"({TR_JS.strip()})({json.dumps(cfg, ensure_ascii=False)});\n" if cfg else ""
