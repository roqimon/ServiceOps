import os

PAGES_DIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"
os.makedirs(PAGES_DIR, exist_ok=True)

# PAGE 11: DATA UNIT
page_11 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 3: DATA UNIT</div>
    <h2>Data Unit: Direktori 129 Unit Cabang &amp; Radar Batas Garansi</h2>
  </div>

  <p class="lead">
    Direktori master unit operasional cabang Palembang yang menyajikan informasi nomor seri, nomor equipment SAP, pelanggan pemilik, jam kerja (HM), dan status garansi pabrik secara komprehensif.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 6: DATA UNIT &bull; DIREKTORI 129 UNIT, NOMOR EQUIPMENT SAP &amp; STATUS GARANSI PABRIK</span>
      <span>RUTE: /units</span>
    </div>
    <img src="{img_data_unit}" alt="Data Unit ServiceOps" style="height: 235px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Direktori 129 Unit Cabang</strong>
      <p>Basis data master seluruh equipment:</p>
      <ul>
        <li><strong>Identitas Alat:</strong> Equipment SAP, Serial Number, Model, dan Pelanggan.</li>
        <li><strong>Parameter Lapangan:</strong> Jam operasi (HM) riil terkini dan lokasi kerja unit.</li>
        <li>Pencarian instan nomor seri atau nama customer.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Pemantau Batas Garansi &amp; Badge</strong>
      <p>Proteksi masa garansi purna-jual:</p>
      <ul>
        <li>Kolom tanggal delivery dan tanggal akhir garansi.</li>
        <li><strong>Badge Status Visual:</strong> Membedakan secara tegas unit berstatus <span class="badge badge-green">Garansi Aktif</span> vs <span class="badge badge-gray">Garansi Berakhir</span>.</li>
        <li>Early warning 30 hari sebelum batas kedaluwarsa.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Bilah Aksi Cepat &amp; Ekspor Data</strong>
      <p>Kemudahan tindak lanjut teknis:</p>
      <ul>
        <li><strong>Buat Plan Servis:</strong> Tombol pintas di setiap baris unit untuk langsung menyusun jadwal pemeliharaan.</li>
        <li><strong>Riwayat Servis:</strong> Audit trail pengerjaan sebelumnya.</li>
        <li><strong>Ekspor Excel:</strong> Unduh database unit cabang.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Single Source of Master Equipment Cabang</strong>
      <p>
        Terhubung langsung dengan hasil ekstraksi SAP <code>EXPORTPS.XLSX</code>, menjamin keseragaman data alat antara tim servis, logistik gudang, dan sales consultant di cabang Palembang tanpa risiko duplikasi catatan.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Radar Deteksi Dini Batas Garansi Pabrik</strong>
      <p>
        Menyaring secara otomatis unit-unit yang masa garansinya tersisa kurang dari 30 hari sehingga servis purna-jual perdana (FGC) dapat dijadwalkan tepat waktu sebelum klaim garansi hangus.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (MANAJEMEN MASTER UNIT DI /UNITS)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Akses Menu</strong>
        <p>Buka menu <code>/units</code> untuk meninjau seluruh direktori 129 unit operasional cabang Palembang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Cari Equipment</strong>
        <p>Gunakan kotak pencarian cepat untuk melacak unit berdasarkan Equipment SAP, Serial Number, atau Customer.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Saring Garansi</strong>
        <p>Filter kolom garansi guna mengidentifikasi unit baru yang mendekati ambang batas akhir masa garansi.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Aksi Buat Plan</strong>
        <p>Klik tombol aksi pada baris unit untuk langsung membentuk jadwal servis baru dengan data pre-filled.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Menjamin validitas dan keseragaman data seluruh unit di cabang Palembang, menghilangkan duplikasi catatan manual antar departemen, mempermudah audit operasional equipment, dan mengamankan klaim purna-jual unit pelanggan.
    </p>
  </div>
