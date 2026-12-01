# Servet Yöneticim — Kişisel AI Wealth Manager (MVP)

Sunucusuz, veritabanısız, kurulumsuz kişisel servet yönetimi uygulaması.

## Çalıştırma

- **Hızlı deneme (yalnızca bu bilgisayar, Drive yok):** `index.html`'i çift tıklayın.
- **Bilgisayarda Drive ile:** `powershell -ExecutionPolicy Bypass -File serve.ps1` → http://localhost:8080
- **Telefon + bilgisayar (önerilen):** GitHub Pages'te yayınlayın (aşağıda). Google girişi yalnızca `https://` veya `localhost` üzerinde çalışır.

## Kurulum: Google Drive + telefondan erişim (bir kerelik, ~15 dk, ücretsiz)

### 1) Uygulamayı GitHub Pages'te yayınlayın
1. github.com'da yeni bir depo açın (ör. `servet`, **Public** — depoda yalnızca kod olur, finansal veriniz Drive'da durur).
2. **Add file → Upload files** ile bu klasörün **içeriğini** (index.html, css, js, icons, manifest.webmanifest…) sürükleyin → *Commit*.
3. **Settings → Pages → Build and deployment:** *Deploy from a branch*, `main` / `(root)` → *Save*.
4. Birkaç dakika sonra adres: `https://KULLANICI.github.io/servet/`

### 2) Google OAuth istemci kimliği oluşturun
1. https://console.cloud.google.com → yeni proje (ör. "Servet Yoneticim").
2. **APIs & Services → Library → Google Drive API → Enable**.
3. **Google Auth Platform / OAuth consent screen:** User type *External*, uygulama adı ve e-postanız. **Audience** bölümünde durumu *Testing* bırakın ve **Test users**'a kendi Gmail adresinizi ekleyin. **Data access** bölümüne `.../auth/drive.file` kapsamını ekleyin.
4. **Clients → Create client → Web application.** *Authorized JavaScript origins*:
   - `https://KULLANICI.github.io`
   - `http://localhost:8080` (yerel test için)
   (Redirect URI gerekmez.)
5. Oluşan **Client ID**'yi `js/config.js` içindeki `googleClientId` alanına yazın ve GitHub'a tekrar yükleyin. (Alternatif: her cihazda Ayarlar → Google Drive alanına girin.)

### 3) Cihazlarda bağlanın
1. Uygulamayı açın → **Ayarlar → Google Drive'a bağlan** → Google hesabınızı seçin ve izin verin.
   ("Google bu uygulamayı doğrulamadı" uyarısı, kendi oluşturduğunuz test uygulaması için normaldir: *Devam*.)
2. Bilgisayardaki mevcut veriler Drive'a yüklenir. Telefonda aynı adımı yapınca veriler Drive'dan gelir.
3. **Telefonda ana ekrana ekleyin:** Android Chrome → ⋮ → *Ana ekrana ekle* · iPhone Safari → Paylaş → *Ana Ekrana Ekle*.
4. AI kullanacaksanız Anthropic API anahtarını telefonda da Ayarlar'a girin (anahtar güvenlik için cihazlar arasında eşitlenmez).

### Senkronizasyon nasıl çalışır?
- Her değişiklik ~1,5 sn sonra Drive'a yazılır; uygulama açıldığında/öne geldiğinde Drive'daki güncel sürüm alınır.
- Çevrimdışıyken yerel kopyayla çalışır, bağlantı gelince yükler.
- İki cihazda aynı anda farklı değişiklik yapılırsa hangi sürümün korunacağı sorulur; günlük geçmiş kayıtları otomatik birleştirilir.
- Google erişim izni 1 saat geçerlidir. Süre dolunca sağ altta **"Drive: oturum aç"** rozeti çıkar; dokunmanız yeterli (değişiklikler bu arada kaybolmaz).
- Veriler Drive'ınızda `servet-yoneticim-veri.json` dosyasındadır. Uygulama `drive.file` izniyle **yalnızca bu dosyaya** erişebilir, Drive'ınızın geri kalanını göremez.

## Tutarları gizle / göster

Finansal Özet'teki 👁 butonu tüm ekranlardaki TL tutarlarını maskeler (yüzdeler görünür kalır), AI metinlerini bulanıklaştırır. Tercih cihaz başına hatırlanır. Kopyalanan rapor ve AI'a gönderilen veriler maskelenmez.

## Maliyet

| Kalem | Maliyet |
|---|---|
| Sunucu / veritabanı | Yok (0 TL) |
| Barındırma | Yerel dosya veya ücretsiz statik barındırma |
| AI | Yalnızca AI butonlarına bastığınızda, kendi Anthropic API anahtarınızla kullandığınız kadar. Anahtar girilmezse istem kopyalanıp Claude.ai'de (ücretsiz/Pro hesabınızla) kullanılır — API ücreti yok |

