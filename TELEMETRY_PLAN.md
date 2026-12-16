# DSM — Aydın Jeoteknik | Canlı Makine & PLC Telemetri Planı

Bu doküman, **2014 Hitachi Zaxis 280 LCC** ekskavatör ve mevcut **GMTCNT (Yakarlar Otomasyon) DSM izleme panosu** verilerinin **DSM — Aydın Jeoteknik** uygulamasına (Firebase RTDB + Cloudflare Worker) tek bir endüstriyel cihaz üzerinden canlı aktarılması için netleştirilen teknik plan, alışveriş listesi ve adım adım kurulum rehberidir.

---

## 1. İki Veri Kaynağı ve Saha Tespitleri

### A) Hitachi Zaxis 280 LCC (2014) — Makine / Motor Verileri
* **Saha Fotoğrafları:**
  * İlk set: `/public/assets/aistudio/IMG_7398_2b2260ec.HEIC`, `IMG_7399_f8ccfadf.HEIC`, `IMG_7400_846e757e.HEIC`
  * Detay set (15 Aralık): `/public/assets/aistudio/1_ba1e82b9.HEIC` (sigorta kutusu & şase), `2_04099a0c.HEIC` (kontrolcü soketleri & 2-pin beyaz tapa), `3_bfcdd797.HEIC` (röle/modem bölmesi & turuncu kilitli soket)
  * Kabin monitörü (16 Aralık): `/public/assets/aistudio/Ekran_Resmi_2026-12-16_-_00.15.46_0fabc5a3.png` (Hitachi Zaxis-3 LCD ekran — `21891.7 h`, hararet ve yakıt ibreleri canlı çalışıyor, CAN iletişim hatası yok)
* **Su Sonrası Tesisat Notu:** Makine geçmişte su altında kalıp tüm elektrik tesisatı yenilenmiş; ancak orijinal LCD monitörde saat, hararet ve yakıt değerleri CAN hatası vermeden çalıştığı için **ana CAN hattı (ECM ↔ MC ↔ Monitör) sağlam ve aktiftir.** Sadece opsiyonel uydu/modem soketine CAN dalı bağlanmamış olabilir → boş soketlerde `~60 Ω` çıkmazsa **sağ ön monitör arkasındaki bükümlü çift** referans alınarak koltuk arkasındaki MC/ICF demetinde yakalanacak.
* **Elektrik & Sigorta Kutusu (`1_ba1e82b9.HEIC`):**
  * Sigorta tipi doğrulandı: **Mini Bıçak Sigorta (Mini Blade / ATM)** → Sigorta çoklayıcı alırken **"Mini bıçak sigorta çoklayıcı (Fuse Tap)"** alınacak.
  * Güç yuvaları: **`5 OPT.1 (ALT) 5A`** (kontak/motor açılınca 24V) veya **`20 OPT.3 (BATT) 5A`** (sürekli 24V). *(Not: Sigorta kutusundan sadece `+24V` tek kablo çıkar, `-` eksi alınmaz.)*
  * **Orijinal Şase (`-`) Cıvatası:** Sigorta panelinin **sol üst köşesinde** siyah pabuçlu fabrika şase cıvatası mevcut; eksi kablo halka pabuçla buraya bağlanacak.
  * **6-pin Beyaz Dr. ZX Soketi (sigorta paneli altı):** Hitachi servis **RS232** portudur, **CAN hattı değildir** → dokunulmayacak.
* **Röle / Modem Bölmesi (`3_bfcdd797.HEIC`):**
  * Fabrika Global e-Service / ConSite modemi için ayrılmış **4 cıvatalı siyah plaka boş** → `RUT204` buraya monte edilebilir.
  * Plakanın hemen altında **turuncu kilitli siyah soket** (fabrika uydu/GSM modem soketi) boşta → CAN-H/CAN-L kontrolü için **1. aday nokta**.