</div>
"""

# PAGE 12: SPARE PART CUST DASHBOARD
page_12 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 4: KEBUTUHAN SPARE PART (TAB 1)</div>
    <h2>Manajemen Spare Part: Dasbor Kesiapan Material &amp; List per Customer</h2>
  </div>

  <p class="lead">
    Pemantauan kesiapan paket spare part per unit kerja pelanggan yang terintegrasi langsung dengan tanggal jatuh tempo servis dan status pemenuhan fisik di gudang cabang.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 7: KEBUTUHAN SPARE PART &bull; 4 KARTU METRIK KESIAPAN MATERIAL &amp; LIST PER CUSTOMER</span>
      <span>RUTE: /parts (Tab List per Customer)</span>
    </div>
    <img src="{img_parts_cust_dash}" alt="Kebutuhan Spare Part Dasbor" style="height: 235px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. 4 Kartu Metrik Kesiapan Material</strong>
      <p>Indikator logistik real-time cabang:</p>
      <ul>
        <li><strong>Unit Butuh Part (46):</strong> Total unit rencana aktif.</li>
        <li><strong>Part Siap (0% Ready):</strong> Rasio material komplit.</li>
        <li><strong>Tunggu Part (67):</strong> Unit dalam antrean pengadaan.</li>
        <li><strong>Overdue Kritis (21):</strong> Unit tertunda butuh part.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Tab Ganda: Cust vs Part Number</strong>
      <p>Dua sudut pandang logistik terpadu:</p>
      <ul>
        <li><strong>List per Customer:</strong> Fokus operasional alokasi paket spare part per unit pengerjaan di lapangan.</li>
        <li><strong>List per Part Number:</strong> Fokus manajerial konsolidasi total kebutuhan fisik per item material gudang.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Filter Periode &amp; Customer Cerdas</strong>
      <p>Kemudahan penyaringan terarah:</p>
      <ul>
        <li>Filter rentang bulan pelaksanaan servis.</li>
        <li>Pencarian spesifik berdasarkan nama pelanggan.</li>
        <li>Pengelompokan baris data per customer untuk memudahkan penyiapan paket barang secara kolektif.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Visibilitas Terintegrasi Servis &amp; Material</strong>
      <p>
        Setiap baris jadwal servis unit langsung memperlihatkan detail paket spare part yang dibutuhkan tanpa perlu membuka katalog fisik atau aplikasi terpisah, mempercepat verifikasi kesiapan barang oleh LIS.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Early Warning Status Material Cabang</strong>
      <p>
        Warna status visual memudahkan tim gudang mendeteksi unit yang jadwal servisnya mendekat (H-7) namun barangnya belum siap, sehingga tindakan mutasi darurat atau follow-up HO dapat segera dieksekusi.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (VERIFIKASI LOGISTIK DI LIST PER CUST)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Tinjau Metrik</strong>
        <p>Buka <code>/parts</code>, evaluasi 4 kartu metrik kesiapan untuk mengidentifikasi tingkat backlog material.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Filter Bulan</strong>
        <p>Pilih bulan berjalan untuk memfokuskan daftar unit yang akan dieksekusi dalam 30 hari ke depan.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Periksa Unit</strong>
        <p>Tinjau rincian kebutuhan spare part per unit kerja pelanggan dan bandingkan dengan ketersediaan fisik gudang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Koordinasi Harian</strong>
        <p>Laporkan unit berstatus Tunggu Part pada daily standup agar jadwal keberangkatan teknisi dapat diselaraskan.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Mencegah keberangkatan teknisi tanpa kepastian spare part, mengeliminasi risiko pembatalan pekerjaan di lokasi pelanggan, dan memberikan kejelasan alokasi barang per unit kerja bagi tim logistik cabang Palembang.
    </p>
  </div>
</div>
"""

