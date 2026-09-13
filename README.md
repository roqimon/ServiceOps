# 🚜 ServiceOps — Heavy Equipment Service Operations & Fleet Readiness Platform

[![React](https://img.shields.io/badge/React-19.2-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-8.x-646CFF?logo=vite&logoColor=white)](https://vitejs.dev/)
[![Branch](https://img.shields.io/badge/Branch-Multi--Branch%20PLB-10B981)](#)
[![Mobile](https://img.shields.io/badge/Mobile-Optimized%20PWA-F59E0B)](#)

> **ServiceOps** adalah platform digital terintegrasi untuk perencanaan, pemantauan, dan eksekusi operasional perawatan armada alat berat (*heavy equipment fleet maintenance*). Platform ini menghubungkan siklus garansi unit, rantai jadwal servis berkala, kesiapan suku cadang (*spare parts readiness*), optimasi rute teknisi mekanik, hingga tindak lanjut rapat operasional (*Minutes of Meeting*) dalam satu ekosistem data yang sinkron dan mudah diakses dari desktop maupun smartphone (Android/iOS).

---

## 📌 Daftar Isi
1. [Latar Belakang & Akar Masalah](#-latar-belakang--akar-masalah-the-problem)
2. [Solusi yang Dihadirkan](#-solusi-yang-dihadirkan-the-solution)
3. [Fitur-Fitur Utama Platform](#-fitur-fitur-utama-platform)
4. [Arsitektur & Tech Stack](#-arsitektur--tech-stack)
5. [Business Rules & Logika Sistem](#-business-rules--logika-sistem)
6. [Panduan Instalasi & Menjalankan](#-panduan-instalasi--menjalankan)
7. [Peran Pengguna & Alur Operasional](#-peran-pengguna--alur-operasional)
8. [Struktur Repositori](#-struktur-repositori)
9. [Roadmap & Pengembangan](#-roadmap--pengembangan)

---

## 🎯 Latar Belakang & Akar Masalah (The Problem)

Dalam industri alat berat (pertambangan, perkebunan sawit, kehutanan, dan konstruksi skala besar), unit seperti **Excavator, Bulldozer, Wheel Loader, Genset, Forklift, dan Towerlamp** beroperasi di lokasi kerja terpencil (*remote sites*) dengan beban kerja ekstrem. Kegagalan operasional di divisi *After Sales & Service Support* umumnya berakar dari masalah-masalah kritis berikut:

### 1. Servis Berkala Sering Terlambat & Klaim Garansi Hangus (*Warranty Forfeiture*)
- Unit baru memiliki hak garansi resmi pabrikan dengan syarat wajib melakukan inspeksi awal (**FGC - First Guaranteed Check**) dan servis berkala berkala (**PS1, PS2, PS3**).
- Karena pencatatan jadwal servis sering tercecer di spreadsheet terpisah, unit kerap melewati masa servis atau melewati batas tanggal garansi tanpa pengerjaan, mengakibatkan **klaim garansi ditolak pabrikan** dan perusahaan menanggung biaya perbaikan yang sangat mahal (*unbudgeted expense*).

### 2. Ketidaksiapan Suku Cadang (*Spare Part Unreadiness*)
- Mekanik sering kali sudah tiba di site pelanggan setelah menempuh perjalanan berjam-jam, namun pengerjaan tidak dapat dilakukan karena filter oli, filter bahan bakar, atau seal gasket tidak tersedia di gudang (*Part Not Ready*).
- Sebaliknya, estimasi kebutuhan suku cadang sering terjadi tumpang tindih (*over-ordering*) karena ketiadaan keterhubungan otomatis antara tanggal jatuh tempo unit dengan katalog suku cadang (*Service Matrix*).

### 3. Pemborosan Biaya & Rute Perjalanan Dinas Teknisi
- Lokasi kerja pelanggan tersebar di berbagai koridor lintas kabupaten/provinsi (misalnya koridor Palembang–Prabumulih, Betung–Sekayu, Lahat–Muara Enim).
- Penugasan teknisi yang tidak terencana menyebabkan teknisi bolak-balik ke jalur yang sama di hari yang berdekatan (*erratic dispatching*), yang melipatgandakan biaya bahan bakar, tol, uang saku, dan risiko keselamatan perjalanan dinas.

### 4. Tindak Lanjut Evaluasi (Action Items / MOM) Hilang di WhatsApp Chat
- Isu teknis, keluhan customer, dan komitmen jadwal yang dibahas dalam rapat mingguan (*Minutes of Meeting*) biasanya hanya dicatat di notula kertas atau grup WhatsApp.
- Tidak ada sistem pengingat otomatis (*auto-reminder*) dan pelacakan status hingga tuntas, sehingga komitmen kepada pelanggan sering terabaikan dan menurunkan kepuasan pelanggan (*Customer Satisfaction Score*).

### 5. Antarmuka Kaku yang Sulit Diakses di Lapangan
- Aplikasi ERP atau spreadsheet perusahaan umumnya dirancang untuk monitor kantor. Supervisor lapangan dan teknisi mekanik yang berada di remote site kesulitan membuka tabel 15 kolom dari layar sentuh HP dengan koneksi internet terbatas.

---

## 💡 Solusi yang Dihadirkan (The Solution)

**ServiceOps** dirancang khusus untuk menutup celah-celah operasional tersebut:

```
┌───────────────────────────────────────────────────────────────────────────┐
│                           SERVICEOPS PLATFORM                             │
├─────────────────┬───────────────────┬───────────────────┬─────────────────┤
│   DATA UNIT &   │    PLAN SERVICE   │    SPARE PARTS    │   ACTION ITEM   │
│ WARRANY TRACKER │ & CORRIDOR ROUTE  │     READINESS     │     & M.O.M     │
├─────────────────┼───────────────────┼───────────────────┼─────────────────┤
│ • Auto-Window   │ • By Timeline     │ • Part Matrix     │ • Centralized   │
│   FGC-PS1-PS2-  │ • By Corridor/    │ • Multi-level     │   Task Tracker  │
│   PS3 Chain     │   Zone Batching   │   Hierarchy Tree  │ • WA Quick Alert│
│ • Warranty End  │ • Visual Calendar │ • Aggregate by PN │ • Auto-Hide &   │
│   Protection    │ • Route & Travel  │   & Customer      │   Phased Task   │
│ • Google Maps   │   Cost Calculator │ • Visual Charts   │   Continuations │
└─────────────────┴───────────────────┴───────────────────┴─────────────────┘
                                     │
           ┌─────────────────────────┴─────────────────────────┐
           ▼                                                   ▼
┌───────────────────────┐                           ┌───────────────────────┐
│     DESKTOP / TV      │                           │      MOBILE / PWA     │
│ • Full Matrix Tables  │                           │ • Compact Unit Cards  │
│ • 42" Smart TV Kiosk  │                           │ • Collapsible Drawer  │
│ • TSV / Excel Export  │                           │ • Safe Area & Touch   │
└───────────────────────┘                           └───────────────────────┘
```

1. **Single Source of Truth**: Satu basis data yang menghubungkan unit, pelanggan, jadwal servis, status part, mekanik penanggung jawab, dan catatan pertemuan.
2. **Automated Maintenance Lifecycle**: Memetakan rantai pengerjaan FGC → PS1 → PS2 → PS3 secara otomatis berdasarkan tanggal delivery atau HM unit dengan proteksi ketat batas akhir garansi.
3. **Smart Parts Pre-alignment**: Mengkalkulasi kebutuhan suku cadang secara dinamis berdasarkan formula matriks sebelum teknisi ditugaskan ke lapangan.
4. **Geographical Corridor Dispatching**: Mengelompokkan pengerjaan berdasarkan zona rute logistik untuk memangkas biaya perjalanan dinas hingga 40%.
5. **Mobile-First Accessibility**: Antarmuka responsif yang otomatis berubah menjadi kartu sentuh (*Mobile Cards*) dan laci filter ringkas (*Collapsible Drawer*) saat dibuka dari HP Android/iOS.

---

## 🚀 Fitur-Fitur Utama Platform

### 1. Dashboard Eksekutif & Mode TV Presentasi (`/`)
- **KPI Real-Time**: Service Rate (%), Total Unit Aktif, Rasio Unit Bergaransi, Part Readiness Rate (%), dan Estimasi Total Biaya Perjalanan Dinas Zona.
- **Horizon Filter**: Filter terpadu untuk unit berstatus *Overdue* (terlambat), *Minggu Ini (W1)*, *W2–W4*, *Bulan Ini (M1)*, *Bulan Depan (M2–M3)*, hingga status *Done*.
- **🖥️ Mode TV / Kiosk Layar Penuh**:
  - Didesain khusus untuk layar TV 42" atau proyektor ruang rapat cabang operasional.
  - Snap-scroll per section, visual KPI berukuran besar, auto-slide slider, dan floating control bar.

### 2. Manajemen Unit & Garansi Armada (`/units`)
- **Detail Lengkap Unit**: Model, Serial Number (SN), Pelanggan pemilik, Tanggal Delivery, Tanggal Mulai & Berakhir Garansi.
- **Proteksi Garansi Otomatis**: Klasifikasi instan `🛡️ Warranty` (garansi aktif) vs `⚪ Non-Warranty` (garansi usai).
- **Service Progression Grid**: Menampilkan status pengerjaan FGC, PS1, PS2, dan PS3 dalam satu baris dengan kode warna status.
- **Navigasi Site & Google Maps**: Pencatatan lokasi aktual site dan tombol langsung **🗺️ Maps** untuk rute navigasi real-time dari hub SDP/kantor cabang ke lokasi unit.
- **Mobile Unit Cards**: Pada HP, tabel 13 kolom otomatis diubah menjadi kartu vertikal yang rapi dan nyaman disentuh.

### 3. Perencanaan Servis & Optimasi Rute Lapangan (`/plans`)
- **3 Mode Tampilan Fleksibel**:
  - **By Timeline**: Urutan jadwal jatuh tempo kronologis lengkap dengan status *Overdue*, *Planned*, dan *Done*.
  - **By Area (Koridor Logistik)**: Mengelompokkan unit berdasarkan zona rute (misal Koridor Jalintim, Sekayu, Muara Enim). Dilengkapi fitur *Batch Assign Mechanic* dan kalkulator biaya perjalanan dinas per rute.
  - **Interactive Calendar**: Kalender bulanan visual dengan penanda status servis untuk koordinasi jadwal teknisi harian.
- **Tracking Eksekusi Lapangan**: Pencatatan nomor Work Order (WO), tanggal aktual servis, jam kerja (HM) unit saat servis, serta catatan teknisi.
- **Collapsible Filter Drawer**: 8 dropdown filter (Customer, Model, SN, Job, Area, Readiness, Mekanik, Periode) dapat diciutkan di HP untuk menghemat ruang layar.

### 4. Intelijen Suku Cadang & Kesiapan Material (`/parts`)
- **Kalkulasi Kebutuhan Dinamis**: Mengalikan matriks suku cadang resmi pabrikan dengan daftar unit yang terjadwal.
- **Status Kesiapan Part**: Label status `Ready`, `Partial`, `Not Ready`, dan `By Customer` untuk mencegah teknisi berangkat tanpa suku cadang.
- **3 Mode Analisis Data**:
  - **Struktur Hierarki**: Pohon navigasi dinamis (*Tanggal → Customer → Model Unit → Part Number*).
  - **By Customer**: Agregasi kebutuhan suku cadang per pelanggan untuk koordinasi quotation dan PO.
  - **By Part Number (PN)**: Agregasi total kuantitas per nomor material untuk permintaan gudang (*warehouse picking*).
- **Dashboard Visual Diagram**: Grafik donat dan batang untuk memantau rasio kesiapan suku cadang per periode.
- **Quick Export**: Salin format WhatsApp sekali klik, salin TSV untuk Microsoft Excel, dan download file `.xlsx`.

### 5. Minutes of Meeting (MOM) & Tindak Lanjut Tugas (`/mom`)
- **Pencatatan Notula Terintegrasi**: Mengikat topik pembahasan rapat langsung ke data pelanggan dan sesi rapat.
- **Pelacakan Action Item**: Deskripsi tugas, PIC (terhubung ke master data teknisi), target *Due Date*, status, dan riwayat log progres.
- **Sistem Pengingat & Alert WhatsApp**: Pembuatan template pesan WhatsApp resmi yang rapi untuk dikirimkan langsung ke teknisi yang bersangkutan.
- **Auto-Hide & Lanjut Fase**: Task yang dicentang selesai otomatis disembunyikan (*auto-hide*), dan tersedia tombol **➕ Lanjut** untuk membuat sub-task fase pengerjaan berikutnya.
- **Mobile Action Item Cards**: Pengoperasian mudah di HP dengan checkbox sentuh 20×20 px dan input cepat satu baris.

### 6. Master Data & Multi-Branch Tenancy
- **Dukungan Multi-Cabang**: Data terisolasi per cabang (misal Cabang Palembang `PLB`) dengan selektor cabang cepat.
- **Role-Based Access Control (RBAC)**:
  - `Super Admin`: Akses penuh konfigurasi sistem, audit data, dan pergantian cabang.
  - `Branch Admin / Editor`: Pengelolaan unit, jadwal plan, suku cadang, dan MOM.
  - `Viewer / Read-Only`: Hak akses pemantauan tanpa izin modifikasi data.
- **Master Data Lengkap**: Customers (dengan identitas warna tema otomatis), Units, Mechanics, Materials, dan Service Matrix Intervals.

---

## 🛠️ Arsitektur & Tech Stack

Aplikasi ini dibangun menggunakan arsitektur frontend modern yang sangat cepat, minim dependensi eksternal yang memberatkan, serta mendukung pengoperasian offline-first:

| Komponen | Teknologi yang Digunakan |
|---|---|
| **Framework** | [React 19](https://react.dev/) + [TypeScript 5](https://www.typescriptlang.org/) |
| **Build Tool & Bundler** | [Vite 8](https://vitejs.dev/) (dengan chunk splitting & lazy-loading) |
| **Routing** | [React Router 7](https://reactrouter.com/) |
| **Styling & Theme** | CSS Variables Modern, Glassmorphism, Dark / Light Theme, Fluid Mobile Inset |
| **Storage & State** | Reactive Event-Driven LocalStore dengan CRC32 Data Integrity Checksum |
| **Cloud Sync** | [Supabase](https://supabase.com/) Integration (`@supabase/supabase-js`) |
| **Pemetaan & Navigasi** | Leaflet Maps API & Google Maps Routing Protocol |
| **Spreadsheet Engine** | SheetJS (`xlsx-js-style`) dengan isolasi lazy import |
| **Linting & Quality** | [Oxlint](https://oxc.rs/) (Next-generation high-speed linter) |

---

## ⚙️ Business Rules & Logika Sistem

Platform ServiceOps mengimplementasikan serangkaian aturan bisnis otomotif/alat berat terstandarisasi:

```
DELIVERY UNIT
     │
     ▼
[ FGC ] ──────────────► +7 Hari setelah tanggal Delivery (First Guaranteed Check)
     │
     ▼
[ PS1 ] ──────────────► +1 Bulan setelah FGC (servis berkala 250 jam / bulan pertama)
     │
     ▼
[ PS2 ] ──────────────► +3 Bulan setelah PS1 (servis berkala 500 jam / bulan ke-4)
     │
     ▼
[ PS3 ] ──────────────► +6 Bulan setelah PS2 (servis berkala 1000 jam / bulan ke-10)
     │
     ▼
[ END WARRANTY ] ─────► Batas akhir garansi pabrikan (biasanya 12 bulan dari delivery)
```

1. **Jendela Garansi (Warranty Window)**:
   - Tanggal Mulai Garansi = `warrantyStartDate` atau tanggal delivery unit.
   - Tanggal Akhir Garansi = `warrantyEndDate` atau `Tanggal Mulai + 12 Bulan`.
   - Unit dikategorikan **Under Warranty** jika `warrantyEndDate >= Hari Ini`.
2. **Proteksi Garansi Plan Servis**:
   - Jadwal servis berkala tidak boleh digenerate melampaui tanggal akhir masa garansi unit.
   - Jadwal servis dalam masa garansi aktif diproteksi dari penghapusan otomatis (*auto-cleanup protection*).
3. **Formula Horizon Waktu**:
   - `Overdue`: Tanggal jadwal `< Hari Ini` dan status belum *Done*.
   - `Minggu 1 (W1)`: Jadwal jatuh tempo dalam 7 hari ke depan sejak awal minggu aktif.
   - `Minggu 2–4 (W2–W4)`: Jadwal jatuh tempo pada minggu-minggu berikutnya di bulan berjalan.
   - `Done`: Unit yang pengerjaannya telah selesai dan diverifikasi dengan nomor Work Order.

---

## 💻 Panduan Instalasi & Menjalankan

### Prasyarat:
- [Node.js](https://nodejs.org/) versi 18.x atau lebih baru.
- npm (bawaan Node.js).

### 1. Kloning Repositori
```bash
git clone https://github.com/roqimon/ServiceOps.git
cd ServiceOps
```

### 2. Instalasi Dependensi
```bash
npm install
```

### 3. Menjalankan Server Pengembangan (Dev Mode)
```bash
npm run dev
```
Secara default, Vite akan membuka port lokal dan jaringan Wi-Fi LAN:
- **Akses Laptop / PC**: `http://localhost:5173/` (atau `http://127.0.0.1:5174/`)
- **Akses Langsung dari HP**: Buka browser di smartphone yang terhubung ke Wi-Fi yang sama dan masukkan alamat Network IP yang tampil di terminal (contoh: `http://192.168.x.x:5173/`).

### 4. Periksa Kualitas Kode & Aturan Bisnis
```bash
npm run lint    # Menjalankan Oxlint super cepat
npm run check   # Menjalankan business-rule sanity checks
```

### 5. Kompilasi untuk Produksi (*Build Production*)
```bash
npm run build
```
File hasil kompilasi yang teroptimasi akan berada di folder `/dist` dan siap di-deploy ke Vercel, Netlify, atau web server internal perusahaan.

---

## 👥 Peran Pengguna & Alur Operasional

```
      [ Service Manager ]
              │ Memantau Service Rate, Biaya Perjalanan, dan KPI di Dashboard / TV Kiosk
              ▼
      [ Service Planner ]
              │ Mengatur jadwal di Plans (Timeline / Area), memastikan rute efisien
              ▼
    [ Part Logistic Admin ]
              │ Memeriksa ketersediaan suku cadang di Menu Parts sebelum mekanik ditugaskan
              ▼
   [ Field Service Engineer ]
              │ Membuka jadwal di HP, cek rute Google Maps, lakukan servis, update status
              ▼
      [ Meeting Evaluasi ]
                Mencatat Action Items di MOM, kirim reminder WhatsApp otomatis
```

- **Service Manager**: Memantau kesehatan armada secara helikopter melalui Dashboard TV Mode dan laporan performa servis bulanan.
- **Service Planner / Admin**: Menentukan penugasan mekanik berdasarkan pengelompokan koridor lokasi untuk meminimalisasi biaya perjalanan dinas.
- **Part Logistic Officer**: Memantau daftar part yang berstatus *Not Ready* di menu Spare Parts untuk segera dilakukan pemesanan (*purchasing*).
- **Teknisi Mekanik di Lapangan**: Mengakses aplikasi langsung dari smartphone untuk melihat detail Serial Number, panduan servis, dan rute lokasi site pelanggan.

---

## 📁 Struktur Repositori

```
ServiceOps/
├── data/
│   └── db_PLB.json          # Basis data seed operasional cabang Palembang
├── src/
│   ├── pages/               # Halaman utama aplikasi
│   │   ├── DashboardV2.tsx  # Dashboard analitik & presentasi Mode TV
│   │   ├── Units.tsx        # Manajemen data unit & kartu mobile
│   │   ├── Plans.tsx        # Jadwal servis (Timeline, Area, Calendar)
│   │   ├── Parts.tsx        # Kebutuhan suku cadang & readiness matriks
│   │   ├── Mom.tsx          # Minutes of Meeting & task tracking
│   │   ├── Master.tsx       # Master Customers, Mechanics, Materials
│   │   └── Reports.tsx      # Laporan KPI & performa cabang
│   ├── ui/                  # Komponen antarmuka yang dapat digunakan ulang
│   │   ├── Modal.tsx        # Responsive modal & mobile bottom-sheet
│   │   ├── SearchableSelect.tsx # Dropdown pencarian multi-kriteria
│   │   ├── PeriodFilterPicker.tsx # Selektor periode & horizon pintar
│   │   └── ...
│   ├── utils/               # Utilitas & helper fungsi
│   │   └── useIsMobile.ts   # Hook reaktif pendeteksi resolusi smartphone
│   ├── corridors.ts         # Definisi zona geografis & rute Google Maps
│   ├── db.ts                # Database engine lokal, relasi & auto-chain logic
│   ├── partsCalc.ts         # Engine kalkulasi kebutuhan suku cadang matriks
│   ├── rules.ts             # Logika bisnis garansi, interval HM, dan waktu
│   ├── dates.ts             # Pustaka manipulasi tanggal aman timezone
│   ├── Layout.tsx           # Shell aplikasi, navigasi atas & bottom-bar HP
│   └── index.css            # Styling responsif sistem, kartu HP, dan tema
├── checks/                  # Script verifikasi konsistensi aturan bisnis
├── package.json             # Manifest dependensi & script proyek
└── README.md                # Dokumentasi teknis platform
```

---

## 🗺️ Roadmap & Pengembangan Mendatang

- [x] Deteksi reaktif resolusi mobile dan pengoperasian layar sentuh ramah jempol.
- [x] Rantai servis cerdas FGC–PS3 dengan proteksi tanggal garansi.
- [x] Integrasi link Google Maps langsung dari data lokasi aktual unit.
- [x] Presentasi Fullscreen Kiosk Mode untuk Smart TV kantor cabang.
- [ ] Integrasi webhook WhatsApp Gateway otomatis untuk broadcast jadwal H-3 ke pelanggan.
- [ ] Modul pembacaan telemetri IoT langsung untuk pembaruan Hour Meter (HM) otomatis.
- [ ] Sinkronisasi dua arah dengan modul inventaris ERP SAP/Oracle.

---

## 📄 Lisensi

Proyek ini dikembangkan dan dikelola oleh [roqimon](https://github.com/roqimon). Hak cipta dilindungi undang-undang untuk kebutuhan operasional internal perusahaan.