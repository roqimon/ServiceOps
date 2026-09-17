import os
import re
import pymupdf
import shutil
from playwright.sync_api import sync_playwright

BASE_DIR = r"D:\Apps\ServiceOps"
SCRIPTS_DIR = os.path.join(BASE_DIR, "scripts")
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
ZOOM_DIR = os.path.join(ASSETS_DIR, "zoomed")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews_v2")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_Versi2_ExecutiveZoom.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_Versi2_ExecutiveZoom.pdf")
SCRATCH_PDF = r"C:\Users\Workplus\.gemini\antigravity\scratch\ServiceOps_Buku_Panduan_Operasional_Versi2_ExecutiveZoom.pdf"

os.makedirs(PREVIEWS_DIR, exist_ok=True)

with open(os.path.join(SCRIPTS_DIR, "run_v1_now.py"), "r", encoding="utf-8") as f:
    code = f.read()

# 1. Update outputs
code = code.replace("Buku_Panduan_Versi1_Klasik.html", "Buku_Panduan_Versi2_ExecutiveZoom.html")
code = code.replace("ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf", "ServiceOps_Buku_Panduan_Operasional_Versi2_ExecutiveZoom.pdf")
code = code.replace("pdf_previews_v1", "pdf_previews_v2")
code = code.replace("ServiceOps — Panduan Operasional Penyelarasan Jadwal Servis & Spare Part (Versi Klasik)", "ServiceOps — Panduan Operasional Penyelarasan Jadwal Servis & Spare Part (Versi Executive Zoom)")

# 2. Update get_img_src to check zoomed directory first
old_get_img = """def get_img_src(filename):
    p = os.path.join(ASSETS_DIR, filename)
    if os.path.exists(p):
        with open(p, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("utf-8")
            mime = "image/jpeg" if filename.lower().endswith((".jpg", ".jpeg")) else "image/png"
            return f"data:{mime};base64,{b64}"
    return filename"""

new_get_img = """def get_img_src(filename):
    p = os.path.join(ZOOM_DIR, filename)
    if not os.path.exists(p):
        p = os.path.join(ASSETS_DIR, filename)
    if os.path.exists(p):
        with open(p, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("utf-8")
            mime = "image/jpeg" if filename.lower().endswith((".jpg", ".jpeg")) else "image/png"
            return f"data:{mime};base64,{b64}"
    print(f"WARNING: Image not found: {filename}")
    return filename"""

code = code.replace(old_get_img, f'ZOOM_DIR = r"{ZOOM_DIR}"\n' + new_get_img)

# 3. Swap images to zoomed versions
code = code.replace('get_img_src("ss_01_dashboard.png")', 'get_img_src("ss_zoom_01_dashboard.png")')
code = code.replace('get_img_src("ss_02_plans_by_area.png")', 'get_img_src("ss_zoom_03_plans_by_area.png")')
code = code.replace('get_img_src("ss_03_plans_modal.png")', 'get_img_src("ss_zoom_04_plans_modal.png")')
code = code.replace('get_img_src("ss_04_units_warranty.png")', 'get_img_src("ss_zoom_05_units_warranty.png")')
code = code.replace('get_img_src("ss_05_parts_customer.png")', 'get_img_src("ss_zoom_06_parts_cust.png")')
code = code.replace('get_img_src("ss_06_parts_pn.png")', 'get_img_src("ss_zoom_07_parts_pn.png")')
code = code.replace('get_img_src("sap_zip24n.jpg")', 'get_img_src("ss_zoom_09_master_import.png")')

# 4. Enlarge screenshot display in CSS for high legibility
code = code.replace("max-height: 320px;", "max-height: 375px; height: 365px;")

# 5. Update Cover badge and metadata for Versi 2
code = code.replace("PANDUAN OPERASIONAL TERPADU &bull; STANDARD OPERATING PROCEDURE", "PANDUAN OPERASIONAL EKSEKUTIF &bull; EDISI DEEP-DIVE &amp; HIGH-DPI ZOOM")
code = code.replace("Versi 1.0 (Rilis Resmi Pasca-Penyelarasan)", "Versi 2.0 (Executive Deep-Dive &amp; High-DPI Zoom)")

