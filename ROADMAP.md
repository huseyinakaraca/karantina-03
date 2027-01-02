# karantina-03 — Geliştirme Yol Haritası (`ROADMAP.md`)

Bu belge, **karantina-03** projesinin 5 aşamalı geliştirme planını, tamamlanma ölçütlerini ve güncel doğrulama durumunu izlemek için kullanılır.

---

## 1. Oynanabilir başlangıç
**Kapsam:** Güvenlik noktası, bakım geçidi, jeneratör odası ve karanlık depo. Oyuncu ilk görevi baştan sona tamamlayabilsin.

- **Yapılacak işler:**
  - [x] Güvenlik noktası, çatlak gözlem camı, güvenlik terminali (Microsoft Fluent SVG ikonları), bakım geçidi (`BoomBox.glb` tahliye anonsu), jeneratör odası ve sıralı depo ışıkları.
  - [x] Sabit zaman adımlı hareket, kapsül çarpışması, A* yol bulma, kayar kapılar, Türkçe menü/HUD ve Web Audio sentez motoru.
- **Tamamlanma ölçütü:** Menüden başlayıp jeneratörü çalıştırarak kilitli kapıyı açma ve depoya geçişin `0` konsol/ağ hatasıyla tamamlanması.
- **Doğrulama durumu:** Tamamlandı (`npm run test`, `npm run build` ve Chrome E2E geçti).
- **Kanıtlar:** Commitler [`3aebf16`](https://github.com/huseyinakaraca/karantina-03/commit/3aebf16), [`b25e44c`](https://github.com/huseyinakaraca/karantina-03/commit/b25e44c) · Testler: [Colliders.test.ts](src/physics/Colliders.test.ts), [Nav.test.ts](src/physics/Nav.test.ts) · Görsel: [03-combat-after.png](docs/screens/03-combat-after.png).

---

## 2. FPS mekanikleri ve karakterler
**Kapsam:** Dört silah, eldivenli eller, nişan, geri tepme, şarjör animasyonları ve dört enfekte türü.

- **Yapılacak işler:**
  - [x] 4 özgün pahlı 1. şahıs silah modeli (`Tabanca`, `Pompalı`, `Hafif Makineli`, `Taktik Tüfek`), eklemli eldivenli eller, ekran merkezine hizalı nişan (ADS), 3 kanallı FPS-bağımsız geri tepme ve görünür doldurma animasyonları.
  - [x] Silah/eldiven `PMREM` ortam yansıması, kısa menzilli 1. şahıs ışık seti, ince yuvarlatılmış taktik tüfek optiği ve 1 metrede doktor yüz gölgesi/fener konisi düzeltmesi.
  - [x] 4 enfekte türünün (`Yavaş/Doktor`, `Hızlı`, `Dayanıklı`, `Çığlıkçı`) ortak PBR cilt/kıyafet/normal/UV yükseltmesi, kürek kaldırma, sağlık çalışanı bonesi + 3B menteşeli çene ve türlere özel duruş/saldırı animasyonları.
  - [x] Blender 5.2 özgün 1. şahıs S7 pompalı tüfek + anatomik eldivenli eller (`s7-shotgun.glb`, `974 KB`, `16.706` üçgen) entegre edildi.
  - [ ] `S7_HandRig_L` parmak kemiklerinin fişeği kavrama/bırakma keyframe animasyonu *(açık bırakıldı)*.
  - [ ] Fiziksel fare ve gerçek ses çıkışı ile oynanış hissinin manuel doğrulanması.
- **Tamamlanma ölçütü:** Yakın plan (1 m / 3 m / 8 m) görselleri, hareket/isabet/ölüm testleri ve geri tepme videolarının hatasız doğrulanması; fiziksel fare hissinin kullanıcı tarafından onaylanması.
- **Doğrulama durumu:** Otomatik testler ve Chrome görsel/video doğrulamaları tamamlandı (`26/26` Vitest, `144 FPS` RTX 4050); **fiziksel fare ve ses hissi manuel test bekliyor**.
- **Kanıtlar:** Commitler [`b8611b6`](https://github.com/huseyinakaraca/karantina-03/commit/b8611b6), [`6fb456f`](https://github.com/huseyinakaraca/karantina-03/commit/6fb456f), [`0547c98`](https://github.com/huseyinakaraca/karantina-03/commit/0547c98), [`48cfd75`](https://github.com/huseyinakaraca/karantina-03/commit/48cfd75) · Testler: [Weapon.test.ts](src/weapons/Weapon.test.ts), [Recoil.test.ts](src/weapons/Recoil.test.ts), [Player.test.ts](src/player/Player.test.ts), [Infected.test.ts](src/enemies/Infected.test.ts) · Görseller/Videolar: [lp-after-warehouse-pistol.png](docs/screens/lp-after-warehouse-pistol.png), [lp-after-warehouse-rifle-ads.png](docs/screens/lp-after-warehouse-rifle-ads.png), [arch-after-8m-all4.png](docs/screens/arch-after-8m-all4.png), [recoil-pistol.webm](docs/screens/recoil-pistol.webm), [recoil-rifle.webm](docs/screens/recoil-rifle.webm).

---

## 3. Tam senaryo ve ilerleme
**Kapsam:** Genişletilmiş depo, araştırma kanadı, bakım kestirmesi, iki tahliye rotası, kaynak yönetimi ve kayıt sistemi.

- **Yapılacak işler:**
  - [x] Depoda iki rota (Ana Yükleme Hattı + Dar Servis Yolu), Araştırma Kanadı (karantina kaydı, gözlem camlı izole oda, asansör terminali ve çığlıkçı karşılaşması), Batı Bakım Kestirmesi ve yağmurlu/gün ışıklı Tahliye Alanı (Gürültülü Yükleme Kapısı vs Sessiz Bakım Yolu).
  - [x] Ana senaryoda tabancayla başlangıç, diğer 3 silahın haritada keşfi (test alanında 4 silah açık), zırh sistemi, depo girişi ve araştırma çıkışı otomatik kayıtları ve `Devam Et` geri yüklemesi.
  - [x] 8 bölümlük karantina/tahliye senaryosu (`Campaign.ts`, [docs/mission-design.md](docs/mission-design.md)): çift devreli jeneratör + sigorta, depo yük yönlendirme, 60 kPa havalandırma bulmacası, su basmış elektrik bölümü (2 çözüm), Veri Merkezi sunucu odası + dinamik personel eşleştirme + güvenli tam ekran terminal (`broadcast`/`shutdown`), Bölüm 7 karantina ihlali, `pre_evac` otomatik kaydı, görüş hattı korumalı etkileşim ve erken zafer engeli eklendi.
  - [ ] İlk kez oynayan gerçek bir oyuncuyla 45 dakika oynanış süresi hedefinin ölçülmesi *(doğrulanmadı)*.
- **Tamamlanma ölçütü:** 8 bölümün ve iki tahliye rotasının zaferle tamamlanması, ölüm ve sayfa yenileme sonrasında ilerlemenin tutarlı yüklenmesi, gerçek oyuncu süre ölçümünün alınması.
- **Doğrulama durumu:** Otomatik Chrome E2E testi (`143,6 sn`) ile 8 bölüm, erken zafer engeli, güvenli terminal, `pre_evac` kaydı, iki çıkış rotası, ölüm→devam, sayfa yenileme ve `Esc` doğrulandı (`31/31` Vitest, `0` hata); **45 dk ilk oynayış süresi henüz gerçek oyuncuyla doğrulanmadı**.
- **Kanıtlar:** Commitler [`6e98947`](https://github.com/huseyinakaraca/karantina-03/commit/6e98947), [`a957ff1`](https://github.com/huseyinakaraca/karantina-03/commit/a957ff1) · Testler: [Save.test.ts](src/save/Save.test.ts), [verify-phase3.mjs](tools/verify-phase3.mjs) · Görseller: [p3-warehouse.png](docs/screens/p3-warehouse.png), [p3-research-wing.png](docs/screens/p3-research-wing.png), [p3-shortcut-wing.png](docs/screens/p3-shortcut-wing.png), [p3-evac-loud.png](docs/screens/p3-evac-loud.png), [p3-evac-quiet.png](docs/screens/p3-evac-quiet.png).

---

## 4. Görüntü, ses, arayüz ve optimizasyon
**Kapsam:** Endüstriyel çevre detayları, ışık ve gölgeler, silah ve ortam sesleri, sade HUD, üç grafik profili ve varlık/performans optimizasyonu.

- **Yapılacak işler:**
  - [x] `public/models/BoomBox.glb` (`10,12 MiB` / `10,6 MB`) modelindeki 4 gömülü 2K PNG dokusu 512px JPEG’e dönüştürülerek **`0,28 MiB` (`282,8 KB`)** boyutuna indirildi (`-97,3%`), bellek içi önbellekle çift indirme giderildi ve eski modelin üretim paketine (`dist/`) kopyalanmadığı doğrulandı.
  - [x] Üç grafik profili (`Düşük` / `Orta` / `Yüksek`: çizim çözünürlüğü, gölge kalitesi, efekt yoğunluğu ve dinamik oda ışık havuzu) eklendi ve `localStorage` ayarlarına kaydedildi.
  - [x] 1080p yoğun çatışma kare süreleri (`RTX 4050`, `144 Hz` VSync) ve önbelleksiz toplam indirme boyutu ölçüldü (`28,71 MiB → 8,75 MiB`; yoğun çatışma `13,4 FPS → 94,8–135,9 FPS`). Toplam aktarım `8,75 MiB` ile `15–30 MB` hedefinin oldukça altında kaldı.
  - [x] İlk açılış donması iyileştirildi: gerçek aşamalı Türkçe yükleme ekranı, kareler arası bölünmüş prosedürel doku/GLB üretimi ve `renderer.compileAsync()` eklendi (`firstPaintMs`: `3.264 / 700 / 704 ms → 392 / 264 / 176 ms`, devam eden 60 sn oynanışta `143,3 FPS` ve `>100 ms` donma `0`; boş D3D11 shader önbelleği olan ilk soğuk profil açılışında tek seferlik `4.183 ms` sürücü bağlantısı kalıyor).
  - [x] V2 sürümlü gerçek zamanlı **Grafik ve Görüntü Ayarları** (`Düşük/Orta/Yüksek/Özel`, çizim ölçeği `%60–%125` + gerçek çözünürlük, FPS sınırı `30/60/90, varsayılan 90 FPS`, gölge/efekt/parlaklık kalibrasyonu, otomatik çözünürlük, kamera sallantısı, tam ekran, `Uygula/İptal/Varsayılana Dön`, `1366×768` uyumlu) ve çakışmayan F3 kare grafiği eklendi.
  - [x] Sahne maliyeti ve bellek temizliği: 12 gereksiz global `PointLight` kaldırıldı, oda bazlı statik geometri ve S7 pompalı statik gövde birleştirildi (`drawCalls -%38`, rota FPS `52,1 → 73,4 FPS`, üretim `shaderCompileMs 2.824 ms`). 10 yeniden başlatmada doku/geometri/program sızıntısı **`+0 / +0 / +0`** seviyesine indirildi (`ShotgunGlbLoader` 74→2 paylaşımlı iskelet + `Level`/`WeaponView` tam temizlik). Ayrıntılar: [docs/performance.md](docs/performance.md).
  - [x] Yerel oyuncu testi modu (`?playtest=1`, `Playtest.ts`, izole checkpoint, bölüm bazlı süre/ölüm/takılma kaydı, `F4` sorun işareti, Türkçe Markdown/JSON rapor indirme) ve çift tıklamalı Windows başlatıcısı (`karantina-03-Test.cmd`) eklendi.
  - [ ] Depo enfektelerinin ilk kez uyanıp görünür olduğu pencerede (Intel UHD iGPU) gözlenen tek seferlik shader/doku pikinin (`267–303 ms`) ve 45 dk gerçek oyuncu / fiziksel fare hissinin yarınki `?playtest=1` testinde doğrulanması.
- **Tamamlanma ölçütü:** Boom Box optimizasyonu, üç grafik profili, yoğun çatışma kare süreleri/indirme boyutu ölçümleri ve çevre/ses/HUD cilasının tamamlanması.
- **Doğrulama durumu:** Performans, indirme boyutu ve üç grafik profili tamamlandı (`26/26` Vitest, `tsc --noEmit && vite build`, 1080p Chrome benchmark ve iki tahliye rotası geçti); **çevre, ses ve HUD cilası sıradaki iş**.
- **Kanıtlar:** Benchmark: [bench-phase4.mjs](tools/bench-phase4.mjs), [optimize-boombox.mjs](tools/optimize-boombox.mjs) · Görseller: [p4-profile-low.png](docs/screens/p4-profile-low.png), [p4-profile-medium.png](docs/screens/p4-profile-medium.png), [p4-profile-high.png](docs/screens/p4-profile-high.png).

---

## 5. Bağımsız test ve yayın
**Kapsam:** İlk kez oynayan biriyle test, kritik hata düzeltmeleri, lisans denetimi, GitHub Pages ön sürümü ve `v1.0.0` yayını.

- **Yapılacak işler:**
  - [ ] Oyunu ilk kez oynayan bağımsız bir oyuncuyla baştan sona test ve 15–25 dk süre/denge ölçümü.
  - [ ] Tespit edilen kritik hata ve takılma düzeltmeleri.
  - [ ] Tüm varlıkların son lisans ve dağıtım denetimi ([ASSETS.md](ASSETS.md)).
  - [ ] GitHub Pages’te oynanabilir ön sürüm yayımlama *(kullanıcı onayına bağlı)*.
  - [ ] Canlı GitHub Pages bağlantısında masaüstü tarayıcı testi (kayıt/yükleme, GLB/doku/SVG yüklemesi, performans).
  - [ ] `v1.0.0` etiketi, GitHub Release ve portföy sunum görselleri *(kullanıcı onayına bağlı)*.
- **Tamamlanma ölçütü:** Bağımsız oyuncu testinden geçen, canlı bağlantıda sorunsuz çalışan, lisansları doğrulanmış `v1.0.0` sürümünün kullanıcı onayıyla yayımlanması.
- **Doğrulama durumu:** Beklemede (4. aşama ve kullanıcı onayı sonrası).

### Grafik geçişi
- [x] V2 silahlar, jeneratör modelleri, mini harita ve görüntü efektleri
- [ ] Sıradaki iş: PostFX açıkken F3 sayaçlarını tüm kareyi kapsayacak şekilde düzelt.
- [ ] Tahliye bildirimi, yük kasası çarpışması ve sol kol kontrastını kontrol et.