# PAGE 13: SPARE PART BULK & BC
page_13 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; AKSI MASSAL &amp; SINERGI KOMERSIAL</div>
    <h2>Manajemen Spare Part: Bilah Aksi Massal 1-Klik &amp; Sinergi H-30 Business Consultant</h2>
  </div>

  <p class="lead">
    Fitur pembaruan status material secara massal untuk percepatan proses pergudangan serta pengawalan penawaran harga resmi bagi paket servis berbayar oleh Business Consultant.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 8: BILAH AKSI MASSAL 1-KLIK &amp; KESIAPAN PENAWARAN HARGA (H-30 BUSINESS CONSULTANT)</span>
      <span>RUTE: /parts (Bilah Aksi Multi-Select)</span>
    </div>
    <img src="{img_parts_cust_bulk}" alt="Bulk Update Spare Part" style="height: 235px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Kotak Centang Multi-Select</strong>
      <p>Pemilihan unit secara fleksibel:</p>
      <ul>
        <li>Centang kotak pada baris unit individual atau pilih seluruh unit dalam satu customer sekaligus.</li>
        <li>Indikator counter: Menampilkan jumlah unit terpilih yang siap diproses secara serentak.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Bilah Aksi Mengambang (Bulk Bar)</strong>
      <p>Bilah kontrol interaktif bawah layar:</p>
      <ul>
        <li><strong>Set Ready:</strong> 1-klik ubah status menjadi siap.</li>
        <li><strong>Set Partial:</strong> 1-klik tandai kiriman bertahap.</li>
        <li><strong>Set Pending:</strong> Reset status antrean pengadaan.</li>
        <li>Memproses puluhan unit dalam hitungan detik.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Sinergi H-30 Business Consultant</strong>
      <p>Pengawalan komersial servis berbayar:</p>
      <ul>
        <li>Indikator pilar servis non-kontrak berbayar.</li>
        <li>Memberikan waktu 30 hari bagi BC untuk menerbitkan penawaran harga (<em>quotation</em>) resmi.</li>
        <li>Mengunci Purchase Order (PO) sebelum hari-H.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Bilah Pembaruan Status Massal 1-Klik</strong>
      <p>
        Ketika kiriman paket spare part tiba dari kantor pusat, staf logistik (LIS) cukup mencentang unit-unit terkait dan mengklik <code>Set Ready</code>. Puluhan baris data langsung terbarui seketika tanpa perlu mengedit status satu per satu.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Pengawalan Siklus Quotation H-30 oleh BC</strong>
      <p>
        Menghilangkan kendala klasik di mana teknisi sudah siap berangkat namun pelanggan belum menerbitkan PO. Dengan radar H-30, Business Consultant (BC) proaktif mengawal penawaran resmi sehingga persetujuan biaya tuntas sebelum jadwal pengerjaan.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (BULK UPDATE &amp; TINDAK LANJUT BC)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Cek Kiriman Fisik</strong>
        <p>LIS memverifikasi kelengkapan paket spare part yang tiba di area penerimaan gudang cabang Palembang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Centang Massal</strong>
        <p>Buka tab List per Customer, centang kotak multi-select pada baris unit yang barang fisiknya telah lengkap.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Klik Set Ready</strong>
        <p>Klik tombol <em>Set Ready</em> pada bilah aksi mengambang; status seluruh unit seketika berubah hijau.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Kawal PO oleh BC</strong>
        <p>Untuk unit non-kontrak, Business Consultant menerbitkan quotation resmi dan mengonfirmasi terbitnya PO.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Memangkas waktu administrasi gudang dari hitungan jam menjadi hitungan detik, mengamankan pendapatan cabang dari penjualan spare part berbayar, dan memastikan jadwal kerja mekanik berjalan tanpa hambatan administrasi PO.
    </p>
  </div>
