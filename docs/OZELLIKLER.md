# STM.audio — Özellikler

Raspberry Pi Compute Module 5 üzerinde çalışan, dokunmatik ekranlı ev müzik ve medya cihazı.
Bu belge cihazın bugün yapabildiği her şeyi bölüm bölüm listeler. Kurulum için bkz. [KURULUM.md](KURULUM.md).

Sürüm: bu belge v0.13.17 ile güncellendi.

---

## 1. Genel

- **Dokunmatik arayüz:** 1280×720, yatay. Ekran büyüklüğü değişse de otomatik ölçeklenir (bkz. §15).
- **Dil:** Türkçe ve İngilizce (Genel Ayarlar › Arayüz › Dil).
- **İlk açılış sihirbazı:** dil, Wi-Fi, ses çıkışı ve temel ayarlar adım adım.
- **Telefon / bilgisayar kumandası:** aynı ağdaki her tarayıcıdan `http://<cihaz-ip>:8000/m/` adresiyle (bkz. §19).
- **Hareketler:**
  - Ekranın en üstünden aşağı çekince **kontrol paneli**.
  - Sol / sağ kenardan içeri kaydırınca **geri** (su damlası görünümlü).
  - Ana ekranda uzun sağdan sola kaydırınca **spektrum** (açılıp kapatılabilir).
  - Menüye giriş: dişli düğmesi ya da alttan yukarı kaydırma (seçilebilir).
- **Yanlış dokunmaya karşı:** liste kaydırırken altındaki düğme / kaydırıcı tetiklenmez; kaydırıcılar yalnız yatay sürüklemede değişir.

## 2. Ana ekran

- Uygulama kartları: Web Radyo, Müzik Çalar, Video, YouTube, YouTube Music, Spotify, SoundCloud, Bluetooth, FM Radyo, AUX 1/2, Ses Düzenleyici.
- **İki görünüm:** büyük renkli kartlar ya da Android tarzı simgeler; zemine **yansıma** (açılıp kapatılabilir).
- **Tema rengi** (Genel Ayarlar › Arayüz): turuncu, sarı, yeşil, turkuaz, mavi, mor, pembe, kırmızı; düğmeler, seçili öğeler, kaydırıcılar ve vurgular bu renge geçer, telefon kumandası da aynı rengi alır.
- Kartlar basılı tutup sürüklenerek **yeniden sıralanır**; AUX kartlarına ad verilebilir (TV, Telefon…).
- Kart açılırken ekranın sol alt köşesinden büyüyen geçiş animasyonu.
- Altta **çalan medya paneli** (kapak, başlık, önceki / oynat / sonraki); sağ kenardan kaydırınca çalan sayfası.
- Üst şerit: saat, Wi-Fi, Bluetooth, takılı bellek.
- Arka plan resmi seçimi; kendi resmini telefondan yükleme.

## 3. Web Radyo

- İstasyon listesi, favoriler, logolar; dünya radyo rehberinden arama ve ekleme.
- Çalan şarkının adı / sanatçısı, şarkı sözleri ve sanatçı bilgisi.
- **İnternet kesintisine dayanıklı:** yayın kopunca kendiliğinden yeniden bağlanır.
- Ay düğmesiyle **uyku zamanlayıcısı** (bkz. §16).

## 4. Radyo kaydı

- Çalan web radyoyu **USB belleğe ya da SSD'ye** kaydeder (dahili hafızaya asla yazmaz); kayıt yeri seçilebilir.
- Ses yeniden kodlanmaz (kalite kaybı yok, işlemciye yük yok).
- Kayıt sürerken spektrumda, ana ekranda ve kontrol panelinde **kayıt göstergesi** ve durdur düğmesi.
- Kendiliğinden durur: istasyon değişince, en uzun süre dolunca, disk dolunca / çıkarılınca, yayın uzun süre gelmeyince.
- Elektrik kesintisinde yarım kalan kayıtlar açılışta kurtarılır.

## 5. Ses Düzenleyici

