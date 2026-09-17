import os

PAGES_DIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"
os.makedirs(PAGES_DIR, exist_ok=True)

# PAGE 02: AKAR MASALAH & TARGET
page_02 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANALISA OPERASIONAL CABANG &bull; DIAGNOSTIK KERJA</div>
    <h2>Evaluasi Akar Masalah &amp; Kerangka Target Transformasi Operasional</h2>
  </div>

  <p class="lead">
    Identifikasi tantangan koordinasi historis di lingkungan operasional cabang Palembang yang mendasari perlunya implementasi platform ServiceOps untuk menyelaraskan jadwal servis unit dan ketersediaan spare part.
  </p>

  <div class="grid-2">
    <div class="card card-alert" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #b91c1c; font-size: 8pt;">🚨 1. Visibilitas Jadwal Servis &amp; Part Terfragmentasi</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Historis:</strong> SPV Service menyusun jadwal kunjungan perawatan berkala pada lembar kerja mandiri, sementara tim logistik (LIS) baru menerima daftar permintaan spare part beberapa hari sebelum teknisi berangkat ke site pelanggan.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Dampak Operasional:</strong> Teknisi tiba di lokasi namun pekerjaan tertunda akibat ketiadaan spare part di gudang cabang, menimbulkan keluhan pelanggan atas unit breakdown.
      </p>
      <p style="font-size: 7.1pt; color: #1e3a8a; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Dasbor kalender dan jadwal rencana terintegrasi yang memperlihatkan rencana servis beserta status kesiapan spare part secara real-time antar divisi.
      </p>
    </div>

    <div class="card card-warning" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #b45309; font-size: 8pt;">⚠️ 2. Keterlambatan Penerbitan Quotation Pelanggan</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Historis:</strong> Kebutuhan servis berkala berbayar (non-kontrak) terlambat dikomunikasikan kepada Business Consultant (BC), sehingga pelanggan belum menerima penawaran biaya resmi hingga mendekati jadwal.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Dampak Operasional:</strong> Purchase Order (PO) pelanggan belum terbit saat jatuh tempo pemeliharaan, menyebabkan unit menunda servis dan melewati ambang batas jam operasi aman.
      </p>
      <p style="font-size: 7.1pt; color: #1e3a8a; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Notifikasi peringatan dini H-30 otomatis agar Business Consultant (BC) dapat menerbitkan quotation resmi jauh hari sebelum hari-H eksekusi.
      </p>
    </div>

    <div class="card card-alert" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #b91c1c; font-size: 8pt;">🚨 3. Penugasan Teknisi &amp; Komunikasi Lapangan Informal</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Historis:</strong> Koordinasi keberangkatan teknisi dan pemberitahuan jadwal servis ke pelanggan hanya dilakukan melalui pesan instan tanpa format baku dan tanpa integrasi database resmi.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Dampak Operasional:</strong> Tidak ada jejak audit resmi mengenai konfirmasi kesiapan unit di site pelanggan dan status akhir pengerjaan fisik sering tidak tercatat rapi.
      </p>
      <p style="font-size: 7.1pt; color: #1e3a8a; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Modul penugasan teknisi terpusat dengan generator template WhatsApp otomatis satu-klik yang memuat nomor unit, lokasi, dan rincian pekerjaan.
      </p>
    </div>

    <div class="card card-warning" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #b45309; font-size: 8pt;">⚠️ 4. Estimasi Kebutuhan Spare Part Tanpa Agregasi Bulanan</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Historis:</strong> Pengecekan ketersediaan material dilakukan parsial per unit pesanan tanpa proyeksi agregat total kebutuhan spare part bulanan di tingkat gudang cabang Palembang.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Dampak Operasional:</strong> Terjadi perebutan alokasi spare part yang sama antar unit dan keterlambatan pengajuan buffer stock untuk komponen fast-moving ke kantor pusat.
      </p>
      <p style="font-size: 7.1pt; color: #1e3a8a; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Arsitektur tab ganda List per PN (rekapitulasi agregat kebutuhan spare part bulanan) dan List per Cust (alokasi spare part spesifik per unit kerja).
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 5px 0 2.5px 0;">🎯 4 TARGET KUANTITATIF TRANSFORMASI OPERASIONAL CABANG PALEMBANG</strong>
  <div class="grid-4" style="margin-bottom: 5px;">
    <div class="card" style="text-align: center; padding: 5px 4px; border-top: 3px solid #16a34a;">
      <div style="font-size: 11pt; font-weight: 900; color: #15803d; line-height: 1.1;">0 Kasus</div>
      <div style="font-size: 7pt; font-weight: 700; color: #0f172a;">Servis Batal Karena Part Kosong</div>
      <div style="font-size: 6.7pt; color: #64748b;">Verifikasi fisik H-7 wajib status Ready</div>
    </div>
    <div class="card" style="text-align: center; padding: 5px 4px; border-top: 3px solid #2563eb;">
      <div style="font-size: 11pt; font-weight: 900; color: #1d4ed8; line-height: 1.1;">H-30 Hari</div>
      <div style="font-size: 7pt; font-weight: 700; color: #0f172a;">Quotation BC Terbit ke Pelanggan</div>
      <div style="font-size: 6.7pt; color: #64748b;">PO pelanggan terbit sebelum hari-H</div>
    </div>
    <div class="card" style="text-align: center; padding: 5px 4px; border-top: 3px solid #0891b2;">
      <div style="font-size: 11pt; font-weight: 900; color: #0e7490; line-height: 1.1;">100% Klaster</div>
      <div style="font-size: 7pt; font-weight: 700; color: #0f172a;">Rute Berbasis 12 Zona Wilayah</div>
      <div style="font-size: 6.7pt; color: #64748b;">Menghemat biaya dinas hingga 35%</div>
    </div>
    <div class="card" style="text-align: center; padding: 5px 4px; border-top: 3px solid #7c3aed;">
      <div style="font-size: 11pt; font-weight: 900; color: #6d28d9; line-height: 1.1;">(Done/TECO)</div>
      <div style="font-size: 7pt; font-weight: 700; color: #0f172a;">Validasi Penyelesaian Tuntas</div>
      <div style="font-size: 6.7pt; color: #64748b;">Tertib administrasi tanpa tugas tertunda</div>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 5px 0 2.5px 0;">📊 MATRIKS SASARAN KINERJA &amp; INDIKATOR UTAMA (KPI) OPERASIONAL CABANG PALEMBANG</strong>
  <table style="font-size: 7.1pt; margin-bottom: 5px;">
    <thead>
      <tr>
        <th style="width: 20%;">Parameter Kinerja</th>
        <th style="width: 25%;">Baseline Sebelum ServiceOps</th>
        <th style="width: 22%;">Target Standar ServiceOps</th>
        <th style="width: 15%;">Penanggung Jawab</th>
        <th style="width: 18%;">Mekanisme Kontrol</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Kepatuhan Servis (On-Time)</strong></td>
        <td>68% unit patuh jadwal aman</td>
        <td><strong>&ge; 95% On-Track</strong></td>
        <td>SPV Service</td>
        <td>Dasbor Makro &amp; Radar Alert</td>
      </tr>
      <tr>
        <td><strong>Kesiapan Part (Ready Rate)</strong></td>
        <td>72% siap saat H-7 keberangkatan</td>
        <td><strong>100% Ready di H-7</strong></td>
        <td>Logistik (LIS/COP)</td>
        <td>Tab List per Cust &amp; List per PN</td>
      </tr>
      <tr>
        <td><strong>Penerbitan Quotation BC</strong></td>
        <td>H-5 (sering terlambat PO)</td>
        <td><strong>H-30 Proaktif</strong></td>
        <td>Business Consultant</td>
        <td>Radar H-30 &amp; Rekap Non-Kontrak</td>
      </tr>
      <tr>
        <td><strong>Efisiensi Biaya Transport</strong></td>
        <td>Rute dinas terpisah-pisah</td>
        <td><strong>Hemat hingga 35%</strong></td>
        <td>SPV Service</td>
        <td>Klasterisasi Modul By Area</td>
      </tr>
      <tr>
        <td><strong>Administrasi Closing Servis</strong></td>
        <td>Tugas tertunda mengendap berminggu</td>
        <td><strong>100% (Done/TECO) &le; 24 Jam</strong></td>
        <td>SPV Service &amp; Admin</td>
        <td>Validasi Form Closing Sistem</td>
      </tr>
      <tr>
        <td><strong>Waktu Konsolidasi Bulanan</strong></td>
        <td>Berjam-jam sampai berhari-hari</td>
        <td><strong>Kurang dari 15 detik</strong></td>
        <td>Admin Cabang</td>
        <td>Ingestion SAP <code>EXPORTPS.XLSX</code></td>
      </tr>
    </tbody>
  </table>

  <div class="card card-callout" style="padding: 5.5px 9px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 1.5px;">📋 DISIPLIN EKSEKUSI OPERASIONAL CABANG PALEMBANG:</strong>
    <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Keberhasilan pencapaian seluruh target kuantitatif di atas mensyaratkan kolaborasi harian yang solid antara SPV Service, Logistik (LIS/COP), dan Business Consultant (BC). ServiceOps mengeliminasi sekat komunikasi administratif dan menghadirkan satu representasi data tunggal yang transparan, akuntabel, dan dapat diakses seketika oleh seluruh pemangku kepentingan cabang.
    </p>
  </div>
