# Canlıya alma

Uygulama tek bir Node süreci + bir veri klasörü (`ZED_DATA`: veritabanı ve yüklenen dosyalar). **Veri klasörü kalıcı diskte olmalı**; yoksa yeniden dağıtımda kayıtlar silinir.

## Seçenek A: Docker (Railway, Render, Fly.io, kendi sunucu)
```bash
docker build -t zed-is-takip .
docker run -d --name zed --restart unless-stopped -p 127.0.0.1:3400:3400 -v zed-data:/data zed-is-takip
docker exec -it zed node scripts/create-admin.js oguzhan "Oğuzhan Soyadı"   # ilk yönetici
```
Bulut hizmetinde: bir **volume/disk** ekleyip `/data` yoluna bağla, dağıtımdan sonra konsoldan son komutu çalıştır.

## Seçenek B: Kendi sunucu (Node 22.13+)
```bash
git clone <depo> && cd zed-is-takip
ZED_DATA=/var/lib/zed ZED_SECURE=1 node scripts/create-admin.js oguzhan "Ad Soyad"
ZED_DATA=/var/lib/zed ZED_SECURE=1 PORT=3400 npm start      # systemd ile sürekli çalıştır
```

## HTTPS (zorunlu)
Uygulama 127.0.0.1'de dinler; önüne HTTPS veren bir vekil koy. Caddy ile tek satır:
```
zed.ornek.com { reverse_proxy 127.0.0.1:3400 }
```
HTTPS arkasında `ZED_SECURE=1` olmalı (çerez `Secure` olur).

## Yedek
Günlük: `node scripts/backup.js /yedek/zed` (veritabanı) ve `uploads/` klasörünün kopyası. Cron örneği: `15 3 * * * cd /app && node scripts/backup.js /yedek/zed`.

## Teslim sonrası
1. İlk yöneticiyi aç, parolayı Oğuzhan'a ilet, ilk girişte **Parola** düğmesinden değiştirsin.
2. Personel `/kayit` adresinden kayıt olur; yönetici `/yonetim` sayfasında rol vererek onaylar.
3. Hesap, kayıtlar ve dosyalar yalnız bu sunucudadır; ZED kendi bulutuna taşıyacaksa `data/` klasörünü kopyalamak yeterlidir.
