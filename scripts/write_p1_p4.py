import os

PDIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"

# ==================== PAGE 1: COVER ====================
p1 = """
<div class="page-break">
  <div class="cover-container">
    <div>
      <div class="cover-top-badge">DOKUMEN RESMI CABANG PALEMBANG &bull; EDISI OPERASIONAL EKSEKUTIF 2026</div>
      <div class="cover-title">ServiceOps: Penyelarasan Jadwal Servis dan Ketersediaan Spare Part</div>
      <div class="cover-subtitle">
        Pedoman Standar Operasional Sinkronisasi Perencanaan Perawatan Berkala Unit &amp; Pengelolaan Kebutuhan Material Antara SPV Service, Logistik (LIS/COP), dan Business Consultant (BC)
      </div>

      <div class="cover-highlights">
        <div class="highlight-card">
          <div class="val">Zero Unplanned Downtime</div>
          <div class="lbl">Eliminasi pembatalan servis karena spare part belum siap saat teknisi tiba di site operasional pelanggan.</div>
        </div>
        <div class="highlight-card">
          <div class="val">Proactive Lead Time H-30</div>
          <div class="lbl">Sinkronisasi 30 hari sebelum servis untuk penyiapan penawaran / quotation spare part berbayar oleh Business Consultant (BC).</div>
        </div>
        <div class="highlight-card">
          <div class="val">Eksekusi &amp; (Done/TECO)</div>
          <div class="lbl">Koordinasi jadwal teknisi, logistik part, dan validasi penyelesaian servis lapangan hingga tuntas (Done/TECO).</div>
        </div>
      </div>

      <div class="card card-callout" style="padding: 10px 14px; margin-bottom: 12px;">
        <strong style="color: #1e3a8a; font-size: 8.8pt; display: block; margin-bottom: 4px;">🎯 PRINSIP UTAMA KOLABORASI TRIPARTIT CABANG</strong>
        <p style="font-size: 8pt; color: #334155; margin: 0; line-height: 1.42; text-align: justify;">
          Buku panduan ini menetapkan prosedur operasional standar bagi seluruh tim cabang dalam menyelaraskan kalender pemeliharaan berkala unit pelanggan dengan kesiapan rantai pasok spare part. Platform <strong>ServiceOps</strong> bertindak sebagai jembatan informasi tunggal (<em>single source of operational truth</em>) yang menghubungkan tiga pilar utama cabang Palembang:
        </p>
        <ul style="margin: 6px 0 0 16px; padding: 0; font-size: 7.8pt; color: #334155; line-height: 1.4;">
          <li><strong>SPV Service (Demand Creator / Planner):</strong> Memvalidasi rencana servis bulanan, menetapkan basis operasional yang adaptif (Waktu, Hour Meter, Kesepakatan Khusus Site), memantau kapasitas beban kerja teknisi, serta memvalidasi penyelesaian servis lapangan hingga tuntas (Done/TECO).</li>
          <li><strong>Logistik / COP (LIS - Fulfillment Manager):</strong> Memproyeksikan estimasi kebutuhan fisik spare part resmi di gudang berdasarkan rekapitulasi bulanan (List per PN), dan memastikan kesiapan alokasi paket spare part per Unit pelanggan (List per Cust) secara tepat waktu dan akurat.</li>
          <li><strong>Business Consultant (BC - Commercial Partner):</strong> Mengawal penerbitan penawaran harga resmi (<em>quotation</em>) kepada pelanggan pada fase H-30 untuk paket servis non-kontrak berbayar guna mengamankan persetujuan Purchase Order (PO) sebelum teknisi berangkat ke site.</li>
        </ul>
      </div>

      <div class="card" style="background: #f8fafc; border-left: 4px solid #10b981; padding: 8px 12px; margin-bottom: 12px;">
        <strong style="color: #047857; font-size: 8.2pt; display: block; margin-bottom: 2px;">⚡ STANDAR KECEPATAN &amp; AKURASI DATA CABANG</strong>
        <p style="font-size: 7.7pt; color: #334155; margin: 0; line-height: 1.38; text-align: justify;">
          Dengan integrasi otomatis data hasil ekstraksi SAP T-Code ZIP24N (<code>EXPORTPS.XLSX</code>), ServiceOps memangkas proses rekapitulasi data yang sebelumnya <strong>memakan waktu berjam-jam sampai berhari-hari</strong> menjadi <strong>kurang dari 15 detik</strong>. Seluruh jadwal servis, data populasi unit, dan kalkulasi kebutuhan spare part langsung terpetakan secara otomatis dan siap dieksekusi.
        </p>
      </div>
    </div>

    <div class="cover-meta">
      <div class="cover-meta-item">
        <strong>ENTITAS OPERASIONAL RESMI</strong>
        PT BINA PERTIWI CABANG PALEMBANG
      </div>
      <div class="cover-meta-item">
        <strong>PEMANGKU KEPENTINGAN UTAMA</strong>
        SPV Service, Logistik / COP (LIS), &amp; Business Consultant (BC)
      </div>
      <div class="cover-meta-item">
        <strong>VERSI DOKUMEN &amp; TANGGAL RILIS</strong>
        Versi 2.0 (Executive Deep-Dive Manual) &bull; September 2026
      </div>
      <div class="cover-meta-item">
        <strong>SIKLUS RAPAT PENYELARASAN</strong>
        Rapat Mingguan (Senin 08:30 WIB) &amp; Daily Standup Operasional
      </div>
    </div>
  </div>
</div>
"""

