import os

PDIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"

# ==================== PAGE 5: 4 PILAR SERVIS ====================
p5 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">KLASIFIKASI PROGRAM &bull; ANALISA KARAKTERISTIK</div>
    <h2>Analisa 4 Pilar Program Servis &amp; Matriks Kesiapan Spare Part</h2>
  </div>

  <p class="lead">
    Karakteristik operasional empat pilar program pemeliharaan di cabang Palembang beserta implikasi pengelolaan material, penugasan teknisi, dan peran komersial Business Consultant (BC).
  </p>

  <div class="grid-2">
    <div class="card card-callout">
      <div class="card-title" style="color: #1e3a8a;">🔍 Pilar 1: First Gratis Check (FGC)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        <strong>Status Karakteristik:</strong> Program inspeksi perdana purna-jual unit baru (100–250 jam operasi pertama). Kebutuhan spare part paket FGC ditanggung sepenuhnya sebagai komitmen purna-jual awal perusahaan.<br>
        <strong>Implikasi &amp; Peluang Operasional:</strong> SPV Service wajib memantau tanggal delivery dari data master unit. Logistik (LIS/COP) menyiapkan paket spare part FGC secara terjadwal. Peluang strategis menjaga relasi awal dan kepuasan pelanggan atas performa unit baru.
      </div>
    </div>

    <div class="card card-callout">
      <div class="card-title" style="color: #1e3a8a;">📋 Pilar 2: Periodic Service Contract (PS Contract)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        <strong>Status Karakteristik:</strong> Perawatan berkala reguler berdasarkan kontrak pemeliharaan aktif. Jadwal servis telah terikat secara kontraktual dengan interval jam kerja (HM) yang terdefinisi pasti.<br>
        <strong>Implikasi &amp; Peluang Operasional:</strong> LIS dapat memproyeksikan kebutuhan spare part secara pasti 30 hari ke depan. SPV Service menjamin ketersediaan teknisi pada jadwal yang disepakati guna memenuhi Service Level Agreement (SLA) kontrak.
      </div>
    </div>

    <div class="card card-callout">
      <div class="card-title" style="color: #1e3a8a;">💼 Pilar 3: Periodic Service Non-Contract (PS Non-Contract)</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        <strong>Status Karakteristik:</strong> Perawatan berkala unit di luar masa kontrak atau tanpa kontrak pemeliharaan aktif. Pembiayaan spare part dan jasa servis bersifat transaksional per pengerjaan.<br>
        <strong>Implikasi &amp; Peluang Operasional:</strong> Memerlukan penerbitan penawaran / quotation resmi oleh Business Consultant (BC) pada H-30. SPV Service dan BC berkoordinasi erat agar Purchase Order (PO) pelanggan terbit tepat sebelum jadwal eksekusi servis.
      </div>
    </div>

    <div class="card card-callout">
      <div class="card-title" style="color: #1e3a8a;">🚜 Pilar 4: Rental Support Maintenance</div>
      <div style="font-size: 7.3pt; color: #334155; line-height: 1.34; text-align: justify;">
        <strong>Status Karakteristik:</strong> Pemeliharaan rutin untuk unit sewa (rental fleet) milik perusahaan yang beroperasi di fasilitas operasional pelanggan.<br>
        <strong>Implikasi &amp; Peluang Operasional:</strong> Prioritas ketersediaan unit tertinggi (100% target physical availability). LIS menyediakan buffer spare part kritis di site atau gudang cabang untuk meminimalkan waktu henti unit (downtime).
      </div>
    </div>
  </div>

  <strong style="font-size: 8.2pt; color: #0f172a; display: block; margin: 6px 0 3px 0;">📋 MATRIKS KESIAPAN SPARE PART &amp; TANGGUNG JAWAB PENGELOLAAN</strong>
  <table>
    <thead>
      <tr>
        <th style="width: 20%;">Pilar Servis</th>
        <th style="width: 20%;">Lead Time Penyiapan</th>
        <th style="width: 22%;">PIC Penyiapan Part</th>
        <th style="width: 23%;">Peran Business Consultant (BC)</th>
        <th style="width: 15%;">Validasi Akhir</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td><strong>First Gratis Check (FGC)</strong></td>
        <td>H-14 sebelum jatuh tempo</td>
        <td>LIS / COP (Gudang Cabang)</td>
        <td>Monitoring kepuasan pelanggan pasca-delivery</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
      <tr>
        <td><strong>PS Contract</strong></td>
        <td>H-21 sebelum jadwal</td>
        <td>LIS / COP (Alokasi Kontrak)</td>
        <td>Review kepatuhan SLA kontrak servis berkala</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
      <tr>
        <td><strong>PS Non-Contract</strong></td>
        <td>H-30 (Penerbitan Quotation)</td>
        <td>LIS &amp; Logistik Pusat</td>
        <td>Menerbitkan quotation &amp; mengawal PO pelanggan</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
      <tr>
        <td><strong>Rental Support</strong></td>
        <td>Buffer Stock Siap di Site/Cabang</td>
        <td>Dedicated Rental Support LIS</td>
        <td>Koordinasi kontrak utilitas unit sewa</td>
        <td><span class="badge badge-green">(Done/TECO)</span></td>
      </tr>
    </tbody>
  </table>

  <div class="card card-callout" style="padding: 6px 10px; margin-top: 4px;">
    <strong style="color: #1e3a8a; font-size: 7.8pt; display: block; margin-bottom: 2px;">🎯 INTEGRASI 4 PILAR DALAM PLATFORM SERVICEOPS:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.35; text-align: justify;">
      Pengelompokan empat pilar ini secara otomatis dikenali oleh ServiceOps sejak data diunggah dari file <code>EXPORTPS.XLSX</code>. SPV Service dapat langsung menyaring daftar rencana kerja berdasarkan pilar, memastikan perlakuan logistik dan koordinasi komersial berjalan tepat sasaran.
    </p>
  </div>