* **CAN-H / CAN-L Bulma ve Doğrulama (`2_04099a0c.HEIC` & `3_bfcdd797.HEIC`):**
  * Hitachi Zaxis standardı: Birbirine bükümlü çift, **Beyaz (CAN-H)** + **Mavi (CAN-L)** (veya beyaz/mavi çizgili).
  * Kontrol edilecek 2 hazır nokta:
    1. `3_bfcdd797.HEIC` — Boş modem plakası altındaki **turuncu kilitli siyah soket** kabloları.
    2. `2_04099a0c.HEIC` — Sol alt köşedeki spiralli borudan çıkan **2-pin küçük beyaz tapalı mavi-beyaz çizgili çift** (muhtemel 120 Ω sonlandırma direnci / boş CAN ucu).
  * **Multimetre ile %100 Kesin Doğrulama (Kablo Kesmeden):**
    * **Akü şalteri KAPALI (`200 Ω` kademesi):** İki pin arası **`~60 Ω`** (55–65 Ω) → %100 CAN hattı.
    * **Kontak AÇIK (`20V DC` kademesi, siyah prob şasede):** **`2.6V–3.0V`** = **CAN-H**, **`2.0V–2.4V`** = **CAN-L**.
* **Okunacak Makine Verileri (SAE J1939 — genelde 250 kbps, bazen 500 kbps):**
  * Motor devri (RPM), soğutma suyu harareti, toplam çalışma saati, motor yükü, arıza kodları (DTC) + GPS konum.
  * *Not: Bazı 2014 Hitachi modellerinde yakıt depo seviyesi pasif J1939'da yayınlanmayabilir; ilk testte doğrulanacak.*

### B) GMTCNT DSM İzleme Panosu (Yakarlar Otomasyon — Mustafa Abi) — Delme & Enjeksiyon Verileri
* **Saha Medyaları:** `/public/assets/aistudio/d02f5963-b4c8-4534-998d-f27a34f86848_2_23dfcef2.mov`, `IMG_9391_a096ce9c.JPG`
* **Mevcut Donanım:** GMTCNT GLC serisi PLC + 2× `AI Analog Inputs` modülü + kabinde GMTCNT HMI ekran.
* **Sensör & Veri Durumu:**
  * **Aktif Çalışanlar (Öncelikli):** Derinlik (`mt`), İlerleme Hızı (`m/dk`), Burgu RPM, Kule Eğimi (`+X / -X / +Y / -Y`), Delme/Çekme Yönü, Timer Başla/Durdur.
  * **Şu An Devre Dışı (Gelecekte tamir/ekleme için register adresleri yine de istenecek):** Debi (`l/dk`) & Toplam Litre (`lt`) *(su sonrası akışmetre iptal)*, Basınç (`bar`) *(sensör soketi arızalı)*, Pompa 1-2-3.
* **Port Durumu & Altın Güvenlik Kuralı (`IMG_9391` doğrulandı):**
  * `COM2 RS485` → Kabindeki GMTCNT HMI ekranına bağlı (**HMI = Modbus RTU Master**). **ASLA dokunulmayacak!**
  * `Ethernet/PCLink` (RJ45) → **TAMAMEN BOŞ (1. Tercih).** Buradan salt-okunur (**Modbus TCP, Port 502**) okuma yapılacak.
  * `COM1 RS232` (RJ11) → **TAMAMEN BOŞ (B-Planı 1 — Ek cihazsız).** Ethernet açılamazsa `RUT204`'ün dahili RS232 (`TX/RX`) portundan salt-okunur Modbus RTU okunabilir.
  * *Not (B-Planı 2):* `RUT204`'te dahili RS485 portu yoktur; illa başka bir RS485 portundan veri verilmesi gerekirse araya harici 24V **RS485 → Ethernet (Modbus Gateway)** veya **RS485 → RS232** dönüştürücü eklenir.

---

## 2. Seçilen Donanım, Anten ve Tedarikçiler

