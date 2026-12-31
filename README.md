# karantina-03 — Karantina Protokolü

Terk edilmiş bir araştırma tesisinde geçen, TypeScript, Three.js (WebGL 2), Vite, Vitest ve Web Audio API ile geliştirilmiş masaüstü tarayıcı tabanlı 3B 1. şahıs zombi FPS oyunu.

![karantina-03 Oynanış](docs/screens/03-combat-after.png)

## Bitirmemize kalanlar

- [x] Oynanabilir başlangıç bölümü ve jeneratör görevi
- [ ] Oyuncu hareketleri, dört silah ve geri tepme *(otomatik testler geçti; fiziksel fare oynanış hissi manuel test bekliyor)*
- [x] Silah, eldiven ve fener ışığının görsel iyileştirmeleri
- [x] Dört enfektenin görünümü ve animasyonları
- [ ] Tam tesis haritası, hikâye ve iki tahliye rotası *(8 bölümlük senaryo ve iki tahliye rotası oynanabilir; 45 dk ilk oynayış süresi gerçek oyuncuyla doğrulanmadı)*
- [x] Kaynak dengesi, kontrol noktaları ve Devam Et
- [x] Çevre, ses, HUD ve grafik ayarları *(v2 sürümlü gerçek zamanlı Görüntü/Ses/Kontroller ayarları, çizim ölçeği %60–%125, FPS sınırı, gölge/efekt/parlaklık/otomatik çözünürlük/tam ekran ve çakışmayan F3 grafiği eklendi)*
- [x] Performans ve indirme boyutu optimizasyonu *(oda bazlı statik birleştirme, 12 gereksiz PointLight temizliği, S7 pompalı gövde birleştirme ve havuzlama ile rota FPS `52,1 → 73,4 FPS`, draw calls `-%38`, üretim `shaderCompileMs` `2.824 ms`; ayrıntılar: [docs/performance.md](docs/performance.md))*
- [ ] Bağımsız oyuncu testi ve hata düzeltmeleri
- [ ] GitHub Pages’te oynanabilir ön sürüm *(kullanıcı onayı bekleniyor)*
- [ ] Yayındaki sürümün masaüstü tarayıcı testi
- [ ] v1.0.0 final sürümü ve portföy sunumu *(kullanıcı onayı bekleniyor)*

**Sıradaki iş:** 8 bölümlük senaryonun gerçek oyuncuyla süre/zorluk dengesini test etmek ve `S7_HandRig_L` parmak fişek yükleme animasyonunu tamamlamak — ayrıntılar için [ROADMAP.md](ROADMAP.md) ve [docs/mission-design.md](docs/mission-design.md).

## 8 Bölümlük Senaryo Durumu (`feat/campaign-45min`)
1. **Sessiz Vardiya (4 dk hedef):** Oynanabilir
2. **Yedek Güç (5 dk hedef):** Oynanabilir *(çift devre + yedek sigorta)*
3. **Yükleme Deposu (6 dk hedef):** Oynanabilir *(iki rota + yük yönlendirme + isteğe bağlı S7 pompalı)*
4. **Karantina Laboratuvarı (7 dk hedef):** Oynanabilir *(60 kPa havalandırma bulmacası + çığlıkçı + kayıt)*
5. **Batı Bakım Katı (6 dk hedef):** Oynanabilir *(su basmış elektrik tehlikesi 2 çözüm + başlangıç kestirmesi)*
6. **Veri Merkezi (6 dk hedef):** Oynanabilir *(dinamik personel eşleştirme + güvenli terminal + final kararı)*
7. **Karantina İhlali (6 dk hedef):** Oynanabilir *(taslak dengeleme açık — sıkışan kapı / bypass + ihlal düşmanları)*
8. **Son Tahliye (5 dk hedef):** Oynanabilir *(gürültülü/sessiz iki çıkış + erken zafer koruması + karar özeti)*