</div>
"""

# ==================== PAGE 6: DASHBOARD MACRO ====================
p6 = """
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
    <img src="{img_dash_utama}" alt="Dashboard Utama ServiceOps" style="height: 295px;" />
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

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL DASBOR EKSEKUTIF:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Memberikan pimpinan cabang Palembang dan SPV Service visibilitas seketika mengenai performa pencapaian target tanpa perlu menyusun laporan manual berlembar-lembar. Deteksi keterlambatan dapat dilakukan sedini mungkin sehingga alokasi teknisi dan pengadaan spare part dapat segera disesuaikan.
    </p>
  </div>
</div>
"""

# ==================== PAGE 7: DASHBOARD ALERT & MEKANIK ====================
p7 = """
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
    <img src="{img_dash_alert_mekanik}" alt="Dashboard Alert dan Beban Mekanik" style="height: 295px;" />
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
        <li>Tombol <em>Buka Modal Alert →</em> untuk tinjauan penuh.</li>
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
        <li>Navigasi keyboard instan: <code>F</code> (Fullscreen), <code>Space</code> (Pause), Panah (Next/Prev).</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL PEMERATAAN BEBAN KERJA:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Mencegah terjadinya kelebihan beban kerja (overload) pada mekanik senior tertentu, menjaga standar keselamatan kerja teknisi, serta memastikan seluruh unit berstatus mendesak (Overdue dan H-7) mendapatkan penugasan teknisi yang proporsional sesuai keahlian dan zona wilayahnya.
    </p>
  </div>
</div>
"""

with open(os.path.join(PDIR, "page_05_pilar_servis.html"), "w", encoding="utf-8") as f: f.write(p5)
with open(os.path.join(PDIR, "page_06_dashboard_macro.html"), "w", encoding="utf-8") as f: f.write(p6)
with open(os.path.join(PDIR, "page_07_dashboard_alert_mekanik.html"), "w", encoding="utf-8") as f: f.write(p7)

print("Pages 5 to 7 written successfully!")
