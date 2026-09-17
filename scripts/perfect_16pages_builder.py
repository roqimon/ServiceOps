import os
import shutil

PAGES_DIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"
os.makedirs(PAGES_DIR, exist_ok=True)

# PAGE 01: COVER
page_01 = """
<div class="page-break">
  <div class="cover-container">
    <div>
      <div class="cover-top-badge">
        DOKUMEN RESMI PT BINA PERTIWI CABANG PALEMBANG &bull; EDISI OPERASIONAL EKSEKUTIF 2026
      </div>
      <div class="cover-title">
        ServiceOps: Penyelarasan Jadwal Servis dan Ketersediaan Spare Part
      </div>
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

      <div class="card card-callout" style="padding: 7px 11px; margin-bottom: 7px;">
        <strong style="color: #1e3a8a; font-size: 8.1pt; display: block; margin-bottom: 2.5px;">🎯 PRINSIP UTAMA KOLABORASI TRIPARTIT CABANG PALEMBANG</strong>
        <p style="font-size: 7.2pt; color: #334155; margin: 0 0 3.5px 0; line-height: 1.34; text-align: justify;">
          Buku panduan ini menetapkan prosedur operasional standar bagi seluruh tim cabang dalam menyelaraskan kalender pemeliharaan berkala unit pelanggan dengan kesiapan rantai pasok spare part. Platform <strong>ServiceOps</strong> bertindak sebagai jembatan informasi tunggal (<em>single source of truth</em>) yang menghubungkan tiga pilar utama cabang Palembang:
        </p>
        <ul style="margin: 0 0 0 13px; padding: 0; font-size: 7.1pt; color: #334155; line-height: 1.32;">
          <li><strong>SPV Service (Demand Creator / Planner):</strong> Memvalidasi rencana servis bulanan, menetapkan basis operasional yang adaptif (Waktu, Hour Meter, Kesepakatan Khusus Site), memantau kapasitas beban kerja teknisi, serta memvalidasi penyelesaian servis lapangan hingga tuntas (Done/TECO).</li>
          <li><strong>Logistik / COP (LIS - Fulfillment Manager):</strong> Memproyeksikan estimasi kebutuhan fisik spare part resmi di gudang berdasarkan rekapitulasi bulanan (List per PN), dan memastikan kesiapan alokasi paket spare part per unit pelanggan (List per Cust) secara tepat waktu dan akurat.</li>
          <li><strong>Business Consultant (BC - Commercial Partner):</strong> Mengawal penerbitan penawaran harga resmi (<em>quotation</em>) kepada pelanggan pada fase H-30 untuk paket servis non-kontrak berbayar guna mengamankan persetujuan Purchase Order (PO) sebelum teknisi berangkat ke site.</li>
        </ul>
      </div>

      <div class="card card-success" style="padding: 6.5px 11px; margin-bottom: 7px;">
        <strong style="color: #047857; font-size: 7.9pt; display: block; margin-bottom: 2px;">⚡ OTOMASI INTEGRASI DATA SAP (EXPORTPS.XLSX)</strong>
        <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
          Dengan integrasi otomatis data hasil ekstraksi SAP T-Code ZIP24N (<code>EXPORTPS.XLSX</code>), ServiceOps memangkas proses rekapitulasi data yang sebelumnya <strong>memakan waktu berjam-jam sampai berhari-hari</strong> menjadi <strong>kurang dari 15 detik</strong>. Seluruh jadwal servis, data populasi unit, dan kalkulasi kebutuhan spare part langsung terpetakan secara otomatis dan siap dieksekusi.
        </p>
      </div>

      <div class="card card-callout" style="padding: 6px 11px; margin-bottom: 7px; border-left: 4px solid #1e3a8a;">
        <strong style="color: #1e3a8a; font-size: 7.9pt; display: block; margin-bottom: 2px;">📌 MAKLUMAT KOMITMEN OPERASIONAL CABANG PALEMBANG</strong>
        <p style="font-size: 7.1pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
          Seluruh jajaran operasional PT Bina Pertiwi Cabang Palembang berkomitmen menerapkan standardisasi siklus kerja berbasis platform ServiceOps: meniadakan kasus pembatalan servis karena spare part kosong, menjamin penawaran komersial non-kontrak diterbitkan tepat di H-30 oleh Business Consultant (BC), mengoptimalkan rute teknisi berbasis 12 klaster zona wilayah, dan menuntaskan administrasi pelaporan hingga validasi closing <strong>(Done/TECO)</strong> dalam tempo kurang dari 24 jam.
        </p>
      </div>

      <strong style="font-size: 7.7pt; color: #0f172a; display: block; margin: 5px 0 2.5px 0;">📑 SISTEMATIKA &amp; STRUKTUR BUKU PANDUAN (16 MODUL OPERASIONAL)</strong>
      <table style="font-size: 7pt; margin-bottom: 5px;">
        <thead>
          <tr>
            <th style="width: 25%;">Bagian / Klaster Panduan</th>
            <th style="width: 18%;">Cakupan Halaman</th>
            <th style="width: 57%;">Fokus Utama &amp; Modul Operasional</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Bagian I: Fondasi Strategis</strong></td>
            <td>Halaman 1 &ndash; 5</td>
            <td>Diagnostik masalah operasional, alur proses 0 s/d siap (&lt; 15 detik), siklus H-30 s/d (Done/TECO), dan analisa 4 pilar servis.</td>
          </tr>
          <tr>
            <td><strong>Bagian II: Monitoring &amp; Penjadwalan</strong></td>
            <td>Halaman 6 &ndash; 10</td>
            <td>Dasbor Macro KPI, Radar Alert &amp; Mode TV 5 Mekanik, Timeline Servis, Zonal Dispatching 12 Area, dan Modal Buat Plan.</td>
          </tr>
          <tr>
            <td><strong>Bagian III: Unit &amp; Logistik Part</strong></td>
            <td>Halaman 11 &ndash; 14</td>
            <td>Direktori 129 Unit &amp; batas garansi, Dasbor Kebutuhan Part List per Cust, Bilah Aksi Massal H-30 BC, dan List per PN MRP.</td>
          </tr>
          <tr>
            <td><strong>Bagian IV: Integrasi Data &amp; SOP</strong></td>
            <td>Halaman 15 &ndash; 16</td>
            <td>Dropzone unggah SAP <code>EXPORTPS.XLSX</code>, modal pembaruan otomatis, rutinitas tripartit, protokol closing (Done/TECO), &amp; FAQ.</td>
          </tr>
        </tbody>
      </table>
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
        <strong>SIKLUS KOORDINASI TRIPARTIT</strong>
        Rapat Mingguan (Senin 08:30 WIB) &amp; Daily Standup Operasional
      </div>
    </div>
  </div>
</div>
"""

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

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-alert" style="padding: 5px 8px;">
      <div class="card-title" style="color: #b91c1c; font-size: 7.9pt;">🚨 1. Visibilitas Jadwal Servis &amp; Part Terfragmentasi</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Historis:</strong> SPV Service menyusun jadwal kunjungan perawatan berkala pada lembar kerja mandiri, sementara tim logistik (LIS) baru menerima daftar permintaan spare part beberapa hari sebelum teknisi berangkat ke site pelanggan.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Dampak Operasional:</strong> Teknisi tiba di lokasi namun pekerjaan tertunda akibat ketiadaan spare part di gudang cabang, menimbulkan keluhan pelanggan atas unit breakdown.
      </p>
      <p style="font-size: 7pt; color: #1e3a8a; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Dasbor kalender dan jadwal rencana terintegrasi yang memperlihatkan rencana servis beserta status kesiapan spare part secara real-time antar divisi.
      </p>
    </div>

    <div class="card card-warning" style="padding: 5px 8px;">
      <div class="card-title" style="color: #b45309; font-size: 7.9pt;">⚠️ 2. Keterlambatan Penerbitan Quotation Pelanggan</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Historis:</strong> Kebutuhan servis berkala berbayar (non-kontrak) terlambat dikomunikasikan kepada Business Consultant (BC), sehingga pelanggan belum menerima penawaran biaya resmi hingga mendekati jadwal.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Dampak Operasional:</strong> Purchase Order (PO) pelanggan belum terbit saat jatuh tempo pemeliharaan, menyebabkan unit menunda servis dan melewati ambang batas jam operasi aman.
      </p>
      <p style="font-size: 7pt; color: #1e3a8a; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Notifikasi peringatan dini H-30 otomatis agar Business Consultant (BC) dapat menerbitkan quotation resmi jauh hari sebelum hari-H eksekusi.
      </p>
    </div>

    <div class="card card-alert" style="padding: 5px 8px;">
      <div class="card-title" style="color: #b91c1c; font-size: 7.9pt;">🚨 3. Penugasan Teknisi &amp; Komunikasi Lapangan Informal</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Historis:</strong> Koordinasi keberangkatan teknisi dan pemberitahuan jadwal servis ke pelanggan hanya dilakukan melalui pesan instan tanpa format baku dan tanpa integrasi database resmi.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Dampak Operasional:</strong> Tidak ada jejak audit resmi mengenai konfirmasi kesiapan unit di site pelanggan dan status akhir pengerjaan fisik sering tidak tercatat rapi.
      </p>
      <p style="font-size: 7pt; color: #1e3a8a; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Modul penugasan teknisi terpusat dengan generator template WhatsApp otomatis satu-klik yang memuat nomor unit, lokasi, dan rincian pekerjaan.
      </p>
    </div>

    <div class="card card-warning" style="padding: 5px 8px;">
      <div class="card-title" style="color: #b45309; font-size: 7.9pt;">⚠️ 4. Estimasi Kebutuhan Spare Part Tanpa Agregasi Bulanan</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Historis:</strong> Pengecekan ketersediaan material dilakukan parsial per unit pesanan tanpa proyeksi agregat total kebutuhan spare part bulanan di tingkat gudang cabang Palembang.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Dampak Operasional:</strong> Terjadi perebutan alokasi spare part yang sama antar unit dan keterlambatan pengajuan buffer stock untuk komponen fast-moving ke kantor pusat.
      </p>
      <p style="font-size: 7pt; color: #1e3a8a; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Solusi ServiceOps:</strong> Arsitektur tab ganda List per PN (rekapitulasi agregat kebutuhan spare part bulanan) dan List per Cust (alokasi spare part spesifik per unit kerja).
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">🎯 4 TARGET KUANTITATIF TRANSFORMASI OPERASIONAL CABANG PALEMBANG</strong>
  <div class="grid-4" style="margin-bottom: 4px;">
    <div class="card" style="text-align: center; padding: 4.5px 3px; border-top: 3px solid #16a34a;">
      <div style="font-size: 10.5pt; font-weight: 900; color: #15803d; line-height: 1.1;">0 Kasus</div>
      <div style="font-size: 6.9pt; font-weight: 700; color: #0f172a;">Servis Batal Karena Part Kosong</div>
      <div style="font-size: 6.6pt; color: #64748b;">Verifikasi fisik H-7 wajib status Ready</div>
    </div>
    <div class="card" style="text-align: center; padding: 4.5px 3px; border-top: 3px solid #2563eb;">
      <div style="font-size: 10.5pt; font-weight: 900; color: #1d4ed8; line-height: 1.1;">H-30 Hari</div>
      <div style="font-size: 6.9pt; font-weight: 700; color: #0f172a;">Quotation BC Terbit ke Pelanggan</div>
      <div style="font-size: 6.6pt; color: #64748b;">PO pelanggan terbit sebelum hari-H</div>
    </div>
    <div class="card" style="text-align: center; padding: 4.5px 3px; border-top: 3px solid #0891b2;">
      <div style="font-size: 10.5pt; font-weight: 900; color: #0e7490; line-height: 1.1;">100% Klaster</div>
      <div style="font-size: 6.9pt; font-weight: 700; color: #0f172a;">Rute Berbasis 12 Zona Wilayah</div>
      <div style="font-size: 6.6pt; color: #64748b;">Menghemat biaya dinas hingga 35%</div>
    </div>
    <div class="card" style="text-align: center; padding: 4.5px 3px; border-top: 3px solid #7c3aed;">
      <div style="font-size: 10.5pt; font-weight: 900; color: #6d28d9; line-height: 1.1;">(Done/TECO)</div>
      <div style="font-size: 6.9pt; font-weight: 700; color: #0f172a;">Validasi Penyelesaian Tuntas</div>
      <div style="font-size: 6.6pt; color: #64748b;">Tertib administrasi tanpa tugas tertunda</div>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">📊 MATRIKS SASARAN KINERJA &amp; INDIKATOR UTAMA (KPI) OPERASIONAL CABANG PALEMBANG</strong>
  <table style="font-size: 7.1pt; margin-bottom: 4px;">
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

  <div class="grid-2" style="margin-bottom: 3.5px;">
    <div class="card card-callout" style="padding: 4.5px 7px;">
      <strong style="color: #1e3a8a; font-size: 7.4pt; display: block; margin-bottom: 1px;">🛡️ Eliminasi Hambatan Komunikasi Antar Divisi</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        ServiceOps menghilangkan sekat birokrasi manual antara SPV Service, Gudang LIS, dan Business Consultant (BC). Kebutuhan operasional teknik dan ketersediaan logistik tampil transparan dalam satu layar bersama secara real-time.
      </p>
    </div>
    <div class="card card-success" style="padding: 4.5px 7px;">
      <strong style="color: #047857; font-size: 7.4pt; display: block; margin-bottom: 1px;">📈 Jaminan Kontinuitas Operasional Alat Pelanggan</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Pemeliharaan unit tepat waktu menjaga performa mekanis dan produktivitas alat di fasilitas operasional pelanggan, memperkecil risiko unit breakdown tak terduga di seluruh area operasional cabang Palembang.
      </p>
    </div>
  </div>

  <div class="card card-callout" style="padding: 4.5px 8px;">
    <strong style="color: #1e3a8a; font-size: 7.5pt; display: block; margin-bottom: 1px;">📋 DISIPLIN EKSEKUSI OPERASIONAL CABANG PALEMBANG:</strong>
    <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
      Keberhasilan pencapaian seluruh target kuantitatif di atas mensyaratkan kolaborasi harian yang solid antara SPV Service, Logistik (LIS/COP), dan Business Consultant (BC). ServiceOps menghadirkan satu representasi data tunggal yang transparan, akuntabel, dan dapat diakses seketika oleh seluruh pemangku kepentingan cabang.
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

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 0 0 2.5px 0;">🔄 DIAGRAM 5 TAHAP ALUR PENGGUNAAN SERVICEOPS CABANG PALEMBANG</strong>
  <div class="grid-5" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 4.5px 5.5px;">
      <strong style="color: #1e3a8a; font-size: 7.1pt; display: block; margin-bottom: 1px;">1. Ekstraksi SAP</strong>
      <p style="font-size: 6.7pt; color: #334155; margin: 0; line-height: 1.26;">
        Admin unduh laporan T-Code ZIP24N menjadi file resmi <code>EXPORTPS.XLSX</code>.
      </p>
    </div>
    <div class="card card-callout" style="padding: 4.5px 5.5px;">
      <strong style="color: #1e3a8a; font-size: 7.1pt; display: block; margin-bottom: 1px;">2. Drag &amp; Drop</strong>
      <p style="font-size: 6.7pt; color: #334155; margin: 0; line-height: 1.26;">
        File ditarik ke dropzone <code>/master</code> tanpa ubah kolom atau rumus manual.
      </p>
    </div>
    <div class="card card-success" style="padding: 4.5px 5.5px;">
      <strong style="color: #047857; font-size: 7.1pt; display: block; margin-bottom: 1px;">3. Sinkron Unit</strong>
      <p style="font-size: 6.7pt; color: #334155; margin: 0; line-height: 1.26;">
        Sistem perbarui 129 unit, jam operasi terkini (HM), dan deteksi batas garansi.
      </p>
    </div>
    <div class="card card-info" style="padding: 4.5px 5.5px;">
      <strong style="color: #1d4ed8; font-size: 7.1pt; display: block; margin-bottom: 1px;">4. Tarik Matrix Part</strong>
      <p style="font-size: 6.7pt; color: #334155; margin: 0; line-height: 1.26;">
        Kebutuhan spare part per unit hingga servis terakhir terhitung seketika.
      </p>
    </div>
    <div class="card card-callout" style="padding: 4.5px 5.5px;">
      <strong style="color: #1e3a8a; font-size: 7.1pt; display: block; margin-bottom: 1px;">5. Siap Eksekusi</strong>
      <p style="font-size: 6.7pt; color: #334155; margin: 0; line-height: 1.26;">
        Jadwal terdistribusi ke Dasbor, 12 Klaster Zona, dan rekapitulasi penawaran BC.
      </p>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 5px 7.5px;">
      <strong style="color: #1e3a8a; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">⚡ Algoritma Parsing &amp; Pemetaan Cerdas File EXPORTPS.XLSX</strong>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
        Platform ServiceOps membaca data mentah 465 baris servis secara langsung dari file hasil unduhan SAP T-Code ZIP24N (<code>EXPORTPS.XLSX</code>) tanpa memerlukan penyesuaian susunan kolom, pembersihan spasi, atau penataan rumus manual yang sebelumnya <strong>memakan waktu berjam-jam sampai berhari-hari</strong>. Mesin mendeteksi nomor Equipment, Serial Number, jam operasi terkini (HM), tanggal servis, dan identitas pelanggan dalam hitungan detik.
      </p>
    </div>

    <div class="card card-success" style="padding: 5px 7.5px;">
      <strong style="color: #047857; font-size: 7.6pt; display: block; margin-bottom: 1.5px;">📦 Auto-Fetch Database Matrix Part untuk Semua Unit</strong>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.32; text-align: justify;">
        Seketika setelah data unit terbaca, algoritma secara otomatis mencocokkan model alat dengan database <em>Matrix Part</em> resmi. Kebutuhan spare part untuk seluruh unit terhitung secara instan hingga servis terakhir dan langsung terdistribusi ke modul <em>List per Customer</em> (kebutuhan spesifik unit) serta rekapitulasi agregat <em>List per Part Number</em> (kebutuhan logistik bulanan gudang cabang).
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">📊 MATRIKS KOMPARASI: PENGELOLAAN MANUAL VS OTOMASI SERVICEOPS</strong>
  <table style="font-size: 7.1pt; margin-bottom: 4px;">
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

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-info" style="padding: 4.5px 7px;">
      <strong style="color: #1d4ed8; font-size: 7.3pt; display: block; margin-bottom: 1px;">🔍 Penanganan Otomatis Anomali &amp; Jam Operasi (HM)</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Sistem secara otomatis mendeteksi pembaruan jam kerja unit (Hour Meter) yang diekstrak dari SAP. Jika jam kerja melonjak melampaui jadwal rencana servis awal, sistem secara cerdas menyesuaikan status prioritas servis menjadi mendesak (Overdue/H-7) tanpa menghapus catatan historis.
      </p>
    </div>
    <div class="card card-callout" style="padding: 4.5px 7px;">
      <strong style="color: #1e3a8a; font-size: 7.3pt; display: block; margin-bottom: 1px;">🛡️ Proteksi Integritas Rencana Kerja Berjalan</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Pengunggahan rutin file <code>EXPORTPS.XLSX</code> tidak akan menimpa data penugasan teknisi atau status fisik spare part yang telah diverifikasi <span class="badge badge-green">Ready</span> oleh LIS, menjamin stabilitas jadwal operasional yang sedang berjalan di lapangan cabang Palembang.
      </p>
    </div>
  </div>

  <div class="sop-box" style="margin-bottom: 3.5px;">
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

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #1e3a8a; font-size: 7.9pt;">Fase 1: Proyeksi Kebutuhan &amp; Penawaran BC (H-30 s/d H-14)</div>
      <ul style="margin: 0 0 0 12px; padding: 0; font-size: 7pt; color: #334155; line-height: 1.3;">
        <li><strong>Ekstraksi Data:</strong> Admin mengunggah file <code>EXPORTPS.XLSX</code> dari SAP ke ServiceOps.</li>
        <li><strong>Identifikasi Servis:</strong> SPV Service memvalidasi unit yang akan jatuh tempo pada bulan berikutnya.</li>
        <li><strong>Peran Kritis Business Consultant (BC):</strong> Untuk paket servis non-kontrak berbayar, BC menerima notifikasi H-30 untuk menerbitkan penawaran harga resmi (<em>quotation</em>) kepada pelanggan agar Purchase Order (PO) disetujui tepat waktu.</li>
        <li><strong>Proyeksi MRP Logistik:</strong> LIS meninjau total kebutuhan spare part pada tab <em>List per PN</em> untuk penyiapan pasokan.</li>
      </ul>
    </div>

    <div class="card card-warning" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #b45309; font-size: 7.9pt;">Fase 2: Pemastian Fisik Spare Part di Gudang (H-14 s/d H-7)</div>
      <ul style="margin: 0 0 0 12px; padding: 0; font-size: 7pt; color: #334155; line-height: 1.3;">
        <li><strong>Verifikasi Stok Fisik:</strong> Tim LIS memeriksa ketersediaan fisik paket spare part di gudang cabang Palembang.</li>
        <li><strong>Pembaruan Status 1-Klik:</strong> Jika stok lengkap, LIS mengubah status menjadi <span class="badge badge-green">Ready</span>. Jika menunggu kiriman, diberi label <span class="badge badge-yellow">Partial</span>.</li>
        <li><strong>Konfirmasi Jadwal Awal:</strong> SPV Service mengirimkan notifikasi jadwal estimasi ke PIC pelanggan melalui generator pesan WhatsApp resmi ServiceOps.</li>
        <li><strong>Eskalasi Part Inden:</strong> Part yang belum siap dilaporkan dalam rapat koordinasi mingguan.</li>
      </ul>
    </div>

    <div class="card card-info" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #1d4ed8; font-size: 7.9pt;">Fase 3: Penugasan Teknisi &amp; Mobilisasi Logistik (H-7 s/d Hari-H)</div>
      <ul style="margin: 0 0 0 12px; padding: 0; font-size: 7pt; color: #334155; line-height: 1.3;">
        <li><strong>Penugasan Berbasis 12 Zona:</strong> SPV Service menetapkan teknisi penanggung jawab berdasarkan klaster geografis rute perjalanan.</li>
        <li><strong>Staging Material:</strong> Tim LIS menyiapkan paket fisik spare part di rak transit logistik sesuai label nomor unit.</li>
        <li><strong>Penerbitan SPK:</strong> SPV Service menerbitkan Surat Perintah Kerja (SPK) resmi dan mengirim arahan kerja WhatsApp ke teknisi.</li>
        <li><strong>Konfirmasi Site Pelanggan:</strong> Memastikan izin masuk (permit) dan kesiapan unit di lokasi pelanggan.</li>
      </ul>
    </div>

    <div class="card card-success" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #047857; font-size: 7.9pt;">Fase 4: Eksekusi Lapangan &amp; Validasi (Done/TECO) (Hari-H s/d Selesai)</div>
      <ul style="margin: 0 0 0 12px; padding: 0; font-size: 7pt; color: #334155; line-height: 1.3;">
        <li><strong>Pengerjaan Fisik Servis:</strong> Teknisi melaksanakan perawatan berkala sesuai standar operasional dealer resmi.</li>
        <li><strong>Pencatatan Jam Operasi Aktual:</strong> Teknisi mencatat Hour Meter (HM) akhir, jam kerja riil, dan lembar kerja fisik servis.</li>
        <li><strong>Validasi Penyelesaian Tuntas:</strong> SPV Service memvalidasi berita acara servis dan memperbarui status pengerjaan di ServiceOps menjadi <em>Selesai</em>.</li>
        <li><strong>Closing Administrasi:</strong> Status pekerjaan resmi ditutup dengan status <strong>(Done/TECO)</strong>.</li>
      </ul>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">📋 MATRIKS TANGGUNG JAWAB &amp; ARUS DOKUMEN OPERASIONAL TRIPARTIT CABANG PALEMBANG</strong>
  <table style="font-size: 7.1pt; margin-bottom: 4px;">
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

  <div class="grid-2" style="margin-bottom: 3.5px;">
    <div class="card card-callout" style="padding: 4.5px 7.5px;">
      <strong style="color: #1e3a8a; font-size: 7.5pt; display: block; margin-bottom: 1px;">🛡️ Checkpoint Proteksi 3-Pintu (Zero Service Cancellation)</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Sistem menerapkan 3 gerbang proteksi ketat: (1) Di H-30 pastikan quotation terbit, (2) Di H-7 pastikan fisik spare part di gudang berstatus Ready, (3) Di H-2 pastikan izin site terbit. Teknisi tidak diizinkan berangkat jika salah satu gerbang belum terpenuhi.
      </p>
    </div>
    <div class="card card-success" style="padding: 4.5px 7.5px;">
      <strong style="color: #047857; font-size: 7.5pt; display: block; margin-bottom: 1px;">⏱️ Disiplin Validasi Closing (Done/TECO) Maksimal 24 Jam</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Setelah pekerjaan servis fisik tuntas dan unit diuji jalan di hadapan pelanggan, teknisi dan SPV Service wajib menyelesaikan input data dan penutupan status <strong>(Done/TECO)</strong> di ServiceOps dan SAP maksimal 24 jam demi ketertiban administrasi cabang.
      </p>
    </div>
  </div>

  <div class="card card-alert" style="padding: 4px 7.5px; margin-bottom: 3.5px;">
    <strong style="color: #b91c1c; font-size: 7.4pt; display: block; margin-bottom: 1px;">🚨 PROTOKOL ESKALASI KETERLAMBATAN &amp; TINDAKAN KOREKTIF TRIPARTIT</strong>
    <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
      Jika pada H-14 persetujuan PO pelanggan belum diperoleh oleh Business Consultant (BC), atau pada H-7 fisik spare part di gudang masih berstatus <span class="badge badge-yellow">Partial</span>/<span class="badge badge-red">Pending</span>, sistem secara otomatis memberi tanda peringatan pada dasbor mingguan. Rapat koordinasi Senin pagi menjadi forum wajib untuk memutuskan percepatan mutasi stok antar cabang atau penyesuaian rute dinas teknisi.
    </p>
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

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="card card-callout" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #1e3a8a; font-size: 7.9pt;">🔍 Pilar 1: First Gratis Check (FGC)</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Karakteristik:</strong> Program inspeksi perdana purna-jual unit baru (100–250 jam operasi pertama). Kebutuhan spare part paket FGC ditanggung sepenuhnya sebagai komitmen purna-jual awal perusahaan.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> SPV Service wajib memantau tanggal delivery dari data master unit. Logistik (LIS/COP) menyiapkan paket spare part FGC secara terjadwal. Peluang strategis menjaga relasi awal dan kepuasan pelanggan atas performa unit baru.
      </p>
    </div>

    <div class="card card-callout" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #1e3a8a; font-size: 7.9pt;">📑 Pilar 2: Periodic Service Contract (PS Contract)</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Karakteristik:</strong> Perawatan berkala reguler berdasarkan kontrak pemeliharaan aktif. Jadwal servis telah terikat secara kontraktual dengan interval jam kerja (HM) yang terdefinisi pasti.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> LIS dapat memproyeksikan kebutuhan spare part secara pasti 30 hari ke depan. SPV Service menjamin ketersediaan teknisi pada jadwal yang disepakati guna memenuhi Service Level Agreement (SLA) kontrak.
      </p>
    </div>

    <div class="card card-warning" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #b45309; font-size: 7.9pt;">💼 Pilar 3: Periodic Service Non-Contract (PS Non-Contract)</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Karakteristik:</strong> Perawatan berkala unit di luar masa kontrak atau tanpa kontrak pemeliharaan aktif. Pembiayaan spare part dan jasa servis bersifat transaksional per pengerjaan.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> Memerlukan penerbitan penawaran / quotation resmi oleh Business Consultant (BC) pada H-30. SPV Service dan BC berkoordinasi erat agar Purchase Order (PO) pelanggan terbit tepat sebelum jadwal eksekusi servis.
      </p>
    </div>

    <div class="card card-info" style="padding: 5px 7.5px;">
      <div class="card-title" style="color: #1d4ed8; font-size: 7.9pt;">🚜 Pilar 4: Rental Support Maintenance</div>
      <p style="font-size: 7pt; color: #334155; margin: 0 0 2px 0; line-height: 1.3; text-align: justify;">
        <strong>Status Karakteristik:</strong> Pemeliharaan rutin untuk unit sewa (rental fleet) milik perusahaan yang beroperasi di fasilitas operasional pelanggan.
      </p>
      <p style="font-size: 7pt; color: #334155; margin: 0; line-height: 1.3; text-align: justify;">
        <strong>Implikasi &amp; Peluang Operasional:</strong> Prioritas ketersediaan unit tertinggi (100% target physical availability). LIS menyediakan buffer spare part kritis di site atau gudang cabang untuk meminimalkan waktu henti unit (downtime).
      </p>
    </div>
  </div>

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">📋 MATRIKS KLASIFIKASI OPERASIONAL &amp; PERLAKUAN LOGISTIK 4 PILAR SERVIS</strong>
  <table style="font-size: 7.1pt; margin-bottom: 4px;">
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

  <div class="grid-2" style="margin-bottom: 3.5px;">
    <div class="card card-callout" style="padding: 4.5px 7.5px;">
      <strong style="color: #1e3a8a; font-size: 7.5pt; display: block; margin-bottom: 1px;">⚙️ Logika Matriks Part Dinamis di Platform ServiceOps</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Setiap pilar memiliki relasi otomatis dengan modul <em>Matrix Part</em> di ServiceOps. Begitu rencana servis dibentuk, sistem secara cerdas mencocokkan tipe model alat dan interval jam kerja untuk menentukan paket spare part resmi yang dibutuhkan, mengeliminasi proses penentuan manual yang rentan kekeliruan.
      </p>
    </div>
    <div class="card card-warning" style="padding: 4.5px 7.5px;">
      <strong style="color: #b45309; font-size: 7.5pt; display: block; margin-bottom: 1px;">💼 Pengawalan Komersial Proaktif H-30 oleh BC</strong>
      <p style="font-size: 6.9pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Khusus untuk unit pilar PS Non-Contract, peran Business Consultant (BC) adalah kunci kelancaran operasional. Melalui radar H-30 di ServiceOps, BC mendapatkan daftar awal unit yang akan jatuh tempo dan segera mengajukan penawaran harga resmi (quotation) sehingga persetujuan PO pelanggan diperoleh sebelum jadwal servis tiba.
      </p>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 3.5px;">
    <div class="card card-info" style="padding: 4.5px 7.5px;">
      <strong style="color: #1d4ed8; font-size: 7.4pt; display: block; margin-bottom: 1px;">💰 Alur Billing &amp; Penagihan Tepat Waktu</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Dengan tertibnya validasi penyelesaian (Done/TECO) di sistem, invoice jasa dan pemakaian spare part dapat diterbitkan seketika oleh bagian administrasi keuangan cabang, mempercepat arus kas dari pelanggan.
      </p>
    </div>
    <div class="card card-success" style="padding: 4.5px 7.5px;">
      <strong style="color: #047857; font-size: 7.4pt; display: block; margin-bottom: 1px;">🛡️ Perlindungan Hak Klaim Garansi Servis Purna-Jual</strong>
      <p style="font-size: 6.8pt; color: #334155; margin: 0; line-height: 1.28; text-align: justify;">
        Pada pilar FGC, ketepatan waktu servis sebelum ambang batas garansi menjamin biaya kompensasi penggantian spare part dan jasa teknisi diterima penuh dari pihak prinsipal pabrik tanpa pemotongan biaya.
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

