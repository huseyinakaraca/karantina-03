# karantina-03 — 45 Dakikalık Karantina ve Tahliye Senaryosu Tasarım Belgesi (`docs/mission-design.md`)

Bu belge, `feat/campaign-45min` dalında kurulan 8 bölümlük senaryonun oda bağlantılarını, amaçlarını, etkileşimlerini, başarısızlık/kurtarma yollarını ve kabul ölçütlerini tanımlar.

> **Süre Notu:** 45 dakika hedefi ilk kez oynayan gerçek bir oyuncu için tasarım hedefidir. Otomasyon koşusu yalnızca işlevsel akışı doğrular; gerçek oyuncu süresi henüz **doğrulanmadı**.

## 1. Bölüm 1 — Sessiz Vardiya (Hedef: 4 dk · Durum: Oynanabilir)
- **Oda:** Güvenlik Noktası (`X: -5..5, Z: -4..4`) → Bakım Geçidi (`X: 5..15, Z: -11..3`).
- **Amaç:** Tabancayla başla, çatlak camdan depoyu gör, güvenlik terminalinden güç kesintisi nedenini öğren ve bakım geçidinde ilk enfekteyle güvenli mesafeden karşılaş.
- **Etkileşimler:** `terminal` (vardiya kaydı + ilk enfekte uyarısı), `ammo_desk`, `ammo_corridor`, `medkit_corridor`, `boombox` (tekrar dinlenebilir anons).
- **Başarısızlık / Kurtarma:** İlk yardım kiti sağlık tamamsa harcanmaz; bakım geçidinde yedek mühimmat ve siper alanları bulunur.
- **Kabul Ölçütü:** Terminal duvar arkasından kullanılamaz; çift ödül vermez; ilk enfekte kapı/duvar arkasından hasar vermez.

## 2. Bölüm 2 — Yedek Güç (Hedef: 5 dk · Durum: Oynanabilir)
- **Oda:** Bakım Koridoru Sigorta Panosu (`11.35, -7.8`) ↔ Jeneratör Odası (`X: 9..17, Z: -18..-11`).
- **Amaç:** İki devreli jeneratörde aydınlatma (`gen_circuit_lights`) veya kapı devresini (`generator`) seç; yedek sigortayı (`spare_fuse`) panodan alıp takarak (`install_fuse`) çift devreyi etkinleştir.
- **Etkileşimler:** `spare_fuse`, `gen_circuit_lights`, `install_fuse`, `generator`.
- **Başarısızlık / Kurtarma:** Sigorta olmadan da kapı devresiyle karanlık kısa yoldan ilerlenebilir; sigorta takıldığında depo ışıkları sırayla yanar. Depoya girişte `warehouse_entry` otomatik kaydı alınır.
- **Kabul Ölçütü:** İki yol da depoya ulaşır; sigorta kaybolmaz veya iki kez tetiklenmez.

## 3. Bölüm 3 — Yükleme Deposu (Hedef: 6 dk · Durum: Oynanabilir)
- **Oda:** İki Rotalı Depo (`X: -6..6, Z: -26..-4`).
- **Amaç:** Ana yükleme koridoru (Dayanıklı) veya dar servis yolu (Hızlı) üzerinden ilerle; `freight_panel` ile sıkışan yükü diğer hatta yönlendirerek kilitli Araştırma Kanadı kapısını (`researchDoor`) aç.
- **Etkileşimler:** `weapon_shotgun` (isteğe bağlı, Blender S7 GLB), `wh_armor`, `wh_ammo`, `freight_panel`.
- **Başarısızlık / Kurtarma:** Pompalı alınmadan da bölüm tamamlanır; raflar arası kaçış koridorları açıktır.
- **Kabul Ölçütü:** `freight_panel` kullanılmadan `researchDoor` açılmaz; yük görsel olarak kenara kayar ve gösterge ışığı yeşile döner.

## 4. Bölüm 4 — Karantina Laboratuvarı (Hedef: 7 dk · Durum: Oynanabilir)
- **Oda:** Araştırma Kanadı + Gözlem Camlı İzole Numune Odası (`X: -6..10, Z: -42..-26`).
- **Amaç:** Havalandırma panelinde iki geri alınabilir vanayla (`vent_valve_a`: +20 kPa, `vent_valve_b`: -10 kPa) basıncı `60 kPa` yap; karantina kaydını (`research_log`) oku; tahliye asansörünü (`elevator_terminal`) çağırıp çığlıkçıyı aş.
- **Etkileşimler:** `vent_valve_a`, `vent_valve_b`, `research_log`, `elevator_terminal`, `weapon_smg`, `lab_medkit`, `lab_armor`.
- **Başarısızlık / Kurtarma:** Vana işlemleri sınırsız geri alınabilir; çığlıkçı vurulursa çığlık kesilir, kesilmezse de oyuncu batı kapısından kaçabilir. Çıkışta `research_exit` otomatik kaydı alınır.
- **Kabul Ölçütü:** Basınç `60 kPa` olmadan `elevator_terminal` açılmaz; çığlıkçı cam arkasından önceden görülür.

