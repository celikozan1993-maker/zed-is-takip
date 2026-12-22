# ZED iş takip

ZED Reklam için **üretim takip** paneli: siparişten teslime iş akışı (Sipariş → Tasarım → Okey alındı → Üretimde → Montaja hazır → Teslim edildi). Fiyat ya da teklif tutulmaz.

Bu depo bağımsızdır; başka bir şirketin kodu ya da verisi içermez.

## Özellikler

- **Kullanıcı girişi:** kullanıcı adı + parola. Kayıt olan hesap, yönetici onaylayana kadar giremez.
- **Roller** (yönetici onay sırasında verir, sonra değiştirebilir):
  - **Yönetici:** her şey; kullanıcıları onaylar, rol verir, parola sıfırlar, iş siler.
  - **İdari personel:** iş açar, tasarım (fotoğraf/PDF) yükler, okey girer, aşamaları ilerletir.
  - **Üretim personeli:** yalnız **Üretimde, Montaja hazır, Teslim edildi** aşamalarını görür. Sipariş, tasarım ve okey aşamaları, müşteri iletişimi ve o aşamaların geçmişi kendisine **sunucudan hiç gönderilmez**. İş, mockup yüklenip üretime verilince düşer.
- Ana sayfada sayaçlar (aktif, geciken, bu hafta teslim, montaja hazır, teslim edilen) tıklanınca listeyi süzer.
- Pano, liste ve takvim görünümü; telefonda kullanılır.
- Yeni iş 4 adımda açılır (müşteri, iş bilgisi, teslim, özet); iş türüne göre kontrol listesi gelir, maddeler eklenebilir (örn. folyo, paslanmaz).
- Tasarım için fotoğraf ya da PDF, montaj için fotoğraf; **fotoğrafsız teslim edilemez**. Geciken işe neden yazılır.

## Çalıştırma

Node 22.13 veya üstü gerekir; paket yüklemesi yoktur (yerleşik SQLite).

```bash
node scripts/create-admin.js oguzhan "Oğuzhan Soyadı"   # parola sorulur, ekranda görünmez
npm start                                                  # http://127.0.0.1:3400
npm test
```

Ortam değişkenleri: `PORT` (3400), `HOST` (127.0.0.1), `ZED_DATA` (veri klasörü, varsayılan `data/`), `ZED_SECURE=1` (HTTPS arkasında çerezi `Secure` yapar).

Sunucu varsayılan olarak yalnız 127.0.0.1'i dinler; internete bir ters vekil (nginx/Caddy, HTTPS) arkasından açılır. `HOST` değiştirilmez.

## Güvenlik

- Parolalar scrypt ile saklanır; oturum çerezi `HttpOnly`, `SameSite=Lax`; değiştiren isteklerde `X-ZED` başlığı şart.
- Girişte ve kayıtta hız sınırı vardır. Parola değişince ya da hesap kapatılınca açık oturumlar düşer.
- Yüklenen dosyanın türü içeriğinden doğrulanır (JPEG, PNG, WebP, PDF; en çok 8 MB), kendi kutusunda (sandbox) sunulur.
- Görünürlük kuralları sunucuda uygulanır; arayüz yalnız gelen veriyi çizer. Testler: `test/app.test.js`.
- `data/` (veritabanı, yüklenen dosyalar) depoya girmez. Parola ve gizli anahtarlar koda yazılmaz.

## Sonraki adımlar

Canlıya alma (sunucu, alan adı, HTTPS, yedek), ZED'in kendi bulutuna taşıma, kendi cari/fatura/satış verisi eklendiğinde ayrı modüller.

`demo/index.html`: giriş gerektirmeyen, örnek arayüz demosu (verileri yalnız tarayıcıda tutar).
