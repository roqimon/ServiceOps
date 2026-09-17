import os

PAGES_DIR = r"D:\Apps\ServiceOps\docs_assets\pages_16"
os.makedirs(PAGES_DIR, exist_ok=True)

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
    <img src="{img_dash_utama}" alt="Dashboard Utama ServiceOps" style="height: 235px;" />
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
    <img src="{img_dash_alert_mekanik}" alt="Radar Alert & Beban Mekanik" style="height: 235px;" />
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
    <img src="{img_plans_timeline}" alt="Plan Service Timeline" style="height: 235px;" />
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
        <p>Pasca servis lapangan, klik unit dan perbarui status menjadi Selesai dengan closing resmi (Done/TECO).</p>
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
    <img src="{img_plans_by_area}" alt="Plan Service By Area" style="height: 235px;" />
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
    <img src="{img_plans_modal}" alt="Modal Buat Plan ServiceOps" style="height: 235px;" />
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

with open(os.path.join(PAGES_DIR, "page_06_dashboard_macro.html"), "w", encoding="utf-8") as f:
    f.write(page_06.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_07_dashboard_alert_mekanik.html"), "w", encoding="utf-8") as f:
    f.write(page_07.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_08_plans_timeline.html"), "w", encoding="utf-8") as f:
    f.write(page_08.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_09_plans_by_area.html"), "w", encoding="utf-8") as f:
    f.write(page_09.strip() + "\n")

with open(os.path.join(PAGES_DIR, "page_10_plans_modal.html"), "w", encoding="utf-8") as f:
    f.write(page_10.strip() + "\n")

print("Pages 6, 7, 8, 9, 10 written successfully.")
