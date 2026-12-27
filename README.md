# Kanepe

Windows PC'yi televizyona, telefonu kumandaya çevirir. YouTube, Netflix, Prime Video, TV+, Spotify, Disney+, tabii ve diğerleri tek ana ekranda; kendi M3U listenle canlı TV de var.

## Kurulum

1. [Node.js 22+](https://nodejs.org) kur. Edge Windows'la gelir, npm paketi gerekmez.
2. `start.cmd` dosyasını çift tıkla. Windows güvenlik duvarı sorarsa kullandığın ağ türü için izin ver.
3. Telefona [kanepe.apk](../../releases/latest/download/kanepe.apk) dosyasını kur (Android 8+) ve aç. Kurmak istemezsen telefonun tarayıcısına televizyonda yazan adresi yaz.
4. Televizyondaki PIN'i gir.

Her servise bir kez televizyonda giriş yaparsın; oturum `%USERPROFILE%\.kanepe` içindeki ayrı tarayıcı profilinde kalır. Yönetici olarak çalıştırma, gerek yok.

## Kumanda

- **Yön tuşları** ana ekranda, YouTube'da ve canlı TV'de doğrudan çalışır. Diğer sitelerde ekrandaki düğmeler arasında gezer.
- **Fare** modu, yön tuşlarının yetmediği siteler içindir: tek parmak imleç, dokunma tıklama, iki parmak kaydırma.
- **Klavye** televizyondaki seçili kutuya yazar. Kutu boşken Gönder, Enter'a basar.
- Android uygulamasında telefonun ses tuşları bilgisayarın sesini değiştirir.

## IPTV

Telefonda Kanallar > Kanal listeleri'nden M3U bağlantısı ekle. Hazır seçenek "Ücretsiz Türk kanalları", [iptv-org](https://github.com/iptv-org/iptv) listesinden yalnızca bilinen yayın sunucularındaki (`server/presets.js`) kanalları alır; ücretli kanallar elenir. HLS yayınları doğrudan oynar; MPEG-TS gibi diğerleri için [ffmpeg](https://ffmpeg.org) PATH'te olmalı.

## Uygulama eklemek

`apps.json` dosyasına bir satır ekle: `id`, `name`, `note`, `url` ve renkler (`color`, `ink`, `bg`). Site yön tuşlarını kendisi destekliyorsa `"nav": "keys"` yaz.

## Android uygulamasını derlemek

JDK 17+ ve Android SDK (`platforms;android-35`, `build-tools;35.0.0`, `platform-tools`) gerekir, Gradle gerekmez.

    cd android
    .\build.ps1 -Install

Yayın sürümü `-Release` ile kalıcı anahtarla imzalanır, `dist/kanepe.apk` olarak eklenir ve `v*` etiketi gönderilince Releases'a çıkar.

## Nasıl çalışır

`server/` Edge'i tam ekran açar ve DevTools borusuyla yönetir (ağ portu açılmaz), telefonla WebSocket üzerinden konuşur. `web/tv` televizyon, `web/remote` kumanda arayüzüdür. Testler: `npm test` (ffmpeg gerekir).

## Güvenlik

Kumanda tek kullanımlık PIN ile eşleşir. Trafik ev ağında şifresizdir; ortak ağlarda kullanma ve portu internete açma.

Servis adları sahiplerinin markalarıdır, Kanepe'nin onlarla bağı yoktur. MIT lisanslıdır.
