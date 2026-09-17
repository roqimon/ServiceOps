import os

PDIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"

# ==================== PAGE 11: DATA UNIT ====================
p11 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 3: DATA UNIT</div>
    <h2>Manajemen Database Populasi 129 Unit &amp; Radar Batas Garansi</h2>
  </div>

  <p class="lead">
    Pusat database seluruh unit alat pelanggan binaan cabang Palembang, memonitor tanggal pengiriman (delivery), status perlindungan garansi pabrik, akumulasi jam kerja (HM), serta matriks riwayat servis.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 6: DIREKTORI MASTER UNIT, STATUS MASA GARANSI &amp; MATRIKS RIWAYAT SERVIS</span>
      <span>RUTE: /units</span>
    </div>
    <img src="{img_data_unit}" alt="Data Unit ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Pengawasan Masa Garansi Unit</strong>
      <p>Pelacakan tanggal garansi komprehensif:</p>
      <ul>
        <li>Mencatat <em>Tanggal Delivery</em>, <em>Start Warranty</em>, dan <em>End Warranty</em> secara transparan.</li>
        <li>Lencana status berwarna: <span class="badge badge-blue">Warranty</span> (aktif) vs <span class="badge badge-gray">Tidak Warranty</span> (berakhir).</li>
        <li>Filter cepat untuk mengisolasi unit yang masih dalam masa garansi aktif.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Matriks Riwayat Servis Visual</strong>
      <p>Rekam jejak purna-jual unit:</p>
      <ul>
        <li>Kolom servis berkala: <strong>FGC, PS1, PS2, PS3</strong>.</li>
        <li>Ikon status visual: <span class="badge badge-green">✓ Selesai (Done)</span>, <span class="badge badge-yellow">📅 Terjadwal (Planned)</span>, dan <span class="badge badge-red">⚠️ Terlambat (Overdue)</span>.</li>
        <li>Memberikan histori lengkap kepatuhan servis setiap nomor seri unit.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Fitur Pencarian &amp; Ekspor Data</strong>
      <p>Kemudahan akses data populasi cabang:</p>
      <ul>
        <li>Kotak pencarian responsif multi-parameter: Customer, Model Unit, Serial Number, atau Lokasi Site.</li>
        <li>Tombol <code>📋 Salin Tabel (TSV)</code> dan <code>📥 Export Excel</code> untuk integrasi laporan internal.</li>
        <li>Total populasi termonitor: 129 Unit alat kerja aktif.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL DIREKTORI MASTER UNIT:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Melindungi hak servis pelanggan purna-jual, memitigasi risiko penolakan klaim garansi oleh prinsipal akibat keterlambatan administrasi tanggal delivery, serta memberikan dasar data jam operasi (HM) yang akurat untuk proyeksi servis berkala berikutnya di cabang Palembang.
    </p>
  </div>
</div>
"""

# ==================== PAGE 12: SPARE PART CUST ====================
p12 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 4: SPARE PART</div>
    <h2>Dasbor Monitoring Kebutuhan Spare Part &amp; Alokasi List per Customer</h2>
  </div>

  <p class="lead">
    Instrumen visual pemantauan ketersediaan fisik spare part, rasio kesiapan material servis, dan rincian alokasi kebutuhan komponen untuk setiap unit pelanggan yang terjadwal servis.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 7: DASBOR KEBUTUHAN SPARE PART &bull; DONUT KESIAPAN &amp; BREAKDOWN PER CUSTOMER</span>
      <span>RUTE: /parts (Tab List per Cust)</span>
    </div>
    <img src="{img_parts_cust_dash}" alt="Spare Part Dashboard ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Empat Kartu Metrik Kesiapan</strong>
      <p>Indikator logistik spare part cabang:</p>
      <ul>
        <li><strong>Total Plan:</strong> 113 Unit Plan (31 SKU, 428 pcs).</li>
        <li><strong>Ready (Siap):</strong> 37 Unit (33%, Qty Siap: 133 pcs).</li>
        <li><strong>Belum Siap:</strong> 76 Unit (67%, Qty Pending: 295 pcs).</li>
        <li><strong>Sebagian (Partial):</strong> 0 Unit (0%).</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Donut Chart &amp; Breakdown Bar</strong>
      <p>Visualisasi rasio kesiapan material:</p>
      <ul>
        <li><strong>Donut Chart:</strong> 33% Ready vs 67% Belum Siap (dengan tombol toggle hitung per <em>Unit</em> atau per <em>Qty Pcs</em>).</li>
        <li><strong>Breakdown Bar per Customer:</strong> Memantau kesiapan per mitra (misal: Hindoli 83% Ready, Steelindo 39% Ready, Antareja 0%).</li>
        <li>Tab Breakdown per Periode &amp; per Job.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Rincian Alokasi Paket Part per Unit</strong>
      <p>Tabel detail alokasi komponen kerja:</p>
      <ul>
        <li>Menampilkan Part Number (PN), deskripsi material, kuantitas, tanggal servis terdekat, dan nomor unit.</li>
        <li>Tombol <em>📊 Sembunyikan/Tampilkan Diagram</em> untuk memaksimalkan ruang kerja tabel.</li>
        <li>Tombol <em>Salin</em> dan <em>Download</em> data alokasi.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL MONITORING KESIAPAN MATERIAL:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Memberikan kepastian 100% ketersediaan fisik spare part sebelum SPV Service menerbitkan perintah jalan bagi teknisi. Mengeliminasi pemborosan biaya mobilisasi teknisi ke lokasi site akibat ketiadaan suku cadang di gudang cabang Palembang.
    </p>
  </div>
</div>
"""

