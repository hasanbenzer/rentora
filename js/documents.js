/* ==========================================================================
   RENTORA — BELGE VE SÖZLEŞME MERKEZİ (TBK & HMK UYUMLU 15 RESMİ BELGE MOTORU)
   Eşyalı Kiralık Sözleşmesi • Marka/Model Eşya Envanteri • Canlı A4 Düzenleme
   ========================================================================== */

const FURNISHED_ITEM_PRESETS = [
  { id: 'induksiyon_ocak', name: 'İndüksiyon Ocak', icon: '🍳', placeholder: 'Örn: Bosch PIE631FB1E 4 Gözlü Dokunmatik' },
  { id: 'klima', name: 'Klima', icon: '❄️', placeholder: 'Örn: Mitsubishi / Arçelik 12.000 BTU Inverter (+ Kumanda)' },
  { id: 'termosifon', name: 'Termosifon / Şofben', icon: '🚿', placeholder: 'Örn: Baymak / DemirDöküm 65 Lt Dijital' },
  { id: 'koltuk_takimi', name: 'Koltuk Takımı', icon: '🛋️', placeholder: 'Örn: İstikbal / Bellona 3+3+1 Kumaş Leke Tutmaz' },
  { id: 'buzdolabi', name: 'Buzdolabı', icon: '🧊', placeholder: 'Örn: Arçelik / Bosch No-Frost Çift Kapılı Inox' },
  { id: 'camasir_makinesi', name: 'Çamaşır Makinesi', icon: '🧺', placeholder: 'Örn: Bosch / Beko 9 Kg 1200 Devir' },
  { id: 'bulasik_makinesi', name: 'Bulaşık Makinesi', icon: '🍽️', placeholder: 'Örn: Siemens / Vestel 4 Programlı Inox' },
  { id: 'ankastre_firin', name: 'Ankastre Fırın', icon: '♨️', placeholder: 'Örn: Franke / Silverline Dijital Ankastre' },
  { id: 'davlumbaz', name: 'Davlumbaz / Aspiratör', icon: '💨', placeholder: 'Örn: Kumtel / Bosch Cam Davlumbaz' },
  { id: 'ankastre_ocak', name: 'Ankastre Ocak (Gazlı/Cam)', icon: '🔥', placeholder: 'Örn: Arçelik 4 Gözlü Doğalgazlı Cam Ocak' },
  { id: 'kombi', name: 'Kombi', icon: '🌡️', placeholder: 'Örn: Vaillant / Buderus Yoğuşmalı Kombi' },
  { id: 'kurutma_makinesi', name: 'Kurutma Makinesi', icon: '🌀', placeholder: 'Örn: Bosch / Grundig Isı Pompalı 8 Kg' },
  { id: 'mikrodalga', name: 'Mikrodalga Fırın', icon: '⏲️', placeholder: 'Örn: Samsung / Beko 20 Lt Mikrodalga' },
  { id: 'televizyon', name: 'Televizyon (Smart TV)', icon: '📺', placeholder: 'Örn: LG / Samsung 55" 4K Smart TV (+ Kumanda)' },
  { id: 'tv_unitesi', name: 'TV Ünitesi & Orta Sehpa', icon: '🪵', placeholder: 'Örn: Ceviz Ahşap TV Ünitesi + 1 Orta Sehpa' },
  { id: 'yemek_masasi', name: 'Yemek Masası & Sandalye', icon: '🪑', placeholder: 'Örn: Açılır Masa + 6 Adet Kumaş Sandalye' },
  { id: 'cift_yatak', name: 'Çift Kişilik Yatak & Baza', icon: '🛏️', placeholder: 'Örn: Yataş 160x200 Ortopedik Yatak + Sandıklı Baza' },
  { id: 'tek_yatak', name: 'Tek Kişilik Yatak & Baza', icon: '🛌', placeholder: 'Örn: 90x190 Yatak + Başlıklı Baza' },
  { id: 'gardirop', name: 'Gardırop / Elbise Dolabı', icon: '🚪', placeholder: 'Örn: Sürgülü Aynalı 4 Kapaklı Gardırop' },
  { id: 'komodin_sifonyer', name: 'Komodin & Şifonyer', icon: '🗄️', placeholder: 'Örn: 2 Adet Komodin + Aynalı Şifonyer' },
  { id: 'calisma_masasi', name: 'Çalışma Masası & Koltuğu', icon: '💻', placeholder: 'Örn: IKEA Çalışma Masası + Döner Ofis Koltuğu' },
  { id: 'hali_perde', name: 'Halı & Perde / Stor', icon: '🪟', placeholder: 'Örn: Tüm Odalar Tül + Güneşlik / Zebra Stor + 2 Halı' },
  { id: 'supurge_utu', name: 'Elektrikli Süpürge & Ütü', icon: '🧹', placeholder: 'Örn: Philips Toz Torbasız Süpürge + Ütü Masası' },
  { id: 'portmanto_avize', name: 'Portmanto & Aydınlatmalar', icon: '💡', placeholder: 'Örn: Antre Vestiyer + Tüm Odalar LED Avize' }
];