### Kesinleşen Parça Listesi
1. **1× Teltonika `RUT204`** (4G LTE Cat 4 + Dahili CAN/J1939 + 2× Ethernet + GNSS + Wi-Fi, 9–57V DC, ters bağlantı korumalı).
   * *Standart kutu içeriği (antenler HARİÇ):* RUT204, 2-pin güç klemensi, 2×3-pin (6-pin) CAN/RS232 klemensi, alyan anahtar, 1,5 m Ethernet kablosu, SIM adaptör kiti.
2. **1× Teltonika `ECAN02`** (Temassız CAN Bus okuyucu, 10–30V DC, 33V korumalı, kablo kesmeden mandallı okuma).
3. **1× Combo MIMO 4G + GNSS (GPS) Çatı SMA Anteni** *(SEÇİLDİ)*:
   * **Özellikle istenecek tip:** **`2× 4G SMA + 1× GNSS (GPS) SMA` (3 kablolu)**, 3 metre kablolu, IP67. *(5 kablolu 5G/Wi-Fi versiyonuna gerek yok.)*
   * **Delmeden montaj:** Alttan tek somunlu olduğu için kabin tavanını delmeden mevcut tavan/korkuluk cıvatasına küçük bir **L-köşebent sac** tutturulup monte edilecek.
4. **1× RUT204 uyumlu Kompakt DIN Ray veya Yüzey Montaj Kiti**.
5. **1× M2M / Veri SIM Kartı** (2–5 GB/ay; takmadan önce telefonda **SIM PIN kilidi kapatılacak**).
6. **Küçük Montaj Sarf Malzemeleri (Elektrikçi / İnternet):**
   * 1× **Mini Bıçak Sigorta Çoklayıcı (Mini ATM Fuse Tap)** + 5A mini sigorta
   * 2× **3'lü WAGO 221 mandallı klemens**
   * 1× halka pabuç (şase cıvatası için) + 1–2 m kırmızı/siyah kablo
   * Evde masada kurulum için: 12V 1A–2A adaptör + **vidalı dişi DC jak** *(veya bayiden 1× 12V 2-pin adaptör)*
   * Röle bölmesi ile GMTCNT PLC arası 1,5 m'den uzaksa: **3 veya 5 m Cat6 Ethernet kablosu**

