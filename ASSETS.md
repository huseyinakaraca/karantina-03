# Varlık ve Lisans Kaydı (`ASSETS.md`)

Bu dosyada **karantina-03** projesinde kullanılan tüm harici ve prosedürel varlıklar, kaynak bağlantıları, üreticiler, lisans koşulları, yapılan değişiklikler ve dağıtım hakları belgelenmiştir. Özgün kaynak kodu [MIT Lisansı](LICENSE) altındadır; harici varlıklar aşağıdaki kendi lisanslarını korur.

## Harici HDRI Ortam Haritası (Poly Haven — CC0 1.0 Universal)

| Varlık | Kaynak Bağlantısı | Üretici(ler) | Lisans | Kullanılan Dosya | Değişiklikler | Ticari Kullanım & GitHub Yeniden Dağıtım İzni |
| --- | --- | --- | --- | --- | --- | --- |
| **Dikhololo Night** (`dikhololo_night`) | https://polyhaven.com/a/dikhololo_night | Greg Zaal (Poly Haven) | [CC0 1.0 Universal (Public Domain)](https://creativecommons.org/publicdomain/zero/1.0/) | `public/env/sektor7_night_1k.hdr` (1K HDR, ~1.66 MB) | `RGBELoader` + `PMREMGenerator` ile tüm sahneye global `scene.environment` olarak bağlandı (iç mekân `0.35`, dış yağmurlu rampa `0.75`). | **Evet.** CC0 kapsamında atıf zorunluluğu olmaksızın ticari/kişisel kullanım, değiştirme ve açık GitHub depolarında yeniden dağıtım serbesttir. |

## Harici Dokular (Poly Haven — CC0 1.0 Universal)

| Varlık | Kaynak Bağlantısı | Üretici(ler) | Lisans | Kullanılan Dosyalar | Değişiklikler | Ticari Kullanım & GitHub Yeniden Dağıtım İzni |
| --- | --- | --- | --- | --- | --- | --- |
| **Concrete Slab Wall** (`concrete_slab_wall`) | https://polyhaven.com/a/concrete_slab_wall | Dimitrios Savva | [CC0 1.0 Universal (Public Domain)](https://creativecommons.org/publicdomain/zero/1.0/) | `public/textures/concrete_slab_wall/diff.jpg`, `nor_gl.jpg`, `arm.jpg` (1K JPG) | 1K JPG çözünürlük seçildi; oyun içinde `MeshStandardMaterial` ile soğuk gri ton (`0xb8c2c8`) uygulandı. | **Evet.** CC0 kapsamında atıf zorunluluğu olmaksızın ticari/kişisel kullanım, değiştirme ve açık GitHub depolarında yeniden dağıtım serbesttir. (Orijinal üreticinin hak sahipliği iddia edilmez.) |
| **Concrete Wall 003** (`concrete_wall_003`) | https://polyhaven.com/a/concrete_wall_003 | Dimitrios Savva (Fotoğraf), Rico Cilliers (İşleme) | [CC0 1.0 Universal (Public Domain)](https://creativecommons.org/publicdomain/zero/1.0/) | `public/textures/concrete_wall_003/diff.jpg`, `nor_gl.jpg`, `arm.jpg` (1K JPG) | 1K JPG çözünürlük seçildi; bakım geçidi ve depo duvarları için serin beton ton (`0xaab3b8`) uygulandı. | **Evet.** CC0 kapsamında atıf zorunluluğu olmaksızın ticari/kişisel kullanım, değiştirme ve açık GitHub depolarında yeniden dağıtım serbesttir. (Orijinal üreticinin hak sahipliği iddia edilmez.) |

> **Not (`concrete_wall_002` hakkında):** Poly Haven API (`https://api.polyhaven.com/info/concrete_wall_002`) sorgulandığında `404 Not Found` yanıtı alındı ve güncel `concrete` doku kataloğunda bu kimlik yer almamaktadır (`concrete_wall_001`'den `concrete_wall_003`'e geçmektedir). Bu nedenle aynı seriden doğrudan CC0 karşılık olarak **Concrete Wall 003** (`concrete_wall_003`) seçilmiştir.