const RENTORA_DOC_CATALOG = [
  {
    id: 'konut_sozlesme',
    code: 'DOC-01',
    title: 'Konut Kira Sözleşmesi (Boş / Standart)',
    category: 'Sözleşme',
    badge: 'TBK m.299-356',
    icon: 'ph-house-line',
    desc: 'Konut nitelikli taşınmazlar için tüm maddeleri değiştirilebilir, yeni madde eklenebilir kira kontratı.',
    fields: [
      { key: 'usePurpose', label: 'Kullanım Amacı', default: 'Yalnızca Konut (Mesken) Olarak Kullanım' },
      { key: 'fixturesList', label: 'Teslim Edilen Sabit Demirbaşlar Özeti', default: 'Kombi, Ankastre Ocak-Fırın-Davlumbaz, Duşakabin, Çelik Kapı ve İç Oda Kapıları sağlam ve çalışır vaziyette.' }
    ],
    defaultClauses: [
      'Özenle Kullanma ve Komşuluk Hukuku (TBK m.316): Kiracı, kiralananı sözleşmeye uygun olarak özenle kullanmak ve taşınmazın bulunduğu bina/site sakinlerine karşı yönetim planı ile komşuluk hukuku kurallarına uymakla yükümlüdür.',
      'Kira Artış Oranı (TBK m.344): Yenilenen kira dönemlerinde aylık kira bedeli, bir önceki kira yılında TÜİK tarafından açıklanan on iki aylık ortalama TÜFE değişim oranında artırılır.',
      'Alt Kira ve Devir Yasağı (TBK m.322-323): Kiracı, Kiraya Verenin yazılı izni olmaksızın kiralananı üçüncü kişiye kısmen veya tamamen kiralayamaz, alt kiraya veremez ya da kira sözleşmesini devredemez.',
      'Abonelikler, Faturalar ve Aidat (TBK m.314): Elektrik, su, doğalgaz ve internet abonelikleri sözleşme başlangıcında Kiracı adına açtırılır; kullanıma ilişkin tüm faturalar ile olağan apartman/site işletme aidatı Kiracı tarafından ödenir.',
      'Tadilat ve Değişiklikler (TBK m.321): Kiracı, Kiraya Verenin yazılı onayı olmadan taşınmazda esaslı tadilat veya yıkım/değişiklik yapamaz.',
      'Temerrüt ve Ödeme Süresi (TBK m.315 & m.346): Kira bedelinin süresinde ödenmemesi halinde TBK m.315 uyarınca Kiracıya yazılı olarak en az 30 gün süre verilerek ödeme ihtar edilir.',
      'Demirbaşlar, Boya ve Tahliye Halinde İade (TBK m.334): Taşınmaz temiz, sağlam ve çalışır durumda teslim edilmiş olup, tahliye anında olağan kullanımdan doğan yıpranmalar dışında teslim alındığı haliyle ve fatura/aidat borçları kapatılmış olarak iade edilir.',
      'Yetkili Mahkeme ve İcra Dairesi (6100 s. HMK): İşbu sözleşmeden doğacak uyuşmazlıklarda taşınmazın bulunduğu yer Mahkemeleri ve İcra Müdürlükleri yetkilidir.'
    ]
  },
  {
    id: 'esyali_konut_sozlesme',
    code: 'DOC-01E',
    title: 'Eşyalı Konut Kira Sözleşmesi (Marka/Model Envanterli)',
    category: 'Sözleşme',
    badge: 'TBK m.301 & m.334 Eşyalı',
    icon: 'ph-armchair',
    desc: 'İndüksiyon ocak, klima, termosifon, buzdolabı, çamaşır makinesi, koltuk takımı vb. eşyaların marka/modelleriyle yer aldığı eşyalı kira kontratı.',
    fields: [
      { key: 'usePurpose', label: 'Kullanım Amacı', default: 'Eşyalı Konut (Mesken) Olarak Kullanım — Envanter Listesindeki Eşyalarla Birlikte' },
      { key: 'fixturesList', label: 'Sabit Tesisat ve Genel Teslim Notu', default: 'Taşınmaz temiz/boyalı; elektrik, su, aydınlatma tesisatı ve aşağıdaki envanter tablosunda marka/modeli yazılı tüm eşyalar çalışır ve sağlam vaziyette teslim edilmiştir.' }
    ],
    defaultClauses: [
      'Eşyalı Teslim ve Envanter Mutabakatı (TBK m.301 & m.334): Kiralanan taşınmaz, işbu sözleşmenin "III. Teslim Edilen Eşya ve Demirbaş Envanter Listesi" tablosunda cinsi, markası, modeli, adedi ve fiziksel durumu tek tek belirtilen beyaz eşya, elektronik cihaz ve mobilyalarla birlikte tam, sağlam ve çalışır vaziyette Kiracıya teslim edilmiştir.',
      'Eşyaların Özenle Kullanımı, Bakımı ve Arıza Sorumluluğu (TBK m.316): Klima, kombi, termosifon, indüksiyon ocak ve beyaz eşyaların periyodik kullanıcı bakımları ile hatalı/hor kullanım, voltaj dalgalanmasına karşı korumasız kullanım, düşürme, kırılma, yanık, yırtılma veya sıvı temasından doğan arıza ve hasarların yetkili servis onarım veya ikame bedelleri Kiracıya aittir.',
      'Eşyaların Taşınmazdan Çıkarılmaması: Kiracı, envanter listesinde kayıtlı hiçbir eşyayı, cihazı veya mobilyayı Kiraya Verenin yazılı izni olmaksızın taşınmaz dışına çıkaramaz, başkasıyla değiştiremez veya üçüncü kişilere kullandıramaz.',
      'Kira Artış Oranı (TBK m.344): Yenilenen kira dönemlerinde aylık kira bedeli, bir önceki kira yılında TÜİK tarafından açıklanan on iki aylık ortalama TÜFE değişim oranında artırılır.',
      'Alt Kira, Günlük Kiralama ve Devir Yasağı (TBK m.322): Kiracı, kiralananı kısmen veya tamamen alt kiraya veremez, günlük/kısa süreli konaklama amacıyla üçüncü kişilere kullandıramaz ve sözleşmeyi devredemez.',
      'Abonelikler, Faturalar ve Aidat (TBK m.314): Elektrik, su, doğalgaz, internet abonelikleri ve kullanım faturaları ile apartman/site olağan işletme aidatı Kiracı tarafından ödenir.',
      'Temerrüt ve Ödeme Süresi (TBK m.315): Kira bedelinin vadesinde ödenmemesi halinde TBK m.315 uyarınca Kiracıya yazılı olarak en az 30 gün süre verilerek ödeme ihtar edilir.',
      'Tahliyede Eşya Kontrolü ve Depozito Mahsubu (TBK m.334 & m.342): Tahliye tarihinde tüm eşyalar işbu sözleşmedeki marka/model envanter listesine göre çalışır vaziyette kontrol edilerek teslim alınır. Olağan yıpranma dışındaki eksik, kırık veya çalışmayan eşyaların güncel yetkili servis onarım/yenileme bedeli güvence bedelinden (depozito) mahsup edilir; depozitoyu aşan zarar Kiracıdan tahsil edilir.',
      'Yetkili Mahkeme ve İcra Dairesi (6100 s. HMK): İşbu sözleşmeden doğacak uyuşmazlıklarda taşınmazın bulunduğu yer Mahkemeleri ve İcra Müdürlükleri yetkilidir.'
    ]
  },
  {
    id: 'isyeri_sozlesme',
    code: 'DOC-02',
    title: 'Çatılı İşyeri Kira Sözleşmesi',
    category: 'Sözleşme',
    badge: 'TBK & GVK m.94 Stopaj',
    icon: 'ph-storefront',
    desc: 'Ticari işletme, ofis, dükkan ve mağazalar için tüm maddeleri özelleştirilebilir işyeri kira sözleşmesi.',
    fields: [
      { key: 'commercialActivity', label: 'Ticari Faaliyet Konusu', default: 'Ticari İşletme / Ofis / Mağaza Faaliyeti' },
      { key: 'fixturesList', label: 'Teslim Edilen Demirbaşlar ve Altyapı', default: 'Kepenk/Vitrin Doğrama, Klima/Havalandırma Tesisatı, Elektrik Panosu ve Islak Hacimler sağlam vaziyette.' }
    ],
    defaultClauses: [
      'Kullanım ve Faaliyet Konusu: Kiralanan taşınmaz yalnızca belirtilen ticari faaliyet konusu çerçevesinde kullanılacak olup, ruhsat ve yasal izin sorumlulukları Kiracıya aittir.',
      'Net Kira ve Stopaj Yükümlülüğü (GVK m.94): Sözleşmede belirtilen kira bedeli NET olup; Gelir Vergisi Kanunu m.94 uyarınca kira stopajı (%20), çevre temizlik vergisi ve faaliyet kaynaklı harçlar Kiracı tarafından ilgili vergi dairesine/belediyeye yatırılır ve tahakkuk/ödeme makbuzları talep halinde Kiraya Verene ibraz edilir.',
      'Yıllık Kira Artış Hükmü (TBK m.344): Yenilenen kira dönemlerinde aylık net kira bedeli, TÜİK on iki aylık ortalama TÜFE değişim oranında artırılır.',
      'Devir, Alt Kira ve Ortaklık Yasağı (TBK m.323): Kiracı, Kiraya Verenin yazılı rızası olmaksızın kira ilişkisini üçüncü kişilere devredemez, taşınmazı alt kiraya veremez veya tabela/kullanım hakkını başkasına tahsis edemez.',
      'Yan Giderler, Aidat ve Güvenlik: Elektrik, su, doğalgaz, iletişim abonelikleri ile işhanı/plaza/site ortak gider ve güvenlik aidatları Kiracıya aittir.',
      'İşyeri Dekorasyon ve Tadilatları (TBK m.321): Kiraya Verenin yazılı onayıyla yapılacak dekorasyon ve vitrin düzenlemeleri binanın ana statiğine zarar veremez; tahliye halinde aksi kararlaştırılmadıkça taşınmaz eski haliyle teslim edilir.',
      'Temerrüt (TBK m.315): Kira veya yan gider borçlarının vadesinde ödenmemesi halinde TBK m.315 uyarınca yasal ihtar ve tahliye hükümleri uygulanır.',
      'Yetkili Mahkeme ve İcra Dairesi: Uyuşmazlıklarda taşınmazın bulunduğu yer Mahkemeleri ve İcra Müdürlükleri yetkilidir.'
    ]
  },
  {
    id: 'tahliye_taahhutnamesi',
    code: 'DOC-03',
    title: 'Yazılı Tahliye Taahhütnamesi',
    category: 'Tahliye & Hukuk',
    badge: 'TBK m.352/1 (Ayrı Belge)',
    icon: 'ph-stamp',
    desc: 'Kiralananın tesliminden sonra düzenlenen, metni ve tarihleri düzenlenebilir tahliye taahhüdü.',
    fields: [
      { key: 'deliveryConfirmDate', label: 'Kiralananın Fiili Teslim Tarihi', default: '' },
      { key: 'commitmentSignDate', label: 'Taahhütname Düzenleme (İmza) Tarihi', default: '' },
      { key: 'evacuationDate', label: 'Taahhüt Edilen Kesin Tahliye Tarihi', default: '' },
      { key: 'spouseNotice', label: 'Aile Konutu / Eş Rızası Notu (TBK m.349)', default: 'Aile konutu niteliğindeki taşınmazlarda eşin açık rızası / ortak imzası alınmıştır.' }
    ],
    defaultClauses: [
      'Halen kiracısı olarak kullanmakta olduğum ve yukarıda teslim tarihi belirtilen taşınmazı, hiçbir ihtar, ihbar veya mahkeme hükmüne gerek kalmaksızın belirtilen Kesin Tahliye Tarihinde boş, sağlam, temiz ve eksiksiz olarak Kiraya Verene tahliye edip anahtarlarını teslim edeceğimi serbest irademle kabul ve taahhüt ederim.',
      'Belirtilen tarihte taşınmazı tahliye etmediğim takdirde, 2004 sayılı İcra ve İflas Kanunu m.272 ve 6098 sayılı Türk Borçlar Kanunu m.352/1 hükümleri uyarınca yapılacak doğrudan icra takibi, tahliye, yargılama ve vekâlet masraflarından sorumlu olacağımı kayıtsız ve şartsız beyan ederim.'
    ]
  },
  {
    id: 'depozito_tutanagi',
    code: 'DOC-04',
    title: 'Depozito (Güvence Bedeli) Teslim Tutanağı',
    category: 'Tutanak',
    badge: 'TBK m.342 Emanet',
    icon: 'ph-vault',
    desc: 'Güvence bedelinin (depozito) teslim ve iade maddeleri özelleştirilebilir tutanak.',
    fields: [
      { key: 'depositAmountText', label: 'Alınan Güvence Bedeli (Depozito)', default: '' },
      { key: 'depositHoldType', label: 'Muhafaza / Ödeme Şekli', default: 'TBK m.342 kapsamında güvence bedeli olarak teslim alınmıştır.' }
    ],
    defaultClauses: [
      'Yukarıda tutarı ve cinsi belirtilen güvence bedeli (depozito), TBK m.342 uyarınca kira sözleşmesinden doğabilecek kira, aidat, fatura borçları ile olağan kullanım dışı hasarların teminatı olarak teslim alınmıştır.',
      'Tahliye anında taşınmazın sağlam olarak anahtarlarıyla teslim edilmesi, abonelik/aidat/kira borcu bulunmadığının teyit edilmesi üzerine güvence bedeli Kiracıya iade edilir; varsa belgeli hasar ve ödenmemiş borçlar mahsup edilir.'
    ]
  },
  {
    id: 'anahtar_teslim',
    code: 'DOC-05',
    title: 'Anahtar ve Sayaç Teslim Tutanağı',
    category: 'Tutanak',
    badge: 'Fiili Teslim Kanıtı',
    icon: 'ph-key',
    desc: 'Anahtar adetleri, kumandalar ve elektrik/su/doğalgaz sayaç endeksleri teslim tutanağı.',
    fields: [
      { key: 'keyCount', label: 'Teslim Edilen Anahtar / Kumanda Detayı', default: '2 Adet Çelik Kapı Anahtarı, 2 Adet Bina Giriş Anahtarı/Kumandası, 1 Adet Posta Kutusu Anahtarı' },
      { key: 'meterIndexes', label: 'Teslim Anı Sayaç Endeksleri', default: 'Elektrik: ....... kWh | Su: ....... m³ | Doğalgaz: ....... m³' }
    ],
    defaultClauses: [
      'Yukarıda adedi belirtilen anahtarlar ve giriş kartları/kumandaları Kiracıya eksiksiz ve çalışır durumda fiilen teslim edilmiştir.',
      'Teslim tarihindeki sayaç endeksleri taraflarca birlikte tespit edilmiş olup, bu endekslerden sonraki tüm tüketim ve abonelik işlemleri Kiracıya aittir.'
    ]
  },
  {
    id: 'demirbas_tutanagi',
    code: 'DOC-06',
    title: 'Eşya, Demirbaş ve Taşınmaz Durum Teslim Tutanağı',
    category: 'Tutanak',
    badge: 'TBK m.301 & m.334',
    icon: 'ph-couch',
    desc: 'Eşya seçici ile marka/model girilebilen; kombi, klima, ocak, beyaz eşya, mobilya ve boya durumunu belgeleyen tutanak.',
    fields: [
      { key: 'paintAndFloor', label: 'Boya, Parke ve Doğrama Durumu', default: 'Duvarlar temiz ve boyalı, zemin kaplamaları sağlam, kapı ve pencereler hasarsız.' },
      { key: 'appliancesDetail', label: 'Genel Tesisat ve Ek Notlar', default: 'Elektrik, su, doğalgaz tesisatları ve bataryalar tam, sızıntısız ve çalışır durumdadır.' }
    ],
    defaultClauses: [
      'Taşınmaz içerisinde yer alan ve yukarıdaki envanter tablosunda marka, model, adet ve durumları yazılı tüm eşya ve demirbaşlar taraflarca birlikte kontrol edilerek sağlam ve çalışır vaziyette Kiracıya teslim edilmiştir.',
      'Kiracı, cihaz ve eşyaların periyodik bakımını yaptırmakla ve tahliye sırasında olağan yıpranma dışında teslim aldığı durumda, eksiksiz olarak iade etmekle yükümlüdür.'
    ]
  },
  {
    id: 'kira_makbuzu',
    code: 'DOC-07',
    title: 'Resmî Kira Ödeme ve Tahsilat Makbuzu',
    category: 'Finansal Belge',
    badge: 'Tahsilat Dekontu',
    icon: 'ph-receipt',
    desc: 'Yapılan tam veya kısmi kira ödemesini ve kalan bakiyeyi belgeleyen resmi tahsilat makbuzu.',
    fields: [
      { key: 'receiptPeriod', label: 'İlgili Kira Dönemi', default: '' },
      { key: 'paidAmountText', label: 'Tahsil Edilen Tutar', default: '' },
      { key: 'paymentMethodText', label: 'Ödeme Yöntemi', default: 'Banka Havale / EFT' },
      { key: 'remainingDebtText', label: 'Kalan Dönem Bakiyesi', default: '0 ₺ (Borcu Yoktur)' }
    ],
    defaultClauses: [
      'Yukarıda belirtilen kira dönemine mahsuben gösterilen tutar Kiracıdan tahsil edilmiştir.',
      'İşbu makbuz yalnızca belirtilen dönem ve tahsil edilen tutar için geçerli olup, önceki dönemlere ait olası bakiye alacak hakları saklıdır.'
    ]
  },
  {
    id: 'borc_dokumu',
    code: 'DOC-08',
    title: 'Kira Cari Hesap ve Borç Dökümü Ekstresi',
    category: 'Finansal Belge',
    badge: 'Cari Hesap Özeti',
    icon: 'ph-table',
    desc: 'Kiracının tahakkuk, tahsilat ve kalan bakiye tablosunu içeren özelleştirilebilir resmi ekstre.',
    fields: [
      { key: 'statementNote', label: 'Ekstre Özel Notu', default: 'İşbu cari hesap dökümü kira sözleşmesi kapsamındaki dönem tahakkuk ve tahsilat kayıtlarına göre düzenlenmiştir.' }
    ],
    defaultClauses: [
      'Tabloda yer alan bakiye kira borcunun Kiraya Verenin yukarıda kayıtlı IBAN hesabına açıklama kısmına ilgili kira dönemi yazılarak ödenmesi rica olunur.'
    ]
  },
  {
    id: 'kira_artis_bildirimi',
    code: 'DOC-09',
    title: 'Yeni Dönem Kira Artış Bildirimi Yazısı',
    category: 'Bildirim & İhtar',
    badge: 'TBK m.344 Artış',
    icon: 'ph-trend-up',
    desc: 'Yeni kira döneminde uygulanacak artış oranını ve yeni kira bedelini bildiren düzenlenebilir yazı.',
    fields: [
      { key: 'appliedRate', label: 'Uygulanan Artış Oranı (%)', default: '31.23' },
      { key: 'newRentValue', label: 'Yeni Aylık Kira Bedeli (₺)', default: '' },
      { key: 'effectiveDate', label: 'Yeni Kiranın Geçerlilik Tarihi', default: '' }
    ],
    defaultClauses: [
      'Taraflar arasındaki kira sözleşmesi ve 6098 sayılı TBK m.344 hükmü uyarınca, yeni kira döneminden itibaren geçerli olacak aylık kira bedeli yukarıda belirtilen TÜFE artış oranı uygulanarak güncellenmiştir.',
      'Belirtilen geçerlilik tarihinden itibaren kira ödemelerinin yeni aylık kira bedeli üzerinden Kiraya Verenin IBAN hesabına yatırılmasını bilgilerinize sunarız.'
    ]
  },
  {
    id: 'odeme_hatirlatma',
    code: 'DOC-10',
    title: 'Kira Ödeme Hatırlatma ve Vade Bildirimi',
    category: 'Bildirim & İhtar',
    badge: 'Nezaket Bildirimi',
    icon: 'ph-bell-ringing',
    desc: 'Ödeme günü gelen veya geciken kira borcu için banka/IBAN bilgili yazılı hatırlatma.',
    fields: [
      { key: 'dueAmountText', label: 'Ödenmesi Gereken Kira Tutarı', default: '' }
    ],
    defaultClauses: [
      'Kira sözleşmemiz uyarınca vadesi gelen yukarıdaki kira bedelinin henüz hesaplarımıza yansımadığı görülmüştür.',
      'Ödemenizi yukarıda belirtilen IBAN hesabına açıklama kısmına kira dönemini yazarak gerçekleştirmenizi, ödeme yapıldıysa dekont bilgisini paylaşmanızı rica ederiz.'
    ]
  },
  {
    id: 'ihtarname_taslagi',
    code: 'DOC-11',
    title: 'Temerrüt ve Kira Borcu İhtarname Taslağı',
    category: 'Bildirim & İhtar',
    badge: 'TBK m.315 (30 Gün Süre)',
    icon: 'ph-warning-octagon',
    desc: 'Ödenmeyen kiralar için TBK m.315 uyarınca 30 günlük yasal süre tanıyan düzenlenebilir ihtarname.',
    fields: [
      { key: 'unpaidPeriodsDetail', label: 'Ödenmeyen Kira Dönemleri ve Tutarları', default: '' },
      { key: 'totalDefaultAmount', label: 'Toplam Muaccel Kira Borcu', default: '' },
      { key: 'legalDeadlineDays', label: 'Verilen Yasal Ödeme Süresi', default: '30 (Otuz) Gün (TBK m.315/2)' }
    ],
    defaultClauses: [
      'Taraflar arasında akdedilen kira sözleşmesi uyarınca kiracısı bulunduğunuz taşınmaza ait yukarıda dökümü yazılı kira bedelleri vadesinde ödenmemiş olup muaccel hale gelmiştir.',
      'İşbu ihtarnamenin tarafınıza tebliğinden itibaren 30 (otuz) gün içerisinde toplam muaccel kira borcunu Kiraya Verenin IBAN hesabına ödemeniz; aksi takdirde 6098 sayılı TBK m.315 ve 2004 sayılı İİK hükümleri uyarınca sözleşmenin feshi ile tahliye talepli icra takibi ve dava yoluna başvurulacağı, tüm yargılama giderleri ve vekâlet ücretinin tarafınıza yükletileceği ihtaren bildirilir.'
    ]
  },
  {
    id: 'cikis_teslim_tutanagi',
    code: 'DOC-12',
    title: 'Kiracı Çıkış, Eşya Kontrol ve Anahtar İade Tutanağı',
    category: 'Tutanak',
    badge: 'İbra & Tahliye',
    icon: 'ph-door-open',
    desc: 'Kiracı ayrılırken anahtar ve eşya teslimini, sayaç/fatura kapamasını ve depozito mahsubunu belgeleyen tutanak.',
    fields: [
      { key: 'exitDate', label: 'Fiili Tahliye ve Anahtar İade Tarihi', default: '' },
      { key: 'damageDeduction', label: 'Eşya / Hasar / Fatura Kontrolü ve Depozito Mahsubu', default: 'Taşınmaz ve teslim edilen eşyalar kontrol edilmiş, anahtarlar teslim alınmış ve depozito mahsubu/iadesi yapılmıştır.' }
    ],
    defaultClauses: [
      'Kiracı, yukarıda belirtilen tarihte taşınmazı boşaltarak tüm anahtar, kumanda ve sözleşmeyle teslim edilen eşyaları Kiraya Verene fiilen teslim etmiş; kira sözleşmesi tarafların karşılıklı mutabakatı ile sona ermiştir.',
      'Teslim tarihine kadar olan elektrik, su, doğalgaz faturaları ile bina aidat borçları Kiracıya ait olup, yukarıda belirtilen mahsup dışında tarafların birbirinden başkaca hak ve alacağı kalmamıştır.'
    ]
  },
  {
    id: 'ek_protokol',
    code: 'DOC-13',
    title: 'Kira Sözleşmesi Ek Protokolü',
    category: 'Sözleşme',
    badge: 'TBK m.343 Değişiklik',
    icon: 'ph-files',
    desc: 'Mevcut kira sözleşmesine özel şart, yeni eşya teslimi, tadilat mahsubu veya kefil ekleme protokolü.',
    fields: [
      { key: 'protocolSubject', label: 'Ek Protokol Konusu', default: 'Mevcut kira sözleşmesine tarafların karşılıklı mutabakatı ile yeni özel şartlar eklenmesi.' }
    ],
    defaultClauses: [
      'Taraflar arasında yürürlükte bulunan kira sözleşmesinin ödeme/kullanım şartları yukarıda belirtilen protokol konusu doğrultusunda karşılıklı rıza ile güncellenmiştir.',
      'Ana kira sözleşmesinin işbu ek protokol ile değiştirilmeyen diğer tüm maddeleri aynen yürürlüktedir.',
      'İşbu ek protokol iki nüsha olarak düzenlenmiş ve imza tarihinde yürürlüğe girmiştir.'
    ]
  },
  {
    id: 'yenileme_protokolu',
    code: 'DOC-14',
    title: 'Kira Sözleşmesi Yenileme ve Uzatma Protokolü',
    category: 'Sözleşme',
    badge: 'Yeni Kira Dönemi',
    icon: 'ph-arrows-clockwise',
    desc: 'Yeni kira dönemi kira bedelini ve uzatma şartlarını kayıt altına alan özelleştirilebilir protokol.',
    fields: [
      { key: 'newPeriodRange', label: 'Yenilenen Kira Dönemi', default: '' },
      { key: 'agreedNewRent', label: 'Mutabık Kalınan Yeni Aylık Kira Bedeli', default: '' }
    ],
    defaultClauses: [
      'Taraflar, yukarıda belirtilen yeni kira dönemi için aylık kira bedelinin gösterilen tutar olarak uygulanması konusunda karşılıklı mutabakata varmıştır.',
      'Kira ödemeleri her ay kararlaştırılan ödeme gününde Kiraya Verenin IBAN hesabına yatırılmaya devam edecek olup, ana kira sözleşmesinin diğer tüm hükümleri aynen geçerlidir.'
    ]
  }
];