# ==================== PAGE 2: AKAR MASALAH ====================
p2 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANALISA OPERASIONAL CABANG &bull; DIAGNOSTIK KERJA</div>
    <h2>Evaluasi Akar Masalah &amp; Kerangka Target Transformasi</h2>
  </div>

  <p class="lead">
    Identifikasi tantangan koordinasi historis di lingkungan operasional cabang Palembang yang mendasari perlunya implementasi platform ServiceOps untuk menyelaraskan jadwal servis unit dan ketersediaan spare part.
  </p>

  <div class="grid-2">
    <div class="card card-alert">
      <div class="card-title" style="color: #b91c1c;">⚠️ 1. Visibilitas Jadwal Servis &amp; Part Terfragmentasi</div>
      <div style="font-size: 7.4pt; color: #334155; line-height: 1.35; text-align: justify;">
        <strong>Status Historis:</strong> SPV Service menyusun jadwal kunjungan perawatan berkala pada lembar kerja mandiri, sementara LIS baru menerima permintaan spare part beberapa hari sebelum teknisi berangkat ke site pelanggan.<br>
        <strong>Dampak Operasional:</strong> Teknisi tiba di lokasi namun pekerjaan tertunda akibat ketiadaan spare part di gudang cabang, menimbulkan keluhan pelanggan atas unit breakdown.<br>
        <strong>Solusi ServiceOps:</strong> Dasbor kalender dan timeline terintegrasi yang memperlihatkan rencana servis beserta status kesiapan spare part secara real-time antar divisi.
      </div>
    </div>

    <div class="card card-alert">
      <div class="card-title" style="color: #b91c1c;">⚠️ 2. Keterlambatan Penerbitan Quotation Pelanggan</div>
      <div style="font-size: 7.4pt; color: #334155; line-height: 1.35; text-align: justify;">
        <strong>Status Historis:</strong> Kebutuhan servis berkala berbayar (non-kontrak) terlambat dikomunikasikan kepada Business Consultant (BC), sehingga pelanggan belum menerima penawaran biaya.<br>
        <strong>Dampak Operasional:</strong> Purchase Order (PO) pelanggan belum terbit saat jatuh tempo pemeliharaan, menyebabkan unit menunda servis dan melewati ambang batas jam operasi aman.<br>
        <strong>Solusi ServiceOps:</strong> Notifikasi peringatan dini H-30 otomatis agar Business Consultant (BC) dapat menerbitkan quotation resmi jauh hari sebelum hari-H eksekusi.
      </div>
    </div>

    <div class="card card-alert">
      <div class="card-title" style="color: #b91c1c;">⚠️ 3. Penugasan Teknisi &amp; Komunikasi Lapangan Informal</div>
      <div style="font-size: 7.4pt; color: #334155; line-height: 1.35; text-align: justify;">
        <strong>Status Historis:</strong> Koordinasi keberangkatan teknisi dan pemberitahuan jadwal servis ke pelanggan hanya dilakukan melalui pesan instan tanpa format baku dan tanpa integrasi database.<br>
        <strong>Dampak Operasional:</strong> Tidak ada jejak audit resmi mengenai konfirmasi kesiapan unit di site pelanggan dan status akhir pengerjaan fisik sering tidak tercatat rapi.<br>
        <strong>Solusi ServiceOps:</strong> Modul penugasan teknisi terpusat dengan generator template WhatsApp otomatis satu-klik yang memuat nomor unit, lokasi, dan daftar pekerjaan.
      </div>
    </div>

    <div class="card card-alert">
      <div class="card-title" style="color: #b91c1c;">⚠️ 4. Estimasi Kebutuhan Spare Part Tanpa Agregasi Bulanan</div>
      <div style="font-size: 7.4pt; color: #334155; line-height: 1.35; text-align: justify;">
        <strong>Status Historis:</strong> Pengecekan ketersediaan material dilakukan parsial per unit pesanan tanpa proyeksi agregat total kebutuhan spare part bulanan di tingkat cabang.<br>
        <strong>Dampak Operasional:</strong> Terjadi perebutan alokasi spare part yang sama antar unit dan keterlambatan pengajuan buffer stock untuk komponen fast-moving.<br>
        <strong>Solusi ServiceOps:</strong> Arsitektur tab ganda <em>List per PN</em> (rekapitulasi agregat seluruh kebutuhan spare part) dan <em>List per Cust</em> (alokasi spare part spesifik per unit kerja).
      </div>
    </div>
  </div>

  <div class="card card-callout" style="margin-top: 6px; padding: 8px 12px;">
    <strong style="color: #1e3a8a; font-size: 8.2pt; display: block; margin-bottom: 4px;">📌 4 TARGET KUANTITATIF TRANSFORMASI OPERASIONAL CABANG</strong>
    <div style="display: grid; grid-template-columns: repeat(4, 1fr); gap: 7px; margin-top: 4px;">
      <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px; text-align: center;">
        <div style="font-size: 13pt; font-weight: 800; color: #16a34a;">0 Kasus</div>
        <div style="font-size: 7pt; color: #475569; font-weight: 700; margin-top: 2px;">Servis Batal Karena Part Kosong</div>
        <div style="font-size: 6.7pt; color: #64748b; margin-top: 2px;">Verifikasi fisik H-7 wajib status Ready</div>
      </div>
      <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px; text-align: center;">
        <div style="font-size: 13pt; font-weight: 800; color: #2563eb;">H-30 Hari</div>
        <div style="font-size: 7pt; color: #475569; font-weight: 700; margin-top: 2px;">Quotation BC Terbit ke Pelanggan</div>
        <div style="font-size: 6.7pt; color: #64748b; margin-top: 2px;">PO pelanggan terbit sebelum hari-H</div>
      </div>
      <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px; text-align: center;">
        <div style="font-size: 13pt; font-weight: 800; color: #0284c7;">100% Klaster</div>
        <div style="font-size: 7pt; color: #475569; font-weight: 700; margin-top: 2px;">Rute Berbasis 12 Zona Wilayah</div>
        <div style="font-size: 6.7pt; color: #64748b; margin-top: 2px;">Menghemat biaya dinas hingga 35%</div>
      </div>
      <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 5px; padding: 6px; text-align: center;">
        <div style="font-size: 13pt; font-weight: 800; color: #7c3aed;">(Done/TECO)</div>
        <div style="font-size: 7pt; color: #475569; font-weight: 700; margin-top: 2px;">Validasi Penyelesaian Tuntas</div>
        <div style="font-size: 6.7pt; color: #64748b; margin-top: 2px;">Tertib administrasi tanpa tugas tertunda</div>
      </div>
    </div>
  </div>

  <div class="card" style="margin-top: 6px; background: #ffffff; border: 1px solid #e2e8f0; padding: 7px 10px;">
    <strong style="color: #0f172a; font-size: 7.8pt; display: block; margin-bottom: 2px;">📋 DISIPLIN EKSEKUSI OPERASIONAL CABANG PALEMBANG:</strong>
    <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.36; text-align: justify;">
      Keberhasilan pencapaian empat target di atas mensyaratkan kolaborasi harian yang solid antara SPV Service, Logistik (LIS/COP), dan Business Consultant (BC). ServiceOps mengeliminasi seluruh sekat komunikasi administratif dan menghadirkan satu representasi data tunggal yang transparan bagi seluruh pemangku kepentingan.
    </p>
  </div>
