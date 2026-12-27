# SEKTÖR-7 — 4. Aşama Performans ve Grafik Ölçümleri (`docs/performance.md`)

Bu belge, `perf/graphics-pass` dalında yapılan donma (hitch) giderme, sahne maliyeti azaltma ve gerçek zamanlı grafik ayarları çalışmasının ölçülebilir sonuçlarını özetler.

## Test Ortamı
- **GPU:** `NVIDIA GeForce RTX 4050 Laptop GPU` (ANGLE / Direct3D11)
- **Tarayıcı:** Google Chrome `159.0.0.0` (görünür pencere, özel GPU bayrağı yok)
- **Çözünürlükler:** `1920×1080` (`DPR 1.0`), `2560×1271` (`DPR 1.0`), `1366×768` (Ayarlar arayüzü doğrulaması)
- **Ölçüm Betiği:** [tools/bench-graphics-pass.mjs](../tools/bench-graphics-pass.mjs) (sıfır-GC `Float32Array` halka tamponu, ışınlanmasız gerçek `WASD` yürüyüş rotası)
- **Sunucular:** Vite geliştirme (`http://127.0.0.1:5183/`) ve üretim derlemesi (`vite preview`, `http://127.0.0.1:4173/`) ayrı ölçüldü.

## 1. Önce / Sonra — Gerçek Yürüyüş Rotası (`1920×1080` Orta Profil)

| Metrik | Önce (Dev `5183`) | Sonra (Dev `5183`) | Sonra (Üretim `4173`) |
| --- | --- | --- | --- |
| Rota Ortalama FPS | `52,1 FPS` | **`73,4 FPS`** (`+40,9%`) | **`72,8 FPS`** |
| Çizim Çağrısı (`drawCalls` — terminal / depo / jeneratör) | `646 / 500 / 361` | **`407 / 279 / 219`** (`-%37..-%44`) | **`397 / 277 / 219`** |
| Üçgen Sayısı (`triangles` — terminal / depo) | `156.324 / 153.218` | **`87.820 / 66.678`** (`-%44..-%56`) | **`87.700 / 66.654`** |
| `spare_fuse_E` sonrası en uzun kare (`+5 sn`) | `30,4 ms` | **`23,8 ms`** (`0` >50 ms) | **`24,2 ms`** (`0` >50 ms) |
| `generator_E` sonrası ortalama / en uzun kare | `66,2 FPS` / `30,2 ms` | **`99,4 FPS` / `24,3 ms`** | **`101,4 FPS` / `24,0 ms`** |
| `warehouse_autosave` sonrası en uzun kare (`+5 sn`) | `36,2 ms` | **`24,5 ms`** (`0` >50 ms) | **`29,1 ms`** (`0` >50 ms) |
| `first_shot` sonrası en uzun kare (`+5 sn`) | `96,9 ms` (`1` >50 ms) | **`48,1 ms`** (`0` >50 ms) | **`48,7 ms`** (`0` >50 ms) |
| `terminal_E` sonrası en uzun kare (`+5 sn`) | `66,0 ms` | `54,6 ms` / `1380 ms`* | `1443 ms`* |
| `shotgun_pickup_E` sonrası en uzun kare (`+5 sn`) | `315,3 ms` | `298,0 ms`* | `333,4 ms`* |
| Sıcak Açılış `shaderCompileMs` / `totalMs` | `6.608 ms` / `10.772 ms` | `33.628 ms` (eski senkron ısınma) | **`2.824 ms` / `10.234 ms`** |
| 5× Yeniden Başlatma Geometri Artışı | `+295 geo / tur` | `+109 geo / tur` | **`+21 geo / tur`** (`-%93`) |

> **Soğuk GPU Önbelleği Notu:** Geçici `--user-data-dir` profiliyle boş D3D11 shader önbelleğinde açılış `texturesMs: 710 ms`, `sceneMs: 120 ms`, `glbMs: 465 ms`; sürücü kaynaklı ilk soğuk shader derlemesi donanım önbelleği dolana kadar uzun sürebilir (sonraki sıcak üretim açılışında `shaderCompileMs = 2.824 ms`).
> **2560×1271 Pencere Kontrolü:** `renderResolution: 2560x1271` (DPR çift çarpılmadan), `59,9 FPS` (60 FPS sınır testi sonrası), `489` drawCalls, `89.298` üçgen, `0` hata.

## 2. Üç Grafik Profili — 60 Saniyelik Yoğun Çatışma (`1920×1080`, Aynı Kamera & Düşman Sayısı)

| Profil | Çizim Çözünürlüğü | Ort. FPS | %1 Düşük FPS | Ort. Kare Süresi | En Uzun Kare | >50 ms / >100 ms | Draw Calls | Üçgen |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Düşük** (`%72`, Gölge Kapalı) | `1382×777` | `94,2 FPS` | `25,4 FPS` | `10,61 ms` | `333,2 ms` | `3 / 1` | `147` | `37.580` |
| **Orta** (`%100`, Gölge `1024`) | `1920×1080` | `93,0 FPS` | `31,7 FPS` | `10,75 ms` | `84,9 ms` | `1 / 0` | `187` | `56.210` |
| **Yüksek** (`%100`, Gölge `1536` PCFSoft) | `1920×1080` | `85,1 FPS` | `26,9 FPS` | `11,74 ms` | `83,8 ms` | `3 / 0` | `183` | `55.294` |

## 3. Uygulanan Optimizasyonlar ve Kalan Darboğazlar
- **Uygulananlar:** 12 gereksiz global `PointLight` kaldırıldı (`Door.lampLight`, `termGlow`, `panelGlow`, `boomboxLight` → sanal havuz); oda bazlı statik geometri birleştirme (`mergeGeometries`) + kapalı kapı arkası bölge/uyuyan enfekte gizleme; Blender S7 pompalı statik alıcı alt-mesh birleştirme (`ShotgunGlbLoader.ts`, `.blend` korundu); 48’li partikül & 28’li kovan havuzu; mipmapsiz önbellekli `ScreenCanvas`; hızlı LCG `AudioEngine.init()`; uzak enfekte iskelet animasyon seyrekleştirmesi; `Level`/`Door`/`Infected`/`WeaponView` `dispose()` temizliği; v2 sürümlü gerçek zamanlı Ayarlar + F3 grafiği.
- **Kalan Bilinen Darboğazlar (*):**
  1. **`terminal_E` (`1,38–1,44 sn` tek kare piki):** İlk terminal kullanımında bakım koridorundaki uyuyan enfektenin ilk kez görünür alana girip `NavGrid.findPath` + GLB çizimini tetiklediği pencerede tek seferlik pik hâlâ gözleniyor.
  2. **`shotgun_pickup_E` (`298–333 ms` tek kare piki):** Depodaki ilk S7 pompalı kuşanma + aynı pencerede depo enfektelerinin yakın çatışma/darbe anında tek seferlik kare piki tamamen sıfırlanmadı.
  3. **5× Yeniden Başlatmada Kalan Doku Artışı (`+82 tex / tur`):** Geometri artışı `-%93` azaldı (`+21/tur`), ancak `BoomBox`/bazı ekran malzemelerinde kalan doku referansları ileride tam sıfırlanabilir.