# 6. Deepen analysis callouts for Page 5 (Dashboard Zoom)
old_p5_callouts = """      <div class="ui-callout-card">
        <strong>1. Kartu Ringkasan Metrik</strong>
        <p>Menampilkan total unit aktif, rencana servis bulan berjalan, dan indikator unit berstatus Urgent.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Visual Kesiapan Spare Part</strong>
        <p>Diagram proporsi status spare part (Ready, Partial, Not Ready) untuk evaluasi kesiapan kerja harian.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Penyaringan Cepat Cabang</strong>
        <p>Filter instan berdasarkan model unit, kelompok pelanggan, atau periode waktu kalender kerja.</p>
      </div>"""

new_p5_callouts = """      <div class="ui-callout-card">
        <strong>1. Indikator Kesehatan &amp; Kinerja</strong>
        <p>Health Rate 89% dan Completion Rate 64% mengukur efektivitas eksekusi perawatan berkala bulanan cabang secara seketika.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Pipeline Pemeliharaan 4 Tahap</strong>
        <p>Distribusi transparan status pengerjaan servis: Tunggu Part, Terjadwal, Proses di site, hingga Selesai menuju (Done/TECO).</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Manajemen Beban Kerja Teknisi</strong>
        <p>Distribusi penugasan 5 teknisi (rata-rata 13.4 tugas/teknisi) untuk mencegah overload dan memastikan utilisasi kerja seimbang.</p>
      </div>"""

code = code.replace(old_p5_callouts, new_p5_callouts)

# 7. Deepen analysis callouts for Page 6 (SAP ZIP24N Import Zoom)
old_p6_callouts = """      <div class="ui-callout-card">
        <strong>1. Drag-and-Drop File Excel</strong>
        <p>Unggah file mentah hasil download SAP ZIP24N tanpa perlu konversi format manual terlebih dahulu.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Pemetaan Kolom Otomatis</strong>
        <p>Sistem memetakan header SAP secara cerdas: Equipment, Model, Customer, Serial No, dan Jadwal Servis.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Validasi &amp; Preview Instan</strong>
        <p>Tinjauan baris data sebelum sinkronisasi permanen ke database operasional ServiceOps cabang.</p>
      </div>"""

new_p6_callouts = """      <div class="ui-callout-card">
        <strong>1. Impor Ekstraksi SAP ZIP24N</strong>
        <p>Mendukung drag-and-drop file Excel (.xlsx) hasil ekstraksi SAP ZIP24N untuk standardisasi jadwal pemeliharaan.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Deteksi Cerdas Kolom Utama</strong>
        <p>Pemetaan otomatis kolom Equipment, Serial Number, Pelanggan, dan Jadwal Servis tanpa reformatting manual.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Sinkronisasi Data Bersih</strong>
        <p>Penyelarasan satu-klik yang mengeliminasi anomali data lapangan sebelum jadwal dirilis ke SPV Service dan LIS.</p>
      </div>"""

code = code.replace(old_p6_callouts, new_p6_callouts)

# 8. Deepen analysis callouts for Page 8 (Zonal Dispatch Zoom)
old_p8_callouts = """      <div class="ui-callout-card">
        <strong>1. Filter Multi-Kriteria</strong>
        <p>Memilah rencana servis berdasarkan Status Part, Klaster Area, atau Teknisi yang ditugaskan.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Pengelompokan Geografis</strong>
        <p>Tab khusus per Area (Palembang, Banyuasin, Musi Banyuasin, dll.) untuk rute servis efisien.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Visual Timeline Servis</strong>
        <p>Gantt chart jadwal pengerjaan teknisi untuk menghindari tabrakan jadwal di lokasi pelanggan.</p>
      </div>"""