</div>
"""

# PAGE 14: SPARE PART LIST PER PN & MRP
page_14 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 4: KEBUTUHAN SPARE PART (TAB 2)</div>
    <h2>Manajemen Spare Part: Konsolidasi Kebutuhan Bulanan List per Part Number &amp; MRP</h2>
  </div>

  <p class="lead">
    Rekapitulasi agregat kebutuhan spare part per nomor komponen (Part Number) untuk perencanaan pengadaan material (MRP), pengelolaan buffer stock gudang, dan pencegahan dead-stock.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 9: TAB LIST PER PART NUMBER &bull; KONSOLIDASI AGREGAT MRP &amp; MONITORING BUFFER STOCK</span>
      <span>RUTE: /parts (Tab List per Part Number)</span>
    </div>
    <img src="{img_parts_pn}" alt="Spare Part List per Part Number" style="height: 235px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Konsolidasi Part Number &amp; Deskripsi</strong>
      <p>Inventarisasi material terstandarisasi:</p>
      <ul>
        <li>Tabel master merangkum nomor part resmi, deskripsi barang, dan kelompok komponen.</li>
        <li>Konsolidasi lintas model unit yang menggunakan part number identik dalam periode kerja sama.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Akumulasi Total Kebutuhan Unit</strong>
      <p>Agregasi kuantitas kebutuhan riil:</p>
      <ul>
        <li>Menghitung otomatis total kuantitas fisik yang dibutuhkan untuk seluruh jadwal servis bulan berjalan.</li>
        <li>Rincian unit pemakai dapat dibuka melalui menu drop-down di samping nomor komponen.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Analisa Stok &amp; Buffer Gudang</strong>
      <p>Pemantauan kesehatan inventori:</p>
      <ul>
        <li>Perbandingan antara kebutuhan servis riil dengan posisi stok fisik di gudang cabang Palembang.</li>
        <li>Identifikasi dini potensi kekurangan (defisit) barang sebelum jadwal pengerjaan tiba.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Logika MRP (Material Requirements Planning) Otomatis</strong>
      <p>
        Platform ServiceOps secara cerdas menjumlahkan kebutuhan part number yang sama dari puluhan unit yang berbeda ke dalam satu angka total bulanan yang akurat, memudahkan LIS menyusun purchase requisition ke kantor pusat.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Mitigasi Dead-Stock &amp; Optimalisasi Modal Kerja</strong>
      <p>
        Pengadaan spare part dilakukan secara presisi berbasis kebutuhan riil jadwal rencana servis, mencegah pembelian berlebih komponen slow-moving yang berisiko mengendap menjadi dead-stock di gudang cabang.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (MANAJEMEN MRP DI LIST PER PN)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Buka List per PN</strong>
        <p>Akses menu Kebutuhan Spare Part dan beralih ke tab <em>📦 List per Part Number</em>.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Proyeksi Bulan</strong>
        <p>Pilih periode bulan depan untuk melihat proyeksi agregat kebutuhan pengadaan spare part gudang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Identifikasi Minus</strong>
        <p>Cermati komponen dengan kebutuhan melebihi stok fisik gudang cabang Palembang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Terbitkan Mutasi</strong>
        <p>LIS menerbitkan dokumen pengajuan mutasi stok atau PO ke kantor pusat pada periode H-30 s/d H-14.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Menjaga ketersediaan buffer stock cabang pada level optimal, mencegah kekurangan material saat lonjakan jadwal servis, dan meminimalkan biaya modal yang tertahan pada dead-stock komponen di gudang cabang Palembang.
    </p>
  </div>
</div>
"""

