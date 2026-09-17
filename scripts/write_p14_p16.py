import os

PDIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"

# ==================== PAGE 14: SPARE PART PN MRP ====================
p14 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; FITUR UNGGULAN SPARE PART</div>
    <h2>Agregasi List per PN (MRP Buffer Stock) &amp; Pencegahan Dead-Stock Cabang</h2>
  </div>

  <p class="lead">
    Konsolidasi seluruh kebutuhan spare part identik dari seluruh jadwal servis aktif menjadi satu daftar rekapitulasi kebutuhan total (MRP) untuk pengadaan terpadu dan pengelolaan buffer stock gudang cabang Palembang.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 9: REKAPITULASI TOTAL PART NUMBER (MRP) &amp; FILTER PERIODE BULANAN</span>
      <span>RUTE: /parts (Tab List per PN)</span>
    </div>
    <img src="{img_parts_pn}" alt="List per PN Spare Part ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Agregasi Total Part Number (MRP)</strong>
      <p>Konsolidasi kuantitas material cabang:</p>
      <ul>
        <li>Menggabungkan kebutuhan part identik lintas unit menjadi satu rekapitulasi kuantitas total.</li>
        <li>Contoh: <em>Cartridge Oil Filter (48 PC)</em>, <em>Oil Filter Assy (11 PC)</em>, <em>Assy Filter Hydraulic (31 PC)</em>.</li>
        <li>Mempermudah LIS dalam mengajukan permintaan pasokan terpadu ke gudang pusat.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Informasi Interval &amp; Remarks</strong>
      <p>Panduan teknis penggantian komponen:</p>
      <ul>
        <li>Kolom <em>Remarks</em> memuat interval jam operasi penggantian resmi pabrikan (misal: <em>Oil filter per 200 Hm / Initial 50 Jam</em>, <em>Fuel Filter per 400 Hm</em>).</li>
        <li>Memastikan paket spare part yang disiapkan tepat sasaran sesuai siklus jam kerja unit.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Pencegahan Penumpukan Dead-Stock</strong>
      <p>Pengendalian perputaran modal kerja:</p>
      <ul>
        <li>Pengadaan spare part hanya diproses berdasarkan jadwal servis yang telah tervalidasi di sistem.</li>
        <li>Menghindari pembelian komponen tanpa kepastian unit yang membutuhkan (*dead-stock*).</li>
        <li>Menjaga perputaran persediaan (*inventory turnover*) cabang Palembang tetap sehat.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL AGREGASI LIST PER PN:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Menghubungkan proyeksi pengadaan spare part skala bulanan dengan disiplin eksekusi harian teknisi di lapangan. Pengiriman spare part dari kantor pusat dapat dikonsolidasikan dalam satu ekspedisi reguler bulanan yang jauh lebih hemat biaya dibandingkan pengiriman darurat parsial.
    </p>
  </div>
