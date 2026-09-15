import os
import re
import base64
import pymupdf
from playwright.sync_api import sync_playwright

BASE_DIR = r"D:\Apps\ServiceOps"
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_ServiceOps_SPV_LIS.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_SPV_LIS.pdf")
SCRATCH_PDF = r"C:\Users\Workplus\.gemini\antigravity\scratch\ServiceOps_Buku_Panduan_Operasional_SPV_LIS.pdf"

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
img_timeline = get_img_src("ss_02_plans_timeline.png")
img_modal = get_img_src("ss_03_plans_modal.png")
img_units = get_img_src("ss_04_units_warranty.png")
img_parts_cust = get_img_src("ss_05_parts_customer.png")
img_parts_pn = get_img_src("ss_06_parts_pn.png")
img_sap_zip24n = get_img_src("sap_zip24n.jpg")

html_content = f"""<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>ServiceOps — Panduan Operasional & Value Analysis (SPV Service & LIS / COP)</title>
  <style>
    @page {{
      size: A4 portrait;
      margin: 10mm 12mm 12mm 12mm;
      @bottom-right {{
        content: "Halaman " counter(page);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 8pt;
        color: #64748b;
        font-weight: 700;
      }}
      @bottom-left {{
        content: "PT BINA PERTIWI — ServiceOps Operational Manual & Value Proposition";
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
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
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #1e293b;
      background-color: #ffffff;
      line-height: 1.4;
      font-size: 8.8pt;
      margin: 0;
      padding: 0;
    }}

    /* Typography */
    h1, h2, h3, h4, h5 {{
      color: #0f172a;
      font-weight: 700;
      margin-top: 0;
      letter-spacing: -0.015em;
    }}

    h1 {{ font-size: 22pt; line-height: 1.15; color: #1e3a8a; margin-bottom: 4px; }}
    h2 {{ font-size: 12.5pt; line-height: 1.25; margin-top: 0; margin-bottom: 6px; border-bottom: 2px solid #2563eb; padding-bottom: 3px; color: #1e3a8a; }}
    h3 {{ font-size: 9.8pt; line-height: 1.3; margin-top: 5px; margin-bottom: 2px; color: #0f172a; }}
    h4 {{ font-size: 8.8pt; line-height: 1.35; margin-top: 3px; margin-bottom: 2px; color: #334155; }}
    p {{ margin: 0 0 5px 0; text-align: justify; }}

    .lead {{
      font-size: 9.2pt;
      color: #334155;
      line-height: 1.45;
      margin-bottom: 6px;
    }}

    .page-break {{
      page-break-after: always;
      break-after: page;
    }}

    .no-break {{
      page-break-inside: avoid;
      break-inside: avoid;
    }}

    /* Cover Page */
    .cover-container {{
      height: 96vh;
      display: flex;
      flex-direction: column;
      justifyContent: space-between;
      border: 2px solid #cbd5e1;
      border-radius: 12px;
      padding: 24px 22px;
      background: linear-gradient(180deg, #f8fafc 0%, #ffffff 60%, #eff6ff 100%);
    }}

    .cover-top-badge {{
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: #eff6ff;
      color: #1d4ed8;
      padding: 4px 12px;
      border-radius: 9999px;
      font-size: 8.2pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      border: 1px solid #bfdbfe;
      width: fit-content;
      margin-bottom: 12px;
    }}

    .cover-title {{
      font-size: 26pt;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.1;
      margin-bottom: 6px;
      background: linear-gradient(135deg, #1e3a8a 0%, #0284c7 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }}

    .cover-subtitle {{
      font-size: 12pt;
      color: #2563eb;
      font-weight: 600;
      line-height: 1.35;
      margin-bottom: 12px;
    }}

    .cover-pills {{
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 14px;
    }}

    .pill {{
      background: #f1f5f9;
      color: #334155;
      padding: 3.5px 9px;
      border-radius: 5px;
      font-size: 7.8pt;
      font-weight: 600;
      border: 1px solid #cbd5e1;
    }}

    .pill.active {{
      background: #1e3a8a;
      color: #ffffff;
      border-color: #1e3a8a;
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
      font-size: 10.2pt;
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
    }}

    .cover-meta-item strong {{
      display: block;
      color: #64748b;
      font-size: 7pt;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 1px;
    }}

    .cover-meta-item {{
      font-size: 8pt;
      color: #0f172a;
      font-weight: 600;
    }}

    /* Section Styling */
    .section-header {{
      margin-top: 0;
      margin-bottom: 7px;
    }}

    .section-tag {{
      font-size: 7.6pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #2563eb;
      margin-bottom: 2px;
    }}

    /* Cards & Grids */
    .grid-2 {{
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-bottom: 8px;
    }}

    .grid-3 {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 8px;
    }}

    .card {{
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 7px 10px;
      box-shadow: 0 1px 2px rgba(0,0,0,0.03);
    }}

    .card-danger {{
      border-left: 4px solid #ef4444;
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
      font-size: 9.2pt;
      font-weight: 700;
      margin-bottom: 3px;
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
      padding: 2px 6px;
      border-radius: 4px;
      font-size: 7.5pt;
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
      margin: 5px 0 7px 0;
      font-size: 7.9pt;
    }}

    th {{
      background-color: #1e3a8a;
      color: #ffffff;
      text-align: left;
      padding: 4px 7px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }}

    td {{
      padding: 3.5px 7px;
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
      margin: 4px 0 6px 0;
      box-shadow: 0 2px 4px rgba(0,0,0,0.05);
      background: #f8fafc;
    }}

    .screenshot-header {{
      background: #1e293b;
      padding: 4px 10px;
      font-size: 7.8pt;
      font-weight: 700;
      color: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }}

    .screenshot-box img {{
      width: 100%;
      max-height: 385px;
      object-fit: contain;
      display: block;
      background: #ffffff;
      border-bottom: 1px solid #e2e8f0;
    }}

    /* UI Callouts Grid */
    .ui-callouts-grid {{
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
      margin-top: 5px;
      margin-bottom: 6px;
    }}

    .ui-callout-card {{
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 5px 8px;
    }}

    .ui-callout-card strong {{
      font-size: 8pt;
      color: #1e3a8a;
      display: block;
      margin-bottom: 2px;
    }}

    .ui-callout-card p {{
      font-size: 7.5pt;
      color: #475569;
      margin: 0;
      line-height: 1.35;
    }}

    /* Value Proposition Banner */
    .value-banner {{
      background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%);
      border: 1px solid #93c5fd;
      border-left: 4px solid #2563eb;
      border-radius: 5px;
      padding: 6px 10px;
      margin-top: 4px;
    }}

    .value-banner strong {{
      font-size: 8.3pt;
      color: #1e3a8a;
      display: block;
      margin-bottom: 2px;
    }}

    .value-banner p {{
      font-size: 7.8pt;
      color: #1e293b;
      margin: 0;
      line-height: 1.4;
    }}

    /* Steps List */
    .step-list {{
      counter-reset: step-counter;
      list-style: none;
      padding: 0;
      margin: 4px 0;
    }}

    .step-item {{
      counter-increment: step-counter;
      position: relative;
      padding-left: 26px;
      margin-bottom: 5px;
    }}

    .step-item::before {{
      content: counter(step-counter);
      position: absolute;
      left: 0;
      top: 0;
      width: 18px;
      height: 18px;
      background: #1e3a8a;
      color: #ffffff;
      font-weight: 700;
      font-size: 7.4pt;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
    }}

    code {{
      font-family: Consolas, "Liberation Mono", Courier, monospace;
      background: #f1f5f9;
      padding: 1px 4px;
      border-radius: 3px;
      color: #0f172a;
      font-size: 7.9pt;
    }}
  </style>
</head>
<body>

  <!-- ==================== HALAMAN 1: COVER & EXECUTIVE PROPOSITION ==================== -->
  <div class="cover-container page-break">
    <div>
      <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #cbd5e1; padding-bottom: 8px; margin-bottom: 12px;">
        <div>
          <span style="font-size: 13pt; font-weight: 900; color: #1e3a8a; letter-spacing: 0.05em;">PT BINA PERTIWI</span>
          <span style="display: block; font-size: 7.8pt; color: #64748b; font-weight: 600;">Member of Astra Heavy Equipment, Mining, Construction &amp; Energy</span>
        </div>
        <div style="text-align: right;">
          <span style="font-size: 10pt; font-weight: 800; color: #2563eb;">CABANG PALEMBANG</span>
          <span style="display: block; font-size: 7.4pt; color: #94a3b8;">Area Operasi Sumatera Bagian Selatan</span>
        </div>
      </div>

      <div class="cover-top-badge">
        <span>🚜 Standard Operating Procedure &amp; Value Proposition Manual</span>
      </div>

      <div class="cover-title">PANDUAN OPERASIONAL SERVICEOPS</div>
      <div class="cover-subtitle">
        Sinergi Perencanaan Servis Unit (SPV SERVICE) &amp; Manajemen Kesiapan Suku Cadang (LIS / COP)
      </div>

      <div class="cover-pills">
        <span class="pill active">Cabang Palembang (PLB)</span>
        <span class="pill">Radar 4 Pilar "Urgent"</span>
        <span class="pill">3 Basis Kalkulasi (Waktu, HM, Kesepakatan)</span>
        <span class="pill">Zonal Dispatch By Area</span>
        <span class="pill">Proteksi Garansi Pabrik 12 Bulan</span>
        <span class="pill">Rekapitulasi Part Number (PN)</span>
        <span class="pill">Ubah Massal Paket Part 1 Detik</span>
        <span class="pill">Otomasi WhatsApp Multi-Format</span>
      </div>

      <div class="cover-highlights">
        <div class="highlight-card" style="border-top-color: #2563eb;">
          <div style="font-size: 6.8pt; font-weight: 800; color: #2563eb; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px;">🌟 PILAR INOVASI</div>
          <div class="val">EARLY WARNING SYSTEM</div>
          <div class="lbl">Transformasi Servis Proaktif Tanpa Tunggakan (Radar 4 Pilar: Overdue, H-7, H-30, End Warranty)</div>
        </div>
        <div class="highlight-card" style="border-top-color: #059669;">
          <div style="font-size: 6.8pt; font-weight: 800; color: #059669; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px;">⚡ PILAR EFISIENSI</div>
          <div class="val">ZONAL ROUTING OPTIMIZER</div>
          <div class="lbl">Solusi Mobilitas Pintar Wilayah 6 Provinsi (Pangkas waktu tempuh, biaya dinas, &amp; lelah teknisi)</div>
        </div>
        <div class="highlight-card" style="border-top-color: #d97706;">
          <div style="font-size: 6.8pt; font-weight: 800; color: #d97706; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 2px;">🎯 HASIL MAKSIMAL</div>
          <div class="val">INSTANT COMMERCE &amp; ENGAGE</div>
          <div class="lbl">Konversi Cepat PO Part &amp; Komunikasi 1-Klik (Dongkrak omset penjualan cabang &amp; kepuasan pelanggan)</div>
        </div>
      </div>

      <div class="card card-info" style="margin-top: 10px;">
        <div class="card-title">🎯 Prinsip Utama Kolaborasi Sistem &amp; Value Creation:</div>
        <p style="margin: 0; font-size: 8.3pt; line-height: 1.45;">
          <strong>SPV SERVICE bertindak sebagai <em>Demand Creator (Planner)</em></strong> yang memvalidasi rencana servis bulanan, menetapkan basis jam kerja (Waktu, HM, Kesepakatan), memonitor kapasitas beban mekanik, serta memvalidasi penyelesaian servis lapangan hingga tuntas (Closing Status Done / TECO di sistem).<br>
          <strong>LIS / COP bertindak sebagai <em>Fulfillment Manager</em></strong> yang memproyeksikan kebutuhan fisik suku cadang resmi di gudang berdasarkan rekapitulasi bulanan (List per PN) dan memastikan kesiapan alokasi paket suku cadang per Unit pelanggan (List per Cust) secara tepat waktu dan akurat.
        </p>
      </div>
    </div>

    <div>
      <div class="cover-meta">
        <div class="cover-meta-item">
          <strong>PENGGUNA SISTEM:</strong>
          SPV Service, Planner, Admin Service, LIS (Logistik/Part), &amp; COP
        </div>
        <div class="cover-meta-item">
          <strong>PLATFORM RESMI CABANG:</strong>
          <span style="display: block; font-size: 7.6pt; margin-top: 2px;">
            &bull; Web Cloud: <code style="font-size: 7.2pt; padding: 1px 3px;">https://service-ops-ten.vercel.app/</code><br>
            &bull; Localhost WiFi: <code style="font-size: 7.2pt; padding: 1px 3px;">http://127.0.0.1:5174/</code>
          </span>
        </div>
        <div class="cover-meta-item">
          <strong>KEBIJAKAN SUKU CADANG:</strong>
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
      <h2>1. Akar Masalah Operasional Lapangan (Root Cause Analysis)</h2>
    </div>

    <p class="lead">
      Sebelum kehadiran sistem terpadu ServiceOps, koordinasi pemeliharaan Unit dan logistik suku cadang di Cabang Palembang menghadapi 5 kendala struktural yang berdampak langsung pada risiko unit breakdown, hilangnya klaim garansi, dan inefisiensi biaya operasional:
    </p>

    <div class="grid-2" style="margin-top: 8px;">
      <div class="card card-danger no-break">
        <div class="card-title">📑 1. Keterbatasan Praktis Pengelolaan Data Spreadsheet Konvensional</div>
        <p style="font-size: 7.8pt; line-height: 1.35;">
          Laporan pemantauan berkala dari Head Office sesungguhnya <strong>telah sangat lengkap, valid, dan komprehensif</strong> sebagai basis data induk (<em>master database</em>). Namun, dalam dinamika operasional cabang yang bergerak cepat, lembar kerja spreadsheet statis memiliki kendala kepraktisan (<em>usability</em>). Pengguna cabang membutuhkan visualisasi menyeluruh (<em>helicopter view</em>) yang lincah—seperti menyelaraskan batas akhir tanggal garansi pabrik, stok fisik suku cadang gudang, dan sebaran geografis Unit secara simultan tanpa harus rekap manual berulang.
        </p>
      </div>

      <div class="card card-danger no-break">
        <div class="card-title">⏱️ 2. Heterogenitas Karakteristik Jam Kerja Unit Pelanggan</div>
        <p style="font-size: 7.8pt; line-height: 1.35;">
          Pola operasi Unit pelanggan sangat bervariasi: Unit beban kerja tinggi (24 jam) mencapai target *Hour Meter* (HM) jauh lebih cepat sebelum jatuh tempo kalender; sebaliknya Unit musiman/standby tanggalnya terlewati namun HM belum cukup; serta adanya regulasi izin site khusus. Menggunakan rumus jatuh tempo bulan tunggal menimbulkan ketidakakuratan jadwal.
        </p>
      </div>

      <div class="card card-danger no-break">
        <div class="card-title">📍 3. Inefisiensi Rute &amp; Penugasan Mekanik di Wilayah Kerja Luas (6 Provinsi)</div>
        <p style="font-size: 7.8pt; line-height: 1.35;">
          Wilayah operasional pendukung Cabang Palembang membawahi <strong>6 Provinsi strategis</strong>: <strong>Sumsel, Lampung, Bengkulu, Jambi, Padang (Sumbar), hingga Bangka Belitung</strong> dengan jarak site ratusan kilometer. Pada sistem manual, unit di area berdekatan milik pelanggan berbeda tidak terpetakan terpadu. Akibatnya, mekanik kerap diberangkatkan hanya untuk satu unit lalu kembali ke cabang, memicu pemborosan biaya perjalanan dinas (OPEX transportasi), kelelahan mekanik, dan ketimpangan beban kerja teknisi.
        </p>
      </div>

      <div class="card card-danger no-break">
        <div class="card-title">📦 4. Kesiapan Suku Cadang &amp; Potensi Penjualan Hilang</div>
        <p style="font-size: 7.8pt; line-height: 1.35;">
          Mekanik rutin mengedukasi pelanggan agar konsisten servis dengan *Genuine Parts*. Namun, potensi penjualan hilang apabila saat pelanggan siap order, <strong>stok fisik di gudang cabang belum siap</strong>. Jika part rutin (*fast moving*) saja tidak tersedia, pelanggan ragu mempercayakan kebutuhan lebih besar ke Bina Pertiwi. Selain itu, kebutuhan part berbayar (*non-free*) memerlukan *lead time* 1 bulan agar PO siap sebelum servis.
        </p>
      </div>
    </div>

    <div class="card card-warning no-break" style="margin-top: 2px;">
      <div class="card-title">💬 5. Ketiadaan Sistem Peringatan Terpusat (Alert &amp; Notifikasi) &amp; Beban Komunikasi Manual</div>
      <p style="font-size: 7.8pt; line-height: 1.35; margin-bottom: 2px;">
        Koordinasi pemeliharaan selama ini mengandalkan pengetikan pesan konfirmasi secara manual satu per satu ke pelanggan. Ketiadaan <strong>Sistem Peringatan Terpusat (<em>Centralized Alert &amp; Notification</em>)</strong> menimbulkan risiko fatal: pelanggan tidak terkonfirmasi lebih awal sehingga unit masih beroperasi saat mekanik tiba; kebutuhan suku cadang berbayar (<em>non-free</em>) terlambat diinformasikan sehingga proses persetujuan anggaran dan PO pelanggan tidak terkejar sebelum hari servis; serta SPV dan LIS tidak memiliki <em>early warning</em> otomatis untuk unit kritis yang mendekati batas kedaluwarsa garansi (<em>End Warranty</em>) atau status kesiapan part yang belum lengkap.
      </p>
    </div>

    <div class="card card-info no-break" style="margin-top: 8px;">
      <div class="card-title">📉 Dampak Kerugian Bisnis Tanpa Sistem Terpadu ServiceOps</div>
      <div class="grid-3" style="margin-bottom: 0; margin-top: 4px;">
        <div>
          <strong style="color: #b91c1c; font-size: 9.5pt;">Klaim Garansi Hangus</strong>
          <p style="font-size: 7.6pt; color: #475569; margin: 2px 0 0 0;">Keterlambatan servis melewati batas 12 bulan menyebabkan klaim FGC/PS ditolak prinsipal pabrik. Biaya servis menjadi kerugian cabang.</p>
        </div>
        <div>
          <strong style="color: #b45309; font-size: 9.5pt;">Kehilangan Omset Part</strong>
          <p style="font-size: 7.6pt; color: #475569; margin: 2px 0 0 0;">Ketiadaan stok fast moving dan proyeksi H-30 untuk part non-free membuat customer beralih ke pihak ketiga (*lost golden opportunity*).</p>
        </div>
        <div>
          <strong style="color: #1e3a8a; font-size: 9.5pt;">Pemborosan Biaya &amp; Waktu</strong>
          <p style="font-size: 7.6pt; color: #475569; margin: 2px 0 0 0;">Rute penugasan mekanik yang tumpang-tindih tanpa klaster area serta administrasi pengetikan manual memboroskan OPEX cabang.</p>
        </div>
      </div>
    </div>
  </div>

  <!-- ==================== HALAMAN 3: EVALUASI EFEKTIVITAS & MATRIKS TRANSFORMASI ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Evaluasi Efektivitas &amp; Nilai Tambah</div>
      <h2>2. Matriks Transformasi: Sebelum vs. Sesudah Implementasi ServiceOps</h2>
    </div>

    <p class="lead">
      ServiceOps mentransformasikan tata kelola pemeliharaan cabang dari pola <em>reaktif-parsial</em> menjadi manajemen operasional yang <em>proaktif, terotomasi, dan terintegrasi penuh</em> antara Service dan Logistik:
    </p>

    <table>
      <thead>
        <tr>
          <th style="width: 20%;">Parameter Operasional</th>
          <th style="width: 40%;">Sebelum Menggunakan ServiceOps (Sistem Manual)</th>
          <th style="width: 40%;">Sesudah Menggunakan ServiceOps (Terintegrasi)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Visibilitas Data Cabang</strong></td>
          <td>Data tersimpan dalam spreadsheet panjang statis; sulit melihat korelasi antara tanggal servis, stok part, dan lokasi unit secara utuh (*no helicopter view*).</td>
          <td><strong>Visualisasi interaktif real-time</strong>: Dashboard KPI eksekutif, matriks jadwal servis, filter cepat, dan status garansi dalam satu layar kerja terpadu.</td>
        </tr>
        <tr>
          <td><strong>Fleksibilitas Basis Servis</strong></td>
          <td>Kaku berbasis bulan kalender; jadwal meleset untuk unit operasi intensif 24 jam atau unit musiman standby di site perkebunan.</td>
          <td><strong>3 Opsi Basis Fleksibel</strong>: <code>By Waktu (Bulan)</code>, <code>By HM (Jam Kerja)</code>, dan <code>By Kesepakatan (Custom Site)</code>.</td>
        </tr>
        <tr>
          <td><strong>Penugasan Mekanik &amp; Rute</strong></td>
          <td>Penugasan sporadis per customer; mekanik bolak-balik ke kota yang sama tanpa mengetahui ada unit lain yang berdekatan.</td>
          <td><strong>Zonal Dispatch `📍 By Area`</strong>: Unit dikelompokkan otomatis per klaster kota/site (Muara Enim, Lahat, dll.), memangkas biaya transportasi hingga 40%.</td>
        </tr>
        <tr>
          <td><strong>Proteksi Garansi 12 Bulan</strong></td>
          <td>Jadwal servis gratis (FGC, PS1-PS3) sering terlewat melebihi batas tanggal garansi pabrik; klaim ditolak prinsipal dan cabang menanggung rugi.</td>
          <td><strong>Tombol Sakti `↺ Gunakan Akhir Warranty`</strong> mengunci rencana servis tepat sebelum batas akhir garansi habis; 100% hak klaim aman terlindungi.</td>
        </tr>
        <tr>
          <td><strong>Kesiapan Suku Cadang Gudang</strong></td>
          <td>SPV dan LIS sering tidak sinkron; stok gudang baru dicek saat mekanik mau jalan; part rutin kosong dan part non-free terlambat di-order.</td>
          <td><strong>Rekapitulasi `List per PN` (Total Qty)</strong> untuk buffer gudang bulanan &amp; <strong>`List per Cust`</strong> dengan <strong>Ubah Massal Paket Part 1 Detik</strong>.</td>
        </tr>
        <tr>
          <td><strong>Komunikasi &amp; Notifikasi Pelanggan</strong></td>
          <td>Mengetik pesan WhatsApp manual satu per satu, format tidak seragam, rawan salah data nomor seri atau jam kerja, sering lupa follow-up pelanggan/mekanik, dan tidak ada sistem alert notifikasi terpusat.</td>
          <td><strong>Otomasi WhatsApp Multi-Format &amp; Alert Terpadu</strong>: Format pesan siap kirim (1-Klik Siap atau Full Auto) dengan token otomatis (#PIC, #Model, #SN, #Part, #Lokasi) untuk Konfirmasi H-7, Penawaran Part H-30, Briefing Mekanik, hingga Alert Notifikasi Kritis.</td>
        </tr>
      </tbody>
    </table>

    <div class="card card-success no-break" style="margin-top: 6px;">
      <div class="card-title">🔄 Siklus Pemeliharaan Proaktif Terpadu ServiceOps</div>
      <div class="grid-3" style="margin-bottom: 0; margin-top: 3px;">
        <div style="background: #ffffff; padding: 6px; border-radius: 5px; border: 1px solid #a7f3d0;">
          <strong style="color: #047857; font-size: 8pt;">1. Input &amp; Sinkronisasi SAP</strong>
          <p style="font-size: 7.4pt; color: #475569; margin: 1px 0 0 0;">Tarik data ZIP24N, impor mode gabung, otomatis terhubung ke Service Matrix resmi.</p>
        </div>
        <div style="background: #ffffff; padding: 6px; border-radius: 5px; border: 1px solid #a7f3d0;">
          <strong style="color: #047857; font-size: 8pt;">2. Filter Urgent &amp; Zonal Dispatch</strong>
          <p style="font-size: 7.4pt; color: #475569; margin: 1px 0 0 0;">Saring 4 pilar prioritas, kelompokkan by area, alokasikan mekanik secara seimbang.</p>
        </div>
        <div style="background: #ffffff; padding: 6px; border-radius: 5px; border: 1px solid #a7f3d0;">
          <strong style="color: #047857; font-size: 8pt;">3. Fulfillment Part &amp; Closing Done</strong>
          <p style="font-size: 7.4pt; color: #475569; margin: 1px 0 0 0;">Bulk edit status part Ready oleh LIS, servis selesai ditandai Done, part otomatis terarsip.</p>
        </div>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🏆 Keuntungan Menyeluruh bagi Bisnis Cabang &amp; Manajemen:</strong>
      <p>
        Menghilangkan potensi klaim garansi hangus, memangkas biaya operasional mobilitas mekanik, meningkatkan perputaran suku cadang resmi (*Genuine Parts*), serta membangun relasi jangka panjang dengan pelanggan melalui komunikasi purna jual yang profesional dan tepat waktu.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 4: RADAR 4 PILAR FILTER URGENT ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Kapabilitas Utama • Radar Prioritas</div>
      <h2>3. Radar 4 Pilar Filter "Urgent" sebagai Jantung Penggerak Sistem</h2>
    </div>

    <p class="lead">
      Di menu <strong>Plan Service (<code>/plans</code>)</strong> dan <strong>Spare Part (<code>/parts</code>)</strong>, filter <strong><code>⚠️ Urgent</code></strong> berfungsi sebagai kompas prioritas harian operasional cabang yang membagi Unit ke dalam <strong>4 Pilar Kritis</strong>:
    </p>

    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 7px; margin-bottom: 7px;">
      <div class="card card-alert" style="margin-bottom: 0;">
        <strong style="color: #b91c1c; font-size: 8.5pt; display: block; margin-bottom: 2px;">🔴 PILAR 1: OVERDUE (Pencegahan Kerusakan &amp; Tertib Administrasi)</strong>
        <ul style="margin: 0; padding-left: 14px; font-size: 7.9pt; line-height: 1.38;">
          <li><strong>Fokus Keandalan Unit:</strong> Memastikan seluruh Unit diservis tepat waktu agar terhindar dari potensi kerusakan teknis (*unscheduled breakdown*) di site pelanggan.</li>
          <li><strong>Tertib Administrasi Cabang:</strong> Menjaga tata kelola administrasi di PT Bina Pertiwi tetap rapi, meniadakan penumpukan *Work Order* (WO) menggantung, dan mempercepat status TECO/Done di SAP.</li>
        </ul>
      </div>

      <div class="card card-callout" style="margin-bottom: 0; background: #fefce8; border-color: #fef08a #fef08a #fef08a #ca8a04;">
        <strong style="color: #a16207; font-size: 8.5pt; display: block; margin-bottom: 2px;">🟡 PILAR 2: H-7 (Koordinasi Proaktif &amp; Penjadwalan Standby Unit Pelanggan)</strong>
        <ul style="margin: 0; padding-left: 14px; font-size: 7.9pt; line-height: 1.38;">
          <li><strong>Koordinasi Terjadwal &amp; Persiapan Unit:</strong> Membangun komunikasi formal dengan PIC operasional pelanggan 7 hari sebelum pelaksanaan servis, memberikan waktu yang cukup bagi pelanggan untuk mengatur rotasi kerja dan mengistirahatkan (<em>standby</em>) unit saat mekanik tiba, sehingga unit tidak sedang beroperasi di pedalaman site/tambang.</li>
          <li><strong>Courtesy Reminder Profesional:</strong> Berfungsi sebagai pengingat preventif yang elegan untuk mengantisipasi potensi keterlambatan servis akibat padatnya jadwal kerja pelanggan, sekaligus memastikan kesiapan perizinan akses lokasi (<em>safety induction / permit to work</em>).</li>
        </ul>
      </div>

      <div class="card card-callout" style="margin-bottom: 0;">
        <strong style="color: #1d4ed8; font-size: 8.5pt; display: block; margin-bottom: 2px;">🔵 PILAR 3: H-30 (Penciptaan Demand &amp; Siklus PO Part Non-Free)</strong>
        <ul style="margin: 0; padding-left: 14px; font-size: 7.9pt; line-height: 1.38;">
          <li><strong>Menangkap Peluang Penjualan:</strong> Mendeteksi kebutuhan suku cadang berkala wajib yang tidak di-backup gratis oleh paket garansi Bina Pertiwi (*part non-free*).</li>
          <li><strong>Lead Time Pengadaan:</strong> Jeda waktu 1 bulan sangat ideal untuk proses penawaran resmi, persetujuan anggaran, hingga terbitnya PO dari pelanggan agar part siap tepat waktu.</li>
        </ul>
      </div>

      <div class="card card-success" style="margin-bottom: 0;">
        <strong style="color: #15803d; font-size: 8.5pt; display: block; margin-bottom: 2px;">🛡️ PILAR 4: END WARRANTY (Integritas Purna Jual &amp; Nol Beban Servis)</strong>
        <ul style="margin: 0; padding-left: 14px; font-size: 7.9pt; line-height: 1.38;">
          <li><strong>Layanan Purna Jual Sempurna:</strong> Memastikan komitmen purna jual PT Bina Pertiwi tuntas tanpa ada hak servis gratis pelanggan yang terlewatkan.</li>
          <li><strong>Nol Beban / Utang Servis:</strong> Menuntaskan seluruh pengerjaan sebelum masa 12 bulan berakhir, menjamin klaim garansi ke prinsipal pabrikan 100% aman dan sah.</li>
        </ul>
      </div>
    </div>

    <h3>3.2 Matriks 4 Status Kesiapan Suku Cadang (Part Readiness) LIS</h3>
    <table>
      <thead>
        <tr>
          <th style="width: 18%;">Status Part</th>
          <th style="width: 16%; text-align: center;">Label Warna</th>
          <th style="width: 36%;">Arti Operasional di Gudang</th>
          <th style="width: 30%;">Tindakan SPV Service</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td><strong>Ready (Siap)</strong></td>
          <td style="text-align: center;"><span class="badge badge-green">● Ready</span></td>
          <td>Seluruh part &amp; oli lengkap di rak gudang, siap diambil teknisi mekanik.</td>
          <td><strong>Lampu Hijau:</strong> Mekanik aman untuk ditugaskan dan diberangkatkan ke site.</td>
        </tr>
        <tr>
          <td><strong>Partial (Sebagian)</strong></td>
          <td style="text-align: center;"><span class="badge badge-yellow">● Partial</span></td>
          <td>Sebagian part siap (misal filter siap), namun ada item yang masih menunggu kiriman.</td>
          <td>Koordinasikan dengan LIS mengenai estimasi kedatangan sisa suku cadang.</td>
        </tr>
        <tr>
          <td><strong>Not Ready (Belum)</strong></td>
          <td style="text-align: center;"><span class="badge badge-red">● Not Ready</span></td>
          <td>Stok fisik di gudang kosong; masih dalam proses PO atau mutasi HO Jakarta.</td>
          <td>Jangan berangkatkan mekanik; pantau progres *order tracking* LIS / COP.</td>
        </tr>
        <tr>
          <td><strong>By Customer</strong></td>
          <td style="text-align: center;"><span class="badge badge-blue">● By Customer</span></td>
          <td>Suku cadang disediakan mandiri oleh pelanggan sesuai klausul kontrak khusus.</td>
          <td>Instruksikan teknisi untuk memakai part resmi yang disiapkan pelanggan di site.</td>
        </tr>
      </tbody>
    </table>

    <div class="value-banner no-break">
      <strong>💡 Keuntungan Operasional Filter "Urgent":</strong>
      <p>
        Menghilangkan kebingungan dalam menentukan prioritas pengerjaan harian. SPV Service dan LIS langsung memiliki titik fokus yang sama: Unit yang paling berisiko breakdown, Unit yang butuh konfirmasi segera, dan Unit yang berpotensi menghasilkan omset suku cadang bagi cabang.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 5: GALERI MODUL 1 - DASHBOARD EKSEKUTIF ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Galeri Modul Operasional • Modul 1</div>
      <h2>4. Dashboard Monitoring Eksekutif &amp; Analitik Kapasitas</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Pusat kendali eksekutif untuk memantau kesehatan seluruh populasi Unit, kepatuhan servis periodik, dan distribusi beban kerja teknisi cabang secara real-time:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 1: DASHBOARD MONITORING &amp; KPI OPERASIONAL CABANG</span>
        <span>RUTE: / (HOME)</span>
      </div>
      <img src="{img_dashboard}" alt="Dashboard ServiceOps">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. KPI Realisasi &amp; Service Rate</strong>
        <p>Total target, realisasi selesai (Done), persentase kepatuhan jadwal, dan rasio unit bergaransi aktif.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Horizon Waktu (Filter Cepat)</strong>
        <p>Saring unit dalam hitungan detik: Overdue, W1 (Minggu 1), W2 (Minggu 2), M1 (Bulan Ini), dan M2+.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Beban &amp; Kapasitas Teknisi</strong>
        <p>Melacak teknisi aktif, unit tanpa mekanik (unassigned), dan rasio beban riil per teknisi.</p>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah Modul Dashboard:</strong>
      <p>
        <strong>Bagi Kepala Cabang / Service Manager:</strong> Mendapatkan *helicopter view* performa operasional dan pendapatan servis secara instan tanpa perlu rekap manual.<br>
        <strong>Bagi SPV Service:</strong> Mengetahui backlog servis sedini mungkin dan mendeteksi ketimpangan beban kerja mekanik agar pembagian tugas merata dan adil.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 6: GALERI MODUL 2 - INTEGRASI DATA SAP ZIP24N ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Integrasi Data Enterprise • Modul 2</div>
      <h2>5. Penarikan Data SAP Real-Time (T-Code: ZIP24N) &amp; Sinkronisasi</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Prosedur penarikan data jadwal servis berkala langsung dari sistem enterprise SAP menggunakan transaksi resmi <strong>`ZIP24N` (Periodical Service Report)</strong>:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 2: LAYAR SELEKSI TRANSAKSI SAP ZIP24N (PERIODICAL SERVICE REPORT)</span>
        <span>T-CODE: ZIP24N</span>
      </div>
      <img src="{img_sap_zip24n}" alt="SAP Periodical Service Report ZIP24N" style="max-height: 200px;">
    </div>

    <ol class="step-list no-break" style="margin-top: 4px;">
      <li class="step-item">
        <strong>Buka SAP &amp; Masukkan T-Code:</strong> Ketik <code>ZIP24N</code> pada kolom transaksi SAP lalu tekan <strong>Enter</strong>.
      </li>
      <li class="step-item">
        <strong>Isi Planning Plant Cabang:</strong> Masukkan kode cabang Anda (contoh: <code>PLB</code> untuk Cabang Palembang).
      </li>
      <li class="step-item">
        <strong>Tentukan Rentang Periode:</strong> Masukkan tanggal <em>Periode</em> (from &ndash; to) sesuai rentang yang akan dimonitor.
      </li>
      <li class="step-item">
        <strong>Pilih Opsi Faktur:</strong> Pada bagian <em>Show Data by Invoice</em>, pilih radio button <strong>All</strong> (semua unit).
      </li>
      <li class="step-item">
        <strong>Eksekusi &amp; Impor ke ServiceOps:</strong> Tekan <strong>F8</strong>, unduh report ke Excel, seret berkas ke menu <strong>Raw Data / Master &rarr; Mode Gabung &amp; Update</strong> di ServiceOps.
      </li>
    </ol>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah Integrasi SAP ZIP24N:</strong>
      <p>
        <strong>Konektivitas Data Akurat:</strong> Menghubungkan database SAP enterprise dengan kelincahan operasional cabang. Mode *Gabung &amp; Update (Merge)* menjamin data historis, penugasan mekanik, dan catatan site lokal yang telah dibuat di cabang <strong>tidak akan tertimpa atau hilang</strong> saat pembaruan berkala dilakukan.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 7: GALERI MODUL 3 - DATA UNIT & GARANSI PABRIK ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Manajemen Populasi Unit • Modul 3</div>
      <h2>6. Repositori Data Unit &amp; Penjaga Garansi Pabrik (Warranty Guardian)</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Pusat database seluruh populasi Unit yang mencatat riwayat delivery, awal masa garansi, hingga batas kedaluwarsa garansi resmi 12 bulan dari prinsipal pabrikan:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 3: MASTER DATA UNIT &amp; TRACKING MASA GARANSI PABRIK</span>
        <span>RUTE: /units</span>
      </div>
      <img src="{img_units}" alt="Data Unit dan Garansi">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Delivery &amp; Start Warranty</strong>
        <p>Memastikan tanggal serah terima unit tercatat presisi sebagai dasar perhitungan awal garansi resmi.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. End Warranty (Batas 12 Bulan)</strong>
        <p>Tenggat waktu mutlak. Seluruh paket servis gratis (FGC, PS1-PS3) wajib selesai sebelum tanggal ini!</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Unit Customer vs Rental Fleet</strong>
        <p>Unit customer wajib proteksi garansi 12 bulan; unit rental aset perusahaan dipelihara dengan aturan Dual-Trigger.</p>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah Proteksi Garansi Pabrik:</strong>
      <p>
        <strong>Nol Rupiah Kerugian Klaim:</strong> Menyelamatkan 100% hak klaim garansi servis gratis ke prinsipal pabrik, mencegah kerugian biaya ratusan juta rupiah yang timbul akibat keterlambatan servis melewati masa kedaluwarsa garansi.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 8: GALERI MODUL 4 - PLAN SERVICE & ZONAL DISPATCH ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Operasional Lapangan • Modul 4</div>
      <h2>7. Jadwal Pelaksanaan Servis &amp; Penugasan Zonasi Area</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Pusat perencanaan jadwal servis harian yang dilengkapi filter prioritas dan fitur klastering geografis untuk efisiensi mobilitas teknisi mekanik:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 4: JADWAL PELAKSANAAN PLAN SERVICE (TIMELINE &amp; ZONASI AREA)</span>
        <span>RUTE: /plans</span>
      </div>
      <img src="{img_timeline}" alt="Plan Service Timeline">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Filter Prioritas <code>⚠️ Urgent</code></strong>
        <p>Menampilkan hanya Unit yang Overdue, H-7, H-30, dan End Warranty sebagai prioritas eksekusi utama.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Sub-Menu <code>📍 By Area</code></strong>
        <p>Mengelompokkan Unit per zonasi site/kota (Muara Enim, Lahat, Sekayu, Belitung) dalam satu tampilan klaster.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Pemerataan Beban Mekanik</strong>
        <p>SPV memantau bar analitik beban kerja mekanik (Hijau/Kuning/Merah) untuk menghindari kelelahan teknisi.</p>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah Fitur Zonal Dispatch "By Area":</strong>
      <p>
        <strong>Hemat Biaya &amp; Waktu Mobilitas:</strong> SPV dapat menugaskan satu tim mekanik untuk sekaligus menyervis 3 hingga 5 Unit di lokasi yang berdekatan dalam satu kali perjalanan dinas, menghemat biaya bahan bakar, tol, dan uang saku penginapan cabang hingga puluhan juta rupiah per bulan.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 9: GALERI MODUL 5 - MODAL DETAIL & CLOSING DONE ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Eksekusi Detail Servis • Modul 5</div>
      <h2>8. Modal Detail Plan, Tombol Sakti Warranty, &amp; Closing Selesai</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Panel interaktif untuk menyesuaikan tanggal servis, menetapkan basis kalkulasi, mengunci garansi, dan menutup pengerjaan servis yang telah tuntas di lapangan:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 5: MODAL DETAIL PLAN SERVICE &amp; PENYESUAIAN PARAMETER</span>
        <span>RUTE: /plans (DETAIL MODAL)</span>
      </div>
      <img src="{img_modal}" alt="Modal Detail Plan Service">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Tombol '↺ Gunakan Akhir Warranty'</strong>
        <p>Memajukan tanggal rencana servis persis ke batas akhir garansi pabrik jika tanggal estimasi melampaui garansi.</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Tiga Pilihan Basis Kalkulasi</strong>
        <p>Fleksibel memilih basis kalkulasi otomatis: By Waktu (Bulan), By HM, atau By Kesepakatan khusus.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Closing Status 'Done' Praktis</strong>
        <p>Cukup ubah status ke Done setelah mekanik konfirmasi selesai via telepon/WA. Part otomatis terarsip rapi.</p>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah Modal Detail Plan:</strong>
      <p>
        <strong>Kemudahan Operasional Lapangan:</strong> Mekanik di site terpencil tidak dibebani input birokrasi aplikasi rumit saat sinyal minim. Cukup konfirmasi singkat ke SPV, tanggal tersinkronisasi, dan status unit langsung terbarui di sistem cabang secara tertib.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 10: GALERI MODUL 6 - STOK GUDANG LIST PER PN ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Manajemen Suku Cadang • Modul 6</div>
      <h2>9. Manajemen Stok Gudang Agregat: List per Part Number (PN)</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Modul rekapitulasi kebutuhan suku cadang fisik rak gudang yang menjumlahkan secara otomatis seluruh kebutuhan SKU part pada periode servis yang dipilih:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 6: REKAPITULASI KEBUTUHAN SUKU CADANG (BY PART NUMBER)</span>
        <span>RUTE: /parts (TAB LIST PER PN)</span>
      </div>
      <img src="{img_parts_pn}" alt="List per Part Number">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Total Qty Kebutuhan Fisik</strong>
        <p>Penjumlahan otomatis kebutuhan seluruh Unit aktif. LIS tidak perlu lagi menghitung manual dengan kalkulator!</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Standar 100% Genuine Parts</strong>
        <p>Seluruh nomor part (PN) dan deskripsi material ditarik langsung dari Service Matrix resmi pabrikan dealer.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Unduh &amp; Salin Cepat</strong>
        <p>Tombol Download (Excel) dan Salin untuk dasar penerbitan Surat Permintaan Barang (PO) ke HO atau mutasi cabang.</p>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah List per PN bagi LIS / COP:</strong>
      <p>
        <strong>Akurasi Pengadaan Gudang:</strong> Memberikan proyeksi kebutuhan filter dan oli bulanan yang presisi. Gudang cabang dapat mempertahankan buffer stok yang sehat tanpa risiko kelebihan stok mati (*dead stock*) maupun kekurangan part saat servis tiba.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 11: GALERI MODUL 7 - BULK EDIT LIST PER CUST ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">Fulfillment Suku Cadang • Modul 7</div>
      <h2>10. Kesiapan Suku Cadang per Unit: List per Customer &amp; Ubah Massal</h2>
    </div>

    <p style="font-size: 8.5pt; color: #475569; margin-bottom: 4px;">
      Tampilan kebutuhan per Unit yang dilengkapi fitur mutakhir <strong>Ubah Massal (Bulk Edit)</strong> untuk memperbarui kesiapan paket suku cadang dalam 1 detik:
    </p>

    <div class="screenshot-box no-break">
      <div class="screenshot-header">
        <span>TAMPILAN 7: ALOKASI KESIAPAN PART PER UNIT &amp; BILAH UBAH MASSAL (BULK EDIT)</span>
        <span>RUTE: /parts (TAB LIST PER CUST)</span>
      </div>
      <img src="{img_parts_cust}" alt="List per Customer Bulk Edit">
    </div>

    <div class="ui-callouts-grid no-break">
      <div class="ui-callout-card">
        <strong>1. Status Dukungan Dealer</strong>
        <p>Membedakan part yang di-backup gratis dealer (Support BINA PERTIWI) dan part berbayar (BY CUSTOMER).</p>
      </div>
      <div class="ui-callout-card">
        <strong>2. Seleksi Cepat Multi-Unit</strong>
        <p>Centang kotak beberapa Unit sekaligus atau klik opsi 'Pilih Semua' untuk penanganan paket servis massal.</p>
      </div>
      <div class="ui-callout-card">
        <strong>3. Bilah Ubah Massal 1 Detik</strong>
        <p>Klik tombol [● Ready] [● Partial] [● Not Ready] [● By Customer] atau tombol [Copy] untuk briefing teknisi.</p>
      </div>
    </div>

    <div class="value-banner no-break">
      <strong>🎯 Keuntungan &amp; Nilai Tambah List per Cust bagi Tim Part:</strong>
      <p>
        <strong>Kecepatan &amp; Peluang Omset:</strong> Mempercepat persiapan paket suku cadang per Unit dari hitungan jam menjadi hitungan detik, sekaligus mendeteksi kebutuhan suku cadang non-free di H-30 untuk diajukan penawaran resmi guna meningkatkan omset penjualan cabang.
      </p>
    </div>
  </div>

  <!-- ==================== HALAMAN 12: RESCHEDULE, WHATSAPP, PIN CABANG & SOP HARIAN ==================== -->
  <div class="page-break">
    <div class="section-header">
      <div class="section-tag">SOP &amp; Tata Kelola Operasional</div>
      <h2>11. Fleksibilitas Reschedule, Otomasi WhatsApp, PIN Cabang &amp; SOP</h2>
    </div>

    <div class="grid-3" style="margin-bottom: 4px;">
      <div class="card no-break" style="padding: 5px 8px; margin-bottom: 0;">
        <div class="card-title" style="color: #1e3a8a; font-size: 8.2pt; margin-bottom: 2px;">🔄 Reschedule Fleksibel</div>
        <p style="font-size: 7.4pt; line-height: 1.35; margin: 0;">
          Pergeseran tanggal karena cuaca, akses site, atau permit <strong>sangat aman</strong>. Logistik mengelola stok secara agregat bulanan melalui <em>List per PN</em>, sehingga fisik part tetap tersimpan aman di gudang dan dialokasikan ulang saat evaluasi mingguan.
        </p>
      </div>

      <div class="card no-break" style="padding: 5px 8px; margin-bottom: 0;">
        <div class="card-title" style="color: #059669; font-size: 8.2pt; margin-bottom: 2px;">💬 Otomasi WhatsApp (1-Klik &amp; Full Auto)</div>
        <p style="font-size: 7.4pt; line-height: 1.35; margin: 0;">
          Mendukung 2 mode eksekusi: <strong>Mode 1-Klik Siap Kirim (On-Demand)</strong> untuk konfirmasi kasuistis sekali klik, dan <strong>Mode Full Auto (Terjadwal)</strong> untuk dispatch otomatis notifikasi H-7 &amp; alert H-30 tanpa beban pengetikan manual.
        </p>
      </div>

      <div class="card no-break" style="padding: 5px 8px; margin-bottom: 0;">
        <div class="card-title" style="color: #d97706; font-size: 8.2pt; margin-bottom: 2px;">🔐 Keamanan PIN Cabang (1993)</div>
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
            <td style="padding: 2.5px 5px;">Tarik data SAP <code>ZIP24N</code> &rarr; Filter <code>Urgent</code> &rarr; Review zonasi <code>By Area</code> &rarr; Alokasi mekanik seimbang.</td>
            <td style="padding: 2.5px 5px;">Kirim pesan WA H-7 &amp; H-30 &rarr; Briefing mekanik lapangan &rarr; Closing status <span class="badge badge-green" style="font-size: 6.8pt; padding: 1px 3px;">Done</span> saat servis tuntas.</td>
          </tr>
          <tr>
            <td style="padding: 2.5px 5px;"><strong>LIS / COP (Logistik/Part)</strong></td>
            <td style="padding: 2.5px 5px;">Cek <strong>List per PN</strong> (Total Qty) &rarr; Buffer stok gudang cabang &rarr; Terbitkan PO ke HO / mutasi part jika minus.</td>
            <td style="padding: 2.5px 5px;">Buka <strong>List per Cust</strong> &rarr; Siapkan fisik paket suku cadang &rarr; Ubah status massal <span class="badge badge-green" style="font-size: 6.8pt; padding: 1px 3px;">● Ready</span> &rarr; Serah terima part.</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h3 style="font-size: 8.8pt; margin: 3px 0 2px 0; color: #1e3a8a;">Pertanyaan Sering Diajukan (FAQ Optimasi Operasional &amp; Nilai Tambah)</h3>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q1: Bagaimana cara memastikan seluruh hak garansi servis gratis terserap 100% tanpa penolakan klaim prinsipal?</strong><br>
      <span style="font-size: 7.3pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Selalu pantau pilar <strong>End Warranty</strong> di filter <code>Urgent</code>. Tekan tombol sakti <code>↺ Gunakan Akhir Warranty</code> pada modal rencana servis agar tanggal pengerjaan otomatis dikunci sebelum masa 12 bulan berakhir. Hal ini menjamin klaim FGC/PS sah diterima prinsipal dan cabang terbebas dari beban biaya servis gratis mandiri.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q2: Bagaimana strategi memaksimalkan periode H-30 untuk mendongkrak omset penjualan suku cadang cabang?</strong><br>
      <span style="font-size: 7.3pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Buka filter <code>Urgent</code> atau H-30 di menu <code>/parts</code> (tab <em>List per Cust</em>). Identifikasi suku cadang bertanda <em>By Customer</em> (non-free). Segera terbitkan penawaran harga resmi (quotation) dan kirimkan format penawaran via WhatsApp ke PIC pelanggan. Waktu 30 hari sangat ideal bagi pelanggan untuk menerbitkan PO resmi sehingga part siap saat servis tiba.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q3: Bagaimana SPV Service memaksimalkan pembagian mekanik di 6 provinsi agar biaya dinas efisien?</strong><br>
      <span style="font-size: 7.4pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Di menu <code>/plans</code>, pilih tab sub-menu <code>📍 By Area</code>. Sistem mengelompokkan unit berdasarkan klaster rayon/wilayah (Muara Enim, Lahat, Sekayu, Jambi, Padang, Bangka Belitung, dll.). SPV dapat menugaskan 1 mekanik untuk menangani 2-3 unit berdekatan dalam satu perjalanan dinas, memangkas biaya transportasi hingga 40% dan menyeimbangkan beban kerja antar-teknisi.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q4: Apakah penundaan tanggal servis di site pelanggan akan mengacaukan manajemen stok LIS di gudang?</strong><br>
      <span style="font-size: 7.4pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Sama sekali tidak. Tim LIS/COP mengelola stok suku cadang secara agregat bulanan melalui <em>List per PN</em>. Jika terjadi reschedule karena cuaca atau izin site (permit), fisik part tetap tersimpan aman di gudang cabang dan siap dieksekusi pada tanggal baru saat evaluasi mingguan.
      </span>
    </div>

    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q5: Bagaimana filter Urgent berkontribusi langsung terhadap penurunan angka breakdown dan kepuasan pelanggan?</strong><br>
      <span style="font-size: 7.4pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> Dengan disiplin mengeksekusi pilar <em>Overdue</em> (menghilangkan tunggakan servis) dan pilar <em>H-7</em> (koordinasi standby unit), pelanggan terhindar dari kerusakan mendadak (*unscheduled breakdown*). Unit terpelihara prima tanpa mengganggu siklus operasional bisnis pelanggan, memperkuat loyalitas kemitraan dengan PT Bina Pertiwi.
      </span>
    </div>

    <div style="border-top: 1px solid #cbd5e1; padding-top: 3px; margin-top: 3px; text-align: center; color: #64748b; font-size: 7.1pt;">
      <strong>STANDAR OPERASIONAL PROSEDUR SERVICEOPS &mdash; PT BINA PERTIWI CABANG PALEMBANG</strong><br>
      Platform Cloud Resmi: <code>https://service-ops-ten.vercel.app/</code> &bull; Localhost WiFi: <code>http://127.0.0.1:5174/</code>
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