# PAGE 15: RAW DATA SAP EXPORTPS.XLSX
page_15 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 5: RAW DATA &amp; INTEGRASI SAP</div>
    <h2>Raw Data Integrasi: Dropzone SAP EXPORTPS.XLSX &amp; Form Update Otomatis (&lt;15 Detik)</h2>
  </div>

  <p class="lead">
    Pusat sinkronisasi data master operasional yang memfasilitasi pengunggahan file laporan SAP ZIP24N dan pemetaan data otomatis ke dalam ekosistem ServiceOps dalam waktu kurang dari 15 detik.
  </p>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="screenshot-box" style="margin: 0;">
      <div class="screenshot-header">
        <span>TAMPILAN 10A: DROPZONE SAP EXPORTPS.XLSX</span>
        <span>RUTE: /master</span>
      </div>
      <img src="{img_import_excel}" alt="Dropzone Import Excel" style="height: 195px;" />
    </div>
    <div class="screenshot-box" style="margin: 0;">
      <div class="screenshot-header">
        <span>TAMPILAN 10B: MODAL UPDATE OTOMATIS (&lt;15 DETIK)</span>
        <span>KONFIRMASI PARSING</span>
      </div>
      <img src="{img_form_upload}" alt="Form Update Otomatis" style="height: 195px;" />
    </div>
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Dropzone File EXPORTPS.XLSX</strong>
      <p>Area unggah seret-dan-lepas cerdas:</p>
      <ul>
        <li>Menerima file resmi SAP T-Code ZIP24N: <code>EXPORTPS.XLSX</code>.</li>
        <li>Validasi struktur spreadsheet otomatis tanpa perlu merapikan format kolom manual.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Modal Form Update Otomatis</strong>
      <p>Konfirmasi pemrosesan data instan:</p>
      <ul>
        <li>Pratinjau jumlah baris servis terbaca (contoh: 465 data servis dan 129 unit terdaftar).</li>
        <li>Status pemetaan kolom SAP ke database ServiceOps.</li>
        <li>Tombol eksekusi satu-klik <em>Mulai Update Otomatis</em>.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Riwayat Unggah &amp; Audit Log</strong>
      <p>Transparansi tata kelola data:</p>
      <ul>
        <li>Catatan riwayat pembaruan file sebelumnya.</li>
        <li>Merekam stempel waktu, nama file sumber, total unit terbarui, dan identitas pengguna.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Parsing Engine Cepat (&lt; 15 Detik)</strong>
      <p>
        Algoritma membaca 465 baris data mentah SAP <code>EXPORTPS.XLSX</code> dan memperbarui database seketika tanpa penataan rumus manual yang sebelumnya <strong>memakan waktu berjam-jam sampai berhari-hari</strong> secara konvensional.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Validasi Integritas Data &amp; Auto-Mapping</strong>
      <p>
        Mendeteksi penambahan unit baru, memperbarui jam operasi (HM) alat terkini, serta memetakan model alat ke dalam database Matrix Part untuk menghitung kebutuhan spare part setiap unit secara otomatis.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (PENGKINIAN DATA MENGGUNAKAN EXPORTPS.XLSX)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Unduh SAP</strong>
        <p>Ekstraksi data dari SAP T-Code ZIP24N dan simpan dengan nama resmi <code>EXPORTPS.XLSX</code>.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Drag File</strong>
        <p>Buka menu Raw Data (<code>/master</code>) dan seret file ke dalam area kotak dropzone.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Cek Pratinjau</strong>
        <p>Periksa pratinjau data terbaca pada form modal konfirmasi pembaruan otomatis.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Eksekusi &lt; 15 Detik</strong>
        <p>Klik <em>Mulai Update Otomatis</em>; dalam tempo &lt; 15 detik, seluruh modul cabang langsung siap digunakan.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Menggantikan proses konsolidasi manual yang sebelumnya memakan waktu berjam-jam sampai berhari-hari, menjamin akurasi data master 100%, dan memungkinkan cabang memperbarui rencana servis kapan saja secara mandiri tanpa risiko human error.
    </p>
  </div>
