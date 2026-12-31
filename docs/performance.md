# karantina-03 — 4. Aşama Performans ve Grafik Ölçümleri (`docs/performance.md`)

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

## 4. Donma Teşhisi, 10 Yeniden Başlatma Bellek Denetimi ve Yerel Oyuncu Testi (`?playtest=1`)
Üretim derlemesinde (`vite preview`, `1920×1080` Orta profil, 3 bağımsız deneme + 2 ısınma + 10 yeniden başlatma) yapılan derin teşhis ve düzeltme sonuçları:

### A. `terminal_E` ve `shotgun_pickup_E` Doğrulanmış Nedenler ve Önce/Sonra
- **`terminal_E` (önce `1.380–1.443 ms` raporlanan pik):**
  - **Doğrulanmış neden:** Eski ölçüm betiğinde (`bench-graphics-pass.mjs`) pencere odak kaybı / arka plan rAF kısıtlamasının (~1 Hz) `dt < 15000 ms` aralığında tek kare sayılması ve `Game.ts` etkileşim pik izleyicisinin `document.hidden` / `mode !== 'playing'` durumlarını filtrelememesi. Gerçek güvenlik terminali `onUse()` CPU maliyeti `3,3–3,4 ms` (`maxRenderCpuMs: 14–18,8 ms`).
  - **Sonuç:** RTX 4050 üretim ölçümünde `terminal_E` `24,3–30,2 ms` (`0` >50 ms); Intel UHD iGPU üzerinde (`headless: 'new'`) `maxRenderCpuMs: 14,1–36,9 ms` (`maxRafMs: 84,7–176,1 ms`, ortalama `36–37 FPS`). Tam ekran Veri Merkezi terminali (`mode: 'terminal'`) açıkken dünya durur, arayüz fare/klavyeye yanıt verir ve okuma süresi oynanış donması olarak sayılmaz.
- **`shotgun_pickup_E` (önce ilk görünür çizimde `298–333 ms` sıcak / `8.392,4 ms` soğuk GPU):**
  - **Doğrulanmış neden:** `s7-shotgun.glb` içindeki 74 ayrı `SkinnedMesh` (`S7_HandRig_L` 37 + `S7_HandRig_R` 37) her biri ayrı `THREE.Skeleton` (`74` `boneTexture` `DataTexture`) üretiyor ve ilk gerçek `render()` karesine kadar GPU’ya yüklenmiyordu (`geometries: 364 → 450`, `textures: 162 → 238`, `programs: 74 → 84`).
  - **Düzeltme:** `ShotgunGlbLoader.ts` içinde el başına 1 paylaşımlı `THREE.Skeleton` (`74 → 2` `boneTexture`) birleştirildi ve `Game.ts` `precompileShadersAsync()` içine ana framebuffer (`ACESFilmic+sRGB`) eşleşmeli `32×32` kırpılmış silah ısınma karesi + gizli sekme zaman aşımı koruması eklendi.
  - **Sonuç:** Pompalı ilk ateş (`42,6–54,6 ms`), ilk doldurma (`24,4–30,7 ms`) ve sonraki silah geçişleri (`30,3–36,5 ms`, `0` >50 ms) tamamen akıcı. *Kalan not:* Otomatik testte depoya ışınlanıp pompalı alındığı pencerede depo enfektelerinin (`heavy`/`fast` GLB + PBR dokuları) ilk kez uyanıp görünür olması Intel UHD iGPU’da `266,7–303,0 ms` (`+13` program, `+23` doku) tek seferlik çizim piki oluşturmaya devam ediyor; gerçek RTX 4050 oynanışında ve yarınki `?playtest=1` oturumunda doğrulanacak.

### B. 10 Yeniden Başlatma Bellek Denetimi (2 Isınma + 10 Ölçülen Tur, Her Turda Pompalı Kuşanılmış)
| Tur | Önce — Doku / Geometri / Program | Sonra — Doku / Geometri / Program | Sonra JS Heap |
| --- | --- | --- | --- |
| **Tur 1** | `175` / `410` / `77` | **`90` / `137` / `48`** | `31,09 MB` |
| **Tur 5** | `198` / `493` / `77` | **`90` / `137` / `48`** | `14,70 MB` |
| **Tur 10** | `232` / `603` / `78` | **`90` / `137` / `48`** | `30,37 MB` |
| **Fark (Tur 1 → 10)** | `+57 doku / +193 geo / +1 prog` | **`+0 doku / +0 geo / +0 prog`** | `-0,72 MB` |
| **Son 5 Tur (Tur 6 → 10)** | `+28 doku / +89 geo / +1 prog` | **`+0 doku / +0 geo / +0 prog`** | Sabit |

- **Temizlenen kaynaklar:** `ShotgunGlbLoader` 74→2 paylaşımlı iskelet + `disposeShotgunGlbInstance()`, `WeaponView` yedek pompalı atlama + paylaşılmayan materyal/iskelet temizliği, `Level.ts` `dustTex`/`bloodTex`/`sparkTex`/`resTex`/`logScr`/`elevScr`/`dcScr` + 21 takip dışı geometri + `BoomBox` klon materyal temizliği (paylaşılan `Materials` ve önbellekli GLB’lere dokunulmadı). 10. tur sonunda pompalı GLB, 13 enfekte, Fluent terminal ikonları ve sesler eksiksiz çalışıyor.