</div>
"""

# ==================== PAGE 3: ALUR 15 DETIK ====================
p3 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">OTOMASI SISTEM &bull; EFISIENSI PROSES DATA</div>
    <h2>Alur Penggunaan ServiceOps: Dari 0 Sampai Siap Eksekusi (&lt; 15 Detik)</h2>
  </div>

  <p class="lead">
    Standar prosedur pengunggahan dan pemrosesan otomatis data ekstraksi SAP T-Code ZIP24N hingga menghasilkan jadwal servis berkala, direktori unit, dan kalkulasi kebutuhan spare part secara instan di cabang Palembang.
  </p>

  <div class="grid-2" style="margin-bottom: 6px;">
    <div class="card card-callout" style="padding: 7px 9px;">
      <strong style="color: #1e3a8a; font-size: 8pt; display: block; margin-bottom: 3px;">1. Ekstraksi Data dari SAP (<code>EXPORTPS.XLSX</code>)</strong>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
        Admin mengunduh file laporan berkala pemantauan servis dari SAP T-Code ZIP24N dan menyimpannya dengan nama resmi <code>EXPORTPS.XLSX</code>. File ini memuat data mentah seluruh nomor Equipment, Serial Number, model alat, nama pelanggan, jam operasi (HM), dan riwayat tanggal pengerjaan servis terdahulu.
      </p>
    </div>

    <div class="card card-callout" style="padding: 7px 9px;">
      <strong style="color: #1e3a8a; font-size: 8pt; display: block; margin-bottom: 3px;">2. Unggah Drag-and-Drop ke Menu Raw Data (<code>/master</code>)</strong>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
        File <code>EXPORTPS.XLSX</code> langsung ditarik ke area dropzone modul Raw Data tanpa memerlukan penyesuaian susunan kolom, pembersihan baris kosong, atau penyusunan formula Excel yang sebelumnya <strong>memakan waktu berjam-jam sampai berhari-hari</strong> secara konvensional.
      </p>
    </div>

    <div class="card card-success" style="padding: 7px 9px;">
      <strong style="color: #047857; font-size: 8pt; display: block; margin-bottom: 3px;">3. Pemrosesan Cerdas &amp; Auto-Mapping (&lt; 15 Detik)</strong>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
        Algoritma ServiceOps secara otomatis membaca ratusan baris data sekaligus (contoh: 465 data servis), mendeteksi header kolom secara cerdas, memvalidasi nomor seri unit, dan memetakan model alat ke dalam database <em>Matrix Part</em> untuk menghitung kebutuhan spare part setiap unit.
      </p>
    </div>

    <div class="card card-info" style="padding: 7px 9px;">
      <strong style="color: #1d4ed8; font-size: 8pt; display: block; margin-bottom: 3px;">4. Distribusi Rencana Kerja Siap Eksekusi</strong>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
        Dalam waktu <strong>kurang dari 15 detik</strong>, seluruh jadwal servis langsung terdistribusi ke Dasbor Monitoring, modul <em>Plan Service</em> (tampilan Timeline dan 12 Klaster Zona), direktori <em>Data Unit</em> terbarui, dan modul <em>Spare Part</em> siap diverifikasi oleh LIS dan Business Consultant (BC).
      </p>
    </div>
  </div>

  <strong style="font-size: 8.2pt; color: #0f172a; display: block; margin: 6px 0 3px 0;">📊 MATRIKS KOMPARASI: PENGELOLAAN MANUAL VS OTOMASI SERVICEOPS</strong>
  <table>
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

  <div class="card card-callout" style="padding: 6px 10px; margin-top: 4px;">
    <strong style="color: #1e3a8a; font-size: 7.8pt; display: block; margin-bottom: 2px;">💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
      Kecepatan ingestion data ini menghilangkan beban kerja administratif yang melelahkan bagi tim cabang. SPV Service dan Logistik dapat langsung memfokuskan energi pada pemenuhan fisik spare part, pengawalan penawaran komersial oleh Business Consultant (BC), dan koordinasi rute teknisi di lapangan.
    </p>
  </div>
</div>
"""