### Opsiyonel Parçalar (Ayrı Fiyat Sorulacak)
* **Teltonika `BAT120`** (Mini UPS — akü şalteri kapanınca son veri & GPS takibi için)
* **Wi-Fi RP-SMA Anten** *(Dikkat: RUT204 Wi-Fi girişi standart SMA değil **RP-SMA**'dır)*
* **RJ45 Toz Kapağı**

### Türkiye Tedarikçileri
1. **IoTMarketi** (`iotmarketi.com`) — Teltonika Networks + Telematics/IoT
2. **Aykom Teknoloji** (`aykom.com.tr`) — Teltonika Networks yetkili distribütörü
3. **EKOM Elektronik** (`e-kom.com` / `e-komponent.com`) — Teltonika yetkili distribütörü
4. **Nokta Elektronik** (`noktaelektronik.net`) — Teltonika endüstriyel router satışı
*(Not: `RUT204` Teltonika Networks, `ECAN02` Teltonika Telematics grubundadır; 2–3 firmadan birlikte teklif alınması önerilir.)*

---

## 3. Doğrulanmış Pinout & Bağlantı Şeması

### A) Evde Masada İlk Enerji (Ön Kurulum)
* 12V 1A–2A adaptörün `+` ucu → RUT204 2-pin klemens **Pin 1 (`+`)**, `-` ucu → **Pin 2 (`-`)**. (Ters bağlantı korumalıdır.)

### B) Makinede 24V Güç Dağıtımı (2× 3'lü WAGO ile — Akü Şalteri KAPALI!)
* **Not:** RUT204'ün 6-pin CAN klemensinde güç çıkışı YOKTUR; bu yüzden RUT204 ve ECAN02 aynı `+24V / -` hattından WAGO ile paralel beslenir.
* **1. WAGO (`+24V` Kırmızı):**
  1. `5 OPT.1 (ALT) 5A` (veya `20 OPT.3 (BATT) 5A`) Mini Fuse Tap çıkışı (`+24V`)
  2. RUT204 2-pin güç klemensi **Pin 1 (`+` / Kırmızı)**
  3. ECAN02 **Kırmızı kablo (`VCC`)**
* **2. WAGO (`-` Siyah / Şase):**
  1. Sigorta kutusu sol üstündeki **şase cıvatasından** gelen siyah kablo (`-`)
  2. RUT204 2-pin güç klemensi **Pin 2 (`-` / Siyah)**
  3. ECAN02 **Siyah kablo (`GND`)**

### C) ECAN02 → RUT204 Veri Bağlantısı (6-Pin Klemens)
* **ECAN02 Beyaz/Mavi (`CAN H`)** → RUT204 6-pin klemens **`CAN H` (Pin 4)**
* **ECAN02 Mavi (`CAN L`)** → RUT204 6-pin klemens **`CAN L` (Pin 6)**
* **ECAN02 Mandalı:** Hitachi bükümlü CAN kablo çiftinin üzerine **kesmeden/soymadan** kapatılır. (CAN-H/CAN-L ters konulursa hasar olmaz, sadece veri gelmez; mandal ters çevrilince düzelir.)

### D) GMTCNT PLC → RUT204 Bağlantısı
* RUT204 LAN portu → Ethernet kablosu → GMTCNT PLC boş **`Ethernet/PCLink`** portu. (`COM2 RS485`'e dokunulmaz.)

---

## 4. Canlı İzleme & Otomatik Kuyu Raporlama (TS EN 14679 — Jean Lutz Tarzı)

* **Kesinleşen Ana Tasarım — Jean Lutz (`DIALOG MX4` + `SMX` + Uydu Haritası):**
  * Canlı ekran referansı: `/public/assets/aistudio/IMG_7431_92cfc86f.jpeg` & `IMG_7433_d358eae9.jpeg` (`DIALOG MX4/MX2`)
  * Ofis harita + kuyu raporu referansı: `/public/assets/aistudio/IMG_7432_bac770ad.jpeg` *(solda GPS uydu haritasında tamamlanan kuyu pinleri, tıklayınca sağda kuyu raporu)*
  * Ana PDF rapor referansı: `/public/assets/aistudio/IMG_7430_f0283560.jpeg` (`SMX` raporu) + Aydın Jeoteknik kurumsal başlık/özet tablosu (`DSM_Ornek_Kuyu_Imalat_Logu_K43_2b7d395d.pdf`)
  * Opsiyonel ek PDF referansları: Keller 1-sayfa (`Go_ru_ntu__8.01.2026_21.16_34a60b80.jpeg`) ve DAT kademeli log (`IMG_7422_d0c10392.jpeg`)
* **Canlı İzleme Ekranı (Uygulama İçi — `DIALOG MX4` Tarzı):**
  * **Sol Panel:** Renk kodlu canlı değerler (Derinlik `m`, Timer, Yön: İniş/Çıkış, İlerleme Hızı `m/dk`, Burgu `RPM`, anlık `BRN` + varsa Debi/Basınç + Hitachi Motor RPM/Hararet).
  * **Orta Alan:** Derinlik ilerledikçe canlı aşağı akan renkli dolgulu sütun grafikleri + anlık derinlik kırmızı çizgisi.
  * **Sağ Üst:** Yeşil hedef tahtalı **canlı X/Y Kule Şakül (Eğim) Göstergesi**.
  * **Harita Görünümü (`IMG_7432`):** `RUT204` dahili GPS ile tamamlanan kuyular haritada yeşil pin olarak işlenir; pine tıklayınca o kuyunun raporu açılır.
* **Otomatik Arşiv & PDF Rapor Çıktısı:** Timer durduğunda kuyu otomatik kaydedilir:
  * **Ana PDF (Jean Lutz `SMX` + Aydın Jeoteknik):** Üstte firma logosu + özet kutusu (`Kolon No`, Boy, Çap, İniş/Çıkış Süre & Hızları, Eğim X/Y, `Hitachi Zaxis 280 LCC`), ortada **V-şeklinde Derinlik–Zaman grafiği** (iniş + çıkış tek bakışta), altta renkli dolgulu sütunlar (**İlerleme Hızı**, **Burgu RPM**, **BRN (`/m`)**, ve varsa **Debi** + **Metre Başına Hacim/Dozaj**). *(Makinede tork sensörü olmadığı için tork sütunu çıkarılır.)*
  * **Opsiyonel Tek Tık Dışa Aktarım:** İsteyen idare/müşteri için aynı veriden **Keller 1-sayfa özet PDF** veya **DAT 2-sayfa kademeli PDF** seçeneği de sunulur.
* **Mevcut Sensörlerle Hesaplama Notu:** `Derinlik + İlerleme Hızı + RPM + Kule Eğimi (X/Y) + Delme/Çekme Yönü + Timer` ile üst tablo, Derinlik–Zaman V-grafiği, Hız/RPM sütunları ve **BRN** (`Bıçak Sayısı × (RPM_iniş/Hız_iniş + RPM_çıkış/Hız_çıkış)`) %100 gerçek veriyle üretilir. Debimetre takılana kadar dozaj/hacim istenirse sabit pompa debisi + SG (`1,52`) veya kuyu başına çimento tüketimiyle hesaplanır; debimetre/basınç sensörü takıldığında doğrudan sensörden otomatik akar.

---

## 5. Bekleyen Adımlar (Sıradaki İşler)

1. **[ ] Yakın Fotoğraf Teyidi:** `3_bfcdd797.HEIC`'deki **turuncu kilitli siyah soketin** arka kabloları ve `2_04099a0c.HEIC`'deki **beyaz 2-pin soketin** yakın fotoğrafı çekilip CAN çifti işaretlenecek.
2. **[ ] Fiyat Teklifi & Sipariş:** Tedarikçilerden `RUT204` + `ECAN02` + **3 kablolu Combo MIMO (2× 4G + 1× GNSS) SMA Anten** + montaj kiti teklifi alınıp sipariş verilecek.
3. **[ ] Yakarlar Otomasyon'dan (Mustafa Abi) PLC Bilgisi:** GMTCNT GLC PLC'nin **Ethernet IP adresi**, Modbus TCP Port `502` durumu *(alternatif: boş `COM1 RS232` Modbus RTU)* ve salt-okunur **Modbus Register adres/veri tipi listesi** (öncelikle aktif çalışan derinlik, ilerleme, RPM, eğim, yön/timer; hazırsa debi/litre/basınç/pompa dahil) istenecek.
4. **[ ] Masada Ön Kurulum:** SIM kart (PIN kapalı) + antenler + 12V adaptörle RUT204 ayarları (Modbus TCP Client + CAN J1939 + Data to Server HTTPS JSON) birlikte yapılacak.
5. **[ ] Uygulama Entegrasyonu:** Cloudflare Worker telemetri endpoint'i (`POST /api/telemetry`) + Firebase RTDB (`/telemetry/hitachi280`) + **DSM — Aydın Jeoteknik** uygulaması içinde **Jean Lutz tarzı Canlı Makine & Kuyu Monitörü** (DIALOG MX4 canlı ekran + GPS kuyu haritası + Jean Lutz SMX ana PDF & opsiyonel Keller/DAT dışa aktarım) eklenecek.

---
*Son güncelleme: 16 Aralık 2026 — Kısayol: Yeni bir karar aldığımızda "Planı güncelle" demeniz yeterli; yeni sohbete geçildiğinde "TELEMETRY_PLAN.md dosyasını oku" diyerek kaldığınız yerden devam edebilirsiniz.*