</div>
"""

# PAGE 16: TATA KELOLA RUTIN & FAQ
page_16 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">SOP &bull; TATA KELOLA OPERASIONAL CABANG PALEMBANG</div>
    <h2>Tata Kelola Operasional Rutin Tripartit, Protokol Closing (Done/TECO), &amp; FAQ Solutif</h2>
  </div>

  <p class="lead">
    Pedoman baku rutinitas koordinasi harian dan mingguan antar pemangku kepentingan, tata cara validasi penutupan pekerjaan resmi, serta panduan pemecahan kendala operasional lapangan di cabang Palembang.
  </p>

  <div class="grid-3" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 4.5px 7px;">
      <strong style="color: #1e3a8a; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">🔄 Reschedule Adaptif</strong>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Pergeseran tanggal karena faktor cuaca, izin akses, atau kesiapan site <strong>sangat aman</strong>. Logistik menahan stok spare part di rak staging cabang tanpa merusak rencana agregat bulanan.
      </p>
    </div>

    <div class="card card-info" style="padding: 4.5px 7px;">
      <strong style="color: #1d4ed8; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">💬 Otomasi WhatsApp Terpadu</strong>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Mendukung 2 mode eksekusi: <strong>Mode 1-Klik Siap Kirim (On-Demand)</strong> untuk konfirmasi kasuistis cepat, dan <strong>Mode Otomasi Terjadwal</strong> untuk notifikasi H-7 tanpa beban pengetikan manual.
      </p>
    </div>

    <div class="card card-success" style="padding: 4.5px 7px;">
      <strong style="color: #047857; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">✅ Validasi Closing (Done/TECO)</strong>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Memastikan setiap pekerjaan servis fisik yang telah tuntas di site pelanggan segera divalidasi dengan status resmi <strong>(Done/TECO)</strong>, menutup siklus administrasi pemeliharaan secara akuntabel dan tertib.
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2.5px 0;">🔄 RINGKASAN SIKLUS KOLABORASI HARIAN &amp; MINGGUAN CABANG:</strong>
  <table style="font-size: 7.1pt; margin-bottom: 4px;">
    <thead>
      <tr>
        <th style="width: 24%;">Peran Operasional</th>
        <th style="width: 38%;">Rutinitas Mingguan (Senin / Review)</th>
        <th style="width: 38%;">Operasional Harian (Selasa &ndash; Sabtu)</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>SPV SERVICE (Planner)</strong></td>
        <td>Tarik data SAP <code>EXPORTPS.XLSX</code> &rarr; Filter Urgent &rarr; Review zonasi By Area &rarr; Alokasi teknisi seimbang.</td>
        <td>Kirim pesan WA H-7 &rarr; Briefing teknisi mekanik lapangan &rarr; Validasi pengerjaan tuntas <span class="badge badge-green">(Done/TECO)</span>.</td>
      </tr>
      <tr>
        <td><strong>LIS / COP (Logistik Part)</strong></td>
        <td>Cek <strong>List per PN</strong> (Total Qty) &rarr; Buffer stok gudang cabang &rarr; Terbitkan mutasi spare part ke HO jika minus.</td>
        <td>Buka <strong>List per Cust</strong> &rarr; Siapkan fisik paket spare part &rarr; Ubah status massal <span class="badge badge-green">Ready</span> &rarr; Serah terima spare part.</td>
      </tr>
      <tr>
        <td><strong>BUSINESS CONSULTANT (BC)</strong></td>
        <td>Koordinasi daftar kebutuhan spare part berbayar di pilar H-30 bersama SPV dan LIS.</td>
        <td>Terbitkan penawaran harga resmi (<em>quotation</em>) &rarr; Kawal persetujuan dan penerbitan PO pelanggan sebelum servis.</td>
      </tr>
    </tbody>
  </table>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 4.5px 7px;">
      <strong style="color: #1e3a8a; font-size: 7.4pt; display: block; margin-bottom: 1.5px;">📋 SOP 5 Langkah Penutupan Resmi Status (Done/TECO)</strong>
      <ol style="margin: 0 0 0 12px; padding: 0; font-size: 6.9pt; color: #334155; line-height: 1.28;">
        <li>Teknisi menuntaskan pengerjaan fisik servis dan uji fungsi unit di site.</li>
        <li>Pencatatan Hour Meter (HM) aktual dan pengisian lembar kerja servis.</li>
        <li>Verifikasi administrasi pemakaian spare part oleh tim LIS gudang.</li>
        <li>Approval teknis penyelesaian servis oleh SPV Service di ServiceOps.</li>
        <li>Penutupan status resmi <strong>(Done/TECO)</strong> di ServiceOps dan SAP &le; 24 jam.</li>
      </ol>
    </div>

    <div class="card card-success" style="padding: 4.5px 7px;">
      <strong style="color: #047857; font-size: 7.4pt; display: block; margin-bottom: 1.5px;">📑 Kriteria Validitas Berita Acara Servis Lapangan</strong>
      <ul style="margin: 0 0 0 12px; padding: 0; font-size: 6.9pt; color: #334155; line-height: 1.28;">
        <li>Tanda tangan dan cap resmi PIC operasional pelanggan di lokasi.</li>
        <li>Kesesuaian Serial Number dan Equipment SAP pada fisik alat.</li>
        <li>Pencatatan spare part bekas ganti yang diserahterimakan kembali.</li>
        <li>Foto dokumentasi unit sebelum dan sesudah pelaksanaan servis.</li>
      </ul>
    </div>
  </div>

  <strong style="font-size: 7.6pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">❓ PERTANYAAN SERING DIAJUKAN (FAQ OPERASIONAL CABANG PALEMBANG)</strong>
  <div style="font-size: 6.9pt; line-height: 1.28; color: #334155;">
    <p style="margin: 0 0 2.5px 0;">
      <strong>Q1: Bagaimana ServiceOps memitigasi risiko penolakan klaim garansi servis gratis oleh prinsipal?</strong><br />
      <em>Jawab:</em> Melalui tombol proteksi <em>↺ Gunakan Akhir Warranty</em> di modal plan. SPV Service mengunci jadwal servis sebelum masa garansi 12 bulan habis, memastikan hak klaim garansi cabang sah diterima prinsipal.
    </p>
    <p style="margin: 0 0 2.5px 0;">
      <strong>Q2: Bagaimana peran Business Consultant (BC) mengoptimalkan omset penjualan spare part cabang?</strong><br />
      <em>Jawab:</em> Memanfaatkan radar H-30 pada tab <em>List per Cust</em>. Sistem mengidentifikasi kebutuhan item spare part berbayar 30 hari lebih awal, memberi waktu memadai bagi BC untuk menerbitkan quotation dan mengunci PO pelanggan.
    </p>
    <p style="margin: 0 0 2.5px 0;">
      <strong>Q3: Bagaimana fitur Zonal Dispatch "By Area" mendukung efisiensi biaya operasional cabang Palembang?</strong><br />
      <em>Jawab:</em> Mengelompokkan unit dalam 12 klaster geografis (Muara Enim, Lahat, Sekayu, dll.), memungkinkan SPV menugaskan teknisi dalam satu rangkaian perjalanan dinas terpadu, memangkas biaya transportasi hingga 35%.
    </p>
    <p style="margin: 0 0 2.5px 0;">
      <strong>Q4: Apakah penundaan tanggal servis di site pelanggan akan mengacaukan manajemen stok LIS di gudang?</strong><br />
      <em>Jawab:</em> Tidak. Tim LIS mengelola spare part secara terpadu mengacu pada kebutuhan bulanan di <em>List per PN</em>. Jika terjadi penundaan di site, fisik spare part tetap aman tersimpan di gudang cabang dan siap dieksekusi saat jadwal baru disepakati.
    </p>
    <p style="margin: 0;">
      <strong>Q5: Bagaimana prosedur pembaruan data rutin menggunakan file SAP EXPORTPS.XLSX tanpa merusak jadwal berjalan?</strong><br />
      <em>Jawab:</em> Cukup unggah file <code>EXPORTPS.XLSX</code> ke dropzone <code>/master</code>. Algoritma otomatis menyinkronkan data baru dalam waktu kurang dari 15 detik tanpa menghapus rencana servis yang sedang aktif berjalan.
    </p>
  </div>

  <div style="text-align: center; margin-top: 4px; padding-top: 3px; border-top: 1px solid #cbd5e1; font-size: 6.8pt; color: #64748b; font-weight: 700;">
    STANDAR OPERASIONAL PROSEDUR SERVICEOPS &bull; PT BINA PERTIWI CABANG PALEMBANG
  </div>
</div>
"""

with open(os.path.join(PAGES_DIR, "page_11_data_unit.html"), "w", encoding="utf-8") as f:
    f.write(page_11.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_12_spare_part_cust.html"), "w", encoding="utf-8") as f:
    f.write(page_12.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_13_spare_part_bulk_bc.html"), "w", encoding="utf-8") as f:
    f.write(page_13.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_14_spare_part_pn_mrp.html"), "w", encoding="utf-8") as f:
    f.write(page_14.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_15_raw_data_sap.html"), "w", encoding="utf-8") as f:
    f.write(page_15.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_16_rutinitas_teco_faq.html"), "w", encoding="utf-8") as f:
    f.write(page_16.strip() + "\n")

print("Pages 11, 12, 13, 14, 15, 16 written successfully.")
