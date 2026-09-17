import os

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

with open(os.path.join(PAGES_DIR, "page_01_cover.html"), "w", encoding="utf-8") as f:
    f.write(page_01.strip() + "\n")

print("Page 1 written successfully.")