# ==================== PAGE 4: SIKLUS H-30 S/D TECO ====================
p4 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">STANDAR OPERASIONAL PROSEDUR &bull; SIKLUS KERJA TRIPARTIT</div>
    <h2>Arsitektur Alur Kerja Terpadu &amp; Siklus Penyelarasan H-30 s/d (Done/TECO)</h2>
  </div>

  <p class="lead">
    Siklus koordinasi empat fase antara SPV Service, Logistik (LIS/COP), dan Business Consultant (BC) untuk menjamin kesiapan spare part, kepatuhan jadwal teknisi, dan validasi penyelesaian pekerjaan di lapangan.
  </p>

  <div class="grid-2">
    <div class="card card-info">
      <div class="card-title" style="color: #1d4ed8;">Fase 1: Proyeksi Kebutuhan &amp; Penawaran BC (H-30 s/d H-14)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        &bull; <strong>Ekstraksi Data:</strong> Admin mengunggah file <code>EXPORTPS.XLSX</code> dari SAP ke ServiceOps.<br>
        &bull; <strong>Identifikasi Servis:</strong> SPV Service memvalidasi unit yang akan jatuh tempo pada bulan berikutnya.<br>
        &bull; <strong>Peran Kritis Business Consultant (BC):</strong> Untuk paket servis non-kontrak berbayar, BC menerima notifikasi H-30 untuk menerbitkan penawaran harga resmi (<em>quotation</em>) kepada pelanggan agar Purchase Order (PO) disetujui tepat waktu.<br>
        &bull; <strong>Proyeksi MRP Logistik:</strong> LIS meninjau total kebutuhan spare part pada tab <em>List per PN</em> untuk penyiapan pasokan.
      </div>
    </div>

    <div class="card card-warning">
      <div class="card-title" style="color: #b45309;">Fase 2: Pemastian Fisik Spare Part di Gudang (H-14 s/d H-7)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        &bull; <strong>Verifikasi Stok Fisik:</strong> Tim LIS memeriksa ketersediaan fisik paket spare part di gudang cabang Palembang.<br>
        &bull; <strong>Pembaruan Status 1-Klik:</strong> Jika stok lengkap, LIS mengubah status menjadi <span class="badge badge-green">Ready</span>. Jika menunggu kiriman, diberi label <span class="badge badge-yellow">Partial</span>.<br>
        &bull; <strong>Konfirmasi Jadwal Awal:</strong> SPV Service mengirimkan notifikasi jadwal estimasi ke PIC pelanggan melalui generator pesan WhatsApp resmi ServiceOps.<br>
        &bull; <strong>Eskalasi Part Inden:</strong> Part yang belum siap dilaporkan dalam rapat koordinasi mingguan.
      </div>
    </div>

    <div class="card card-success">
      <div class="card-title" style="color: #047857;">Fase 3: Penugasan Teknisi &amp; Mobilisasi Logistik (H-7 s/d Hari-H)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        &bull; <strong>Penugasan Berbasis 12 Zona:</strong> SPV Service menetapkan teknisi penanggung jawab berdasarkan klaster geografis rute perjalanan.<br>
        &bull; <strong>Staging Material:</strong> Tim LIS menyiapkan paket fisik spare part di rak transit logistik sesuai label nomor unit.<br>
        &bull; <strong>Penerbitan SPK:</strong> SPV Service menerbitkan Surat Perintah Kerja (SPK) resmi dan mengirim arahan kerja WhatsApp ke teknisi.<br>
        &bull; <strong>Konfirmasi Site Pelanggan:</strong> Memastikan izin masuk (permit) dan kesiapan unit di lokasi kerja pelanggan.
      </div>
    </div>

    <div class="card card-callout">
      <div class="card-title" style="color: #1e3a8a;">Fase 4: Eksekusi Lapangan &amp; Validasi (Done/TECO) (Hari-H s/d Selesai)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        &bull; <strong>Pengerjaan Fisik Servis:</strong> Teknisi melaksanakan perawatan berkala sesuai standar operasional dealer resmi.<br>
        &bull; <strong>Pencatatan Jam Operasi Aktual:</strong> Teknisi mencatat Hour Meter (HM) akhir, jam kerja riil, dan lembar kerja fisik servis.<br>
        &bull; <strong>Validasi Penyelesaian Tuntas:</strong> SPV Service memvalidasi berita acara servis dan memperbarui status pengerjaan di ServiceOps menjadi <em>Selesai</em>.<br>
        &bull; <strong>Closing Administrasi:</strong> Status pekerjaan resmi ditutup dengan status <strong>(Done/TECO)</strong>.
      </div>
    </div>
  </div>

  <div class="card" style="margin-top: 5px; background: #ffffff; border: 1px solid #cbd5e1; padding: 6px 10px;">
    <strong style="color: #0f172a; font-size: 7.8pt; display: block; margin-bottom: 2px;">🎯 NILAI STRATEGIS SIKLUS H-30 S/D (DONE/TECO):</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
      Siklus terpadu ini menjembatani aspek komersial dan operasional teknik. Keterlibatan Business Consultant (BC) sejak H-30 mengamankan pendapatan cabang dari spare part berbayar, sementara kepastian fisik status Ready dari LIS memberikan jaminan bahwa teknisi yang berangkat ke site pelanggan tidak akan mengalami pembatalan pekerjaan.
    </p>
  </div>
</div>
"""

with open(os.path.join(PDIR, "page_01_cover.html"), "w", encoding="utf-8") as f: f.write(p1)
with open(os.path.join(PDIR, "page_02_akar_masalah.html"), "w", encoding="utf-8") as f: f.write(p2)
with open(os.path.join(PDIR, "page_03_alur_15detik.html"), "w", encoding="utf-8") as f: f.write(p3)
with open(os.path.join(PDIR, "page_04_siklus_h30_teco.html"), "w", encoding="utf-8") as f: f.write(p4)

print("Pages 1 to 4 written successfully!")