</div>
"""

# PAGE 03: ALUR PENGGUNAAN SERVICEOPS (< 15 DETIK)
page_03 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">OTOMASI SISTEM &bull; EFISIENSI PROSES DATA</div>
    <h2>Alur Penggunaan ServiceOps: Dari 0 Sampai Siap Eksekusi (&lt; 15 Detik)</h2>
  </div>

  <p class="lead">
    Standar prosedur pengunggahan dan pemrosesan otomatis data ekstraksi SAP T-Code ZIP24N hingga menghasilkan jadwal servis berkala, direktori unit, dan kalkulasi kebutuhan spare part secara instan di cabang Palembang.
  </p>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 0 0 3px 0;">🔄 DIAGRAM 5 TAHAP ALUR PENGGUNAAN SERVICEOPS CABANG PALEMBANG</strong>
  <div class="grid-5" style="margin-bottom: 5px;">
    <div class="card card-callout" style="padding: 5px 6px;">
      <strong style="color: #1e3a8a; font-size: 7.2pt; display: block; margin-bottom: 1.5px;">1. Ekstraksi SAP</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28;">
        Admin unduh laporan T-Code ZIP24N menjadi file resmi <code>EXPORTPS.XLSX</code>.
      </p>
    </div>
    <div class="card card-callout" style="padding: 5px 6px;">
      <strong style="color: #1e3a8a; font-size: 7.2pt; display: block; margin-bottom: 1.5px;">2. Drag &amp; Drop</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28;">
        File ditarik ke dropzone <code>/master</code> tanpa ubah kolom atau hapus baris manual.
      </p>
    </div>
    <div class="card card-success" style="padding: 5px 6px;">
      <strong style="color: #047857; font-size: 7.2pt; display: block; margin-bottom: 1.5px;">3. Sinkron Unit</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28;">
        Sistem perbarui 129 unit, jam operasi terkini (HM), dan deteksi batas garansi.
      </p>
    </div>
    <div class="card card-info" style="padding: 5px 6px;">
      <strong style="color: #1d4ed8; font-size: 7.2pt; display: block; margin-bottom: 1.5px;">4. Tarik Matrix Part</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28;">
        Kebutuhan spare part per unit hingga servis terakhir terhitung seketika.
      </p>
    </div>
    <div class="card card-callout" style="padding: 5px 6px;">
      <strong style="color: #1e3a8a; font-size: 7.2pt; display: block; margin-bottom: 1.5px;">5. Siap Eksekusi</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28;">
        Jadwal terdistribusi ke Dasbor, 12 Klaster Zona, dan rekapitulasi penawaran BC.
      </p>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 5px;">
    <div class="card card-callout" style="padding: 5.5px 8px;">
      <strong style="color: #1e3a8a; font-size: 7.8pt; display: block; margin-bottom: 2px;">⚡ Algoritma Parsing &amp; Pemetaan Cerdas File EXPORTPS.XLSX</strong>
      <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Platform ServiceOps membaca data mentah 465 baris servis secara langsung dari file hasil unduhan SAP T-Code ZIP24N (<code>EXPORTPS.XLSX</code>) tanpa memerlukan penyesuaian susunan kolom, pembersihan spasi, atau penataan rumus manual yang sebelumnya <strong>memakan waktu berjam-jam sampai berhari-hari</strong>. Mesin mendeteksi nomor Equipment, Serial Number, jam operasi terkini (HM), tanggal servis, dan identitas pelanggan dalam hitungan detik.
      </p>
    </div>

    <div class="card card-success" style="padding: 5.5px 8px;">
      <strong style="color: #047857; font-size: 7.8pt; display: block; margin-bottom: 2px;">📦 Auto-Fetch Database Matrix Part untuk Semua Unit</strong>
      <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Seketika setelah data unit terbaca, algoritma secara otomatis mencocokkan model alat dengan database <em>Matrix Part</em> resmi. Kebutuhan spare part untuk seluruh unit terhitung secara instan hingga servis terakhir dan langsung terdistribusi ke modul <em>List per Customer</em> (kebutuhan spesifik unit) serta rekapitulasi agregat <em>List per Part Number</em> (kebutuhan logistik bulanan gudang cabang).
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2.5px 0;">📊 MATRIKS KOMPARASI: PENGELOLAAN MANUAL VS OTOMASI SERVICEOPS</strong>
  <table style="font-size: 7.1pt; margin-bottom: 5px;">
    <thead>
      <tr>
        <th style="width: 22%;">Parameter Proses</th>
        <th style="width: 39%;">Praktik Manual Sebelum ServiceOps</th>
        <th style="width: 39%;">Standar Otomasi ServiceOps</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Durasi Waktu Rekapitulasi</strong></td>
        <td><strong>Berjam-jam sampai berhari-hari</strong> menyusun formula spreadsheet dan mencocokkan riwayat servis.</td>
        <td><strong>Kurang dari 15 detik</strong> dari unggah file <code>EXPORTPS.XLSX</code> hingga seluruh modul terisi lengkap.</td>
      </tr>
      <tr>
        <td><strong>Pemetaan Kebutuhan Spare Part</strong></td>
        <td>Dihitung manual per unit pesanan saat teknisi mengajukan permintaan barang ke gudang.</td>
        <td>Otomatis terpetakan per unit (List per Cust) dan teragregasi bulanan (List per PN) via Matrix Part.</td>
      </tr>
      <tr>
        <td><strong>Sinkronisasi Status Unit</strong></td>
        <td>Data unit di lapangan sering berbeda versi dengan catatan spreadsheet masing-masing divisi.</td>
        <td>Satu pintu data terpusat (single source of truth) dengan status closing tuntas (Done/TECO).</td>
      </tr>
      <tr>
        <td><strong>Penyusunan Jadwal Servis</strong></td>
        <td>Penyusunan jadwal manual tanpa deteksi otomatis sisa batas masa garansi unit pelanggan.</td>
        <td>Deteksi otomatis tanggal akhir garansi dengan tombol proteksi <em>↺ Gunakan Akhir Warranty</em>.</td>
      </tr>
    </tbody>
  </table>

  <div class="sop-box" style="margin-bottom: 4px;">
    <div class="sop-title">🛠️ STANDAR OPERASIONAL PROSEDUR (SOP) ADMIN CABANG SAAT PEMBARUAN DATA RUTIN</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Unduh SAP</strong>
        <p>Akses SAP T-Code ZIP24N, unduh laporan servis berkala, dan simpan dengan nama resmi <code>EXPORTPS.XLSX</code>.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Tarik ke Dropzone</strong>
        <p>Buka menu Raw Data (<code>/master</code>) pada ServiceOps, seret file ke kotak dropzone impor data.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Konfirmasi Modal</strong>
        <p>Periksa pratinjau data terbaca pada form pembaruan otomatis, lalu klik tombol konfirmasi pemrosesan.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Validasi &lt; 15 Detik</strong>
        <p>Dalam tempo &lt; 15 detik, seluruh jadwal servis, data unit, dan kebutuhan spare part siap dieksekusi.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Kecepatan ingestion data ini mengeliminasi inefisiensi administratif yang melelahkan bagi tim cabang Palembang. SPV Service dan Logistik dapat langsung memfokuskan energi pada pemenuhan fisik spare part di gudang, pengawalan penawaran komersial oleh Business Consultant (BC), dan pengaturan rute dinas teknisi di lapangan secara presisi.
    </p>
  </div>
</div>
"""