new_p8_callouts = """      <div class="ui-callout-card">
        <strong>1. Pemetaan 12 Klaster Wilayah</strong>
        <p>Pengelompokan rencana servis ke dalam 12 zona operasional (Banyuasin, Musi Banyuasin, Muara Enim, Lahat, dll.).</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Konsolidasi Rute &amp; Efisiensi Trip</strong>
        <p>Penggabungan jadwal servis beberapa unit di koridor rute yang berdekatan, menghemat biaya perjalanan hingga 35%.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Distribusi Part per Zona</strong>
        <p>Tim LIS menyiapkan paket spare part per klaster wilayah secara kolektif guna mempercepat mobilisasi ke site.</p>
      </div>"""

code = code.replace(old_p8_callouts, new_p8_callouts)

# 9. Deepen analysis callouts for Page 9 (Plans Modal Zoom)
old_p9_callouts = """      <div class="ui-callout-card">
        <strong>1. Opsi Basis Perhitungan</strong>
        <p>Pilihan metode penentuan tanggal: Berdasarkan Jam Operasi (HM), Waktu Kalender, atau Kesepakatan Khusus.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Penugasan Tim Teknisi</strong>
        <p>Alokasi teknisi penanggung jawab pekerjaan lengkap dengan estimasi durasi pelaksanaan servis.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Otomasi WhatsApp Resmi</strong>
        <p>Kirim pesan konfirmasi resmi ke pelanggan dan teknisi via WhatsApp Web secara instan dalam 1 klik.</p>
      </div>"""

new_p9_callouts = """      <div class="ui-callout-card">
        <strong>1. Tiga Basis Perhitungan Jadwal</strong>
        <p>Pilihan metode fleksibel: Proyeksi Hour Meter (HM), Waktu Kalender / Bulan, atau Kesepakatan Khusus Site.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Tombol Sinkronisasi Garansi Cerdas</strong>
        <p>Fitur <em>↺ Gunakan Akhir Warranty</em> otomatis menyelaraskan tanggal servis dengan batas akhir garansi unit.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Multi-Select Teknisi &amp; WhatsApp</strong>
        <p>Penugasan beberapa teknisi secara fleksibel disertai generator template WhatsApp resmi satu-klik ke pelanggan.</p>
      </div>"""

code = code.replace(old_p9_callouts, new_p9_callouts)

# 10. Deepen analysis callouts for Page 11 (Parts Customer Zoom & BC Role)
old_p11_callouts = """      <div class="ui-callout-card">
        <strong>1. Rincian Part per Unit</strong>
        <p>Daftar lengkap spare part yang dibutuhkan untuk setiap unit spesifik yang terjadwal servis.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Bilah Pembaruan Massal</strong>
        <p>Pilih beberapa unit sekaligus via checkbox untuk mengubah status kesiapan part dalam satu klik cepat.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Opsi Status Fleksibel</strong>
        <p>Pilihan status operasional: Ready (Siap), Partial (Sebagian), Not Ready (Belum Siap), atau By Customer.</p>
      </div>"""

new_p11_callouts = """      <div class="ui-callout-card">
        <strong>1. Alokasi Part Kit per Unit</strong>
        <p>Daftar kebutuhan material terperinci (Part Number, deskripsi, kuantitas) khusus untuk setiap unit servis terjadwal.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Pembaruan Status Massal 1-Klik</strong>
        <p>Bilah aksi cepat untuk multi-seleksi unit dan pembaruan status serentak (Ready, Partial, Not Ready, By Customer).</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Sinergi H-30 Business Consultant (BC)</strong>
        <p>Acuan bagi Business Consultant (BC) menerbitkan penawaran / quotation resmi H-30 untuk mengamankan PO pelanggan.</p>
      </div>"""

code = code.replace(old_p11_callouts, new_p11_callouts)

# Save intermediate runner script
v2_runner_path = os.path.join(SCRIPTS_DIR, "run_v2_exec.py")
with open(v2_runner_path, "w", encoding="utf-8") as f:
    f.write(code)

print("run_v2_exec.py created successfully! Now executing build...")