- Kayıt listesi: dalga görünümü, yakınlaştırma, seçimi dinleme, **seçimi sil / yalnız seçimi tut**, geri al, kaydet (yeni dosya; orijinal korunur, kalite kaybı yok).
- **Oynatma çubuğu:** geçen süre, ±2 / ±10 sn sarma, zaman cetvelinden sürükleyerek sarma, "Başlangıç buraya / Bitiş buraya".
- **Yeniden adlandır:** Sanatçı ve Şarkı adı ayrı satırlar; bilgiler dosyaya etiket olarak da yazılır.
- **Albüm kapağı bulma:** sanatçı + şarkı adıyla iTunes ve Deezer'da arama, seçilen kapak dosyaya gömülür (Müzik Çalar'da da görünür).
- Satırı sola kaydırınca **Sil**.
- **Gözat:** SSD, USB ve dahili hafızadaki herhangi bir şarkıyı açıp düzenleme (kesme, yeniden adlandırma, etiket, kapak). MP3, AAC, FLAC ve M4A dosyalarına etiket / kapak yazılır.
- **Klasöre kapak ekle:** kapaksız albüm klasörü (ör. CD'den kopyalanan) için sanatçı / albüm adıyla albüm kapağı arama; seçilen kapak klasördeki tüm şarkılara gömülür. "Various Artists" gibi derleme adları aramada yok sayılır.

## 6. Müzik Çalar

- **Dalgalı ilerleme çubuğu:** çalınan kısmın üstünde müziğe (bas / orta / tiz) göre kabaran dalgalar; renkler çalan şarkının kapağından, kapak yoksa tema renginden. Duraklatınca yatışır.
- Kaynaklar: SSD, USB bellek, dahili hafıza; takılan bellek kendiliğinden kütüphaneye girer.
- **Klasörler · Sanatçılar · Albümler** sekmeleri:
  - Sanatçılar: arama kutulu liste → sanatçı sayfası (albümleri kapaklarıyla, albümsüz şarkıları, Tümünü çal).
  - Albümler: kapaklı ızgara, parça sırasıyla çalar.
- **Çalma listeleri** ve **Favoriler**; listeden seçerek liste oluşturma.
- Karışık, tekrar; **Klasörleri karışık çal** (klasör bitince rastgele başka bir klasöre geçer, son 3 klasör tekrar seçilmez).
- **Yumuşak geçiş (crossfade)** ve **ses düzeyi eşitleme (ReplayGain)**; yeni şarkılar arka planda **kendiliğinden ölçülür**.
- Kapak görünümleri (düz, plak, döner plak…), iki çalar düzeni (klasik / solda büyük kapak), şarkı sözleri.
- Kaldığı yerden devam; satırı sola kaydırınca listeden çıkar.
- **Ses CD'si** çalma; CD parçalarında **⬇ kopyala** (bkz. §7).

## 7. CD / DVD

- Ses CD'si çalma (dönen CD görseli), çıkarma düğmesi.
- **Kopyalama:** tüm diski (Depolama › CD / DVD Kopyala) ya da Müzik Çalar'dan **tek parça**: dosya adı, hedef disk, klasör (gezme / yeni klasör açma), biçim (FLAC, MP3 320, MP3 V0). Albüm bilgisi MusicBrainz'den.
- Veri CD / DVD'lerini kopyalama.
- Disk takılınca ve çıkarılırken **animasyonlu kart** (tepsi içeri / dışarı), okunan bilgiyle.

## 8. Video

- USB / SSD / dahili hafızadaki videolar, önizleme resimleri, klasör filtresi, kaldığı yerden devam.
- TV bağlıysa ve "Yalnız video" kipindeyse film **TV'de** oynar, dokunmatik ekran kumanda olur (bkz. §15).

## 9. Uygulamalar (YouTube, YouTube Music, Spotify, SoundCloud)

- Ayrı tam ekran pencerede; giriş bilgileri cihazda saklanır.
- Köşe düğmeleri (Ana arayüz / Geri / Ara) ya da isteğe bağlı **yüzen düğme** (iPhone AssistiveTouch tarzı, sürüklenebilir).
- Yüzen düğme menüsü: Ana arayüz, Geri, Ara, **Spektrum** (uygulamanın üstünde, seçili temayla), **Kayıt** (uygulama sesini AAC 192 kbps kaydeder; kayıt sırasında düğme kırmızı + süre).
- Büyük ekran klavyesi; "Google ile giriş" gibi açılır pencereler tam ekran ve klavyeli.
- Kumanda / encoder ile oynat / duraklat / ileri / geri; ses göstergesi uygulamada da görünür.
- SoundCloud menüleri **Türkçe** (kendi sözlüğümüzle).
- Ses EQ ve Bluetooth yolundan geçer; spektruma da gider.

## 10. Telefondan çalma

- Ayarlar › Ağdan Çalma Genel Ayarlar düzeninde: solda DLNA, AirPlay, Spotify Connect (her birinin durumu satırda), sağda ayarları ve kullanım bilgisi.
- **Bluetooth alıcı:** telefondan müzik; kapak ve şarkı bilgisi.
- **AirPlay** (iPhone / Mac), **Spotify Connect**, **DLNA alıcısı** (BubbleUPnP vb.).
- Hangisi çalarsa ötekiler susar; yayın başlayınca bilgi kartı.

## 11. Bluetooth hoparlöre çıkış

- **Alıcı sesi:** bağlı hoparlörün / Bluetooth alıcı modülün kendi ses düzeyi Bluetooth sayfasından kaydırıcıyla ayarlanır (uzaktan ses / AVRCP mutlak ses destekleyen alıcılarda, ör. CSR8675); modülün kendi düğmesi çevrilince kaydırıcı da güncellenir.
- Ses çıkışı DAC (kablolu) ya da Bluetooth hoparlör / amfi. Uygulama sesi de hoparlöre gider; ses seviyesi ve EQ uygulanır.
- Hoparlör kopunca ses kendiliğinden DAC'a döner (bilgi kartı).

## 12. Ses

- Ses Ayarları Genel Ayarlar düzeninde: Genel Bakış (ön kazanç + özet kartlar) · Grafik EQ · Parametrik EQ · DAC.
- **DAC:** Raspberry Pi DAC Pro (PCM5242); filtre, kazanç, otomatik susturma, DAC'ı uyanık tutma ayarları.
- **Ekolayzır:** 10 bant grafik + 10 bant parametrik, ön ayarlar, ön kazanç (kendi ses eklentimiz `native/mh_eq`).
- **Ses göstergesi:** encoder / kumanda ile ses değişince ekranda (uygulamalarda da).
- Ses düğmesi radyo, müzik, uygulama, Bluetooth ve TV sesini aynı eğriyle ayarlar.

## 13. Spektrum ve VU göstergeleri

- Ayar sayfası Genel Ayarlar düzeninde: Temalar · Zamanlama · Tema Ayarları · Ayarlar (aç / kapa, dokunma hareketleri).
- Onlarca tema: ibreli amfiler (PeppyMeter görselleri), çubuklar, Alev, Şömine, Buz Kristali modları, neon / okyanus / yağmurlu cam…
- Kendiliğinden açılma (boşta / her zaman), sağa-sola kaydırarak tema değiştirme, basılı tutunca tema seçici.
- Radyo, müzik, Bluetooth ve uygulama sesinin hepsinden çalışır.

## 14. Ekran

- **Saat** ayarları Genel Ayarlar düzeninde: Tarih ve Saat (otomatik güncelleme, elle ayar) · Biçim ve Bölge (12/24 saat, tarih biçimi, zaman dilimi).
- Dokunma / boşta / bekleme parlaklıkları, karartma ve otomatik bekleme süreleri, "hep açık".
- **Ekran koruyucu:** saat, fotoğraf, logo; yukarı kaydırarak açma (dokunuşta "Açmak için yukarı kaydırın" ipucu).
- Saat biçimi, tarih biçimi.

## 15. Görüntü ve TV (HDMI)

- Dahili ekran: her zaman yatay, otomatik ölçek (720p, 1080p, 480p… tam ve keskin).
- **TV kipleri:** Kapalı, **Ayna** (dokunmatik ekran TV'de de), **Yalnız video** (film TV'de, dokunmatik ekran kumanda).
- TV çözünürlüğü: Otomatik (4K TV'de 1080p) / 720p / 1080p.
- **Video ve uygulama sesi:** amfi (DAC) ya da **TV hoparlörü** (HDMI); ses düğmesi TV sesini de ayarlar.
- Tak-çıkar algılama, bilgi kartı; beklemede TV görüntüsü kesilir.

## 16. Kontrol paneli

- Wi-Fi ve Bluetooth aç / kapa, Sessiz, Bekleme.
- **Uyku zamanlayıcısı:** 15 / 30 / 60 / 90 dk ya da **Özel** (5 dk – 4 sa); son 10 saniyede ekranda geri sayım (İptal / 15 dk daha), uygulama açıkken de.
- Ekran parlaklığı, saat ve tarih.
- **Bildirimler** (güncelleme, gece kontrolü, disk / sıcaklık / besleme / internet uyarıları): panelde liste, dokununca ilgili yer açılır; Tümünü temizle.
- **Bildirim balonu:** yeni bildirim gelince ekranın üst ortasında türüne göre renkli balon şişer (turuncu güncelleme, sarı uyarı, kırmızı hata, yeşil kuruldu); her şeyin üstünde, uygulamalar (YouTube, Spotify…) ve ekran koruyucu açıkken de. Okunana kadar üst kenarda ekran genişliğinde, telefondaki sayfa esneme parıltısı gibi yay şeklinde renkli iz kalır; balona dokununca kontrol paneli açılır.

## 17. Donanım girişleri

- **Döner düğme (encoder):** ses; **buton:** sessiz / uzun basışta seçenekler.
- **Kızılötesi kumanda:** her kumandayı tuş tuş öğretme (Ayarlar › Kumanda), uygulamaları ve sayfaları doğrudan açan tuşlar.
- **Güç butonu kilidi (röle):** cihaz çalışırken CM5 güç butonu kilitli, beklemede açılır.
- **LED halka (WS2812B):** kapak renkleri, uygulama renkleri, ses yayı, sessizde kırmızı, beklemede nefes alma. Ayar sayfası Genel Ayarlar düzeninde: Renk (önizlemeyle) · Davranış · Donanım.

## 18. Depolama

- Genel Ayarlar düzeninde: solda birimler (SSD, dahili hafıza, USB'ler, CD / DVD), sağda seçilen birimin kartı.
- USB / SSD otomatik bağlama, güvenle çıkarma, biçimlendirme, disk bilgisi.
- Dosya yöneticisi (kopyala, taşı, sil, klasör aç, arama).
- **Ağ paylaşımı (Samba):** disklere bilgisayardan erişim.
- Takılınca / çıkarılınca bilgi kartı.

## 19. Telefon / bilgisayar kumandası (web)

- Çalan medya ve kumanda, istasyonlar, müzik, ayarların çoğu (ekran, ses, EQ, spektrum, LED, görüntü ve TV, uyku zamanlayıcı, bildirimler, sistem).
- İstasyon logosu yükleme, arka plan resmi yükleme.
- **İnternetten erişim** (Sistem › Telefon): Tailscale ile evden uzaktayken telefondan kumanda; aç / kapa düğmesi, ilk açılışta hesap girişi karekodla. Modemde port açmak gerekmez, cihaz internete açılmaz; telefon yine 4 haneli kodla eşleşir.

## 20. Bilgi kartları (animasyonlu)

CD takıldı / çıkarılıyor, TV bağlandı / kesildi, USB bellek takıldı / çıkarıldı, Bluetooth modülü takıldı / çıkarıldı,
Bluetooth cihaz bağlandı / koptu, ağ kablosu takıldı / çıkarıldı, Wi-Fi bağlandı / koptu, internet kesildi / geri geldi,
AirPlay / Spotify Connect / DLNA başladı, klasörleri karışık çal açık / kapalı / sıradaki klasör.

## 21. Bakım ve güvenilirlik

- **Güncelleme:** GitHub sürümlerinden, cihazdan tek dokunuşla (Ayarlar › Sistem › Yazılım); önceki sürüme dönme.
- **Yedekleme:** haftalık otomatik yedek (ayarlar, istasyonlar, listeler) USB / SSD'ye; elle yedek ve geri yükleme, telefona indirme.
- **Disk kopması:** SATA disk çalışırken bir an ayrılıp yeniden bağlanırsa bildirim gelir; Cihaz Sağlığı'nda "bağlantı koptu" sayısı görünür.
- **Gece kontrolü:** her gece seçilen saatte kendini sınar (arayüz, arka uç, ayar kaydı, ses yolu, ses düğmesi, gerçek radyo çalma); "Şimdi kontrol et" canlı listeyle; geçmiş ve temizleme.
- **Kendini onarma:** MPD çökerse hızla yeniden başlar; ekran takılırsa kiosk bekçisi sayfayı / tarayıcıyı yeniler; uygulama pencereleri arka uç yeniden başlarken kapanmaz; bozulan ayar / istasyon dosyası yedekten döner.
- Sorunlar (disk, sıcaklık, besleme, internet) kontrol panelindeki bildirimlere düşer.
- Geliştirici araçları: `tools/selftest.py` (her yayından önce), `tools/soak.py` (uzun çalışma testi).

## 22. Planlanan / donanım bekleyen

- **AUX girişi** (TLV320AIC3104 ADC, yeni kart), **FM radyo** (Si4703, RDS), **fan** (PWM, GPIO 13).
- HDMI-CEC (CEC destekli TV ile), akıllı devam (benzer şarkılarla), RAM'den çalışma (salt okunur sistem).