## Harici 3B Karakter Modelleri (Polyfork — CC BY 4.0)

| Varlık | Kaynak Bağlantısı | Üretici | Lisans | Kullanılan Dosya | Değişiklikler | Ticari Kullanım & GitHub Yeniden Dağıtım İzni |
| --- | --- | --- | --- | --- | --- | --- |
| **Doctor** (`doctor-d49de0.glb`) — *Yavaş Enfekte* | https://polyfork.dev/asset/doctor-d49de0 | Polyfork | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([Lisans](https://polyfork.dev/licensing)) | `public/models/infected-slow.glb` (~1.45 MB; karşılaştırma yedeği: `public/models/infected-slow-legacy.glb`) | `DoctorUpgrader.ts` + `DoctorTextures.ts` ile açı eşikli yumuşak normaller (`78°`/`62°`), parça bazlı UV açma (`TEXCOORD_0`), hafif açık çene deformasyonu ve özgün 512px PBR dokular (solgun/damarlı cilt + göz çukuru/kan, kirli/kanlı dokuma önlük normal+roughness, dokuma kumaş, metalik stetoskop ve okunaklı `SEKTÖR-7` yaka kartı) eklendi. | **Evet (atıfla).** *"Doctor by Polyfork (https://polyfork.dev/asset/doctor-d49de0), CC BY 4.0"*. |
| **Teen Zombie** (`teen-zombie-b5bb27.glb`) — *Hızlı Enfekte* | https://polyfork.dev/asset/teen-zombie-b5bb27 | Polyfork | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([Lisans](https://polyfork.dev/licensing)) | `public/models/infected-fast.glb` (~1.05 MB; yalnızca ücretsiz `.glb` mesh) | Ortak `DoctorUpgrader.ts` + `DoctorTextures.ts` hattıyla parlak yeşil köşe rengi ve düz beyaz göz kutuları kaldırıldı; yüz/el köşeleri yumuşatıldı, solgun/lekeli enfekte cilt PBR'si ve kirli kareli gömlek kumaşı eklendi. Koşarken alçalan gövde, öne uzanan baş ve ani duruşta ağırlık aktarımı uygulandı. | **Evet (atıfla).** *"Teen Zombie by Polyfork (https://polyfork.dev/asset/teen-zombie-b5bb27), CC BY 4.0"*. |
| **Groundworker** (`groundworker-083f5c.glb`) — *Dayanıklı Enfekte* | https://polyfork.dev/asset/groundworker-083f5c | Polyfork | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([Lisans](https://polyfork.dev/licensing)) | `public/models/infected-heavy.glb` (~1.47 MB; yalnızca ücretsiz `.glb` mesh) | Ortak PBR hattıyla baret ve reflektörlü yelek korunup çizik/aşınma ve beton tozu dokuları eklendi; yüze belirgin enfeksiyon izleri ve yumuşak normaller uygulandı. Saldırı animasyonuyla uyumsuz olan eldeki kürek (`attach-righthand-mesh`) kaldırıldı; ağır adım salınımı eklendi. | **Evet (atıfla).** *"Groundworker by Polyfork (https://polyfork.dev/asset/groundworker-083f5c), CC BY 4.0"*. |
| **Masked Plague Nurse** (`hospital-nurse-base.glb`) — *Özel Çığlıkçı* | https://polyfork.dev/asset/hospital-nurse-base | Polyfork | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) ([Lisans](https://polyfork.dev/licensing)) | `public/models/infected-screamer.glb` (~2.11 MB; yalnızca ücretsiz `.glb` mesh) | Geniş başlık/peçe/maske kaldırılıp yıpranmış sağlık çalışanı bonesi (`scrubCap`), kirli/kanlı önlük, katı 3B boyun + karanlık ağız boşluğu ve menteşeli alt çene eklendi. Çığlık hazırlığında göğüs genişlemesi, başın geriye çekilmesi, çene açılımı ve karanlıkta okunabilir lokal uyarı ışığı çalışır. | **Evet (atıfla).** *"Masked Plague Nurse by Polyfork (https://polyfork.dev/asset/hospital-nurse-base), CC BY 4.0"*. |