</div>
"""

# ==================== PAGE 15: RAW DATA SAP ====================
p15 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 5: RAW DATA &amp; INTEGRASI EKSTRAKSI SAP</div>
    <h2>Integrasi Ekstraksi Data SAP T-Code ZIP24N (<code>EXPORTPS.XLSX</code>)</h2>
  </div>

  <p class="lead">
    Pusat pembaruan data jadwal pemeliharaan berkala melalui impor berkas Excel hasil unduhan SAP T-Code ZIP24N (<code>EXPORTPS.XLSX</code>) dengan deteksi kolom cerdas dan manajemen backup terpusat.
  </p>

  <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 3px 0 4px 0;">
    <div class="screenshot-box" style="margin: 0;">
      <div class="screenshot-header">
        <span>TAMPILAN 10A: DROPZONE RAW DATA</span>
        <span>RUTE: /master (Import/Export)</span>
      </div>
      <img src="{img_form_upload}" alt="Raw Data Import Zone" style="height: 250px;" />
    </div>
    <div class="screenshot-box" style="margin: 0;">
      <div class="screenshot-header">
        <span>TAMPILAN 10B: MODAL IMPOR EXCEL</span>
        <span>RUTE: Modal Impor EXPORTPS.XLSX</span>
      </div>
      <img src="{img_import_excel}" alt="Import File Excel Modal" style="height: 250px;" />
    </div>
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Dropzone Unggah Serbaguna</strong>
      <p>Mendukung berbagai format berkas:</p>
      <ul>
        <li>Unggah file Excel (<code>EXPORTPS.XLSX</code>) via drag-and-drop atau tempel teks (copy-paste).</li>
        <li>Tidak memerlukan penyesuaian kolom manual yang sebelumnya memakan waktu <strong>berjam-jam sampai berhari-hari</strong>.</li>
        <li>Format susunan kolom bebas dan adaptif.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Auto-Mapping Cerdas &amp; Pratinjau</strong>
      <p>Deteksi otomatis struktur data SAP:</p>
      <ul>
        <li>Sistem membaca ratusan data (misal: 465 data) dalam waktu <strong>kurang dari 15 detik</strong>.</li>
        <li>Memetakan nomor Equipment, Serial Number, Model Unit, Customer, dan riwayat status servis terdahulu.</li>
        <li>Filter pratinjau: Cabang, Customer, Model, dan Status.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Tata Kelola &amp; Keamanan Data</strong>
      <p>Fitur perlindungan data master cabang:</p>
      <ul>
        <li>Tombol <em>Export Full Backup</em> untuk mencadangkan database operasional secara berkala.</li>
        <li>Fitur <em>Urungkan Restore</em> dan <em>Clear Data</em> untuk pemulihan aman jika terjadi kesalahan data.</li>
        <li>Tab pendukung: Matrix Part, Data Customer (136), Data Karyawan (21), dan Custom Pesan WA.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL INTEGRASI EKSTRAKSI SAP:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Menjamin konsistensi antara data di lapangan dengan database pusat SAP. Menghilangkan proses entri data berulang yang rentan kesalahan, serta memberikan landasan data yang solid dan bersih bagi SPV Service dan Logistik cabang Palembang.
    </p>
  </div>
</div>
"""

