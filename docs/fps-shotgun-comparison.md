# karantina-03 — 1. Şahıs S7 Pompalı Tüfek ve Eldivenli Eller (Önce / Sonra)

Bu belge, Blender 5.2'de özgün olarak modellenip `public/models/fps/s7-shotgun.glb` (`974,1 KB`, `16.706` üçgen, `11` gömülü PBR doku) olarak dışa aktarılan **S7 tesis güvenlik pompalı tüfeği**, **anatomik eldivenli eller** ve **yeniden kullanılabilir parmak/kol iskeleti** için `1920×1080` aynı açı/ışık karşılaştırmasını içerir.

- **Düzenlenebilir Blender kaynağı:** `assets-source/blender/S7_Shotgun_FPS.blend` (tekrarlanabilir betik: `assets-source/blender/build_s7_shotgun.py`)
- **Oyun içi optimize GLB:** `public/models/fps/s7-shotgun.glb` (`974,1 KB`)
- **15 saniyelik kesintisiz oyun içi video:** `docs/screens/fps-shotgun-15s.webm`

## 1. Normal Tutuş (1920×1080 · Yağmurlu Tahliye Rampası)

| Önce (Prosedürel Kutu/Halka) | Sonra (Blender S7 GLB + Anatomik Eldivenli Eller) |
| --- | --- |
| ![Önce — Normal Tutuş](screens/fps-before-hip.png) | ![Sonra — Normal Tutuş](screens/fps-after-hip.png) |

## 2. Sağ Tıkla Nişan / ADS (Ekran Merkezi Hizası)

| Önce | Sonra |
| --- | --- |
| ![Önce — Nişan](screens/fps-before-ads.png) | ![Sonra — Nişan](screens/fps-after-ads.png) |

## 3. Pompalama Ortası & Fişek Yükleme Yakın Planı

| Önce — Pompalama | Sonra — Pompalama (El Ön Kabzaya Kilitli) | Sonra — Tek Tek Fişek Yükleme |
| --- | --- | --- |
| ![Önce — Pompalama](screens/fps-before-pump.png) | ![Sonra — Pompalama](screens/fps-after-pump.png) | ![Sonra — Fişek Yükleme](screens/fps-after-reload.png) |

## 4. 1080p Performans ve Aktarım Özeti

Ölçüm ortamı: **NVIDIA GeForce RTX 4050 Laptop GPU** (D3D11), `1920×1080`, önbellek kapalı, `?lookdev=1` sahnesi.

| Metrik | Önce (Prosedürel) | Sonra (Blender S7 GLB) | Hedef / Durum |
| --- | --- | --- | --- |
| Üçgen sayısı (sahne toplam / pompalı+eller) | `16.620` | `27.342` (`16.706` S7 GLB) | ≤ `60.000` görünür üçgen ✓ |
| Çizim çağrısı (`drawCalls`) | `133` | `187` | Sabit 144 FPS ✓ |
| Ek GLB aktarımı | `0 KB` | `974,1 KB` (`0,95 MB`) | ≤ `5 MB` ✓ |
| 60 sn Ortalama FPS (1080p) | — | **`144,0 FPS`** (ekran tavanı) | Akıcı ✓ |
| 60 sn %1 Düşük FPS | — | **`137,0 FPS`** | Akıcı ✓ |
| 60 sn En Uzun Kare | — | **`8,1 ms`** (`0` adet >50 ms) | Takılma yok ✓ |
| Depoda İlk Pompalı Alımı (en uzun kare) | — | **`7,2 ms`** | İlk alış donması yok ✓ |
| Çalışma Zamanı Hatası | `0` | `0` | Temiz ✓ |
