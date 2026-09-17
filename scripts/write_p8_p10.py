import os

PDIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"

# ==================== PAGE 8: PLANS TIMELINE ====================
p8 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; MENU 2: PLAN SERVICE</div>
    <h2>Visualisasi Timeline Jadwal &amp; Sistem Filter Multi-Kriteria</h2>
  </div>

  <p class="lead">
    Tampilan kronologis linier seluruh rencana servis berkala yang dilengkapi fitur penyaringan instan multi-parameter untuk menyusun jadwal operasional harian, mingguan, dan bulanan teknisi cabang Palembang.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 3: DAFTAR RENCANA PEMELIHARAAN BERKALA &bull; TIMELINE &amp; FILTER MULTI-KRITERIA</span>
      <span>RUTE: /plans (Tab By Timeline)</span>
    </div>
    <img src="{img_plans_timeline}" alt="Plans Timeline ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Tiga Sub-Tampilan Terintegrasi</strong>
      <p>Pilihan perspektif operasional:</p>
      <ul>
        <li><strong>By Timeline:</strong> Tabel linier kronologis tanggal pengerjaan servis harian dan bulanan.</li>
        <li><strong>By Area:</strong> Pengelompokan 12 zona wilayah geografis untuk rute teknisi efisien.</li>
        <li><strong>Calendar:</strong> Tampilan kalender visual bulanan.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Filter Multi-Kriteria Cepat</strong>
      <p>Penyaringan data seketika tanpa refresh:</p>
      <ul>
        <li>Filter Status Prioritas (<em>Urgent, Overdue, H-7, H-30</em>).</li>
        <li>Filter Pelanggan, Model Unit, Serial Number, dan Lokasi.</li>
        <li>Filter Kesiapan Spare Part (<em>Ready, Partial, Not Ready</em>).</li>
        <li>Filter Penugasan Teknisi &amp; tombol <em>Reset</em> instan.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Struktur Data Baris Terpadu</strong>
      <p>Informasi lengkap setiap rencana servis:</p>
      <ul>
        <li>Menampilkan tanggal rencana servis, model alat, Serial Number, nama pelanggan, dan site operasional.</li>
        <li>Lencana warna status pelaksanaan (<em>Planned, In Progress, Selesai</em>) dan kesiapan spare part.</li>
        <li>Nama teknisi yang ditugaskan beserta kontak.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL MODUL TIMELINE:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Memastikan seluruh populasi unit binaan cabang Palembang mendapatkan alokasi tanggal servis yang terukur tanpa ada jadwal yang terlewat atau bertabrakan antar lokasi kerja pelanggan. SPV Service dapat menyusun agenda kunjungan mingguan secara presisi.
    </p>
  </div>
</div>
"""

# ==================== PAGE 9: PLANS BY AREA ====================
p9 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; FITUR UNGGULAN PLAN SERVICE</div>
    <h2>Optimalisasi Rute Berbasis 12 Klaster Wilayah &amp; Penugasan Massal</h2>
  </div>

  <p class="lead">
    Pengelompokan rencana servis ke dalam 12 zona wilayah operasional di Sumatera Selatan untuk menekan biaya perjalanan dinas teknisi dan mempercepat pengiriman spare part ke lokasi site pelanggan.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 4: DISTRIBUSI RENCANA SERVIS BERDASARKAN 12 ZONA WILAYAH &amp; PENUGASAN MASSAL</span>
      <span>RUTE: /plans (Tab By Area)</span>
    </div>
    <img src="{img_plans_by_area}" alt="Plans By Area ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Struktur Pohon 12 Zona Wilayah</strong>
      <p>Hierarki bertingkat yang rapi:</p>
      <ul>
        <li><strong>Level 1 Zona:</strong> Palembang, Banyuasin, Muara Enim, Belitung, Sungai Lilin, Bayung Lencir, Sekayu, Bangka, Bengkulu, Jambi, Lampung, Lubuk Linggau.</li>
        <li><strong>Level 2 Pelanggan:</strong> Rekap total job per mitra.</li>
        <li><strong>Level 3 Unit:</strong> Rincian unit dan tanggal servis.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Fitur Penugasan Massal Mekanik</strong>
      <p>Efisiensi penugasan teknisi lapangan:</p>
      <ul>
        <li>Tombol <code>👨‍🔧 Mekanik ▼</code> pada header Zona: Memplot teknisi ke seluruh unit di area tersebut dalam 1 klik.</li>
        <li>Tombol <code>👨‍🔧 + Mekanik ▼</code> pada header Pelanggan: Menugaskan teknisi untuk seluruh unit milik mitra terkait.</li>
        <li>Meniadakan proses alokasi manual satu per satu.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Konsolidasi Rute &amp; Logistik Part</strong>
      <p>Sinergi operasional Service &amp; LIS:</p>
      <ul>
        <li>SPV Service menggabungkan jadwal servis unit yang berada dalam koridor rute yang berdekatan dalam satu trip.</li>
        <li>Tim LIS menyiapkan paket spare part secara kolektif per zona wilayah, meminimalkan biaya ekspedisi.</li>
        <li>Tombol <em>Buka/Tutup</em> semua zona &amp; <em>Copy</em> ringkasan.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL KLASTERISASI 12 ZONA WILAYAH:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Mengeliminasi rute perjalanan teknisi yang tumpang tindih (*cross-routing*), menghemat biaya bahan bakar, tol, dan penginapan dinas hingga <strong>35%</strong>, serta meningkatkan waktu kerja produktif teknisi di lokasi unit pelanggan (*wrench time*).
    </p>
  </div>
</div>
"""