# PAGE 04: SIKLUS H-30 S/D (DONE/TECO)
page_04 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">STANDAR OPERASIONAL PROSEDUR &bull; SIKLUS KERJA TRIPARTIT</div>
    <h2>Arsitektur Alur Kerja Terpadu &amp; Siklus Penyelarasan H-30 s/d (Done/TECO)</h2>
  </div>

  <p class="lead">
    Siklus koordinasi empat fase antara SPV Service, Logistik (LIS/COP), dan Business Consultant (BC) untuk menjamin kesiapan spare part, kepatuhan jadwal teknisi, dan validasi penyelesaian pekerjaan di lapangan.
  </p>

  <div class="grid-2" style="margin-bottom: 5px;">
    <div class="card card-callout" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #1e3a8a; font-size: 8pt;">Fase 1: Proyeksi Kebutuhan &amp; Penawaran BC (H-30 s/d H-14)</div>
      <ul style="margin: 0 0 0 13px; padding: 0; font-size: 7.1pt; color: #334155; line-height: 1.32;">
        <li><strong>Ekstraksi Data:</strong> Admin mengunggah file <code>EXPORTPS.XLSX</code> dari SAP ke ServiceOps.</li>
        <li><strong>Identifikasi Servis:</strong> SPV Service memvalidasi unit yang akan jatuh tempo pada bulan berikutnya.</li>
        <li><strong>Peran Kritis Business Consultant (BC):</strong> Untuk paket servis non-kontrak berbayar, BC menerima notifikasi H-30 untuk menerbitkan penawaran harga resmi (<em>quotation</em>) kepada pelanggan agar Purchase Order (PO) disetujui tepat waktu.</li>
        <li><strong>Proyeksi MRP Logistik:</strong> LIS meninjau total kebutuhan spare part pada tab <em>List per PN</em> untuk penyiapan pasokan.</li>
      </ul>
    </div>

    <div class="card card-warning" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #b45309; font-size: 8pt;">Fase 2: Pemastian Fisik Spare Part di Gudang (H-14 s/d H-7)</div>
      <ul style="margin: 0 0 0 13px; padding: 0; font-size: 7.1pt; color: #334155; line-height: 1.32;">
        <li><strong>Verifikasi Stok Fisik:</strong> Tim LIS memeriksa ketersediaan fisik paket spare part di gudang cabang Palembang.</li>
        <li><strong>Pembaruan Status 1-Klik:</strong> Jika stok lengkap, LIS mengubah status menjadi <span class="badge badge-green">Ready</span>. Jika menunggu kiriman, diberi label <span class="badge badge-yellow">Partial</span>.</li>
        <li><strong>Konfirmasi Jadwal Awal:</strong> SPV Service mengirimkan notifikasi jadwal estimasi ke PIC pelanggan melalui generator pesan WhatsApp resmi ServiceOps.</li>
        <li><strong>Eskalasi Part Inden:</strong> Part yang belum siap dilaporkan dalam rapat koordinasi mingguan.</li>
      </ul>
    </div>

    <div class="card card-info" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #1d4ed8; font-size: 8pt;">Fase 3: Penugasan Teknisi &amp; Mobilisasi Logistik (H-7 s/d Hari-H)</div>
      <ul style="margin: 0 0 0 13px; padding: 0; font-size: 7.1pt; color: #334155; line-height: 1.32;">
        <li><strong>Penugasan Berbasis 12 Zona:</strong> SPV Service menetapkan teknisi penanggung jawab berdasarkan klaster geografis rute perjalanan.</li>
        <li><strong>Staging Material:</strong> Tim LIS menyiapkan paket fisik spare part di rak transit logistik sesuai label nomor unit.</li>
        <li><strong>Penerbitan SPK:</strong> SPV Service menerbitkan Surat Perintah Kerja (SPK) resmi dan mengirim arahan kerja WhatsApp ke teknisi.</li>
        <li><strong>Konfirmasi Site Pelanggan:</strong> Memastikan izin masuk (permit) dan kesiapan unit di lokasi pelanggan.</li>
      </ul>
    </div>

    <div class="card card-success" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #047857; font-size: 8pt;">Fase 4: Eksekusi Lapangan &amp; Validasi (Done/TECO) (Hari-H s/d Selesai)</div>
      <ul style="margin: 0 0 0 13px; padding: 0; font-size: 7.1pt; color: #334155; line-height: 1.32;">
        <li><strong>Pengerjaan Fisik Servis:</strong> Teknisi melaksanakan perawatan berkala sesuai standar operasional dealer resmi.</li>
        <li><strong>Pencatatan Jam Operasi Aktual:</strong> Teknisi mencatat Hour Meter (HM) akhir, jam kerja riil, dan lembar kerja fisik servis.</li>
        <li><strong>Validasi Penyelesaian Tuntas:</strong> SPV Service memvalidasi berita acara servis dan memperbarui status pengerjaan di ServiceOps menjadi <em>Selesai</em>.</li>
        <li><strong>Closing Administrasi:</strong> Status pekerjaan resmi ditutup dengan status <strong>(Done/TECO)</strong>.</li>
      </ul>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2.5px 0;">📋 MATRIKS TANGGUNG JAWAB &amp; ARUS DOKUMEN OPERASIONAL TRIPARTIT CABANG PALEMBANG</strong>
  <table style="font-size: 7.1pt; margin-bottom: 5px;">
    <thead>
      <tr>
        <th style="width: 16%;">Fase &amp; Timeline</th>
        <th style="width: 22%;">Dokumen / Output Sistem</th>
        <th style="width: 18%;">PIC Penanggung Jawab</th>
        <th style="width: 26%;">Tindakan Wajib &amp; Kriteria Lolos</th>
        <th style="width: 18%;">Protokol Eskalasi</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>Fase 1 (H-30 s/d H-14)</strong></td>
        <td>List per PN &amp; Notifikasi Quotation</td>
        <td>Business Consultant (BC)</td>
        <td>Menerbitkan penawaran harga resmi spare part berbayar; amankan persetujuan PO pelanggan.</td>
        <td>Laporkan ke SPV jika PO belum disetujui di H-14.</td>
      </tr>
      <tr>
        <td><strong>Fase 2 (H-14 s/d H-7)</strong></td>
        <td>List per Cust &amp; Status Spare Part</td>
        <td>Logistik (LIS/COP)</td>
        <td>Cek fisik gudang; update status 1-klik <span class="badge badge-green">Ready</span> atau <span class="badge badge-yellow">Partial</span>; mutasi part jika minus.</td>
        <td>Bahas part inden pada rapat mingguan Senin.</td>
      </tr>
      <tr>
        <td><strong>Fase 3 (H-7 s/d Hari-H)</strong></td>
        <td>SPK, Pesan WA, &amp; Rute Zonal</td>
        <td>SPV Service</td>
        <td>Penugasan 5 mekanik via modul By Area; kirim template pesan WhatsApp konfirmasi ke pelanggan.</td>
        <td>Re-dispatch mekanik jika permit site tertunda.</td>
      </tr>
      <tr>
        <td><strong>Fase 4 (Hari-H &ndash; Selesai)</strong></td>
        <td>Berita Acara &amp; Lembar TECO</td>
        <td>Teknisi &amp; SPV Service</td>
        <td>Pencatatan HM riil, penggantian spare part, approval SPV, dan closing tuntas <strong>(Done/TECO)</strong>.</td>
        <td>Eskalasi ke Service Manager jika closing &gt; 24 jam.</td>
      </tr>
    </tbody>
  </table>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 5px 8px;">
      <strong style="color: #1e3a8a; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">🛡️ Checkpoint Proteksi 3-Pintu (Zero Service Cancellation Gateways)</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Sistem menerapkan 3 gerbang proteksi ketat: (1) Di H-30 pastikan quotation terbit, (2) Di H-7 pastikan fisik spare part di gudang berstatus Ready, (3) Di H-2 pastikan izin site terbit. Teknisi tidak diizinkan berangkat jika salah satu gerbang belum terpenuhi.
      </p>
    </div>
    <div class="card card-success" style="padding: 5px 8px;">
      <strong style="color: #047857; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">⏱️ Disiplin Validasi Closing (Done/TECO) Maksimal 24 Jam</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Setelah pekerjaan servis fisik tuntas dan unit diuji jalan di hadapan pelanggan, teknisi dan SPV Service wajib menyelesaikan input data dan penutupan status <strong>(Done/TECO)</strong> di ServiceOps dan SAP maksimal 24 jam demi ketertiban administrasi cabang.
      </p>
    </div>
  </div>

  <div class="impact-banner">
    <strong>🎯 NILAI STRATEGIS SIKLUS H-30 S/D (DONE/TECO) CABANG PALEMBANG:</strong>
    <p>
      Siklus terpadu ini menjembatani aspek komersial dan operasional teknik. Keterlibatan Business Consultant (BC) sejak H-30 mengamankan pendapatan cabang dari spare part berbayar, sementara kepastian fisik status Ready dari LIS memberikan jaminan bahwa teknisi yang berangkat ke site pelanggan tidak akan mengalami pembatalan pekerjaan.
    </p>
  </div>
