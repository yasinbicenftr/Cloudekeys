# Keys

Kendi Claude API anahtarınla çalışan kişisel sohbet uygulaması. iPhone'da ve Android tablette ana ekrandan uygulama gibi açılır.

Anthropic'in resmi ürünü değildir.

## 1. API anahtarı al

1. https://platform.claude.com adresinde hesap aç ve kredi yükle.
2. **API keys** bölümünden yeni anahtar oluştur. Sadece bu uygulama için ayrı bir anahtar kullan.
3. Harcama ayarlarından aylık bir sınır koy.

**Anahtarı GitHub'daki hiçbir dosyaya yazma.** Anahtar yalnızca uygulama açılınca ekrana girilir.

## 2. GitHub Pages'e yükle

1. GitHub'da yeni bir **public** depo aç (örneğin `keys`).
2. **Add file → Upload files** ile bu klasörün içindeki dosyaların hepsini yükle. Zip'in kendisini değil, içindekileri yükle.
3. **Settings → Pages** bölümünde **Deploy from a branch**, dal olarak **main**, klasör olarak **/(root)** seç ve kaydet.
4. Bir iki dakika sonra adres hazır olur: `https://KULLANICIADI.github.io/keys/`

## 3. Cihaza ekle

- **iPhone:** Adresi Safari'de aç → Paylaş → **Ana Ekrana Ekle**. Anahtarı Safari'de değil, ana ekrandaki simgeden açtıktan sonra gir ve bir kilit şifresi belirle. iPhone ikisinin verisini ayrı tutar.
- **Android tablet:** Adresi Chrome'da aç → ⋮ menüsü → **Ana ekrana ekle** / **Uygulamayı yükle**.

## Bilmen gerekenler

- Anahtar, ayarlar ve sohbetler yalnızca o cihazda durur. iPhone ile tablet arasında kendiliğinden eşitlenmez; Ayarlar'daki **Yedek al / Yedek yükle** ile taşınır.
- Anahtar cihazda kilit şifrenle şifrelenir (AES-256). Uygulama her açılışta ve 5 dakika arka planda kalınca şifre sorar. Sohbetler kilit ekranının arkasındadır ama ayrıca şifrelenmez.
- Şifreyi unutursan geri getirilemez; uygulama sıfırlanır. Ara sıra yedek al.
- Telefon kaybolursa yine de Claude Console'dan anahtarı sil.
- GitHub hesabında iki adımlı doğrulamayı aç. Hesabını ele geçiren biri uygulamanın kodunu değiştirebilir.
- Aynı `KULLANICIADI.github.io` adresindeki diğer sayfaların da bu veriye erişebileceğini unutma. Oraya güvenmediğin kod yükleme.
- Uygulamadaki harcama bir tahmindir. Kesin tutar Claude Console'dadır.
- Fiyatlar değişirse `app.js` içindeki `PRICES` listesini güncelle.

## Koda güvenmek için nereye bakmalı?

- `index.html` içindeki `Content-Security-Policy` satırı: tarayıcı, uygulamanın kendi adresi ve `api.anthropic.com` dışında bir yere bağlantı kurmasını engeller.
- `app.js` içindeki `const API` satırı: isteklerin gittiği tek adres.
- Dışarıdan yüklenen kütüphane, reklam ya da izleme kodu yoktur.
