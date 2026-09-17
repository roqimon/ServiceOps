import os
import re
import base64
import pymupdf
from playwright.sync_api import sync_playwright

BASE_DIR = r"D:\Apps\ServiceOps"
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews_v1")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_Versi1_Klasik.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")
SCRATCH_PDF = r"C:\Users\Workplus\.gemini\antigravity\scratch\ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf"

os.makedirs(PREVIEWS_DIR, exist_ok=True)

def get_img_src(filename):
    p = os.path.join(ASSETS_DIR, filename)
    if os.path.exists(p):
        with open(p, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("utf-8")
            mime = "image/jpeg" if filename.lower().endswith((".jpg", ".jpeg")) else "image/png"
            return f"data:{mime};base64,{b64}"
    return filename

img_dashboard = get_img_src("ss_01_dashboard.png")
img_plans_by_area = get_img_src("ss_02_plans_by_area.png")
img_modal = get_img_src("ss_03_plans_modal.png")
img_units = get_img_src("ss_04_units_warranty.png")
img_parts_cust = get_img_src("ss_05_parts_customer.png")
img_parts_pn = get_img_src("ss_06_parts_pn.png")
img_sap_zip24n = get_img_src("sap_zip24n.jpg")

html_content = f"""<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>ServiceOps — Panduan Operasional & Penyelarasan Jadwal Servis</title>
  <style>
    @page {{
      size: A4 portrait;
      margin: 10mm 12mm 12mm 12mm;
      @bottom-right {{
        content: "Halaman " counter(page);
        font-family: 'Segoe UI', Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
        font-weight: 600;
      }}
      @bottom-left {{
        content: "PT BINA PERTIWI — ServiceOps Operational Manual";
        font-family: 'Segoe UI', Arial, sans-serif;
        font-size: 8pt;
        color: #94a3b8;
      }}
    }}

    * {{
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }}

    body {{
      font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      font-size: 8.2pt;
      line-height: 1.4;
      color: #1e293b;
      margin: 0;
      padding: 0;
      background: #ffffff;
    }}

    .page-break {{
      page-break-after: always;
      break-after: page;
      position: relative;
    }}

    .no-break {{
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    /* Header & Titles */
    .section-header {{
      border-bottom: 2px solid #1e3a8a;
      padding-bottom: 3px;
      margin-bottom: 7px;
    }}

    .section-tag {{
      font-size: 7.2pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #2563eb;
      margin-bottom: 1px;
    }}

    h2 {{
      font-size: 11.5pt;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.01em;
    }}

    h3 {{
      font-size: 8.8pt;
      font-weight: 700;
      color: #1e3a8a;
      margin: 4px 0 3px 0;
    }}

    p.lead {{
      font-size: 8.1pt;
      color: #334155;
      margin: 0 0 6px 0;
      line-height: 1.38;
      text-align: justify;
    }}

    /* Cover Styling */
    .cover-container {{
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 255mm;
      padding: 8px 4px;
    }}

    .cover-top-badge {{
      display: inline-block;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 20px;
      padding: 3px 12px;
      font-size: 7.8pt;
      font-weight: 700;
      color: #1d4ed8;
      margin-bottom: 10px;
    }}

    .cover-title {{
      font-size: 24pt;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.15;
      letter-spacing: -0.02em;
      margin-bottom: 4px;
      background: linear-gradient(135deg, #1e3a8a 0%, #0284c7 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }}

    .cover-subtitle {{
      font-size: 10.5pt;
      font-weight: 700;
      color: #334155;
      line-height: 1.35;
      margin-bottom: 16px;
      border-left: 4px solid #0284c7;
      padding-left: 10px;
    }}

    .cover-highlights {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 14px;
    }}

    .highlight-card {{
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 8px 10px;
      border-top: 4px solid #1e3a8a;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }}

    .highlight-card .val {{
      font-size: 10pt;
      font-weight: 800;
      color: #1e3a8a;
      margin-bottom: 2px;
      line-height: 1.25;
      letter-spacing: 0.01em;
    }}

    .highlight-card .lbl {{
      font-size: 6.9pt;
      color: #64748b;
      font-weight: 600;
      text-transform: none;
      letter-spacing: 0.01em;
      line-height: 1.35;
    }}

    .cover-meta {{
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 10px 14px;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      font-size: 7.7pt;
      color: #334155;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }}

    .cover-meta-item strong {{
      color: #0f172a;
      display: block;
      margin-bottom: 1px;
      font-size: 7.2pt;
      letter-spacing: 0.04em;
    }}

    /* Cards & Grids */
    .grid-2 {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
      margin-bottom: 6px;
    }}

    .grid-3 {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      margin-bottom: 6px;
    }}

    .card {{
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 6px 9px;
      margin-bottom: 5px;
    }}

    .card-callout {{
      border-left: 4px solid #2563eb;
      background: #f8fafc;
    }}

    .card-alert {{
      border-left: 4px solid #ef4444;
      background: #fef2f2;
    }}

    .card-danger {{
      border-left: 4px solid #dc2626;
      background: #fef2f2;
    }}

    .card-warning {{
      border-left: 4px solid #f59e0b;
      background: #fffbeb;
    }}

    .card-success {{
      border-left: 4px solid #10b981;
      background: #ecfdf5;
    }}

    .card-info {{
      border-left: 4px solid #3b82f6;
      background: #eff6ff;
    }}

    .card-title {{
      font-size: 8.8pt;
      font-weight: 700;
      margin-bottom: 2px;
      display: flex;
      align-items: center;
      gap: 5px;
    }}

    .card-danger .card-title {{ color: #b91c1c; }}
    .card-warning .card-title {{ color: #b45309; }}
    .card-success .card-title {{ color: #047857; }}
    .card-info .card-title {{ color: #1d4ed8; }}

    /* Badges */
    .badge {{
      display: inline-block;
      padding: 1.5px 5px;
      border-radius: 3px;
      font-size: 7.2pt;
      font-weight: 700;
      white-space: nowrap;
    }}
    .badge-green {{ background: #dcfce7; color: #15803d; border: 1px solid #86efac; }}
    .badge-yellow {{ background: #fef9c3; color: #a16207; border: 1px solid #fde047; }}
    .badge-red {{ background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }}
    .badge-blue {{ background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd; }}
    .badge-gray {{ background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }}

    /* Tables */
    table {{
      width: 100%;
      border-collapse: collapse;
      margin: 4px 0 6px 0;
      font-size: 7.7pt;
    }}

    th {{
      background-color: #1e3a8a;
      color: #ffffff;
      text-align: left;
      padding: 4px 6px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }}

    td {{
      padding: 3px 6px;
      border: 1px solid #cbd5e1;
      color: #334155;
      vertical-align: middle;
    }}

    tr:nth-child(even) td {{
      background-color: #f8fafc;
    }}

    /* Screenshot Box */
    .screenshot-box {{
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
      margin: 3px 0 5px 0;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
      background: #f8fafc;
    }}

    .screenshot-header {{
      background: #1e293b;
      padding: 3.5px 8px;
      font-size: 7.5pt;
      font-weight: 700;
      color: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }}

    .screenshot-box img {{
      width: 100%;
      max-height: 320px;
      object-fit: contain;
      display: block;
      background: #ffffff;
      border-bottom: 1px solid #e2e8f0;
    }}

    /* UI Callouts Grid */
    .ui-callouts-grid {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 5px;
      margin-top: 4px;
      margin-bottom: 5px;
    }}

    .ui-callout-card {{
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 4px 7px;
    }}

    .ui-callout-card strong {{
      font-size: 7.8pt;
      color: #1e3a8a;
      display: block;
      margin-bottom: 1px;
    }}

    .ui-callout-card p {{
      font-size: 7.3pt;
      color: #475569;
      margin: 0;
      line-height: 1.32;
    }}

    /* Operational Deep Dive Block (Full-page filling) */
    .op-deep-dive {{
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: 5px 8px;
      margin-top: 3px;
    }}

    .op-grid-2 {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-top: 3px;
    }}

    .op-block {{
      background: #f8fafc;
      border-radius: 4px;
      padding: 4px 6px;
      border-left: 3px solid #0284c7;
    }}

    .op-block strong {{
      font-size: 7.6pt;
      color: #0f172a;
      display: block;
      margin-bottom: 1px;
    }}

    .op-block p, .op-block ul {{
      font-size: 7.2pt;
      color: #334155;
      margin: 0;
      line-height: 1.32;
      padding-left: 12px;
    }}

    /* Value Proposition Banner */
    .value-banner {{
      background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%);
      border: 1px solid #93c5fd;
      border-left: 4px solid #2563eb;
      border-radius: 5px;
      padding: 4.5px 8px;
      margin-top: 3px;
    }}

    .value-banner strong {{
      font-size: 8pt;
      color: #1e3a8a;
      display: block;
      margin-bottom: 1px;
    }}

    .value-banner p {{
      font-size: 7.4pt;
      color: #1e293b;
      margin: 0;
      line-height: 1.36;
    }}

    code {{
      font-family: Consolas, "Liberation Mono", Courier, monospace;
      background: #f1f5f9;
      padding: 1px 4px;
      border-radius: 3px;
      color: #0f172a;
      font-size: 7.7pt;
    }}
  </style>
</head>
<body>

  <!-- ==================== HALAMAN 1: COVER & EXECUTIVE PROPOSITION ==================== -->
  <div class="cover-container page-break">
    <div>
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 14px;">
        <div>
          <span style="font-size: 13pt; font-weight: 900; color: #1e3a8a; letter-spacing: 0.05em;">PT BINA PERTIWI</span>
          <span style="display: block; font-size: 7.8pt; color: #64748b; font-weight: 600;">Member of Astra Heavy Equipment, Mining, Construction &amp; Energy</span>
        </div>
        <div style="text-align: right;">
          <span style="font-size: 10pt; font-weight: 800; color: #2563eb;">CABANG PALEMBANG</span>
        </div>
      </div>

      <div class="cover-top-badge">
        <span>🚜 Standard Operating Procedure &amp; Executive Value Proposition</span>
      </div>

      <div class="cover-title">PANDUAN OPERASIONAL SERVICEOPS</div>
      <div class="cover-subtitle">
        Penyelarasan Jadwal Servis dan Ketersediaan Spare Part
      </div>

      <div class="cover-highlights">
        <div class="highlight-card" style="border-top-color: #2563eb;">
          <div style="font-size: 6.8pt; font-weight: 800; color: #2563eb; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px;">🌟 PILAR INOVASI</div>
          <div class="val">EARLY WARNING SYSTEM</div>
          <div class="lbl">Transformasi Pemeliharaan Proaktif Tanpa Keterlambatan (Radar 4 Pilar: Overdue, H-7, H-30, End Warranty)</div>
        </div>
        <div class="highlight-card" style="border-top-color: #059669;">
          <div style="font-size: 6.8pt; font-weight: 800; color: #059669; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px;">⚡ PILAR EFISIENSI</div>
          <div class="val">ZONAL ROUTING OPTIMIZER</div>
          <div class="lbl">Solusi Mobilitas Pintar Wilayah Kerja 6 Provinsi (Mengoptimalkan rute perjalanan, biaya dinas, &amp; beban teknisi)</div>
        </div>
        <div class="highlight-card" style="border-top-color: #d97706;">
          <div style="font-size: 6.8pt; font-weight: 800; color: #d97706; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px;">🎯 HASIL MAKSIMAL</div>
          <div class="val">INSTANT COMMERCE &amp; ENGAGE</div>
          <div class="lbl">Akselerasi Penawaran Spare Part &amp; Komunikasi 1-Klik (Mendukung konversi PO part cabang &amp; kepuasan pelanggan)</div>
        </div>
      </div>

      <div class="card card-info" style="margin-top: 12px; padding: 8px 11px;">
        <div class="card-title">🎯 Prinsip Utama Kolaborasi Sistem &amp; Value Creation:</div>
        <p style="margin: 0; font-size: 8.2pt; line-height: 1.45; text-align: justify;">
          <strong>SPV SERVICE bertindak sebagai <em>Demand Creator (Planner)</em></strong> yang memvalidasi rencana pemeliharaan berkala bulanan, menetapkan basis operasional yang adaptif (Waktu, Hour Meter, Kesepakatan Khusus Site), memantau kapasitas beban kerja teknisi mekanik, serta memvalidasi penyelesaian servis lapangan hingga tuntas (Done/TECO).<br>
          <strong>LIS / COP bertindak sebagai <em>Fulfillment Manager</em></strong> yang memproyeksikan estimasi kebutuhan fisik spare part resmi di gudang berdasarkan rekapitulasi bulanan (List per PN), memastikan kesiapan alokasi paket spare part per Unit pelanggan (List per Cust) secara tepat waktu dan akurat, serta bersinergi dengan <strong>Business Consultant (BC)</strong> untuk spare part berbayar.
        </p>
      </div>
    </div>

    <div>
      <div class="cover-meta">
        <div class="cover-meta-item">
          <strong>PENGGUNA SISTEM:</strong>
          SPV Service, Planner, Admin Service, LIS (Logistik/Part), COP, &amp; Business Consultant (BC)
        </div>
        <div class="cover-meta-item">
          <strong>PLATFORM RESMI CABANG:</strong>
          <span style="display: block; font-size: 7.5pt; margin-top: 2px;">
            &bull; Web Cloud: <code style="font-size: 7.1pt; padding: 1px 3px;">https://service-ops-ten.vercel.app/</code><br>
            &bull; Jaringan Lokal WiFi: <code style="font-size: 7.1pt; padding: 1px 3px;">http://127.0.0.1:5174/</code>
          </span>
        </div>
        <div class="cover-meta-item">
          <strong>KEBIJAKAN SPARE PART:</strong>
          100% Genuine Parts (Authorized Dealer Resmi Kubota / Komatsu)
        </div>
        <div class="cover-meta-item">
          <strong>EDISI DOKUMEN:</strong>
          Edisi Operasional Resmi 2026 — PT Bina Pertiwi Cabang Palembang (PLB)
        </div>
      </div>
      <div style="text-align: center; margin-top: 8px; font-size: 7.3pt; color: #94a3b8;">
        PT Bina Pertiwi © 2026. Seluruh hak cipta dilindungi undang-undang.
      </div>
    </div>
  </div>

  <!-- ==================== HALAMAN 2: AKAR MASALAH OPERASIONAL LAPANGAN ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Analisis Operasional Lapangan</div>
      <h2>1. Evaluasi &amp; Akar Masalah Operasional Lapangan (Root Cause Analysis)</h2>
    </div>

    <p class="lead">
      Dalam operasional pemeliharaan alat berat, koordinasi yang presisi antara jadwal teknisi dan ketersediaan spare part merupakan penentu utama kepuasan pelanggan. Pengalaman operasional menunjukkan bahwa metode konvensional menghadapi 5 kendala struktural yang berdampak langsung pada risiko unit breakdown, keterlambatan klaim garansi, dan inefisiensi biaya:
    </p>

    <div class="grid-2" style="margin-top: 6px;">
      <div class="card card-danger no-break">
        <div class="card-title">📑 1. Keterbatasan Praktis Pengelolaan Data Spreadsheet Konvensional</div>
        <p style="font-size: 7.8pt; line-height: 1.35; margin: 0; text-align: justify;">
          Format lembar kerja (<em>spreadsheet</em>) statis berbaris panjang telah berfungsi baik untuk pencatatan database dasar. Namun, dalam dinamika operasional cabang yang bergerak cepat, lembar kerja statis memiliki kendala kepraktisan (<em>usability</em>). Pengguna cabang membutuhkan visualisasi menyeluruh (<em>helicopter view</em>) yang lincah—seperti menyelaraskan batas akhir tanggal garansi pabrik, estimasi kesiapan spare part gudang, dan sebaran geografis Unit secara simultan tanpa harus rekap manual berulang.
        </p>
      </div>

      <div class="card card-danger no-break">
        <div class="card-title">⏱️ 2. Heterogenitas Karakteristik Jam Kerja Unit Pelanggan</div>
        <p style="font-size: 7.8pt; line-height: 1.35; margin: 0; text-align: justify;">
          Pola operasi Unit di lapangan sangat bervariasi: Unit beban kerja tinggi (operasi 24 jam) mencapai target *Hour Meter* (HM) jauh lebih cepat daripada perhitungan kalender; sebaliknya Unit musiman atau *standby* tanggalnya terlewati namun HM belum cukup. Menggunakan rumus jatuh tempo bulan tunggal menimbulkan ketidakakuratan jadwal servis di site pelanggan.
        </p>
      </div>

      <div class="card card-danger no-break">
        <div class="card-title">📍 3. Inefisiensi Rute &amp; Penugasan Teknisi di Wilayah Luas (6 Provinsi)</div>
        <p style="font-size: 7.8pt; line-height: 1.35; margin: 0; text-align: justify;">
          Wilayah operasional pendukung Cabang Palembang membawahi <strong>6 Provinsi strategis</strong>: <strong>Sumsel, Lampung, Bengkulu, Jambi, Padang (Sumbar), hingga Bangka Belitung</strong> dengan jarak site ratusan kilometer. Pada sistem manual, unit di area berdekatan milik pelanggan berbeda tidak terpetakan terpadu. Akibatnya, teknisi mekanik kerap diberangkatkan secara sporadis untuk satu unit lalu kembali ke cabang, memicu pemborosan biaya perjalanan dinas (OPEX transportasi), kelelahan teknisi, dan ketimpangan beban kerja.
        </p>
      </div>

      <div class="card card-danger no-break">
        <div class="card-title">📦 4. Kesiapan Spare Part &amp; Siklus Pengadaan Berbayar</div>
        <p style="font-size: 7.8pt; line-height: 1.35; margin: 0; text-align: justify;">
          Teknisi rutin mengedukasi pelanggan agar konsisten servis dengan *Genuine Parts*. Namun, peluang transaksi dapat terlewatkan apabila ketersediaan fisik spare part di gudang cabang belum teralokasi tepat waktu. Khusus kebutuhan spare part berbayar (<em>non-free / By Customer</em>), diperlukan ruang waktu (<em>lead time</em>) pengadaan sekitar 30 hari agar proses penawaran resmi dan penerbitan PO pelanggan selesai sebelum hari servis tiba.
        </p>
      </div>
    </div>

    <div class="card card-warning no-break" style="margin-top: 2px;">
      <div class="card-title">💬 5. Ketiadaan Sistem Peringatan Terpusat (Alert &amp; Notifikasi) &amp; Beban Komunikasi Manual</div>
      <p style="font-size: 7.8pt; line-height: 1.35; margin: 0; text-align: justify;">
        Penyampaian jadwal konfirmasi dan penawaran spare part secara manual satu per satu memakan waktu kerja berharga dan rawan salah kutip data teknis. Ketiadaan <strong>Sistem Peringatan Terpusat (<em>Centralized Alert &amp; Notification</em>)</strong> menimbulkan risiko fatal: pelanggan tidak terkonfirmasi lebih awal sehingga unit masih beroperasi saat teknisi tiba; penawaran spare part berbayar terlambat diajukan sehingga proses persetujuan anggaran dan PO pelanggan tidak terkejar sebelum hari servis; serta terlewatnya batas kritis garansi pabrik (<em>End Warranty</em>).
      </p>
    </div>

    <div class="card card-info no-break" style="margin-top: 7px;">
      <div class="card-title">📉 Dampak Risiko Operasional &amp; Bisnis Tanpa Sistem Terpadu ServiceOps</div>
      <div class="grid-3" style="margin-bottom: 0; margin-top: 3px;">
        <div>
          <strong style="color: #b91c1c; font-size: 9pt;">Klaim Garansi Berisiko Tertolak</strong>
          <p style="font-size: 7.4pt; color: #475569; margin: 2px 0 0 0; line-height: 1.32;">Keterlambatan servis melewati batas 12 bulan berisiko menyebabkan penolakan klaim FGC/PS oleh prinsipal pabrik, sehingga biaya servis berpotensi menjadi beban cabang.</p>
        </div>
        <div>
          <strong style="color: #b45309; font-size: 9pt;">Kehilangan Peluang Penjualan Part</strong>
          <p style="font-size: 7.4pt; color: #475569; margin: 2px 0 0 0; line-height: 1.32;">Keterlambatan penawaran spare part non-free sebelum jadwal servis membuat customer berpotensi beralih ke pihak ketiga (<em>lost business opportunity</em>).</p>
        </div>
        <div>
          <strong style="color: #1e3a8a; font-size: 9pt;">Inefisiensi Biaya &amp; Beban Kerja</strong>
          <p style="font-size: 7.4pt; color: #475569; margin: 2px 0 0 0; line-height: 1.32;">Rute penugasan teknisi tanpa klaster area serta administrasi pengetikan manual memboroskan OPEX perjalanan dinas dan memicu kelelahan personel.</p>
        </div>
      </div>
    </div>
  </div>

  <!-- ==================== HALAMAN 3: EVALUASI EFEKTIVITAS & MATRIKS TRANSFORMASI ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Evaluasi Efektivitas &amp; Nilai Tambah</div>
      <h2>2. Matriks Transformasi: Sistem Konvensional vs. Platform ServiceOps</h2>
    </div>

    <p class="lead">
      ServiceOps mentransformasikan tata kelola pemeliharaan cabang dari pola kerja <em>reaktif-parsial</em> menjadi manajemen operasional yang <em>proaktif, terencana, dan terintegrasi penuh</em> antara Service, Logistik Part, dan Komersial (BC):
    </p>

    <table>
      <thead>
        <tr>
          <th style="width: 20%;">Parameter Operasional</th>
          <th style="width: 40%;">Sebelum Menggunakan ServiceOps (Sistem Konvensional)</th>
          <th style="width: 40%;">Sesudah Menggunakan ServiceOps (Terintegrasi)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Visibilitas Data Cabang</strong></td>
          <td>Data tersimpan dalam spreadsheet panjang statis; membutuhkan filter manual berulang untuk memetakan korelasi jadwal, lokasi, dan spare part.</td>
          <td><strong>Visualisasi interaktif real-time:</strong> Dashboard KPI eksekutif, matriks jadwal servis, filter cepat, dan status garansi dalam satu layar terpadu.</td>
        </tr>
        <tr>
          <td><strong>Fleksibilitas Basis Penjadwalan</strong></td>
          <td>Kaku berbasis bulan kalender; jadwal sering meleset untuk unit operasi intensif 24 jam atau unit musiman standby di site perkebunan.</td>
          <td><strong>3 Opsi Basis Adaptif:</strong> Pilihan fleksibel menggunakan <code>By Waktu (Bulan)</code>, <code>By HM (Jam Kerja)</code>, dan <code>By Kesepakatan (Custom Site)</code>.</td>
        </tr>
        <tr>
          <td><strong>Penugasan Teknisi &amp; Rute</strong></td>
          <td>Penugasan sporadis per pelanggan; rute perjalanan teknisi berpotensi tumpang-tindih di wilayah yang sama.</td>
          <td><strong>Zonal Dispatch `📍 By Area`:</strong> Unit dikelompokkan otomatis per klaster kota/site (Muara Enim, Lahat, dll.), mendukung efisiensi biaya perjalanan dinas.</td>
        </tr>
        <tr>
          <td><strong>Pengamanan Hak Garansi Pabrik</strong></td>
          <td>Servis berkala garansi (FGC, PS1-PS3) berisiko terlewat melebihi batas tanggal garansi; berpotensi menimbulkan penolakan klaim prinsipal.</td>
          <td><strong>Fitur `↺ Gunakan Akhir Warranty`:</strong> Membantu mengunci rencana servis tepat sebelum batas garansi 12 bulan habis guna melindungi hak klaim cabang.</td>
        </tr>
        <tr>
          <td><strong>Perencanaan Kebutuhan Spare Part</strong></td>
          <td>Kebutuhan part baru teridentifikasi saat mendekati jadwal servis; risiko part kosong di gudang atau keterlambatan PO part berbayar.</td>
          <td><strong>Proyeksi Terencana `List per PN`:</strong> Estimasi kebutuhan buffer gudang bulanan &amp; <strong>`List per Cust`</strong> dengan pembaruan status massal terstandarisasi.</td>
        </tr>
        <tr>
          <td><strong>Komunikasi &amp; Sistem Notifikasi</strong></td>
          <td>Mengetik pesan WhatsApp manual satu per satu, format tidak seragam, rawan salah data nomor seri atau jam kerja, serta ketiadaan alert terpusat.</td>
          <td><strong>Otomasi WhatsApp Multi-Format &amp; Alert Terpadu:</strong> Format pesan siap kirim (1-Klik atau Terjadwal) dengan token otomatis (#PIC, #Model, #SN, #Part, #Lokasi).</td>
        </tr>
      </tbody>
    </table>

    <div class="card card-callout no-break" style="margin-top: 4px; background: #f8fafc; border-color: #cbd5e1 #cbd5e1 #cbd5e1 #2563eb; padding: 5px 8px;">
      <strong style="color: #1e3a8a; font-size: 8pt; display: block; margin-bottom: 2px;">⚖️ KLARIFIKASI BATASAN SISTEM: SERVICEOPS VS. SAP</strong>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        <strong>SAP (Sistem ERP Transaksional Resmi Perusahaan):</strong> Otoritas utama untuk master data aset, pencatatan transaksi pembelian (PO), mutasi fisik stok aktual gudang (<em>stock control</em>), penagihan/billing, dan pembukuan finansial resmi.<br>
        <strong>ServiceOps (Platform Pendukung Keputusan Operasional Cabang):</strong> Alat bantu analisa visual dan kolaborasi kerja harian bagi SPV Service, LIS/COP, dan Business Consultant (BC) untuk merencanakan jadwal servis, memetakan rute teknisi, memproyeksikan estimasi kebutuhan spare part (<em>Material Requirement Planning</em>), dan mengotomasi komunikasi pelanggan sebelum transaksi resmi difinalisasi ke SAP.
      </p>
    </div>

    <div class="card card-success no-break" style="margin-top: 4px;">
      <div class="card-title">🔄 Siklus Pemeliharaan Proaktif Terpadu ServiceOps</div>
      <div class="grid-3" style="margin-bottom: 0; margin-top: 2px;">
        <div style="background: #ffffff; padding: 5px; border-radius: 4px; border: 1px solid #a7f3d0;">
          <strong style="color: #047857; font-size: 7.7pt;">1. Input &amp; Sinkronisasi SAP</strong>
          <p style="font-size: 7.2pt; color: #475569; margin: 1px 0 0 0;">Tarik data ZIP24N, impor mode gabung, otomatis terhubung ke matriks servis resmi.</p>
        </div>
        <div style="background: #ffffff; padding: 5px; border-radius: 4px; border: 1px solid #a7f3d0;">
          <strong style="color: #047857; font-size: 7.7pt;">2. Filter Urgent &amp; Zonal Dispatch</strong>
          <p style="font-size: 7.2pt; color: #475569; margin: 1px 0 0 0;">Saring 4 pilar prioritas, kelompokkan by area, alokasikan teknisi mekanik seimbang.</p>
        </div>
        <div style="background: #ffffff; padding: 5px; border-radius: 4px; border: 1px solid #a7f3d0;">
          <strong style="color: #047857; font-size: 7.7pt;">3. Kesiapan Part &amp; Validasi Closing</strong>
          <p style="font-size: 7.2pt; color: #475569; margin: 1px 0 0 0;">LIS siapkan paket part, BC kawal PO non-free, validasi pengerjaan tuntas (Done/TECO).</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🏆 Keuntungan Menyeluruh bagi Bisnis Cabang &amp; Manajemen:</strong>
      <p>
        Membantu memitigasi risiko penolakan klaim garansi, mengoptimalkan efisiensi rute perjalanan dinas teknisi, meningkatkan perputaran spare part resmi (<em>Genuine Parts</em>), serta membangun relasi jangka panjang dengan pelanggan melalui purna jual yang tertib dan tepat waktu.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 4: RADAR 4 PILAR FILTER URGENT ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Kapabilitas Utama • Radar Prioritas</div>
      <h2>3. Radar 4 Pilar Filter "Urgent" sebagai Kompas Prioritas Cabang</h2>
    </div>

    <p class="lead">
      Di menu <strong>Plan Service (<code>/plans</code>)</strong> dan <strong>Spare Part (<code>/parts</code>)</strong>, filter <strong><code>⚠️ Urgent</code></strong> berfungsi sebagai kompas prioritas harian operasional cabang yang mengklasifikasikan Unit ke dalam <strong>4 Pilar Kritis</strong>:
    </p>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-bottom: 6px;">
      <div class="card card-alert" style="margin-bottom: 0; padding: 6px 8px;">
        <strong style="color: #b91c1c; font-size: 8.3pt; display: block; margin-bottom: 3px;">🔴 PILAR 1: OVERDUE (Penanganan Keterlambatan Pemeliharaan)</strong>
        <div style="font-size: 7.6pt; line-height: 1.36; color: #334155;">
          <strong>Status &amp; Karakteristik Unit:</strong> Unit operasional telah melampaui batas toleransi jam kerja (<em>Hour Meter</em>) atau tanggal kalender jatuh tempo servis berkala tanpa pelaksanaan servis.<br>
          <strong style="color: #b91c1c;">Implikasi &amp; Nilai Strategis (Peluang):</strong> Menghindarkan unit pelanggan dari potensi kerusakan teknis mendadak (<em>unscheduled breakdown</em>), mempertahankan produktivitas alat di site, serta menertibkan administrasi <em>Work Order</em> (WO) cabang yang menggantung.
        </div>
      </div>

      <div class="card card-callout" style="margin-bottom: 0; background: #fefce8; border-color: #fef08a #fef08a #fef08a #ca8a04; padding: 6px 8px;">
        <strong style="color: #a16207; font-size: 8.3pt; display: block; margin-bottom: 3px;">🟡 PILAR 2: PERIODE H-7 (Koordinasi Proaktif &amp; Penjadwalan Standby)</strong>
        <div style="font-size: 7.6pt; line-height: 1.36; color: #334155;">
          <strong>Status &amp; Karakteristik Unit:</strong> Unit dijadwalkan memasuki interval pemeliharaan berkala dalam rentang 7 hari ke depan.<br>
          <strong style="color: #a16207;">Implikasi &amp; Nilai Strategis (Peluang):</strong> Membangun konsolidasi dini agar pelanggan memiliki waktu untuk mengatur rotasi kerja dan mengistirahatkan (<em>standby</em>) unit tanpa mengganggu target produksi, sekaligus memastikan kesiapan perizinan akses lokasi (<em>permit to work</em>).
        </div>
      </div>

      <div class="card card-callout" style="margin-bottom: 0; padding: 6px 8px;">
        <strong style="color: #1d4ed8; font-size: 8.3pt; display: block; margin-bottom: 3px;">🔵 PILAR 3: PERIODE H-30 (Lead Time Pengadaan &amp; Konversi Penjualan Spare Part)</strong>
        <div style="font-size: 7.6pt; line-height: 1.36; color: #334155;">
          <strong>Status &amp; Karakteristik Unit:</strong> Unit diproyeksikan menjalani servis dalam 30 hari ke depan dengan kebutuhan item spare part berbayar (<em>By Customer / non-free</em>).<br>
          <strong style="color: #1d4ed8;">Implikasi &amp; Nilai Strategis (Peluang):</strong> Menangkap peluang penjualan spare part resmi (<em>Genuine Parts</em>) cabang. Jeda 30 hari memberikan waktu yang cukup bagi <strong>Business Consultant (BC)</strong> untuk menerbitkan penawaran harga resmi (<em>quotation</em>) dan mengawal penerbitan PO pelanggan sebelum hari pelaksanaan servis.
        </div>
      </div>

      <div class="card card-success" style="margin-bottom: 0; padding: 6px 8px;">
        <strong style="color: #15803d; font-size: 8.3pt; display: block; margin-bottom: 3px;">🛡️ PILAR 4: END WARRANTY (Integritas Purna Jual &amp; Proteksi Hak Garansi)</strong>
        <div style="font-size: 7.6pt; line-height: 1.36; color: #334155;">
          <strong>Status &amp; Karakteristik Unit:</strong> Unit mendekati batas kedaluwarsa masa perlindungan garansi resmi pabrikan (bulan ke-10 hingga ke-12).<br>
          <strong style="color: #15803d;">Implikasi &amp; Nilai Strategis (Peluang):</strong> Memastikan seluruh hak servis berkala gratis pelanggan tertunaikan secara tuntas, menjaga reputasi kemitraan purna jual PT Bina Pertiwi, serta memitigasi risiko penolakan klaim garansi oleh prinsipal pabrik.
        </div>
      </div>
    </div>

    <h3>3.2 Matriks 4 Status Kesiapan Spare Part (Part Readiness) LIS</h3>
    <table>
      <thead>
        <tr>
          <th style="width: 17%;">Status Part</th>
          <th style="width: 14%;">Label Warna</th>
          <th style="width: 37%;">Definisi Operasional di Gudang Cabang</th>
          <th style="width: 32%;">Tindakan SPV Service &amp; Kolaborasi</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Ready (Siap)</strong></td>
          <td><span class="badge badge-green">● Ready</span></td>
          <td>Seluruh paket spare part telah lengkap dan teralokasi fisik di rak gudang cabang.</td>
          <td>Teknisi mekanik aman untuk ditugaskan dan diberangkatkan ke lokasi site.</td>
        </tr>
        <tr>
          <td><strong>Partial (Sebagian)</strong></td>
          <td><span class="badge badge-yellow">● Partial</span></td>
          <td>Sebagian item spare part telah tersedia fisik, sisa item lainnya dalam proses pengiriman/mutasi.</td>
          <td>Koordinasi dengan LIS mengenai estimasi kedatangan sisa item sebelum jadwal disepakati.</td>
        </tr>
        <tr>
          <td><strong>Not Ready (Belum Siap)</strong></td>
          <td><span class="badge badge-red">● Not Ready</span></td>
          <td>Spare part belum tersedia di gudang cabang; masih dalam proses pemesanan atau alokasi dari HO.</td>
          <td>SPV menahan penugasan teknisi; LIS mempercepat koordinasi logistik pengadaan part.</td>
        </tr>
        <tr>
          <td><strong>By Customer (Pelanggan)</strong></td>
          <td><span class="badge badge-blue">● By Customer</span></td>
          <td>Spare part merupakan item berbayar yang pengadaannya menjadi tanggung jawab pihak pelanggan.</td>
          <td><strong>Business Consultant (BC)</strong> menindaklanjuti penawaran harga resmi dan mengonfirmasi kesiapan PO pelanggan.</td>
        </tr>
      </tbody>
    </table>

    <div class="value-banner no-break">
      <strong>💡 Keuntungan Operasional Filter "Urgent":</strong>
      <p>
        Menghilangkan kebingungan dalam menentukan prioritas pengerjaan harian. SPV Service, LIS, dan Business Consultant langsung memiliki titik fokus yang sama: Unit yang berisiko trouble teknis, Unit yang butuh konfirmasi segera, dan Unit yang berpotensi menghasilkan omset spare part bagi cabang.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 5: GALERI MODUL 1 - DASHBOARD ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Visibilitas Data • Modul 1</div>
      <h2>4. Tampilan Dashboard Monitoring Eksekutif (`/dashboard`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Pusat komando visual yang mengintegrasikan status kesehatan pemeliharaan Unit dan kesiapan spare part cabang secara real-time:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 1: DASHBOARD MONITORING KESEHATAN UNIT &amp; LOGISTIK SPARE PART</span>
        <span>RUTE: /dashboard</span>
      </div>
      <img src="{img_dashboard}" alt="Dashboard Monitoring ServiceOps">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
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
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Prinsip Operasional &amp; Korelasi SAP:</strong>
          <p>Dashboard menyajikan agregasi data yang diimpor dari SAP ZIP24N sebagai instrumen pemantauan visual harian bagi Kepala Cabang dan SPV Service. Modul ini murni berfungsi sebagai alat bantu pemantauan (<em>monitoring tool</em>) tanpa mengubah data pembukuan di SAP.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi Operasional:</strong>
          <p>SPV Service memeriksa rasio unit berstatus <em>Urgent</em> setiap awal pekan (Senin pagi). LIS/COP meninjau persentase spare part berstatus <em>Not Ready</em> untuk memprioritaskan komunikasi pasokan part ke HO.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Memberikan visibilitas operasional cabang secara seketika tanpa perlu menyusun spreadsheet manual berlembar-lembar. Pelanggan mendapatkan kepastian bahwa unit mereka terpantau secara konsisten oleh tim purna jual dealer resmi.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 6: GALERI MODUL 2 - SAP ZIP24N ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Integrasi Sistem • Modul 2</div>
      <h2>5. Integrasi &amp; Sinkronisasi Data SAP T-Code ZIP24N (`/upload`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Gerbang sinkronisasi data pemeliharaan dari sistem ERP SAP ke platform ServiceOps untuk standardisasi operasional:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 2: FORM SINKRONISASI DATA HASIL EKSTRAKSI SAP T-CODE ZIP24N</span>
        <span>RUTE: /upload</span>
      </div>
      <img src="{img_sap_zip24n}" alt="SAP ZIP24N Upload Form">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Validasi Struktur Kolom</strong>
        <p>Memvalidasi kolom data SAP ZIP24N (Equipment, Model, Serial Number, Due Date) secara otomatis.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Opsi Impor Gabung (Merge)</strong>
        <p>Memperbarui data tanpa menghapus catatan penyesuaian jadwal internal yang telah dibuat di cabang.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Auto-Mapping Matriks Servis</strong>
        <p>Sistem memetakan kode pekerjaan (FGC, PS1, PS2, PS3) ke dalam paket spare part standar resmi pabrikan.</p>
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Prosedur Resmi Ekstraksi Data dari SAP:</strong>
          <p>Masuk ke SAP GUI &rarr; Jalankan T-Code: <code>ZIP24N</code> &rarr; Pada Planning Plant pilih Cabang (<strong>Palembang - PLB</strong>) &rarr; Tentukan rentang periode pemeliharaan &rarr; Ekspor berkas spreadsheet standar &rarr; Unggah ke ServiceOps.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi Sebelum Sinkronisasi:</strong>
          <p>Pastikan kolom Serial Number dan nama pelanggan terisi lengkap tanpa format terpotong. Gunakan mode viewer default dan lakukan pembaruan data secara bertanggung jawab.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Memangkas waktu kerja tim admin dari 2-3 jam kompilasi spreadsheet manual menjadi kurang dari 1 menit proses impor terstandarisasi, menjamin konsistensi antara data di lapangan dengan database pusat SAP.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 7: GALERI MODUL 3 - UNITS DIRECTORY ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Keandalan Unit • Modul 3</div>
      <h2>6. Direktori Unit &amp; Radar Proteksi Masa Garansi (`/units`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Pangkalan data unit pelanggan yang dilengkapi deteksi dini sisa masa perlindungan garansi pabrik 12 bulan:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 3: DIREKTORI UNIT &amp; RADAR MONITORING MASA GARANSI PABRIKAN</span>
        <span>RUTE: /units</span>
      </div>
      <img src="{img_units}" alt="Direktori Unit dan Status Garansi">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Pencarian Cepat Spesifik</strong>
        <p>Menemukan unit secara instan berdasarkan Serial Number, Nama Pelanggan, atau Lokasi Site operasional.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Indikator Sisa Hari Garansi</strong>
        <p>Menampilkan hitung mundur sisa hari perlindungan garansi pabrikan (12 Bulan) secara visual transparan.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Riwayat Servis Terakhir</strong>
        <p>Menampilkan riwayat pengerjaan berkala yang telah tuntas dilaksanakan sebagai rekam jejak purna jual.</p>
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Prinsip Operasional &amp; Proteksi Garansi:</strong>
          <p>Menjadi pusat pemantauan masa aktif purna jual unit, khususnya dalam mengawal paket servis berkala gratis (FGC dan Periodic Service) agar tuntas sebelum melampaui 12 bulan sejak tanggal penyerahan unit.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi SPV Service:</strong>
          <p>Periksa unit yang memiliki sisa masa garansi kurang dari 60 hari. Pastikan seluruh paket servis garansi yang menjadi hak pelanggan telah terjadwal definitif sebelum tanggal jatuh tempo garansi berakhir.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Membantu memitigasi risiko penolakan klaim servis garansi ke prinsipal akibat keterlambatan administrasi, sekaligus memperkuat kepercayaan pelanggan terhadap komitmen purna jual resmi PT Bina Pertiwi.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 8: GALERI MODUL 4 - PLAN SERVICE & ZONAL DISPATCH ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Operasional Lapangan • Modul 4</div>
      <h2>7. Jadwal Pelaksanaan Servis &amp; Penugasan Zonasi Area (`/plans`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Pusat perencanaan jadwal servis harian yang dilengkapi filter prioritas dan fitur klastering geografis untuk efisiensi mobilitas teknisi mekanik:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 4: JADWAL PELAKSANAAN PLAN SERVICE SUB-MENU "BY AREA" &amp; DISTRIBUSI ZONASI</span>
        <span>RUTE: /plans (TAB BY AREA)</span>
      </div>
      <img src="{img_plans_by_area}" alt="Plan Service Sub-Menu By Area">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Filter Prioritas <code>⚠️ Urgent</code></strong>
        <p>Menyaring unit pada 4 pilar prioritas (Overdue, H-7, H-30, End Warranty) untuk fokus penanganan harian.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Sub-Menu <code>📍 By Area</code></strong>
        <p>Mengelompokkan unit otomatis per klaster kota/site (Palembang, Banyuasin, Muara Enim, Belitung, Jambi, dll.).</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Pemerataan Beban Teknisi</strong>
        <p>SPV memantau indikator beban kerja mekanik guna mencegah ketimpangan penugasan antar-personel.</p>
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Prinsip Operasional Zonal Dispatch (6 Wilayah Provinsi):</strong>
          <p>Cakupan luas Cabang Palembang membawahi 6 provinsi membutuhkan pengelompokan rute yang terkoordinasi. Melalui tab <em>By Area</em>, SPV Service dapat mengidentifikasi unit-unit yang berdekatan untuk dijadwalkan dalam satu rangkaian dinas terpadu.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi Penugasan:</strong>
          <p>Pastikan unit dalam klaster wilayah yang sama telah terkonfirmasi kesiapannya oleh PIC pelanggan, dan verifikasi kesiapan fisik spare part di gudang sebelum menugaskan teknisi mekanik berangkat ke site.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Mendukung optimalisasi rute dinas dan efisiensi biaya mobilitas teknisi mekanik (bahan bakar, tol, akomodasi), mengurangi kelelahan teknisi di perjalanan, serta mempercepat waktu respon servis di site pelanggan.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 9: GALERI MODUL 5 - DISPATCH MODAL & WHATSAPP ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Operasional Lapangan • Modul 5</div>
      <h2>8. Modal Detail Rencana Servis &amp; Komunikasi Pelanggan (`/plans`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Jendela kerja detail untuk mengatur parameter jam kerja, penugasan teknisi, sinkronisasi garansi, dan komunikasi resmi:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 5: DETAIL EKSEKUSI PLAN, FLEKSIBILITAS BASIS, &amp; WHATSAPP SATU-KLIK</span>
        <span>RUTE: /plans (MODAL DETAIL)</span>
      </div>
      <img src="{img_modal}" alt="Modal Detail Plan Service">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Tiga Basis Penjadwalan</strong>
        <p>Pilihan fleksibel: By Waktu (Bulan), By HM (Jam Kerja Aktual), atau By Kesepakatan Khusus Site.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Fitur Sinkronisasi Garansi</strong>
        <p>Tombol 'Gunakan Akhir Warranty' membantu mengunci jadwal tepat sebelum masa perlindungan kedaluwarsa.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Otomasi WhatsApp Resmi</strong>
        <p>Tombol kirim pesan WA resmi terformat otomatis untuk konfirmasi jadwal H-7 dan briefing teknisi.</p>
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Prinsip Kerja Fleksibilitas Penjadwalan:</strong>
          <p>Memungkinkan SPV Service menyesuaikan tanggal servis apabila terdapat kendala cuaca, perizinan site, atau permintaan pelanggan. Penyesuaian tanggal aman terhadap logistik karena LIS mengelola stok berbasis kebutuhan bulanan.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi Sebelum Finalisasi:</strong>
          <p>Konfirmasi kesiapan jam kerja unit (Hour Meter) aktual dengan operator/PIC site pelanggan. Pastikan teknisi mekanik menerima briefing ruang lingkup servis dan daftar spare part yang dialokasikan.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Komunikasi konfirmasi jadwal terlaksana secara profesional, tertulis, dan terstandarisasi. Pelanggan memiliki kepastian waktu kedatangan teknisi dan dapat merencanakan operasional alat tanpa hambatan.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 10: GALERI MODUL 6 - SPARE PART PER PN ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Logistik &amp; Fulfillment • Modul 6</div>
      <h2>9. Perencanaan Kebutuhan Spare Part: List per Part Number (`/parts`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Instrumen proyeksi kebutuhan spare part teragregasi untuk perencanaan stok penyangga (buffer) bulanan di gudang cabang:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 6: REKAPITULASI KEBUTUHAN TOTAL PART NUMBER &amp; FILTER PERIODE BULANAN</span>
        <span>RUTE: /parts (TAB LIST PER PN)</span>
      </div>
      <img src="{img_parts_pn}" alt="Spare Part List per Part Number">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Rekapitulasi Kuantitas PN</strong>
        <p>Menjumlahkan total kebutuhan per Part Number dari seluruh rencana servis aktif dalam satu periode.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Filter Periode &amp; Urgensi</strong>
        <p>Memilah kebutuhan spare part berdasarkan bulan servis atau radar prioritas (Overdue, H-7, H-30).</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Ekspor Data Perencanaan</strong>
        <p>Tombol Salin atau Unduh Excel untuk koordinasi kebutuhan pasokan spare part berkala ke Head Office.</p>
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Prinsip Operasional &amp; Batasan Modul (MRP):</strong>
          <p>Modul <em>List per PN</em> dirancang sebagai <strong>alat bantu perencanaan kebutuhan spare part (Material Requirement Planning)</strong> di cabang. Modul ini <strong>bukan sistem kontrol stok fisik (stock control)</strong>. Pencatatan mutasi barang dan saldo stok aktual tetap dikelola di SAP.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi LIS / COP:</strong>
          <p>Tinjau rekap kuantitas part setiap Senin pagi untuk memetakan item fast moving yang mendekati batas minimum buffer gudang. Terbitkan permintaan mutasi part ke HO jika proyeksi melampaui ketersediaan stok fisik di SAP.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Membantu meminimalkan risiko kekosongan spare part saat teknisi siap berangkat ke site, sekaligus mendukung pengendalian modal kerja cabang dengan mencegah penumpukan spare part yang tidak dibutuhkan (<em>dead stock</em>).
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 11: GALERI MODUL 7 - BULK EDIT LIST PER CUST ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Logistik &amp; Fulfillment • Modul 7</div>
      <h2>10. Kesiapan Spare Part per Unit: List per Customer &amp; Ubah Massal (`/parts`)</h2>
    </div>

    <p style="font-size: 8.2pt; color: #475569; margin-bottom: 3px;">
      Tampilan kebutuhan spare part per Unit yang dilengkapi fitur pembaruan massal untuk standardisasi kesiapan paket kerja:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 7: ALOKASI KESIAPAN PART PER UNIT &amp; BILAH PEMBARUAN MASSAL TERSTANDARISASI</span>
        <span>RUTE: /parts (TAB LIST PER CUST)</span>
      </div>
      <img src="{img_parts_cust}" alt="List per Customer Bulk Edit">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Identifikasi Tanggungan Part</strong>
        <p>Membedakan item yang didukung garansi dealer (Support BINA PERTIWI) dan item berbayar (BY CUSTOMER).</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Seleksi Multi-Unit Cepat</strong>
        <p>Centang beberapa Unit sekaligus atau klik 'Pilih Semua' untuk pengelolaan paket servis massal.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Bilah Pembaruan Status</strong>
        <p>Tombol aksi massal [● Ready] [● Partial] [● Not Ready] [● By Customer] atau tombol [Copy] data teknis.</p>
      </div>
    </div>

    <div class="op-deep-dive no-break">
      <div class="op-grid-2">
        <div class="op-block">
          <strong>⚙️ Alur Sinergi Bersama Business Consultant (BC):</strong>
          <p>LIS/SPV menyaring data unit pada tab <em>List per Cust</em> (filter H-30) untuk mengelompokkan part berstatus <em>By Customer</em>. Data tersebut dikoordinasikan ke <strong>Business Consultant (BC)</strong> untuk menerbitkan penawaran harga resmi (<em>quotation</em>) dan mengawal PO pelanggan.</p>
        </div>
        <div class="op-block">
          <strong>✅ Checklist Validasi LIS Sebelum Status "Ready":</strong>
          <p>Pastikan fisik spare part (oli, filter, komponen periodic) telah diverifikasi kelengkapannya di gudang dan diberi label identitas unit. Ubah status menjadi <code>● Ready</code> setelah verifikasi tuntas.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Nilai Tambah bagi Manajemen &amp; Pelanggan:</strong>
      <p>
        Mempercepat proses penyiapan paket spare part secara teratur dan akurat, serta mengoptimalkan pendapatan penjualan spare part resmi cabang melalui pengawalan penawaran harga yang terencana 30 hari lebih awal.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 12: RESCHEDULE, WHATSAPP, PIN CABANG & SOP HARIAN ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">SOP &amp; Tata Kelola Operasional</div>
      <h2>11. Fleksibilitas Penjadwalan Ulang, Otomasi Komunikasi, Keamanan PIN, &amp; FAQ</h2>
    </div>

    <div class="grid-3" style="margin-bottom: 4px;">
      <div class="card no-break" style="padding: 5px 8px; margin-bottom: 0;">
        <div class="card-title" style="color: #1e3a8a; font-size: 8.2pt; margin-bottom: 2px;">🔄 Reschedule Adaptif</div>
        <p style="font-size: 7.4pt; line-height: 1.35; margin: 0;">
          Pergeseran tanggal karena cuaca, akses site, atau permit <strong>sangat aman</strong>. Logistik mengelola stok secara agregat bulanan melalui <em>List per PN</em>, sehingga fisik part tetap aman di gudang dan dialokasikan ulang saat evaluasi mingguan.
        </p>
      </div>

      <div class="card no-break" style="padding: 5px 8px; margin-bottom: 0;">
        <div class="card-title" style="color: #059669; font-size: 8.2pt; margin-bottom: 2px;">💬 Otomasi WhatsApp Terpadu</div>
        <p style="font-size: 7.4pt; line-height: 1.35; margin: 0;">
          Mendukung 2 mode eksekusi: <strong>Mode 1-Klik Siap Kirim (On-Demand)</strong> untuk konfirmasi kasuistis cepat, dan <strong>Mode Otomasi Terjadwal</strong> untuk dispatch notifikasi H-7 &amp; alert H-30 tanpa beban pengetikan manual.
        </p>
      </div>

      <div class="card no-break" style="padding: 5px 8px; margin-bottom: 0;">
        <div class="card-title" style="color: #d97706; font-size: 8.2pt; margin-bottom: 2px;">🔐 Keamanan Data PIN Cabang</div>
        <p style="font-size: 7.4pt; line-height: 1.35; margin: 0;">
          Mencegah modifikasi data tanpa sengaja dengan mode viewer default. Masukkan PIN resmi cabang: <code>1993</code> di menu Setting untuk membuka seluruh otoritas edit jadwal, zonasi area, ubah massal status part, dan impor SAP.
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
            <td style="padding: 2.5px 5px;">Tarik data SAP <code>ZIP24N</code> &rarr; Filter <code>Urgent</code> &rarr; Review zonasi <code>By Area</code> &rarr; Alokasi teknisi seimbang.</td>
            <td style="padding: 2.5px 5px;">Kirim pesan WA H-7 &rarr; Briefing teknisi mekanik lapangan &rarr; Validasi pengerjaan tuntas (<span class="badge badge-green" style="font-size: 6.8pt; padding: 1px 3px;">Done/TECO</span>).</td>
          </tr>
          <tr>
            <td style="padding: 2.5px 5px;"><strong>LIS / COP (Logistik Part)</strong></td>
            <td style="padding: 2.5px 5px;">Cek <strong>List per PN</strong> (Total Qty) &rarr; Buffer stok gudang cabang &rarr; Terbitkan mutasi part ke HO jika minus.</td>
            <td style="padding: 2.5px 5px;">Buka <strong>List per Cust</strong> &rarr; Siapkan fisik paket spare part &rarr; Ubah status massal <span class="badge badge-green" style="font-size: 6.8pt; padding: 1px 3px;">● Ready</span> &rarr; Serah terima part.</td>
          </tr>
          <tr>
            <td style="padding: 2.5px 5px;"><strong>BUSINESS CONSULTANT (BC)</strong></td>
            <td style="padding: 2.5px 5px;">Koordinasi daftar kebutuhan part berbayar di pilar H-30 bersama SPV dan LIS.</td>
            <td style="padding: 2.5px 5px;">Terbitkan penawaran harga resmi (<em>quotation</em>) &rarr; Kawal persetujuan dan penerbitan PO pelanggan sebelum servis.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3 style="font-size: 8.8pt; margin: 3px 0 2px 0; color: #1e3a8a;">Pertanyaan Sering Diajukan (FAQ Optimasi Operasional &amp; Nilai Bisnis)</h3>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q1: Bagaimana ServiceOps membantu memitigasi risiko penolakan klaim garansi servis gratis oleh prinsipal pabrik?</strong><br>
      <span style="font-size: 7.3pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Melalui pemantauan konsisten pada pilar <strong>End Warranty</strong> di filter <code>Urgent</code>. SPV Service dapat memanfaatkan fitur <em>Sinkronisasi Batas Garansi</em> (<code>↺ Gunakan Akhir Warranty</code>) pada modal rencana servis untuk mengunci jadwal sebelum masa 12 bulan berakhir, sehingga seluruh hak servis gratis pelanggan terserap dan klaim garansi cabang sah diterima prinsipal.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q2: Bagaimana peran Business Consultant (BC) dan ServiceOps dalam mengoptimalkan omset penjualan spare part cabang?</strong><br>
      <span style="font-size: 7.3pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Dengan memanfaatkan radar <strong>H-30</strong> pada tab <em>List per Cust</em>. Sistem mengidentifikasi kebutuhan item spare part berbayar (<em>By Customer</em>) 30 hari lebih awal. Data ini dikoordinasikan ke Business Consultant (BC) untuk menerbitkan penawaran harga resmi (<em>quotation</em>) lebih dini, memberikan waktu memadai bagi pelanggan untuk menerbitkan PO resmi sebelum teknisi tiba di site.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q3: Bagaimana fitur Zonal Dispatch "By Area" mendukung efisiensi biaya operasional cabang di 6 provinsi?</strong><br>
      <span style="font-size: 7.4pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Pada menu <code>/plans</code> sub-menu <code>📍 By Area</code>, unit dikelompokkan berdasarkan wilayah geografis yang berdekatan (Muara Enim, Lahat, Sekayu, Belitung, Jambi, dll.). SPV Service dapat menugaskan teknisi mekanik untuk menangani unit-unit dalam satu rangkaian perjalanan dinas terpadu, memangkas biaya transportasi, konsumsi bahan bakar, dan akomodasi, serta menyeimbangkan beban kerja teknisi.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q4: Apakah penundaan tanggal servis di site pelanggan akan mengacaukan manajemen stok LIS di gudang?</strong><br>
      <span style="font-size: 7.4pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Sama sekali tidak. Tim LIS/COP mengelola spare part secara terpadu mengacu pada kebutuhan bulanan di <em>List per PN</em>. Jika terjadi penundaan di site pelanggan (faktor cuaca, kesiapan unit, atau izin site/permit), fisik spare part tetap aman tersimpan di gudang cabang dan siap dieksekusi saat jadwal baru disepakati pada evaluasi mingguan.
      </span>
    </div>

    

    <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px; text-align: center; color: #64748b; font-size: 7.1pt;">
      <strong>STANDAR OPERASIONAL PROSEDUR SERVICEOPS &mdash; PT BINA PERTIWI CABANG PALEMBANG</strong><br>
      Platform Cloud Resmi: <code>https://service-ops-ten.vercel.app/</code> &bull; Jaringan Lokal WiFi: <code>http://127.0.0.1:5174/</code>
    </div>
  </div>

</body>
</html>
"""

# Verify strict compliance on text content (excluding base64 image data)
text_only = re.sub(r'data:image/[^;]+;base64,[^"\']+', '', html_content).lower()
assert "armada" not in text_only, "ERROR: Found forbidden word 'armada'!"
assert "bukan mekanik" not in text_only, "ERROR: Found forbidden phrase 'bukan mekanik'!"
assert "demineral" not in text_only, "ERROR: Found BOM table reference!"
assert "seluruh cabang bina pertiwi" not in text_only, "ERROR: Found closing multi-branch vision note!"
assert "koli" not in text_only, "ERROR: Found word 'koli'!"
assert "linimasa rencana" not in text_only, "ERROR: Found 'linimasa rencana'!"
assert "suku cadang" not in text_only, "ERROR: Found word 'suku cadang'! Must use 'spare part'."

with open(HTML_OUT, "w", encoding="utf-8") as f:
    f.write(html_content)

print(f"✅ HTML Manual written to: {HTML_OUT}")

print("Rendering PDF with Playwright...")
chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
with sync_playwright() as p:
    if os.path.exists(chrome_path):
        browser = p.chromium.launch(executable_path=chrome_path)
    else:
        browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(f"file:///{HTML_OUT.replace(os.sep, '/')}")
    page.wait_for_load_state("networkidle")
    
    # Render PDF bytes directly into memory first
    pdf_bytes = page.pdf(
        format="A4",
        print_background=True,
        margin={"top": "0mm", "right": "0mm", "bottom": "0mm", "left": "0mm"}
    )
    browser.close()

actual_pdf_path = PDF_OUT
try:
    with open(PDF_OUT, "wb") as f:
        f.write(pdf_bytes)
    print(f"✅ PDF Manual successfully written to: {PDF_OUT}")
except Exception as e:
    alt_out = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_SPV_LIS_Terbaru.pdf")
    with open(alt_out, "wb") as f:
        f.write(pdf_bytes)
    actual_pdf_path = alt_out
    print(f"⚠️ Primary file was locked ({e}), successfully saved to: {alt_out}")

print(f"File size: {os.path.getsize(actual_pdf_path)} bytes")

# Copy to scratch
try:
    with open(SCRATCH_PDF, "wb") as f:
        f.write(pdf_bytes)
    print(f"✅ Copied to scratch: {SCRATCH_PDF}")
except Exception as e:
    print(f"Scratch copy warning: {e}")

# Render page previews
doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
print(f"Total pages rendered: {len(doc)}")
for i, p in enumerate(doc):
    pix = p.get_pixmap(dpi=150)
    out_path = os.path.join(PREVIEWS_DIR, f"page_{i+1:02d}.png")
    pix.save(out_path)
    print(f"  Page {i+1} saved to: {out_path}")

print("🎉 All tasks completed successfully!")