> **Not:** Açık GitHub deposunda ücretsiz yeniden dağıtım izni doğrulanmış, yüksek poligonlu UV-dokulu fotogerçekçi iskeletli zombi GLB kaynağı (Mixamo/özel lisans kısıtları olmaksızın) bulunmadığından, tesise uygun iş/bakım/sağlık kıyafetli ve köşe-renkli (`COLOR_0`) bu 4 Polyfork CC BY 4.0 modeli kullanılmıştır.

## Harici 3B Prop Modeli (Khronos / Microsoft — CC0 1.0 Universal)

| Varlık | Kaynak Bağlantısı | Üretici | Lisans | Kullanılan Dosya | Değişiklikler | Ticari Kullanım & GitHub Yeniden Dağıtım İzni |
| --- | --- | --- | --- | --- | --- | --- |
| **Boom Box** (`BoomBox.glb`) | https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/BoomBox | Microsoft | [CC0 1.0 Universal (Public Domain)](https://creativecommons.org/publicdomain/zero/1.0/legalcode) | `public/models/BoomBox.glb` (~0,28 MiB / `282,8 KB`, optimize `glTF-Binary`) | 4 adet gömülü 2K PNG dokusu `tools/optimize-boombox.mjs` ile 512px JPEG (`q=85`) olarak optimize edildi (`10,6 MB → 282,8 KB`, `-%97,3`). Bakım geçidi çalışma tezgâhına `~0.56m` genişlikte yerleştirildi; jeneratör kapalıyken `emissiveIntensity = 0`, jeneratör çalışınca ekran ışığı (`emissiveIntensity = 2.6`) ve tekrar dinlenebilir `E` tahliye anonsu korundu. | **Evet.** CC0 kapsamında ticari/kişisel kullanım, değiştirme ve açık GitHub depolarında yeniden dağıtım serbesttir. |

## Harici İkonlar (Microsoft Fluent System Icons — MIT Lisansı)

| Varlık | Kaynak Bağlantısı | Üretici | Lisans | Kullanılan Dosyalar | Değişiklikler | Ticari Kullanım & GitHub Yeniden Dağıtım İzni |
| --- | --- | --- | --- | --- | --- | --- |
| **Fluent System Icons** (`Lock Closed`, `Lock Open`, `Warning`) | https://github.com/microsoft/fluentui-system-icons | Microsoft Corporation | [MIT License](public/icons/fluent/LICENSE.txt) (`Copyright (c) 2020 Microsoft Corporation`) | `public/icons/fluent/ic_fluent_lock_closed_24_filled.svg`, `ic_fluent_lock_open_24_filled.svg`, `ic_fluent_warning_24_filled.svg`, `LICENSE.txt` | Yalnızca gereken 3 SVG dosyası depoya alındı; güvenlik terminali ekranına (`ScreenCanvas`) durum rengine göre (amber, kırmızı, yeşil) boyanarak çizilir. | **Evet (telif ve lisans metniyle).** MIT lisansı kapsamında kullanım, değiştirme ve yeniden dağıtım serbesttir; orijinal lisans metni `public/icons/fluent/LICENSE.txt` dosyasında korunmuştur. |

## Özgün Blender & Prosedürel Varlıklar (Proje İçi — MIT Lisansı)

- **1. Şahıs S7 Pompalı Tüfek, Anatomik Eldivenli Eller ve İskelet (`assets-source/blender/S7_Shotgun_FPS.blend` → `public/models/fps/s7-shotgun.glb`):** Blender 5.2'de `assets-source/blender/build_s7_shotgun.py` ile tamamen özgün olarak modellenmiş (`16.706` üçgen, `974 KB` GLB), 11 adet gömülü prosedürel PBR dokusu (`assets-source/blender/textures/`) ve iki elde yeniden kullanılabilir parmak/bilek/ön-kol iskeleti (`S7_HandRig_L`, `S7_HandRig_R`) içeren tesis güvenlik silahıdır. Harici varlık veya ücretli hizmet kullanılmamıştır; MIT lisansı altında açık GitHub deposunda dağıtılabilir.
- **Dokular (`src/assets/ProceduralTextures.ts`):** Zemin betonu, petrol yeşili boyalı çelik paneller, koyu çelik, sarı çelik, tehlike şeridi, ahşap, eldiven dokusu, tabanca kabzası pütürü, çatlak cam, sektör tabelaları, terminal ekranları, ağız parlaması ve partikül dokuları tamamen TypeScript/Canvas ile çalışma zamanında üretilmiştir.
- **3B Modeller (`src/weapons/WeaponView.ts`, `src/weapons/PistolView.ts`, `src/enemies/InfectedRig.ts`, `src/world/Level.ts`, `src/world/TestArena.ts`, `src/world/LookdevEvac.ts`, `src/world/Door.ts`):** Kenarları yuvarlatılmış (`ExtrudeGeometry` pahlı) 4 özgün 1. şahıs silah modeli (fırçalanmış/aşınmış metal PBR'li pompalı, tabanca, hafif makineli, taktik tüfek), eklemli parmak/başparmak/dikiş detaylı eldivenli eller, güvenlik terminali, jeneratör, kapılar, 3. aşama tesis genişletmesi, `?lookdev=1` yağmurlu tahliye rampası (ıslak/kuru beton, drenaj ızgarası, kapı contaları, uzak tesis siluetleri) ve test alanı tamamen özgün Three.js geometrileriyle oluşturulmuştur. (Bu dalda yeni harici dosya veya ücretli işlem eklenmemiştir.)
- **Sesler (`src/audio/Audio.ts`):** 4 silahın atış sesleri, pompalı kurma/fişek yükleme, silah değişimi, boş tetik, şarjör/sürgü, kovan düşüşü, ayak sesleri, kapı, terminal bip/red, jeneratör uğultusu, lamba açılışı, enfekte hırıltısı/saldırısı/çığlık hazırlığı/çığlığı/kesilmesi/darbe/ölüm, mermi çarpma ve ortam sesleri Web Audio API ile tamamen gerçek zamanlı olarak sentezlenmiştir. Harici ses dosyası kullanılmamıştır.

## Ücretli Hizmet / Yapay Zekâ Üretimi

- Projede **hiçbir ücretli işlem yapılmamıştır**.
- **Higgsfield** veya başka bir ücretli üretken medya platformu kullanılmamıştır.

## karantina-03 — Özgün Blender modelleri
Proje için üretilen dört V2 silah modeli (`public/models/fps/s7-*-v2.glb`), jeneratör odasının 12 parçası (`public/models/generator/`, 01–12) ve bakım koridoru prop'ları (`assets-source/blender/maintenance/` → `public/models/maintenance/`) Blender 5.2 ile tamamen özgün olarak üretilip GLB formatında sunulur:
- `medkit_case.glb` (~105 KB) — Kırık beyaz/bordo endüstriyel ilk yardım çantası, taşıma kulpu, 2 mandal, köşe korumaları ve `"İLK YARDIM"` etiketi.
- `ammo_box.glb` (~74 KB) — Mat zeytin yeşili metal mühimmat kutusu, menteşeli kapak, mandal, katlanır kulp ve `"9MM MÜHİMMAT"` etiketi.
- `weapon_case.glb` (~108 KB) — Uzun, takviyeli taktik silah kasası (`"TAKTİK SİLAH KASASI"` etiketi).
- `fuse_holder.glb` (~74 KB) — Duvara monte açık sigorta yuvası ve bakır tutucular (`12_Yedek_Sigorta.glb` ile eşleşir).

Harici ücretli varlık kullanılmamıştır; MIT lisansı altında açık GitHub deposunda dağıtılabilir.