Tüm finansal hesaplamalar (kâr/zarar, dağılım, reel getiri, hedef süresi, gerekli aylık yatırım, sağlık kontrolü, raporlar) **AI olmadan**, tarayıcıda deterministik formüllerle yapılır.

## Özellikler

- **Varlıklar:** Nakit, mevduat, fon, hisse, BES, altın, döviz, kripto, gayrimenkul, diğer. Adet × fiyat veya toplam tutar olarak girilir (TL).
- **Portföy takibi:** Toplam değer, maliyet, kâr/zarar, dağılım; her gün otomatik anlık görüntü → tarihsel performans grafiği.
- **Hedefler:** Finansal özgürlük / emeklilik (yıllık harcama ÷ güvenli çekim oranı) ve birikim hedefleri. Reel getiri (Fisher), hedefe kalan süre, hedef tarih için gerekli aylık yatırım, hedefin nominal karşılığı.
- **Sağlık kontrolü (kural tabanlı):** Yoğunlaşma, çeşitlendirme, risk profiline uygunluk, enflasyon koruması, getirisiz nakit, acil durum fonu, güncellenmemiş fiyatlar.
- **AI Danışman (Claude):** Portföy analizi, risk değerlendirmesi, finansal özgürlük stratejisi, dengeleme önerisi, web araştırmalı fırsat analizi ve serbest sohbet. Sonuçlar kaydedilebilir.
- **Raporlar:** Günlük / haftalık / aylık rapor; nominal ve reel değişim, yeni yatırım ile piyasa etkisi ayrımı; isteğe bağlı AI yorumu; kopyala / yazdır-PDF.

Kapsam dışı (bilinçli olarak): borç takibi, otomatik alım-satım, getiri garantisi.

## Gizlilik ve güvenlik

- Drive bağlıysa veriler kendi Google Drive'ınızda, ayrıca her cihazda yerel önbellekte durur. Uygulamanın kendi sunucusu yoktur. Drive dosyası şifrelenmemiştir; Google hesabınızda 2 adımlı doğrulamayı açık tutun.
- AI kullanıldığında yalnızca portföy özeti doğrudan `api.anthropic.com`'a gönderilir. Ayarlar'dan **varlık isimlerini gizle** seçeneği açılabilir.
- API anahtarı ayrı saklanır, yedek dosyasına girmez. "Hatırla" kapalıysa sekme kapanınca silinir.
- **Düzenli yedek alın** (Ayarlar → Yedeği indir). Tarayıcı verisini temizlemek uygulama verisini de siler.

## Mimari

```
index.html        Arayüz iskeleti (6 görünüm)
css/app.css       Tema (açık/koyu), mobil alt menü
js/config.js      Google OAuth istemci kimliği
js/store.js       Yerel veri katmanı (localStorage önbelleği, yedek/geri yükleme, şema sürümü)
js/drive.js       Google Drive senkronizasyonu (GIS token + Drive REST v3, çakışma kontrolü)
serve.ps1         Yerel test sunucusu (http://localhost:8080)
manifest.webmanifest, icons/   Telefonda ana ekrana ekleme
js/calc.js        Deterministik finans motoru + biçimlendirme
js/charts.js      Bağımlılıksız SVG grafikler
js/ai.js          Claude entegrasyonu (resmi @anthropic-ai/sdk, CDN'den), istem şablonları
js/app.js         Görünüm denetleyicisi
```

Build adımı ve npm bağımlılığı yoktur. AI SDK'sı yalnızca ilk AI çağrısında yüklenir.

**Model:** Varsayılan Claude Opus 5.5. Ayarlar'dan daha ucuz Sonnet 5.5 / Haiku 5.5 seçilebilir. Opus/Sonnet'te reddetme durumunda sunucu tarafı yedek model (`fallbacks: "default"`) açıktır.

## Geliştirme yol haritası

1. Drive dosyasını parola ile uçtan uca şifreleme (WebCrypto AES-GCM).
2. ~~Cihazlar arası senkronizasyon~~ — Google Drive ile tamamlandı.
3. Fiyat güncelleme kaynakları (TCMB döviz kurları, altın, hisse/fon fiyatları) — isteğe bağlı.
4. İşlem geçmişi (alış/satış kayıtları) ile para ağırlıklı getiri (XIRR).
5. PWA (ana ekrana ekleme, çevrimdışı).
6. Periyodik otomatik AI raporu (ör. haftalık), maliyet sınırıyla.

> Bu uygulama yatırım tavsiyesi vermez. AI çıktıları bilgilendirme amaçlıdır; nihai karar kullanıcıya aittir.
