# ServiceOps - Session Checkpoint & Continuation Guide

## 📌 Identitas Proyek & Lokasi
- **Nama Aplikasi**: ServiceOps (Monitoring Plan Service & Spare Parts Management System)
- **Path Codebase**: D:\Apps\ServiceOps
- **Local URL**: http://localhost:5174/
- **Storage DB**: localStorage (serviceops:v13)
- **Status Build**: PASS 100% (npm run check && npm run build)

## 📂 Struktur Halaman & Fitur Utama
1. **Control Tower / Dashboard (/)**
   - KPI Ringkasan: Total Unit (36), Service Rate %, Overdue (12), Part Gap Plans (16), Open MOM (7).
   - Planning Horizon: Overdue, Hari Ini, Minggu Ini (H-7), W2-W4, Bulan Depan+.
2. **Plan Service (/plans)**
   - Filter single-row inline: 📅 Periode Waktu, 🔧 Job / PS, 🚜 Model Unit, 🏢 Customer, 🚦 Part Readiness, 🔃 Urutkan Rute Sejalan.
   - 3-Tier Dynamic Hierarchy: Zona Wilayah ➔ PT Customer ➔ Unit Service Plans.
   - Batch Dispatch Mekanik per Zona & Rute Google Maps.
3. **Kebutuhan Spare Part (/parts)**
   - Dynamic Multi-Level Grouping Tree:
     - Sort by Tanggal: Tanggal Plan ➔ PT Customer ➔ Model Unit | SN ➔ Daftar Part Number.
     - Sort by Rute: Zona Wilayah ➔ PT Customer ➔ Model Unit | SN ➔ Daftar Part Number.
     - Sort by Customer: PT Customer ➔ Model Unit | SN ➔ Daftar Part Number.
     - Sort by Model: Model Unit ➔ PT Customer | SN ➔ Daftar Part Number.
   - Mesin Pencari Alias Customer (SWP, AKS, UTT, KMP, PWS, BA, dll.).
   - Ekspor: Copy TSV & Download XLSX.
4. **Minutes of Meeting / MOM (/mom)**
   - Notulen rapat & action items.
   - Checklist dengan autohide otomatis saat diceklis selesai.
   - Fitur hapus rapat di header kartu dan di modal edit.
5. **Raw Data & Service Matrix (/master)**
   - Tab Import Data (Upload XLSX Performance Monitoring).
   - Tab Data Customer & Data Mekanik (CRUD inline).
   - Tab Service Matrix Parts:
     - Ultra-compact density (~24px row height).
     - Accordion lipat-buka per model unit (📂 Buka Semua / 📁 Tutup Semua).
     - Kolom proporsional mepet tanpa rongga kosong (No, Material, ITC, Description, Qty, PS1-PS6, Support, Remarks, Aksi).
     - Tombol Salin: Salin Baris (📋), Salin Matriks Model Unit (📋 Salin Matriks), dan Salin Semua (📋 Salin Semua TSV).

## 📊 Single Source of Truth
- Matrix Part: D:\Bina Pertiwi\LLM\Data Tambahan\Revis_Matrix_Parts_Support_Periodical_Service_update26_05_2025.xlsx
- Data Pending: C:\Users\Workplus\Downloads\SDP_update03.03.2025.xlsx
