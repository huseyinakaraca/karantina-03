# SEKTÖR-7 — Geliştirme Yol Haritası (`ROADMAP.md`)

Bu belge, **SEKTÖR-7** projesinin 5 aşamalı geliştirme planını, tamamlanma ölçütlerini ve güncel doğrulama durumunu izlemek için kullanılır.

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
  - [ ] İlk kez oynayan gerçek bir oyuncuyla 15–25 dakika oynanış süresi hedefinin ölçülmesi.
- **Tamamlanma ölçütü:** İki tahliye rotasının da zaferle tamamlanması, ölüm ve sayfa yenileme sonrasında ilerlemenin tutarlı yüklenmesi, gerçek oyuncu süre ölçümünün alınması.
- **Doğrulama durumu:** Otomatik Chrome E2E testi (`70,1 sn`) ile iki çıkış rotası, ölümden devam ve sayfa yenileme sonrası kayıt yükleme doğrulandı (`0` hata); **15–25 dk ilk oynayış süresi henüz gerçek oyuncuyla ölçülmedi**.
- **Kanıtlar:** Commitler [`6e98947`](https://github.com/huseyinakaraca/karantina-03/commit/6e98947), [`a957ff1`](https://github.com/huseyinakaraca/karantina-03/commit/a957ff1) · Testler: [Save.test.ts](src/save/Save.test.ts), [verify-phase3.mjs](tools/verify-phase3.mjs) · Görseller: [p3-warehouse.png](docs/screens/p3-warehouse.png), [p3-research-wing.png](docs/screens/p3-research-wing.png), [p3-shortcut-wing.png](docs/screens/p3-shortcut-wing.png), [p3-evac-loud.png](docs/screens/p3-evac-loud.png), [p3-evac-quiet.png](docs/screens/p3-evac-quiet.png).

---

## 4. Görüntü, ses, arayüz ve optimizasyon
**Kapsam:** Endüstriyel çevre detayları, ışık ve gölgeler, silah ve ortam sesleri, sade HUD, üç grafik profili ve varlık/performans optimizasyonu.

- **Yapılacak işler:**
  - [ ] `public/models/BoomBox.glb` (`10,6 MB`) modelini optimize et (doku çözünürlüğü/sıkıştırma) ve kullanılmayan/yedek varlıkların (`infected-slow-legacy.glb` vb.) üretim paketine etkisini kontrol et.
  - [ ] Üç grafik profili (`Düşük` / `Orta` / `Yüksek`: gölge çözünürlüğü, piksel oranı, sis/partikül yoğunluğu) ekle ve ayarlara kaydet.
  - [ ] Endüstriyel çevre detaylarını, silah/ortam ses dengesini ve HUD okunabilirliğini cilala.
  - [ ] Toplam indirme boyutunu (hedef: `15–30 MB`; mevcut `public/` + `dist`: `~21,6 MB`) ve yoğun çatışmadaki kare sürelerini (`p95`/`p99` ms) ölç; hedeften sapılırsa nedenini belgele.
- **Tamamlanma ölçütü:** Boom Box boyutu ciddi oranda küçültülmüş, üç grafik profili çalışır durumda, yoğun çatışma kare süreleri ve toplam indirme boyutu raporlanmış olmalı.
- **Doğrulama durumu:** Henüz başlanmadı (**Sıradaki iş**).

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