function formatClauseWithBoldLead(clauseText) {
  const safe = String(clauseText || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const colonIdx = safe.indexOf(':');
  if (colonIdx > 0 && colonIdx < 85) {
    return `<strong>${safe.slice(0, colonIdx + 1)}</strong>${safe.slice(colonIdx + 1)}`;
  }
  return safe;
}

function buildLegalDocumentHtml(docType, prop, tenant, owner, customFields, ledgerSummary, customClauses = null, extraOptions = {}) {
  const docMeta = RENTORA_DOC_CATALOG.find(d => d.id === docType) || RENTORA_DOC_CATALOG[0];
  const todayStr = new Date().toLocaleDateString('tr-TR');
  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const propName = prop ? prop.name : '................................................';
  const propAddress = prop ? `${prop.address || ''} ${prop.neighborhood || ''} ${prop.district || ''}/${prop.city || ''}`.trim() : '................................................';
  const propTapu = prop ? (prop.deedInfo || 'Ada/Parsel/Bağımsız Bölüm: Belirtilmedi') : '........................';
  const propSpecs = prop ? `${prop.type || 'Konut'} | Brüt: ${prop.grossM2 || '-'} m² / Net: ${prop.netM2 || '-'} m² | Oda: ${prop.rooms || '-'}` : '........................';

  const ownerName = (owner && owner.name) ? owner.name : '................................................';
  const ownerIdentity = (owner && owner.identity) ? owner.identity : '.........................';
  const ownerPhone = (owner && owner.phone) ? owner.phone : '.........................';
  const ownerAddress = (owner && owner.address) ? owner.address : '................................................';
  const ownerBank = (owner && owner.bank) ? owner.bank : '.........................';
  const ownerIban = (owner && owner.iban) ? owner.iban : 'TR......................................................';

  const tenantName = tenant ? tenant.name : (prop && prop.tenantName ? prop.tenantName : '................................................');
  const tenantIdentity = tenant ? (tenant.identity || '.........................') : '.........................';
  const tenantPhone = tenant ? (tenant.phone || '.........................') : (prop && prop.tenantPhone ? prop.tenantPhone : '.........................');
  const tenantEmail = tenant ? (tenant.email || '-') : '-';
  const tenantAddress = tenant ? (tenant.noticeAddress || propAddress) : propAddress;
  const rentAmount = tenant ? Number(tenant.rentAmount || 0) : (prop ? Number(prop.rentAmount || 0) : 0);
  const dueDay = tenant ? (tenant.dueDay || 5) : (prop ? (prop.dueDay || 5) : 5);
  const contractStartRaw = tenant ? (tenant.contractStart || '') : (prop ? (prop.contractStart || '') : '');
  const contractEndRaw = tenant ? (tenant.contractEnd || '') : (prop ? (prop.contractEnd || '') : '');
  const fmtIsoTR = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d);
  const contractStart = fmtIsoTR(contractStartRaw);
  const contractEnd = fmtIsoTR(contractEndRaw);
  const depositVal = tenant ? (tenant.depositAmount || 0) : (prop ? (prop.depositAmount || 0) : 0);

  const fmtTL = (n) => (Number(n) || 0).toLocaleString('tr-TR') + ' TL';

  const activeClauses = Array.isArray(customClauses) && customClauses.length > 0
    ? customClauses.filter(c => String(c || '').trim().length > 0)
    : (docMeta.defaultClauses || []);

  const furnishedItems = Array.isArray(extraOptions?.furnishedItems)
    ? extraOptions.furnishedItems.filter(it => it && String(it.name || '').trim().length > 0)
    : [];

  const isLeaseContract = docType === 'konut_sozlesme' || docType === 'esyali_konut_sozlesme' || docType === 'isyeri_sozlesme';
  const supportsInventoryTable = isLeaseContract || docType === 'demirbas_tutanagi' || docType === 'cikis_teslim_tutanagi' || docType === 'ek_protokol';
  const showFurnitureSection = supportsInventoryTable && (docType === 'esyali_konut_sozlesme' || furnishedItems.length > 0);

  const docTitleText = (extraOptions && extraOptions.customTitle)
    ? extraOptions.customTitle
    : (docType === 'esyali_konut_sozlesme' ? 'EŞYALI KONUT KİRA SÖZLEŞMESİ VE DEMİRBAŞ TESLİM TUTANAĞI' : docMeta.title.toUpperCase());

  const headerHtml = `
    <div class="legal-doc-header">
      <div class="ld-brand">
        <strong>RENTORA BELGE & SÖZLEŞME MERKEZİ</strong>
        <span>Belge Kodu: ${esc(docMeta.code)} • Mevzuat Dayanağı: ${esc(docMeta.badge)}</span>
      </div>
      <div class="ld-date">
        <strong>Düzenleme Tarihi:</strong> ${esc(todayStr)}<br/>
        <span>6098 S. TBK / 6100 S. HMK Uyumlu</span>
      </div>
    </div>
    <h1 class="legal-doc-title">${esc(docTitleText)}</h1>
  `;

  const partiesTableHtml = `
    <div class="ld-section-title">I. TARAFLAR VE TAŞINMAZ BİLGİLERİ</div>
    <table class="ld-table">
      <tr>
        <th width="28%">KİRAYA VEREN (MÜLK SAHİBİ)</th>
        <td><strong>${esc(ownerName)}</strong> (T.C./VKN: ${esc(ownerIdentity)})<br/>Tel: ${esc(ownerPhone)} • Adres: ${esc(ownerAddress)}</td>
      </tr>
      <tr>
        <th>KİRACI</th>
        <td><strong>${esc(tenantName)}</strong> (T.C./VKN: ${esc(tenantIdentity)})<br/>Tel: ${esc(tenantPhone)} • E-Posta: ${esc(tenantEmail)}<br/>Tebligat Adresi: ${esc(tenantAddress)}</td>
      </tr>
      <tr>
        <th>KİRALANAN TAŞINMAZ</th>
        <td><strong>${esc(propName)}</strong> (${esc(propSpecs)})<br/>Adres: ${esc(propAddress)}<br/>Tapu / Bağımsız Bölüm: ${esc(propTapu)}</td>
      </tr>
      <tr>
        <th>ÖDEME HESABI (IBAN)</th>
        <td>${esc(ownerBank)} — <strong>${esc(ownerIban)}</strong> (Alıcı: ${esc(ownerName)})</td>
      </tr>
    </table>
  `;

  const totalPieceCount = furnishedItems.reduce((sum, it) => sum + Math.max(1, Number(it.qty || 1)), 0);
  const furnishedTableHtml = showFurnitureSection
    ? `
      <div class="ld-section-title">III. TESLİM EDİLEN EŞYA VE DEMİRBAŞ ENVANTER LİSTESİ (${furnishedItems.length} Kalem / ${totalPieceCount} Adet)</div>
      <table class="ld-table ld-furniture-table">
        <thead>
          <tr>
            <th width="7%">Sıra</th>
            <th width="28%">Eşya / Cihaz / Mobilya Cinsi</th>
            <th width="36%">Marka / Model / Seri veya Özellik</th>
            <th width="10%">Adet</th>
            <th width="19%">Teslim Durumu</th>
          </tr>
        </thead>
        <tbody>
          ${furnishedItems.length > 0
            ? furnishedItems.map((it, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td><strong>${esc(it.name)}</strong></td>
                  <td>${esc(it.brandModel || 'Belirtilmedi')}</td>
                  <td>${esc(Math.max(1, Number(it.qty || 1)))} Adet</td>
                  <td>${esc(it.condition || 'Sağlam & Çalışır')}</td>
                </tr>
              `).join('')
            : `
                <tr>
                  <td>1</td>
                  <td><strong>....................................</strong></td>
                  <td>Marka / Model: ....................................</td>
                  <td>1 Adet</td>
                  <td>Sağlam & Çalışır</td>
                </tr>
              `}
        </tbody>
      </table>
    `
    : '';

  const clausesRoman = showFurnitureSection ? 'IV' : 'III';
  const clausesBlockHtml = activeClauses.length > 0
    ? `
      <div class="ld-section-title">${isLeaseContract ? `${clausesRoman}. GENEL VE ÖZEL SÖZLEŞME MADDELERİ` : `${clausesRoman}. HÜKÜMLER, BEYANLAR VE ÖZEL MADDELER`}</div>
      <ol class="ld-clauses">
        ${activeClauses.map(cl => `<li>${formatClauseWithBoldLead(cl)}</li>`).join('')}
      </ol>
    `
    : '';

  let bodyContent = '';

  if (isLeaseContract) {
    const isCommercial = docType === 'isyeri_sozlesme';
    const isFurnished = docType === 'esyali_konut_sozlesme';
    const fixturesVal = (customFields && customFields.fixturesList)
      ? customFields.fixturesList
      : (prop?.fixtures || 'Kombi, Ankastre Set, Kapı ve Tesisatlar sağlam ve çalışır vaziyette.');
    const rentalNatureLabel = isCommercial
      ? 'Çatılı Ticari İşyeri'
      : (isFurnished || furnishedItems.length > 0
          ? `Eşyalı Konut (Envanterdeki ${furnishedItems.length} Kalem / ${totalPieceCount} Adet Eşya Dahil)`
          : 'Konut (Mesken)');

    bodyContent = `
      ${partiesTableHtml}
      <div class="ld-section-title">II. TEMEL KİRA VE SÖZLEŞME ŞARTLARI</div>
      <table class="ld-table">
        <tr>
          <th width="28%">Sözleşme Niteliği</th>
          <td><strong>${esc(rentalNatureLabel)}</strong></td>
        </tr>
        <tr>
          <th>Sözleşme Başlangıç / Bitiş</th>
          <td>Başlangıç: <strong>${esc(contractStart || '..../..../202..')}</strong> — Bitiş: <strong>${esc(contractEnd || '..../..../202..')}</strong> (1 Yıl)</td>
        </tr>
        <tr>
          <th>Aylık Kira Bedeli</th>
          <td><strong>${esc(fmtTL(rentAmount))}</strong> ${isCommercial ? '(Net / Stopaj Hariç)' : '(Net)'} — Yıllık Toplam: <strong>${esc(fmtTL(rentAmount * 12))}</strong></td>
        </tr>
        <tr>
          <th>Ödeme Günü ve Şekli</th>
          <td>Her ayın en geç <strong>${esc(dueDay)}. günü</strong> akşamına kadar Kiraya Verenin yukarıdaki IBAN hesabına yatırılır.</td>
        </tr>
        <tr>
          <th>Güvence Bedeli (Depozito)</th>
          <td><strong>${esc(fmtTL(depositVal))}</strong></td>
        </tr>
        <tr>
          <th>Kullanım Amacı</th>
          <td>${esc((customFields && (customFields.usePurpose || customFields.commercialActivity)) || rentalNatureLabel)}</td>
        </tr>
        <tr>
          <th>Sabit Demirbaş & Teslim Notu</th>
          <td>${esc(fixturesVal)}</td>
        </tr>
      </table>
      ${furnishedTableHtml}
      ${clausesBlockHtml}
    `;
  } else if (docType === 'tahliye_taahhutnamesi') {
    bodyContent = `
      <div class="ld-warning-box no-print">
        <strong>TBK m.352/1 GEÇERLİLİK HATIRLATMASI (Yazıcıda Çıkmaz):</strong> Yazılı tahliye taahhütnamesinin kiralananın fiilen tesliminden sonraki bir tarihte düzenlenmiş olması ve belirli bir tahliye tarihi içermesi önerilir.
      </div>
      ${partiesTableHtml}
      <div class="ld-section-title">II. TESLİM VE TAAHHÜT TARİHLERİ</div>
      <table class="ld-table">
        <tr>
          <th width="35%">Kiralananın Fiili Teslim Tarihi</th>
          <td><strong>${esc((customFields && customFields.deliveryConfirmDate) || contractStart || '..../..../202..')}</strong></td>
        </tr>
        <tr>
          <th>Taahhütname Düzenleme (İmza) Tarihi</th>
          <td><strong>${esc((customFields && customFields.commitmentSignDate) || todayStr)}</strong></td>
        </tr>
        <tr>
          <th>Taahhüt Edilen Kesin Tahliye Tarihi</th>
          <td><strong>${esc((customFields && customFields.evacuationDate) || contractEnd || '..../..../202..')}</strong></td>
        </tr>
        <tr>
          <th>Aile Konutu / Eş Rızası Notu</th>
          <td>${esc((customFields && customFields.spouseNotice) || 'Aile konutu ise eşin de imzası alınmalıdır.')}</td>
        </tr>
      </table>
      ${clausesBlockHtml}
    `;
  } else if (docType === 'borc_dokumu') {
    const rowsHtml = (ledgerSummary && ledgerSummary.rows && ledgerSummary.rows.length > 0)
      ? ledgerSummary.rows.map(r => `
          <tr>
            <td>${esc(r.periodTitle)}</td>
            <td>${esc(fmtTL(r.expected))}</td>
            <td>${esc(fmtTL(r.paid))}</td>
            <td><strong>${esc(fmtTL(r.remaining))}</strong></td>
            <td>${esc(r.statusLabel)}</td>
          </tr>
        `).join('')
      : `<tr><td colspan="5">Kayıtlı dönem tahakkuku bulunamadı.</td></tr>`;

    bodyContent = `
      ${partiesTableHtml}
      <div class="ld-section-title">II. DÖNEMSEL KİRA TAHAKKUK VE TAHSİLAT TABLOSU</div>
      <table class="ld-table">
        <thead>
          <tr>
            <th>Kira Dönemi</th>
            <th>Tahakkuk Eden</th>
            <th>Tahsil Edilen</th>
            <th>Kalan Borç</th>
            <th>Durum</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="ld-total-band">
        <span>TOPLAM MUACCEL KALAN KİRA BORCU:</span>
        <strong>${esc(fmtTL(ledgerSummary ? ledgerSummary.totalDebt : 0))}</strong>
      </div>
      ${(customFields && customFields.statementNote) ? `<p class="ld-paragraph">${esc(customFields.statementNote)}</p>` : ''}
      ${clausesBlockHtml}
    `;
  } else if (docType === 'ihtarname_taslagi') {
    bodyContent = `
      ${partiesTableHtml}
      <div class="ld-section-title">II. İHTAR KONUSU BORÇ VE YASAL ÖDEME SÜRESİ</div>
      <table class="ld-table">
        <tr>
          <th width="32%">Ödenmeyen Kira Dönemleri</th>
          <td><strong>${esc((customFields && customFields.unpaidPeriodsDetail) || (ledgerSummary ? ledgerSummary.unpaidText : 'İlgili kira dönemleri'))}</strong></td>
        </tr>
        <tr>
          <th>Toplam Muaccel Kira Borcu</th>
          <td><strong>${esc((customFields && customFields.totalDefaultAmount) || fmtTL(ledgerSummary ? ledgerSummary.totalDebt : rentAmount))}</strong></td>
        </tr>
        <tr>
          <th>Verilen Yasal Ödeme Süresi</th>
          <td><strong>${esc((customFields && customFields.legalDeadlineDays) || '30 (Otuz) Gün (TBK m.315/2)')}</strong></td>
        </tr>
      </table>
      ${clausesBlockHtml}
    `;
  } else {
    const customRows = (docMeta.fields || []).map(f => `
      <tr>
        <th width="32%">${esc(f.label)}</th>
        <td>${esc((customFields && customFields[f.key]) ? customFields[f.key] : (f.default || '-'))}</td>
      </tr>
    `).join('');

    bodyContent = `
      ${partiesTableHtml}
      <div class="ld-section-title">II. BELGE DETAYLARI</div>
      <table class="ld-table">
        <tr>
          <th width="32%">Güncel Kira & Ödeme Günü</th>
          <td>Aylık Kira: <strong>${esc(fmtTL(rentAmount))}</strong> • Ödeme Günü: Her ayın <strong>${esc(dueDay)}. günü</strong></td>
        </tr>
        <tr>
          <th>Sözleşme Dönemi & Depozito</th>
          <td>${esc(contractStart || '-')} / ${esc(contractEnd || '-')} • Güvence Bedeli (Depozito): ${esc(fmtTL(depositVal))}</td>
        </tr>
        ${customRows}
      </table>
      ${furnishedTableHtml}
      ${clausesBlockHtml}
    `;
  }

  const guarantorBoxHtml = (extraOptions && extraOptions.includeGuarantor)
    ? `
      <div class="ld-sig-box">
        <strong>MÜTESELSİL KEFİL (TBK m.583)</strong>
        <span>${esc(extraOptions.guarantorName || 'Ad Soyad / T.C. / El Yazısı Beyan')}</span>
        <div class="ld-sig-space">İmza</div>
      </div>
    `
    : '';

  const sigColsStyle = (extraOptions && extraOptions.includeGuarantor)
    ? 'style="grid-template-columns: repeat(3, 1fr);"'
    : '';

  const signaturesHtml = `
    <div class="ld-signatures" ${sigColsStyle}>
      <div class="ld-sig-box">
        <strong>KİRAYA VEREN (MÜLK SAHİBİ)</strong>
        <span>${esc(ownerName)}</span>
        <div class="ld-sig-space">İmza</div>
      </div>
      <div class="ld-sig-box">
        <strong>KİRACI</strong>
        <span>${esc(tenantName)}</span>
        <div class="ld-sig-space">İmza</div>
      </div>
      ${guarantorBoxHtml}
    </div>
  `;

  return `
    <div class="legal-document-sheet">
      ${headerHtml}
      ${bodyContent}
      ${signaturesHtml}
    </div>
  `;
}