# PAGE 06: DASHBOARD MACRO
page_06 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 1: DASHBOARD MONITORING SERVICE</div>
    <h2>Dasbor Monitoring Eksekutif: Macro KPI, Dual-Gauge, &amp; Tren 12 Bulan</h2>
  </div>

  <p class="lead">
    Pusat komando visual untuk mengevaluasi efektivitas eksekusi servis berkala, memantau tren pencapaian tahunan, dan menganalisa kepatuhan jadwal pemeliharaan seluruh unit di cabang Palembang.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 1: DASBOR UTAMA &bull; MACRO KPI, TREN BULANAN, DUAL-GAUGE &amp; REKAP KUARTAL</span>
      <span>RUTE: /dashboard</span>
    </div>
    <img src="{img_dash_utama}" alt="Dashboard Utama ServiceOps" style="height: 275px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Filter Periode &amp; 5 Macro KPI</strong>
      <p>Pilihan periode fleksibel (Bulan, Tahun, Semua). 5 kartu metrik interaktif:</p>
      <ul>
        <li><strong>Total Plan (187):</strong> Target total beban servis.</li>
        <li><strong>Sudah Servis (120 - 64%):</strong> Realisasi tuntas.</li>
        <li><strong>Terjadwal (46) &bull; Terlambat (21):</strong> Rencana aktif &amp; overdue.</li>
        <li><strong>Sedang Dikerjakan (0):</strong> Teknisi aktif site.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Tren 12 Bulan &amp; Rekap Kuartal</strong>
      <p>Grafik batang bulanan Januari s/d Desember:</p>
      <ul>
        <li>3 indikator warna: Hijau (Selesai), Merah (Overdue), Biru (Terjadwal). Klik batang untuk menyaring data per bulan!</li>
        <li><strong>Rekap Kuartal (Q1–Q4):</strong> Evaluasi per 3 bulan (Q1: 89%, Q2: 94%, Q3: 55%, Q4: 0%) dengan tombol <em>Buka List ↗</em>.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Dual-Gauge &amp; Rincian Pilar</strong>
      <p>Dua indikator performa utama cabang:</p>
      <ul>
        <li><strong>Kesehatan Servis (89% On-Track):</strong> Rasio on-time rate unit patuh jadwal servis.</li>
        <li><strong>Realisasi Target Kuota (64%):</strong> Pemenuhan kuota terhadap sisa 106 hari kerja kalender.</li>
        <li><strong>Rincian Pilar:</strong> FGC 98%, PS1 74%, PS2 20%, PS3 78%.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Filter Interaktif Klik Batang &amp; Tombol Kuartal</strong>
      <p>
        Pengguna cukup mengklik salah satu batang bulan pada grafik tren 12 bulan atau tombol <em>Buka List ↗</em> pada kartu kuartal (Q1–Q4) untuk seketika memfilter seluruh rencana kerja terkait tanpa perlu membuka menu terpisah.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Logika Dual-Gauge Real-Time Calculation</strong>
      <p>
        Menggabungkan parameter kepatuhan jadwal (Kesehatan Servis) dengan laju serapan target terhadap sisa hari kalender operasional cabang Palembang (Realisasi Target Kuota), memberikan proyeksi pencapaian akhir tahun yang presisi.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (SOP PENGGUNAAN DASBOR)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Cek KPI</strong>
        <p>Buka <code>/dashboard</code>, evaluasi kartu metrik Terlambat (21) dan Terjadwal (46) untuk prioritas harian.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Saring Bulan</strong>
        <p>Klik batang bulan berjalan pada grafik tren untuk melihat antrean unit kerja yang membutuhkan tindakan.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Pantau Gauge</strong>
        <p>Tinjau Dual-Gauge guna mengukur gap kuota pemeliharaan terhadap sisa 106 hari kerja kalender cabang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Mode TV</strong>
        <p>Klik tombol <em>Mode TV / Presentasi</em> untuk menampilkan dasbor pada layar monitor aula rapat cabang.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Memberikan pimpinan cabang Palembang dan SPV Service visibilitas seketika mengenai performa pencapaian target tanpa perlu menyusun laporan manual berlembar-lembar. Deteksi keterlambatan dapat dilakukan sedini mungkin sehingga alokasi teknisi dan pengadaan spare part dapat segera disesuaikan sebelum terjadi kegagalan operasional di lokasi pelanggan.
    </p>
  </div>
