# Karantina-03

Tesiste elektrik kesildi. Depo kapısı kilitli, bakım koridorunu su basmış. Jeneratörü çalıştır, güvenlik terminalinden geçiş izni al ve tahliye aracına ulaş.

TypeScript · Three.js · WebGL 2 · Web Audio · [MIT](LICENSE)

![Yükleme deposunda ana hat ve servis yolu](docs/screens/karantina-03.jpg)

## Tesisten çıkış

Sekiz bölüm boyunca dört farklı enfekte türüyle karşılaşıyorsun. Yükleme deposunda vinçle yolu açman, laboratuvarda basıncı 60 kPa’a getirmen gerekiyor. Batı Bakım’da bir seçim var. Pompayı çalıştırırsan gürültü yakındaki enfekteleri uyarıyor. Şalteri indirirsen suyun içinden yürüyerek geçebiliyorsun.

Son kapıda iki yol var. Yükleme kapısını açmak alarmı çalıştırıyor. Sessiz bakım yolu için yedi ana görevi de tamamlaman gerekiyor. Soldaki terminal eksik kalanları gösteriyor.

## Bilgisayarda çalıştırma

Node.js ve npm kuruluysa proje klasöründe şu komutları çalıştır:

~~~sh
npm ci
npm run dev
~~~

Terminaldeki yerel adresi masaüstü Chrome veya Edge’de aç. Oyun ilerlemeyi tarayıcıya kaydeder.

| Tuş | İşlev |
| --- | --- |
| WASD · Shift · Ctrl/C · Boşluk | Yürü, koş, çömel, zıpla |
| Sol / sağ tık | Ateş et / nişan al |
| 1–4 veya fare tekerleği | Silah değiştir |
| R · F · E | Şarjör değiştir, feneri aç, etkileşime gir |
| F3 · Esc | Performans göstergesi, duraklatma menüsü |

Kare hızı varsayılan olarak 90 FPS ile sınırlı. Görüntü ayarlarından 60 veya 30 FPS de seçebilirsin.

## Geliştirme

~~~sh
npm test
npm run typecheck
npm run build
npm run preview
~~~

[Görev akışı](docs/mission-design.md) · [Performans ölçümleri](docs/performance.md) · [Yol haritası](ROADMAP.md) · [Model ve doku lisansları](ASSETS.md)

## Bitirmemize kalanlar

- [ ] İlk oynayışın süresini, zorluk dengesini ve silahların fareyle kontrolünü bağımsız oyuncularla değerlendirmek.
- [ ] Pompalı tüfeğin elle fişek yükleme animasyonunu tamamlamak.
- [ ] Ön sürümü yayımlayıp masaüstü tarayıcılarda denemek.