# ==================== PAGE 16: TATA KELOLA & FAQ ====================
p16 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">SOP &amp; TATA KELOLA OPERASIONAL CABANG PALEMBANG</div>
    <h2>Tata Kelola Rutin Tripartit, Protokol Closing (Done/TECO), &amp; FAQ</h2>
  </div>

  <div class="grid-3" style="margin-bottom: 4px;">
    <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
      <div class="card-title" style="color: #2563eb; font-size: 8.2pt; margin-bottom: 2px;">🔄 Reschedule Adaptif</div>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Pergeseran tanggal karena cuaca, akses site, atau permit <strong>sangat aman</strong>. Logistik mengelola stok secara agregat bulanan melalui <em>List per PN</em>, sehingga fisik spare part tetap aman di gudang dan dialokasikan ulang saat evaluasi mingguan.
      </p>
    </div>
    <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
      <div class="card-title" style="color: #0284c7; font-size: 8.2pt; margin-bottom: 2px;">💬 Otomasi WhatsApp Terpadu</div>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Mendukung 2 mode eksekusi: <strong>Mode 1-Klik Siap Kirim (On-Demand)</strong> untuk konfirmasi kasuistis cepat, dan <strong>Mode Otomasi Terjadwal</strong> untuk dispatch notifikasi H-7 &amp; alert H-30 tanpa beban pengetikan manual.
      </p>
    </div>
    <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
      <div class="card-title" style="color: #047857; font-size: 8.2pt; margin-bottom: 2px;">✅ Validasi Pengerjaan &amp; Closing (Done/TECO)</div>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Memastikan setiap pekerjaan servis fisik yang telah tuntas dilaksanakan oleh teknisi di site pelanggan segera divalidasi dengan status resmi <strong>(Done/TECO)</strong>, menutup siklus administrasi pemeliharaan secara akuntabel dan tertib.
      </p>
    </div>
  </div>

  <div class="card card-callout no-break" style="margin-top: 4px; margin-bottom: 4px; background: #f8fafc; border-color: #cbd5e1 #cbd5e1 #cbd5e1 #2563eb; padding: 4px 7px;">
    <strong style="color: #1e3a8a; font-size: 8pt; display: block; margin-bottom: 2px;">🔄 RINGKASAN SIKLUS KOLABORASI HARIAN &amp; MINGGUAN CABANG:</strong>
    <table style="margin: 0; font-size: 7.3pt;">
      <thead>
        <tr>
          <th style="width: 22%; padding: 2.5px 5px;">Peran Operasional</th>
          <th style="width: 39%; padding: 2.5px 5px;">Rutinitas Mingguan (Senin / Review)</th>
          <th style="width: 39%; padding: 2.5px 5px;">Operasional Harian (Selasa &ndash; Sabtu)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td style="padding: 2.5px 5px;"><strong>SPV SERVICE (Planner)</strong></td>
          <td style="padding: 2.5px 5px;">Tarik data SAP <code>EXPORTPS.XLSX</code> &rarr; Filter <code>Urgent</code> &rarr; Review zonasi <code>By Area</code> &rarr; Alokasi teknisi seimbang.</td>
          <td style="padding: 2.5px 5px;">Kirim pesan WA H-7 &rarr; Briefing teknisi mekanik lapangan &rarr; Validasi pengerjaan tuntas (<span class="badge badge-green" style="font-size: 6.8pt; padding: 1px 3px;">Done/TECO</span>).</td>
        </tr>
        <tr>
          <td style="padding: 2.5px 5px;"><strong>LIS / COP (Logistik Part)</strong></td>
          <td style="padding: 2.5px 5px;">Cek <strong>List per PN</strong> (Total Qty) &rarr; Buffer stok gudang cabang &rarr; Terbitkan mutasi spare part ke HO jika minus.</td>
          <td style="padding: 2.5px 5px;">Buka <strong>List per Cust</strong> &rarr; Siapkan fisik paket spare part &rarr; Ubah status massal <span class="badge badge-green" style="font-size: 6.8pt; padding: 1px 3px;">● Ready</span> &rarr; Serah terima spare part.</td>
        </tr>
        <tr>
          <td style="padding: 2.5px 5px;"><strong>BUSINESS CONSULTANT (BC)</strong></td>
          <td style="padding: 2.5px 5px;">Koordinasi daftar kebutuhan spare part berbayar di pilar H-30 bersama SPV dan LIS.</td>
          <td style="padding: 2.5px 5px;">Terbitkan penawaran harga resmi (<em>quotation</em>) &rarr; Kawal persetujuan dan penerbitan PO pelanggan sebelum servis.</td>
        </tr>
      </tbody>
    </table>
  </div>

  <strong style="font-size: 8pt; color: #0f172a; display: block; margin: 4px 0 2px 0;">Pertanyaan Sering Diajukan (FAQ Optimasi Operasional &amp; Nilai Bisnis)</strong>

  <div class="card no-break" style="margin-bottom: 2.5px; padding: 3px 6px;">
    <strong style="font-size: 7.7pt; color: #0f172a;">Q1: Bagaimana ServiceOps memitigasi risiko penolakan klaim garansi servis gratis oleh prinsipal pabrik?</strong><br>
    <span style="font-size: 7.2pt; color: #334155; line-height: 1.3; display: block; margin-top: 1px;">
      <strong>Jawab:</strong> Melalui pemantauan konsisten pada pilar <strong>End Warranty</strong> di filter <code>Urgent</code>. SPV Service memanfaatkan fitur <em>Sinkronisasi Batas Garansi</em> (<code>↺ Gunakan Akhir Warranty</code>) pada modal rencana servis untuk mengunci jadwal sebelum masa 12 bulan berakhir, sehingga seluruh hak servis gratis pelanggan terserap dan klaim garansi cabang sah diterima prinsipal.
    </span>
  </div>

  <div class="card no-break" style="margin-bottom: 2.5px; padding: 3px 6px;">
    <strong style="font-size: 7.7pt; color: #0f172a;">Q2: Bagaimana peran Business Consultant (BC) dan ServiceOps dalam mengoptimalkan omset penjualan spare part cabang?</strong><br>
    <span style="font-size: 7.2pt; color: #334155; line-height: 1.3; display: block; margin-top: 1px;">
      <strong>Jawab:</strong> Dengan memanfaatkan radar <strong>H-30</strong> pada tab <em>List per Cust</em>. Sistem mengidentifikasi kebutuhan item spare part berbayar (<em>By Customer</em>) 30 hari lebih awal. Data ini dikoordinasikan ke Business Consultant (BC) untuk menerbitkan penawaran harga resmi (<em>quotation</em>) lebih dini, memberikan waktu memadai bagi pelanggan untuk menerbitkan PO resmi sebelum teknisi tiba di site.
    </span>
  </div>

  <div class="card no-break" style="margin-bottom: 2.5px; padding: 3px 6px;">
    <strong style="font-size: 7.7pt; color: #0f172a;">Q3: Bagaimana fitur Zonal Dispatch "By Area" mendukung efisiensi biaya operasional cabang Palembang?</strong><br>
    <span style="font-size: 7.2pt; color: #334155; line-height: 1.3; display: block; margin-top: 1px;">
      <strong>Jawab:</strong> Pada menu <code>/plans</code> sub-menu <code>📍 By Area</code>, unit dikelompokkan berdasarkan wilayah geografis yang berdekatan (Muara Enim, Lahat, Sekayu, Belitung, Jambi, dll.). SPV Service dapat menugaskan teknisi mekanik untuk menangani unit-unit dalam satu rangkaian perjalanan dinas terpadu, memangkas biaya transportasi, konsumsi bahan bakar, dan akomodasi, serta menyeimbangkan beban kerja teknisi.
    </span>
  </div>

  <div class="card no-break" style="margin-bottom: 0; padding: 3px 6px;">
    <strong style="font-size: 7.7pt; color: #0f172a;">Q4: Apakah penundaan tanggal servis di site pelanggan akan mengacaukan manajemen stok LIS di gudang?</strong><br>
    <span style="font-size: 7.2pt; color: #334155; line-height: 1.3; display: block; margin-top: 1px;">
      <strong>Jawab:</strong> Sama sekali tidak. Tim LIS/COP mengelola spare part secara terpadu mengacu pada kebutuhan bulanan di <em>List per PN</em>. Jika terjadi penundaan di site pelanggan (faktor cuaca, kesiapan unit, atau izin site/permit), fisik spare part tetap aman tersimpan di gudang cabang dan siap dieksekusi saat jadwal baru disepakati pada evaluasi mingguan.
    </span>
  </div>

  <div style="margin-top: 3px; border-top: 1px solid #cbd5e1; padding-top: 2px; text-align: center; font-size: 6.8pt; color: #64748b;">
    <strong>STANDAR OPERASIONAL PROSEDUR SERVICEOPS &bull; PT BINA PERTIWI CABANG PALEMBANG</strong>
  </div>
</div>
"""

with open(os.path.join(PDIR, "page_14_spare_part_pn_mrp.html"), "w", encoding="utf-8") as f: f.write(p14)
with open(os.path.join(PDIR, "page_15_raw_data_sap.html"), "w", encoding="utf-8") as f: f.write(p15)
with open(os.path.join(PDIR, "page_16_rutinitas_teco_faq.html"), "w", encoding="utf-8") as f: f.write(p16)

print("Pages 14 to 16 written successfully!")