</div>
"""

# PAGE 07: DASHBOARD ALERT & 5 MEKANIK
page_07 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MONITORING KAPASITAS LAPANGAN</div>
    <h2>Dashboard Monitoring: Radar Peringatan Dini &amp; Kapasitas Beban 5 Mekanik</h2>
  </div>

  <p class="lead">
    Pemantauan terpusat jadwal servis mendesak, radar unit mendekati akhir masa garansi, serta visualisasi pemerataan beban kerja seluruh teknisi mekanik melalui fitur Mode TV.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 2: RADAR PLAN SERVIS TERDEKAT &amp; DISTRIBUSI BEBAN KERJA 5 TEKNISI (MODE TV)</span>
      <span>RUTE: /dashboard (Layar Presentasi)</span>
    </div>
    <img src="{img_dash_alert_mekanik}" alt="Radar Alert & Beban Mekanik" style="height: 275px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Radar Plan Servis Terdekat</strong>
      <p>Penyaringan instan 4 kategori mendesak:</p>
      <ul>
        <li><strong>Overdue (23):</strong> Unit terlambat servis operasional.</li>
        <li><strong>H-7 (5):</strong> Jatuh tempo minggu berjalan (siap jalan).</li>
        <li><strong>H-30 (10):</strong> Jatuh tempo bulan depan (tahap BC).</li>
        <li><strong>Garansi (3):</strong> Mendekati batas akhir garansi pabrik.</li>
        <li>Tombol <em>Buka Modal Alert &rarr;</em> untuk tinjauan penuh.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Pemerataan Beban 5 Mekanik</strong>
      <p>Indikator kapasitas kerja teknisi cabang:</p>
      <ul>
        <li><strong>Total Teknisi:</strong> 5 orang mekanik operasional aktif.</li>
        <li><strong>Rata Beban Riil:</strong> 13.4 rencana servis per teknisi.</li>
        <li><strong>Distribusi Beban Riil:</strong> Rohim (22 plan), Wira (21 plan), Reza (15 plan), Nova (5 plan), Ikhsan (4 plan).</li>
        <li><strong>Belum Ditugasi:</strong> Terpantau untuk alokasi SPV.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Fitur Unggulan Mode TV</strong>
      <p>Optimalisasi layar monitor kantor cabang:</p>
      <ul>
        <li>Tampilan layar penuh khusus monitor aula/ruang rapat cabang Palembang dengan kontras tinggi.</li>
        <li><strong>Fitur Auto-Slide:</strong> Berganti halaman otomatis antara Macro KPI dan Peringatan Tindakan.</li>
        <li>Navigasi keyboard instan: F (Fullscreen), Space (Pause), Panah (Next/Prev).</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Logika Deteksi Radar Alert Otomatis</strong>
      <p>
        Sistem secara konstan membandingkan tanggal jatuh tempo dengan tanggal hari ini serta tanggal akhir garansi unit. Tab Overdue, H-7, H-30, dan Garansi terbarui otomatis tanpa intervensi manual penginputan data.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Algoritma Pemerataan Beban 5 Mekanik Cabang</strong>
      <p>
        Grafik batang horizontal visual memperlihatkan rasio penugasan riil per mekanik, memudahkan SPV Service mengidentifikasi mekanik yang kelebihan beban (overload) dan mengalihkan penugasan ke teknisi lain yang memiliki slot luang.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (RADAR ALERT &amp; PENUGASAN MEKANIK)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Cek Standup</strong>
        <p>Akses radar alert pada sesi briefing pagi untuk meninjau 23 unit Overdue dan 5 unit H-7.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Evaluasi Part</strong>
        <p>Pastikan unit prioritas memiliki label Ready sebelum mekanik ditugaskan berangkat ke lokasi.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Seimbangkan Beban</strong>
        <p>Tinjau grafik beban 5 teknisi; alihkan unit dari Rohim/Wira ke Nova/Ikhsan agar proporsional.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Tayangkan Mode TV</strong>
        <p>Aktifkan Mode TV Auto-Slide di layar kantor untuk pemantauan bersama sepanjang jam kerja.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Mencegah terjadinya kelebihan beban kerja (overload) pada mekanik senior tertentu, menjaga standar keselamatan kerja teknisi, serta memastikan seluruh unit berstatus mendesak (Overdue dan H-7) mendapatkan penugasan teknisi yang proporsional sesuai keahlian dan zona wilayahnya tanpa ada unit yang terabaikan.
    </p>
  </div>
</div>
"""