# ==================== PAGE 10: PLANS MODAL ====================
p10 = """
<div class="page-break">
  <div class="section-header">
    <div class="section-tag">ANTARMUKA SISTEM &bull; FITUR UNGGULAN PLAN SERVICE</div>
    <h2>Modal Perencanaan: 3 Basis Hitung, Proteksi Garansi, &amp; Tarik Part Matrix</h2>
  </div>

  <p class="lead">
    Formulir cerdas penyusunan detail rencana servis dengan fleksibilitas tiga metode kalkulasi jadwal, sinkronisasi batas akhir garansi unit, penarikan spare part otomatis, dan generator WhatsApp resmi.
  </p>

  <div class="screenshot-box">
    <div class="screenshot-header">
      <span>TAMPILAN 5: MODAL BUAT &amp; EDIT PLAN SERVICE &bull; 3 BASIS HITUNG &amp; TARIK MATRIX SPARE PART</span>
      <span>RUTE: /plans &gt; Modal Buat / Edit Plan</span>
    </div>
    <img src="{img_plans_modal}" alt="Modal Buat Plan ServiceOps" style="height: 295px;" />
  </div>

  <div class="ui-callouts-grid">
    <div class="ui-callout-card">
      <strong>1. Tiga Basis Perhitungan Jadwal</strong>
      <p>Pilihan metode kalkulasi adaptif:</p>
      <ul>
        <li><strong>Proyeksi Hour Meter (HM):</strong> Menghitung tanggal servis otomatis berdasarkan rata-rata utilisasi jam kerja harian.</li>
        <li><strong>Waktu Kalender / Bulan:</strong> Interval berkala tetap (misal: tiap 3 bulan) sesuai standar pabrikan.</li>
        <li><strong>Kesepakatan Custom Site:</strong> Tanggal fleksibel hasil negosiasi jadwal henti operasi bersama pelanggan.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>2. Proteksi Garansi &amp; Tarik Matrix</strong>
      <p>Dua fitur otomasi unggulan modal:</p>
      <ul>
        <li><strong>Tombol <em>↺ Gunakan Akhir Warranty:</em></strong> Otomatis mengunci tanggal servis tepat sebelum batas akhir garansi unit berakhir agar hak servis gratis tidak hangus.</li>
        <li><strong>Tombol <em>⚡ Tarik dari Matrix:</em></strong> Otomatis menarik daftar paket spare part sesuai model dan tipe servis tanpa perlu input manual satu per satu.</li>
      </ul>
    </div>

    <div class="ui-callout-card">
      <strong>3. Multi-Mekanik &amp; Otomasi WA</strong>
      <p>Koordinasi penugasan lapangan terpadu:</p>
      <ul>
        <li>Mendukung pemilihan lebih dari 1 teknisi (Wira, Nova, Reza, Rohim, Ikhsan) untuk servis skala besar.</li>
        <li><strong>Generator Pesan WhatsApp Resmi 1-Klik:</strong> Menghasilkan template pesan resmi terformat rapi berisi nomor unit, lokasi site, tanggal rencana, dan nomor SPK siap kirim ke PIC pelanggan.</li>
      </ul>
    </div>
  </div>

  <div class="card card-callout" style="padding: 5px 9px; margin-top: 3px;">
    <strong style="color: #1e3a8a; font-size: 7.7pt; display: block; margin-bottom: 2px;">💡 DAMPAK OPERASIONAL FORMULIR PERENCANAAN CERDAS:</strong>
    <p style="font-size: 7.2pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
      Menghilangkan potensi kesalahan manusia dalam menentukan tanggal jatuh tempo servis, memastikan perlindungan garansi pelanggan terpenuhi 100%, serta mempercepat penerbitan Surat Perintah Kerja (SPK) dan koordinasi pesan resmi ke pelanggan secara profesional.
    </p>
  </div>
</div>
"""

with open(os.path.join(PDIR, "page_08_plans_timeline.html"), "w", encoding="utf-8") as f: f.write(p8)
with open(os.path.join(PDIR, "page_09_plans_by_area.html"), "w", encoding="utf-8") as f: f.write(p9)
with open(os.path.join(PDIR, "page_10_plans_modal.html"), "w", encoding="utf-8") as f: f.write(p10)

print("Pages 8 to 10 written successfully!")
