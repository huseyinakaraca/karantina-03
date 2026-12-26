# SEKTÖR-7 — Karantina Protokolü

Terk edilmiş bir araştırma tesisinde geçen, TypeScript, Three.js (WebGL 2), Vite, Vitest ve Web Audio API ile geliştirilmiş masaüstü tarayıcı tabanlı 3B 1. şahıs zombi FPS oyunu.

![SEKTÖR-7 Oynanış](docs/screens/03-combat-after.png)

## Geliştirme Durumu
- **1. Aşama (Tamamlandı):** Oynanabilir 3–5 dakikalık başlangıç bölümü (güvenlik noktası, çatlak camlı gözlem alanı, terminal, bakım geçidi, jeneratör odası ve sıralı aydınlatmalı karanlık depo), çarpışma/A* yol bulma, Pointer Lock, Türkçe menü/HUD ve Web Audio sentez motoru.
- **2. Aşama (Tamamlandı):** İskelet animasyonlu GLB enfekte modeli (Polyfork, CC BY 4.0), 4 enfekte türü (`Yavaş`, `Hızlı`, `Dayanıklı`, `Özel Çığlıkçı` + kesilebilir çığlık hazırlığı), 4 özgün silah (`Tabanca`, `Pompalı Tüfek`, `Hafif Makineli`, `Taktik Tüfek`), pompalıda tek tek fişek yükleme ve ateşle kesme, koşu dayanıklılığı ve yalnızca `DEV` modunda erişilen test alanı.
- **3. Aşama:** Planlanmadı / başlanmadı.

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