# PAGE 08: PLANS TIMELINE
page_08 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 2: PLAN SERVICE</div>
    <h2>Plan Service: Manajemen Jadwal Servis Terpadu &amp; Timeline Multi-Filter</h2>
  </div>

  <p class="lead">
    Modul pengelolaan jadwal servis komprehensif yang memadukan tampilan linimasa interaktif, penyaringan multi-kriteria, dan penugasan mekanik untuk menjamin eksekusi tepat waktu.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 3: PLAN SERVICE &bull; LINIMASA JADWAL KERJA, MULTI-FILTER &amp; STATUS KESIAPAN SPARE PART</span>
      <span>RUTE: /plans (Tampilan Timeline)</span>
    </div>
    <img src="{img_plans_timeline}" alt="Plan Service Timeline" style="height: 275px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Multi-Filter &amp; Pencarian Instan</strong>
      <p>Penyaringan presisi rencana kerja unit:</p>
      <ul>
        <li><strong>Status Servis:</strong> Terjadwal, Overdue, Selesai.</li>
        <li><strong>Pilar Servis:</strong> FGC, PS1, PS2, PS3.</li>
        <li><strong>Area Operasional:</strong> Filter zona wilayah kerja.</li>
        <li>Kotak pencarian instan: Cari nomor Equipment, Model, atau Nama Pelanggan seketika.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Linimasa Kalender Visual Interaktif</strong>
      <p>Matriks visual horizontal jadwal bulanan:</p>
      <ul>
        <li>Setiap baris menampilkan nomor unit, model alat, customer, jam kerja (HM), dan nama teknisi.</li>
        <li><strong>Badge Status Material:</strong> Ikon visual langsung menunjukkan apakah paket spare part berstatus <span class="badge badge-green">Ready</span>, <span class="badge badge-yellow">Partial</span>, atau <span class="badge badge-red">Pending</span>.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Bilah Tombol Aksi Cepat</strong>
      <p>Kontrol operasional satu sentuhan:</p>
      <ul>
        <li><strong>+ Buat Plan:</strong> Membuka modal rencana baru.</li>
        <li><strong>Ekspor Excel:</strong> Unduh jadwal kerja cabang.</li>
        <li><strong>Navigasi Tampilan:</strong> Alih tampilan antara Timeline horizontal dan klaster <em>📍 By Area</em>.</li>
        <li><strong>Buka Modal Alert:</strong> Filter fokus unit kritis.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Indikator Kesiapan Spare Part Terintegrasi di Baris Servis</strong>
      <p>
        SPV Service tidak perlu lagi menelepon gudang atau membuka aplikasi lain. Di samping setiap jadwal servis unit, indikator visual warna langsung memperlihatkan apakah fisik spare part sudah lengkap dan siap diambil di gudang cabang.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Multi-Filter Cerdas Terpadu</strong>
      <p>
        Mengombinasikan filter pilar, status servis, dan wilayah klaster sekaligus. SPV Service dapat mengisolasi unit spesifik (misal: seluruh pilar FGC di area Muara Enim yang spare part-nya sudah Ready) hanya dalam 2 kali klik.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (MANAJEMEN JADWAL SERVIS DI /PLANS)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Tentukan Periode</strong>
        <p>Buka <code>/plans</code>, pilih filter bulan yang ditargetkan untuk meninjau seluruh rencana kerja unit.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Filter Prioritas</strong>
        <p>Gunakan filter status untuk mengisolasi unit Overdue dan unit yang jatuh tempo dalam 7 hari ke depan.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Verifikasi Part</strong>
        <p>Pastikan unit memiliki status part Ready sebelum SPV Service mencetak SPK dan menugaskan teknisi.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Validasi Selesai</strong>
        <p>Pasca servis lapangan, klik unit dan perbarui status menjadi Selesai dengan validasi (Done/TECO).</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Menghilangkan kebingungan jadwal antar teknisi, menyatukan seluruh jadwal servis ke dalam satu pandangan transparan, dan memastikan teknisi hanya diberangkatkan ke site pelanggan jika spare part telah terverifikasi siap, sehingga memangkas risiko pembatalan servis hingga 0 kasus.
    </p>
  </div>