## 5. Bölüm 5 — Batı Bakım Katı (Hedef: 6 dk · Durum: Oynanabilir)
- **Oda:** Batı Bakım Katı (`X: -15..-6, Z: -42..2`).
- **Amaç:** Su basmış elektrik bölümünü (`Z: -26.2..-20.8`) suyu tahliye ederek (`drain_west_water`) veya batı elektriğini keserek (`cut_west_power`) güvenli hâle getir ve Veri Merkezi kapısını (`dataCenterDoor`) aç; başlangıç kestirmesini (`unlock_shortcut`) aç.
- **Etkileşimler:** `drain_west_water`, `cut_west_power`, `unlock_shortcut`, `weapon_rifle`, `mnt_ammo`, `mnt_medkit`.
- **Başarısızlık / Kurtarma:** Elektrikli su anında öldürmez (uyarı levhası + kıvılcım + `10 HP / 0.85 sn` kademeli hasar); yeniden ziyaret edilen odalarda düşmanlar tekrar doğmaz.
- **Kabul Ölçütü:** İki çözümden biri uygulandığında tehlike biter ve `dataCenterDoor` açılır.

## 6. Bölüm 6 — Veri Merkezi (Hedef: 6 dk · Durum: Oynanabilir)
- **Oda:** Sunucu Odası ve Kontrol Kabini (`X: -23.5..-15.0, Z: -34..-22`).
- **Amaç:** Sunucu odasındaki vardiya panosunda her oynayışta dinamik üretilen (ve kayda dahil edilen) hatalı personel kaydını oku; `datacenter_terminal` üzerinden doğru personeli eşleştir ve final kararını ver (`broadcast` veya `shutdown`).
- **Etkileşimler:** `datacenter_terminal` (tam ekran güvenli terminal), `dc_ammo`, `dc_medkit`.
- **Başarısızlık / Kurtarma:** Terminal açıkken `mode = 'terminal'` simülasyonu dondurur (oyuncu arkadan habersizce öldürülemez); kapatıldığında Pointer Lock güvenli biçimde geri döner.
- **Kabul Ölçütü:** Hatalı seçimde ipucu verilir, doğru eşleştirme sonrası iki karar da çalışır ve kayda işlenir.

## 7. Bölüm 7 — Karantina İhlali (Hedef: 6 dk · Durum: Oynanabilir — Taslak Dengeleme Açık)
- **Oda:** Batı Bakım Katı ve bağlı depo/güvenlik hattı (`breachDoor`, `Z = -42`).
- **Amaç:** Veri merkezi kararı sonrası sıkışan tahliye geçiş kapısını elle (`clear_breach_door`) veya bakım kestirme bypass’ıyla (`breach_override`) aç; yaklaşan ihlal tehdidini aş veya kaç.
- **Etkileşimler:** `clear_breach_door`, `breach_override`.
- **Başarısızlık / Kurtarma:** Düşmanlar oyuncunun baktığı yerde doğmaz (uzak koridorlardan uyanır); tüm düşmanları öldürmek zorunlu değildir. Tahliye holüne girişte `pre_evac` otomatik kaydı alınır.
- **Kabul Ölçütü:** İki açma yolu da `breachDoor` kilidini açar; cephanesi az oyuncu koşarak geçebilir.

## 8. Bölüm 8 — Son Tahliye (Hedef: 5 dk · Durum: Oynanabilir)
- **Oda:** Tahliye Holü ve Yağmurlu Dış Rampa (`X: -16..8, Z: -56..-42`).
- **Amaç:** Gürültülü yükleme kapısı (`open_loading_door`) veya sessiz bakım kapısı (`open_quiet_door`) ile yağmurlu tahliye rampasına çık.
- **Etkileşimler:** `open_loading_door`, `open_quiet_door`.
- **Başarısızlık / Kurtarma:** Her iki veri merkezi kararıyla (`broadcast` / `shutdown`) iki tahliye rotası da tamamlanabilir.
- **Kabul Ölçütü:** `canTriggerVictory()` zorunlu görevler tamamlanmadan erken zaferi engeller; sonuç ekranında süre, etkisizleştirilen sayı, bulunan kayıtlar, rota ve karar özeti gösterilir; fare kilidi serbest kalır.