# ==================== PAGE 13: SPARE PART BULK & BC ====================
p13 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; FITUR UNGGULAN SPARE PART</div>
    <h2>Bilah Pembaruan Massal 1-Klik &amp; Sinergi H-30 Business Consultant (BC)</h2>
  </div>

  <p class="lead">
    Fitur pembaruan massal status logistik gudang dalam satu klik cepat, serta koordinasi penerbitan penawaran harga (quotation) resmi oleh Business Consultant (BC) pada H-30 untuk spare part berbayar.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 8: BILAH AKSI MASSAL KESIAPAN SPARE PART &amp; PEMETAAN STATUS TANGGUNGAN</span>
      <span>RUTE: /parts &gt; Bilah Aksi Massal</span>
    </div>
    <img src="{img_parts_cust_bulk}" alt="Bulk Update Spare Part ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Seleksi Multi-Unit Checkbox</strong>
      <p>Kemudahan pemilihan unit kerja:</p>
      <ul>
        <li>Mendukung seleksi baris per baris atau klik tombol pintas <code>Pilih Semua (113 Unit)</code>.</li>
        <li>Bilah aksi massal muncul otomatis di atas tabel saat satu atau beberapa unit dicentang.</li>
        <li>Tombol <code>✕ Batal Pilih</code> untuk reset cepat.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Bilah Aksi Massal 1-Klik Cepat</strong>
      <p>Empat opsi status logistik operasional:</p>
      <ul>
        <li><span class="badge badge-green">● Ready:</span> Fisik spare part lengkap di gudang cabang.</li>
        <li><span class="badge badge-yellow">● Partial:</span> Sebagian part siap, sebagian inden.</li>
        <li><span class="badge badge-red">● Not Ready:</span> Spare part belum tersedia.</li>
        <li><span class="badge badge-blue">● By Customer:</span> Disediakan sendiri oleh pelanggan.</li>
        <li>Tombol <code>📋 Copy</code> untuk menyalin data unit terpilih.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Sinergi H-30 Business Consultant (BC)</strong>
      <p>Pengamanan pendapatan servis non-kontrak:</p>
      <ul>
        <li>Kolom <em>Support</em> memisahkan tanggungan dealer (<code>PS Support By Bina Pertiwi</code>) vs berbayar (<code>Provide By Customer</code>).</li>
        <li>Pada H-30, BC menerbitkan penawaran / quotation resmi kepada pelanggan agar Purchase Order (PO) disetujui sebelum hari-H eksekusi.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL BILAH MASSAL &amp; SINERGI H-30 BC:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Memangkas waktu verifikasi fisik gudang dari yang sebelumnya berjam-jam menjadi hitungan detik. Keterlibatan Business Consultant (BC) pada H-30 menjamin kepastian komersial pelanggan, menghilangkan risiko penundaan servis akibat PO belum disetujui manajemen pelanggan.
    </p>
  </div>
</div>
"""

with open(os.path.join(PDIR, "page_11_data_unit.html"), "w", encoding="utf-8") as f: f.write(p11)
with open(os.path.join(PDIR, "page_12_spare_part_cust.html"), "w", encoding="utf-8") as f: f.write(p12)
with open(os.path.join(PDIR, "page_13_spare_part_bulk_bc.html"), "w", encoding="utf-8") as f: f.write(p13)

print("Pages 11 to 13 written successfully!")