</div>
"""

# PAGE 05: 4 PILAR PROGRAM SERVIS & MATRIKS PART
page_05 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">KLASIFIKASI PROGRAM &bull; ANALISA KARAKTERISTIK</div>
    <h2>Analisa 4 Pilar Program Servis &amp; Matriks Kesiapan Spare Part</h2>
  </div>

  <p class="lead">
    Karakteristik operasional empat pilar program pemeliharaan di cabang Palembang beserta implikasi pengelolaan material, penugasan teknisi, dan peran komersial Business Consultant (BC).
  </p>

  <div class="grid-2" style="margin-bottom: 5px;">
    <div class="card card-callout" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #1e3a8a; font-size: 8pt;">🔍 Pilar 1: First Gratis Check (FGC)</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Karakteristik:</strong> Program inspeksi perdana purna-jual unit baru (100–250 jam operasi pertama). Kebutuhan spare part paket FGC ditanggung sepenuhnya sebagai komitmen purna-jual awal perusahaan.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> SPV Service wajib memantau tanggal delivery dari data master unit. Logistik (LIS/COP) menyiapkan paket spare part FGC secara terjadwal. Peluang strategis menjaga relasi awal dan kepuasan pelanggan atas performa unit baru.
      </p>
    </div>

    <div class="card card-callout" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #1e3a8a; font-size: 8pt;">📑 Pilar 2: Periodic Service Contract (PS Contract)</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Karakteristik:</strong> Perawatan berkala reguler berdasarkan kontrak pemeliharaan aktif. Jadwal servis telah terikat secara kontraktual dengan interval jam kerja (HM) yang terdefinisi pasti.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> LIS dapat memproyeksikan kebutuhan spare part secara pasti 30 hari ke depan. SPV Service menjamin ketersediaan teknisi pada jadwal yang disepakati guna memenuhi Service Level Agreement (SLA) kontrak.
      </p>
    </div>

    <div class="card card-warning" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #b45309; font-size: 8pt;">💼 Pilar 3: Periodic Service Non-Contract (PS Non-Contract)</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Karakteristik:</strong> Perawatan berkala unit di luar masa kontrak atau tanpa kontrak pemeliharaan aktif. Pembiayaan spare part dan jasa servis bersifat transaksional per pengerjaan.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> Memerlukan penerbitan penawaran / quotation resmi oleh Business Consultant (BC) pada H-30. SPV Service dan BC berkoordinasi erat agar Purchase Order (PO) pelanggan terbit tepat sebelum jadwal eksekusi servis.
      </p>
    </div>

    <div class="card card-info" style="padding: 5.5px 8px;">
      <div class="card-title" style="color: #1d4ed8; font-size: 8pt;">🚜 Pilar 4: Rental Support Maintenance</div>
      <p style="font-size: 7.1pt; color: #334155; margin: 0 0 2px 0; line-height: 1.32; text-align: justify;">
        <strong>Status Karakteristik:</strong> Pemeliharaan rutin untuk unit sewa (rental fleet) milik perusahaan yang beroperasi di fasilitas operasional pelanggan.
      </p>
      <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> Prioritas ketersediaan unit tertinggi (100% target physical availability). LIS menyediakan buffer spare part kritis di site atau gudang cabang untuk meminimalkan waktu henti unit (downtime).
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2.5px 0;">📋 MATRIKS KLASIFIKASI OPERASIONAL &amp; PERLAKUAN LOGISTIK 4 PILAR SERVIS</strong>
  <table style="font-size: 7.1pt; margin-bottom: 5px;">
    <thead>
      <tr>
        <th style="width: 22%;">Pilar Servis</th>
        <th style="width: 18%;">Lead Time Penyiapan</th>
        <th style="width: 20%;">PIC Penyiapan Part</th>
        <th style="width: 26%;">Peran Business Consultant (BC)</th>
        <th style="width: 14%;">Validasi Akhir</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>First Gratis Check (FGC)</strong></td>
        <td>H-14 sebelum jatuh tempo</td>
        <td>LIS / COP (Gudang Cabang)</td>
        <td>Monitoring kepuasan pelanggan pasca-delivery unit baru.</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
      <tr>
        <td><strong>PS Contract</strong></td>
        <td>H-21 sebelum jadwal</td>
        <td>LIS / COP (Alokasi Kontrak)</td>
        <td>Review kepatuhan SLA kontrak servis berkala.</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
      <tr>
        <td><strong>PS Non-Contract</strong></td>
        <td>H-30 (Penerbitan Quotation)</td>
        <td>LIS &amp; Logistik Pusat</td>
        <td>Menerbitkan quotation resmi &amp; mengawal PO pelanggan.</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
      <tr>
        <td><strong>Rental Support</strong></td>
        <td>Buffer Stock Siap di Site/Gudang</td>
        <td>Dedicated Rental Support LIS</td>
        <td>Koordinasi kontrak utilitas unit sewa pelanggan.</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
    </tbody>
  </table>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 5px 8px;">
      <strong style="color: #1e3a8a; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">⚙️ Logika Matriks Part Dinamis di Platform ServiceOps</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Setiap pilar memiliki relasi otomatis dengan modul <em>Matrix Part</em> di ServiceOps. Begitu rencana servis dibentuk, sistem secara cerdas mencocokkan tipe model alat dan interval jam kerja untuk menentukan paket spare part resmi yang dibutuhkan, mengeliminasi proses penentuan manual yang rentan kekeliruan.
      </p>
    </div>
    <div class="card card-warning" style="padding: 5px 8px;">
      <strong style="color: #b45309; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">💼 Pengawalan Komersial Proaktif H-30 oleh BC</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        Khusus untuk unit pilar PS Non-Contract, peran Business Consultant (BC) adalah kunci kelancaran operasional. Melalui radar H-30 di ServiceOps, BC mendapatkan daftar awal unit yang akan jatuh tempo dan segera mengajukan penawaran harga resmi (quotation) sehingga persetujuan PO pelanggan diperoleh sebelum jadwal servis tiba.
      </p>
    </div>
  </div>

  <div class="impact-banner">
    <strong>🎯 INTEGRASI 4 PILAR DALAM PLATFORM SERVICEOPS CABANG PALEMBANG:</strong>
    <p>
      Pengelompokan empat pilar ini secara otomatis dikenali oleh ServiceOps sejak data diunggah dari file <code>EXPORTPS.XLSX</code>. SPV Service dapat langsung menyaring daftar rencana kerja berdasarkan pilar, memastikan perlakuan logistik dan koordinasi komersial berjalan tepat sasaran, serta memvalidasi penyelesaian seluruh servis dengan status resmi <strong>(Done/TECO)</strong>.
    </p>
  </div>
</div>
"""

with open(os.path.join(PAGES_DIR, "page_02_akar_masalah.html"), "w", encoding="utf-8") as f:
    f.write(page_02.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_03_alur_15detik.html"), "w", encoding="utf-8") as f:
    f.write(page_03.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_04_siklus_h30_teco.html"), "w", encoding="utf-8") as f:
    f.write(page_04.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_05_pilar_servis.html"), "w", encoding="utf-8") as f:
    f.write(page_05.strip() + "\n")

print("Pages 2, 3, 4, 5 written successfully.")