</div>
"""

# PAGE 09: PLANS BY AREA
page_09 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 2: PLAN SERVICE (TAB BY AREA)</div>
    <h2>Plan Service: Optimasi Rute Lapangan 12 Klaster Zona &amp; Penugasan Massal</h2>
  </div>

  <p class="lead">
    Pengelompokan rencana servis berdasarkan klaster geografis operasional cabang Palembang untuk memaksimalkan efisiensi rute dinas dan memangkas biaya transportasi teknisi.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 4: TAB BY AREA &bull; KLASTERISASI 12 ZONA WILAYAH &amp; PENUGASAN MASSAL TEKNISI</span>
      <span>RUTE: /plans (Sub-menu By Area)</span>
    </div>
    <img src="{img_plans_by_area}" alt="Plan Service By Area" style="height: 275px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. 12 Klaster Zona Wilayah Palembang</strong>
      <p>Pengelompokan unit berbasis lokasi geografis:</p>
      <ul>
        <li><strong>Palembang:</strong> 12 unit perkotaan &amp; sekitarnya.</li>
        <li><strong>Muara Enim:</strong> 11 unit area tambang/perkebunan.</li>
        <li><strong>Zona Lainnya:</strong> Banyuasin, Sekayu, Lahat, Belitung, Jambi, dll.</li>
        <li>Setiap zona menampilkan badge jumlah rencana aktif.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Penugasan Massal 1-Klik per Zona</strong>
      <p>Efisiensi plotting teknisi per klaster:</p>
      <ul>
        <li>Dropdown <em>Pilih Mekanik</em> di setiap kartu wilayah.</li>
        <li>Tombol <strong>Simpan Penugasan:</strong> Menetapkan teknisi penanggung jawab ke seluruh unit dalam zona tersebut sekaligus.</li>
        <li>Mengeliminasi penugasan manual satu demi satu.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Ringkasan Status per Klaster</strong>
      <p>Informasi operasional terpadu per area:</p>
      <ul>
        <li>Status kesiapan spare part untuk seluruh unit di zona tersebut.</li>
        <li>Akumulasi sisa hari pengerjaan unit terdekat.</li>
        <li>Indikator jarak dan estimasi durasi rangkaian perjalanan dinas mekanik.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Bulk Assignment Mekanik Berbasis Wilayah</strong>
      <p>
        SPV Service dapat memilih teknisi tertentu (misal: Rohim atau Reza) dan menugaskannya ke belasan unit dalam satu klaster wilayah (contoh: Muara Enim) hanya dengan satu kali klik pada tombol Simpan Penugasan.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Algoritma Optimasi Rute Perjalanan Dinas</strong>
      <p>
        Mengonsolidasikan kunjungan servis unit-unit pelanggan yang berada dalam satu koridor geografis yang sama, sehingga teknisi dapat menangani beberapa unit sekaligus dalam satu surat tugas perjalanan dinas.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (ZONAL DISPATCHING BY AREA)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Akses By Area</strong>
        <p>Buka menu <code>/plans</code> dan beralih ke tab tampilan <em>📍 By Area</em>.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Pilih Klaster</strong>
        <p>Pilih zona target dinas (misal: Muara Enim yang memiliki 11 unit rencana aktif).</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Cek Part Zona</strong>
        <p>Pastikan seluruh unit di klaster tersebut memiliki status spare part Ready di gudang cabang.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Simpan Massal</strong>
        <p>Pilih teknisi pada dropdown klaster, lalu klik <em>Simpan Penugasan</em> untuk memetakan rute dinas.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Menghemat biaya bahan bakar dinas, tol, dan akomodasi penginapan teknisi hingga 35%. Mencegah teknisi bolak-balik ke area yang sama dalam waktu berdekatan, serta memaksimalkan rasio pengerjaan unit per kunjungan dinas lapangan di cabang Palembang.
    </p>
  </div>
</div>
"""