## Geliştirme Durumu
- **1. Aşama (Tamamlandı):** Oynanabilir 3–5 dakikalık başlangıç bölümü (güvenlik noktası, çatlak camlı gözlem alanı, terminal, bakım geçidi, jeneratör odası ve sıralı aydınlatmalı karanlık depo), çarpışma/A* yol bulma, Pointer Lock, Türkçe menü/HUD ve Web Audio sentez motoru.
- **2. Aşama (Tamamlandı — fiziksel fare manuel testi hariç):** İskelet animasyonlu 4 GLB enfekte türü (`Yavaş`, `Hızlı`, `Dayanıklı`, `Özel Çığlıkçı` + kesilebilir çığlık hazırlığı), ortak PBR cilt/kıyafet yükseltmesi, 4 özgün silah (`Tabanca`, `Pompalı Tüfek`, `Hafif Makineli`, `Taktik Tüfek`), eldivenli eller, silah/fener ışıklandırma düzeltmeleri, koşu dayanıklılığı ve `DEV` test alanı.
- **3. Aşama (Tamamlandı — gerçek oyuncu süre ölçümü hariç):** İki rotalı genişletilmiş depo, araştırma kanadı (karantina kaydı ve çığlıkçı karşılaşması), başlangıca dönen bakım kestirmesi, gürültülü/sessiz iki tahliye rotası, silah keşfi, zırh ve otomatik kayıt/Devam Et sistemi.
- **4. ve 5. Aşama:** Planlandı; ayrıntılı takip için [ROADMAP.md](ROADMAP.md).

## Kurulum ve Çalıştırma
```bash
npm install
npm run dev       # Geliştirme sunucusu (?arena=1 ile DEV Test Alanı)
npm run test      # Vitest birim testleri
npm run build     # TypeScript kontrolü ve üretim derlemesi
npm run preview   # Üretim derlemesini yerel sunucuda önizleme
```

## Kontroller
| Tuş | İşlev |
| --- | --- |
| `WASD` | Hareket |
| `Fare` | Bakış (Pointer Lock) |
| `1–4` / `Tekerlek` | Silah değiştir |
| `Sol Tık` | Ateş et (pompalıda doldurmayı keser) |
| `Sağ Tık` | Nişan al (ADS) |
| `Shift` | Koş (dayanıklılık kullanır) |
| `Ctrl` / `C` | Çömel |
| `Space` | Zıpla |
| `R` | Şarjör / fişek doldur |
| `F` | El feneri aç/kapat |
| `E` | Etkileşim |
| `F3` | Performans göstergesi |
| `Esc` | Duraklat |

## Proje Yapısı
```text
src/
  core/     Oyun döngüsü ve girdi (Pointer Lock)
  player/   Oyuncu kapsülü, hareket, çömelme, dayanıklılık, kamera
  weapons/  4 silah mantığı, geçiş yöneticisi ve 1. şahıs modeller
  enemies/  GLB yükleyici, 4 enfekte türü ve yapay zekâ
  world/    Sektör-7 bölümü, kayar kapılar ve DEV test alanı
  physics/  Çarpışma kutuları, ışın tarama ve A* yol bulma
  audio/    Web Audio gerçek zamanlı sentez motoru
  ui/       Türkçe menü, HUD ve stiller
  assets/   Poly Haven CC0 / prosedürel PBR malzemeleri ve dokular
  save/     Ayar ve en iyi süre kaydı (localStorage)
```

## Lisans ve Varlıklar
- **Özgün kaynak kodu:** [MIT Lisansı](LICENSE) kapsamında yayımlanmıştır.
- **Harici varlıklar:** Kendi lisanslarını korur (**CC0 1.0** Poly Haven dokuları ve **CC BY 4.0** Polyfork enfekte GLB modeli). Tüm kaynak bağlantıları, üreticiler, yapılan değişiklikler ve dağıtım izinleri [ASSETS.md](ASSETS.md) dosyasında belgelenmiştir.

### Grafik geçişi
Dört V2 silah modeli, jeneratör odasının 12 parçası ve mini harita eklendi. Görüntü efektleri açıkken F3 çizim sayaçları yalnızca son geçişi gösterebilir.