# PAGE 10: PLANS MODAL
page_10 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; DETAIL MODAL KERJA</div>
    <h2>Plan Service: Modal Pembuatan Plan, 3 Basis Jadwal, &amp; Tarik Matriks Part</h2>
  </div>

  <p class="lead">
    Antarmuka pembuatan jadwal rencana pemeliharaan baru yang dilengkapi dengan opsi basis operasional yang fleksibel, perlindungan masa garansi pabrik, dan penarikan otomatis paket spare part.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 5: MODAL BUAT PLAN &bull; 3 BASIS PENJADWALAN, PROTEKSI GARANSI &amp; TARIK MATRIX PART</span>
      <span>RUTE: /plans (Form Modal Buat Plan)</span>
    </div>
    <img src="{img_plans_modal}" alt="Modal Buat Plan ServiceOps" style="height: 275px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. 3 Pilihan Basis Penjadwalan</strong>
      <p>Fleksibilitas penentuan tanggal rencana:</p>
      <ul>
        <li><strong>Berdasarkan Waktu:</strong> Mengikuti kalender rutin berkala.</li>
        <li><strong>Rekomendasi Jam Operasi (HM):</strong> Kalkulasi proyeksi utilisasi harian alat.</li>
        <li><strong>Akhir Garansi (Warranty Limit):</strong> Mengunci batas klaim pabrik.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Tombol: ↺ Gunakan Akhir Warranty</strong>
      <p>Proteksi garansi purna-jual pelanggan:</p>
      <ul>
        <li>Tombol cepat untuk menyetel tanggal rencana servis persis sebelum batas garansi pabrik berakhir.</li>
        <li>Menghindari penolakan klaim akibat keterlambatan tanggal servis di sistem prinsipal.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Auto-Fetch Matrix Part Paket Part</strong>
      <p>Integrasi database spare part resmi:</p>
      <ul>
        <li>Saat nomor unit, model alat, dan pilar servis dipilih, sistem langsung menarik seluruh daftar spare part resmi yang dibutuhkan.</li>
        <li>Otomatis menentukan estimasi jam kerja dan alokasi teknisi.</li>
      </ul>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom: 4px;">
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 1: Proteksi Garansi Pabrik (Tombol ↺ Gunakan Akhir Warranty)</strong>
      <p>
        Menyelamatkan hak servis gratis pelanggan dengan memastikan jadwal servis dikunci sebelum masa garansi 12 bulan berakhir. Sistem mencegah risiko kerugian finansial cabang akibat penolakan klaim garansi oleh prinsipal pabrik.
      </p>
    </div>
    <div class="feature-highlight-card">
      <strong>🌟 Fitur Unggulan 2: Integrasi Seketika ke Modul Kebutuhan Spare Part</strong>
      <p>
        Setiap kali rencana servis baru disimpan melalui modal ini, kebutuhan spare part unit langsung tersinkronisasi ke tab <em>List per Customer</em> dan menambah akumulasi kebutuhan barang pada tab <em>List per Part Number</em> tanpa entri ulang manual.
      </p>
    </div>
  </div>

  <div class="sop-box">
    <div class="sop-title">🛠️ PANDUAN OPERASIONAL LANGKAH DEMI LANGKAH (PEMBUATAN RENCANA SERVIS BARU)</div>
    <div class="grid-4">
      <div class="sop-step-card">
        <strong>Langkah 1: Buka Modal</strong>
        <p>Klik tombol <code>+ Buat Plan</code> di pojok kanan atas layar modul Plan Service.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 2: Pilih Unit</strong>
        <p>Pilih nomor unit; data model alat, serial number, dan nama pelanggan terisi otomatis.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 3: Kunci Garansi</strong>
        <p>Pilih pilar servis; klik tombol <em>↺ Gunakan Akhir Warranty</em> jika unit mendekati batas akhir garansi.</p>
      </div>
      <div class="sop-step-card">
        <strong>Langkah 4: Simpan Rencana</strong>
        <p>Periksa paket spare part yang ditarik, tetapkan mekanik pelaksana, lalu klik <em>Simpan Rencana</em>.</p>
      </div>
    </div>
  </div>

  <div class="impact-banner">
    <strong>💡 DAMPAK NYATA TERHADAP OPERASIONAL CABANG PALEMBANG:</strong>
    <p>
      Menghilangkan kekeliruan pemilihan paket spare part manual, melindungi hak klaim garansi gratis pelanggan dari risiko kedaluwarsa, serta memastikan proses pengadaan logistik di gudang cabang langsung terpicu sejak menit pertama rencana servis dibuat.
    </p>
  </div>
</div>
"""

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
    <img src="{img_data_unit}" alt="Data Unit ServiceOps" style="height: 275px;" />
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
    <img src="{img_parts_cust_dash}" alt="Kebutuhan Spare Part Dasbor" style="height: 275px;" />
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
    <img src="{img_parts_cust_bulk}" alt="Bulk Update Spare Part" style="height: 275px;" />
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
    <img src="{img_parts_pn}" alt="Spare Part List per Part Number" style="height: 275px;" />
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
      <img src="{img_import_excel}" alt="Dropzone Import Excel" style="height: 230px;" />
    </div>
    <div class="screenshot-box" style="margin: 0;">
      <div class="screenshot-header">
        <span>TAMPILAN 10B: MODAL UPDATE OTOMATIS (&lt;15 DETIK)</span>
        <span>KONFIRMASI PARSING</span>
      </div>
      <img src="{img_form_upload}" alt="Form Update Otomatis" style="height: 230px;" />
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

  <strong style="font-size: 7.8pt; color: #0f172a; display: block; margin: 3.5px 0 2px 0;">🔄 RINGKASAN SIKLUS KOLABORASI HARIAN &amp; MINGGUAN CABANG:</strong>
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

  <div class="grid-2" style="margin-bottom: 3.5px;">
    <div class="card card-callout" style="padding: 4px 7px;">
      <strong style="color: #1e3a8a; font-size: 7.4pt; display: block; margin-bottom: 1px;">📋 SOP 5 Langkah Penutupan Resmi Status (Done/TECO)</strong>
      <ol style="margin: 0 0 0 11px; padding: 0; font-size: 6.8pt; color: #334155; line-height: 1.26;">
        <li>Teknisi menuntaskan pengerjaan fisik servis dan uji fungsi unit di site.</li>
        <li>Pencatatan Hour Meter (HM) aktual dan pengisian lembar kerja servis.</li>
        <li>Verifikasi administrasi pemakaian spare part oleh tim LIS gudang.</li>
        <li>Approval teknis penyelesaian servis oleh SPV Service di ServiceOps.</li>
        <li>Penutupan status resmi <strong>(Done/TECO)</strong> di ServiceOps dan SAP &le; 24 jam.</li>
      </ol>
    </div>

    <div class="card card-success" style="padding: 4px 7px;">
      <strong style="color: #047857; font-size: 7.4pt; display: block; margin-bottom: 1px;">📑 Kriteria Validitas Berita Acara Servis Lapangan</strong>
      <ul style="margin: 0 0 0 11px; padding: 0; font-size: 6.8pt; color: #334155; line-height: 1.26;">
        <li>Tanda tangan dan cap resmi PIC operasional pelanggan di lokasi.</li>
        <li>Kesesuaian Serial Number dan Equipment SAP pada fisik alat.</li>
        <li>Pencatatan spare part bekas ganti yang diserahterimakan kembali.</li>
        <li>Foto dokumentasi unit sebelum dan sesudah pelaksanaan servis.</li>
      </ul>
    </div>
  </div>

  <strong style="font-size: 7.5pt; color: #0f172a; display: block; margin: 3px 0 1.5px 0;">❓ PERTANYAAN SERING DIAJUKAN (FAQ OPERASIONAL CABANG PALEMBANG)</strong>
  <div style="font-size: 6.8pt; line-height: 1.26; color: #334155;">
    <p style="margin: 0 0 2px 0;">
      <strong>Q1: Bagaimana ServiceOps memitigasi risiko penolakan klaim garansi servis gratis oleh prinsipal?</strong><br />
      <em>Jawab:</em> Melalui tombol proteksi <em>↺ Gunakan Akhir Warranty</em> di modal plan. SPV Service mengunci jadwal servis sebelum masa garansi 12 bulan habis, memastikan hak klaim garansi cabang sah diterima prinsipal.
    </p>
    <p style="margin: 0 0 2px 0;">
      <strong>Q2: Bagaimana peran Business Consultant (BC) mengoptimalkan omset penjualan spare part cabang?</strong><br />
      <em>Jawab:</em> Memanfaatkan radar H-30 pada tab <em>List per Cust</em>. Sistem mengidentifikasi kebutuhan item spare part berbayar 30 hari lebih awal, memberi waktu memadai bagi BC untuk menerbitkan quotation dan mengunci PO pelanggan.
    </p>
    <p style="margin: 0 0 2px 0;">
      <strong>Q3: Bagaimana fitur Zonal Dispatch "By Area" mendukung efisiensi biaya operasional cabang Palembang?</strong><br />
      <em>Jawab:</em> Mengelompokkan unit dalam 12 klaster geografis (Muara Enim, Lahat, Sekayu, dll.), memungkinkan SPV menugaskan teknisi dalam satu rangkaian perjalanan dinas terpadu, memangkas biaya transportasi hingga 35%.
    </p>
    <p style="margin: 0 0 2px 0;">
      <strong>Q4: Apakah penundaan tanggal servis di site pelanggan akan mengacaukan manajemen stok LIS di gudang?</strong><br />
      <em>Jawab:</em> Tidak. Tim LIS mengelola spare part secara terpadu mengacu pada kebutuhan bulanan di <em>List per PN</em>. Jika terjadi penundaan di site, fisik spare part tetap aman tersimpan di gudang cabang dan siap dieksekusi saat jadwal baru disepakati.
    </p>
    <p style="margin: 0;">
      <strong>Q5: Bagaimana prosedur pembaruan data rutin menggunakan file SAP EXPORTPS.XLSX tanpa merusak jadwal berjalan?</strong><br />
      <em>Jawab:</em> Cukup unggah file <code>EXPORTPS.XLSX</code> ke dropzone <code>/master</code>. Algoritma otomatis menyinkronkan data baru dalam waktu kurang dari 15 detik tanpa menghapus rencana servis yang sedang aktif berjalan.
    </p>
  </div>

  <div class="grid-4" style="margin-top: 4px; text-align: center; font-size: 6.8pt; color: #334155;">
    <div style="border: 1px dashed #cbd5e1; padding: 3.5px; border-radius: 4px; background: #f8fafc;">
      <strong style="display: block; color: #1e3a8a; font-size: 6.9pt;">SPV SERVICE</strong>
      <span style="display: block; font-size: 6.3pt; color: #64748b; margin-top: 10px;">Validasi Perencanaan</span>
    </div>
    <div style="border: 1px dashed #cbd5e1; padding: 3.5px; border-radius: 4px; background: #f8fafc;">
      <strong style="display: block; color: #1e3a8a; font-size: 6.9pt;">LOGISTIK / LIS</strong>
      <span style="display: block; font-size: 6.3pt; color: #64748b; margin-top: 10px;">Verifikasi Spare Part</span>
    </div>
    <div style="border: 1px dashed #cbd5e1; padding: 3.5px; border-radius: 4px; background: #f8fafc;">
      <strong style="display: block; color: #1e3a8a; font-size: 6.9pt;">BUSINESS CONSULTANT</strong>
      <span style="display: block; font-size: 6.3pt; color: #64748b; margin-top: 10px;">Pengawalan Quotation PO</span>
    </div>
    <div style="border: 1px dashed #cbd5e1; padding: 3.5px; border-radius: 4px; background: #f8fafc;">
      <strong style="display: block; color: #1e3a8a; font-size: 6.9pt;">SERVICE MANAGER</strong>
      <span style="display: block; font-size: 6.3pt; color: #64748b; margin-top: 10px;">Persetujuan Cabang</span>
    </div>
  </div>

  <div style="text-align: center; margin-top: 3.5px; padding-top: 2.5px; border-top: 1px solid #cbd5e1; font-size: 6.7pt; color: #64748b; font-weight: 700;">
    STANDAR OPERASIONAL PROSEDUR SERVICEOPS &bull; PT BINA PERTIWI CABANG PALEMBANG
  </div>
</div>
"""

pages_dict = {
    "page_01_cover.html": page_01,
    "page_02_akar_masalah.html": page_02,
    "page_03_alur_15detik.html": page_03,
    "page_04_siklus_h30_teco.html": page_04,
    "page_05_pilar_servis.html": page_05,
    "page_06_dashboard_macro.html": page_06,
    "page_07_dashboard_alert_mekanik.html": page_07,
    "page_08_plans_timeline.html": page_08,
    "page_09_plans_by_area.html": page_09,
    "page_10_plans_modal.html": page_10,
    "page_11_data_unit.html": page_11,
    "page_12_spare_part_cust.html": page_12,
    "page_13_spare_part_bulk_bc.html": page_13,
    "page_14_spare_part_pn_mrp.html": page_14,
    "page_15_raw_data_sap.html": page_15,
    "page_16_rutinitas_teco_faq.html": page_16,
}

for fname, content in pages_dict.items():
    fpath = os.path.join(PAGES_DIR, fname)
    with open(fpath, "w", encoding="utf-8") as f:
        f.write(content.strip() + "\n")
    print(f"✅ {fname} written ({len(content)} chars)")

print("All 16 pages written perfectly!")
