import os
import base64
import re
import pymupdf
import shutil
from playwright.sync_api import sync_playwright

BASE_DIR = r"D:\Apps\ServiceOps"
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
PAGES_DIR = os.path.join(ASSETS_DIR, "pages_16")
USER_APPS_DIR = os.path.join(ASSETS_DIR, "user_apps")
ZOOM_DIR = os.path.join(ASSETS_DIR, "zoomed")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews_16")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_Operasional_ServiceOps_16Halaman.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_Cabang_Palembang.pdf")
SCRATCH_PDF = r"C:\Users\Workplus\.gemini\antigravity\scratch\ServiceOps_Buku_Panduan_Operasional_Cabang_Palembang.pdf"

os.makedirs(PREVIEWS_DIR, exist_ok=True)

def b64(folder, filename):
    p = os.path.join(folder, filename)
    if not os.path.exists(p):
        p = os.path.join(ASSETS_DIR, filename)
    with open(p, "rb") as f:
        data = f.read()
    mime = "image/jpeg" if filename.lower().endswith((".jpg", ".jpeg")) else "image/png"
    return f"data:{mime};base64,{base64.b64encode(data).decode('utf-8')}"

# Images dictionary
imgs = {
    "img_dash_utama": b64(USER_APPS_DIR, "Dasboard Utama.jpg"),
    "img_dash_alert_mekanik": b64(USER_APPS_DIR, "Jadwal service terdekat dan pembagian beban mekanik.jpg"),
    "img_plans_timeline": b64(ZOOM_DIR, "ss_zoom_02_plans_timeline.png"),
    "img_plans_by_area": b64(USER_APPS_DIR, "By Area.jpg"),
    "img_plans_modal": b64(USER_APPS_DIR, "Modal Buat Plan.jpg"),
    "img_data_unit": b64(USER_APPS_DIR, "Data Unit.jpg"),
    "img_parts_cust_dash": b64(USER_APPS_DIR, "Tampilan dasboard kebutuhan spare part.jpg"),
    "img_parts_cust_bulk": b64(USER_APPS_DIR, "Spare Part BY Customer dan mulk update status.jpg"),
    "img_parts_pn": b64(USER_APPS_DIR, "Spare Part BY Part Number.jpg"),
    "img_import_excel": b64(USER_APPS_DIR, "Import File Excel.jpg"),
    "img_form_upload": b64(USER_APPS_DIR, "Form Update otomatis.jpg"),
}

css = """
    @page {
      size: A4 portrait;
      margin: 10mm 12mm 12mm 12mm;
      @bottom-right {
        content: "Halaman " counter(page);
        font-family: 'Segoe UI', Arial, sans-serif;
        font-size: 8pt;
        color: #64748b;
        font-weight: 600;
      }
      @bottom-left {
        content: "PT BINA PERTIWI CABANG PALEMBANG — ServiceOps Operational Manual";
        font-family: 'Segoe UI', Arial, sans-serif;
        font-size: 8pt;
        color: #94a3b8;
      }
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    body {
      font-family: 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
      font-size: 8.1pt;
      line-height: 1.38;
      color: #1e293b;
      margin: 0;
      padding: 0;
      background: #ffffff;
    }

    .page-break {
      page-break-after: always;
      break-after: page;
      position: relative;
    }

    .no-break {
      page-break-inside: avoid;
      break-inside: avoid;
    }

    /* Header & Titles */
    .section-header {
      border-bottom: 2px solid #1e3a8a;
      padding-bottom: 3px;
      margin-bottom: 6px;
    }

    .section-tag {
      font-size: 7.2pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #2563eb;
      margin-bottom: 1px;
    }

    h2 {
      font-size: 11.2pt;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
      letter-spacing: -0.01em;
    }

    h3 {
      font-size: 8.6pt;
      font-weight: 700;
      color: #1e3a8a;
      margin: 4px 0 2px 0;
    }

    p.lead {
      font-size: 7.9pt;
      color: #334155;
      margin: 0 0 5px 0;
      line-height: 1.36;
      text-align: justify;
    }

    /* Cover Styling */
    .cover-container {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-height: 255mm;
      padding: 8px 4px;
    }

    .cover-top-badge {
      display: inline-block;
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-radius: 20px;
      padding: 3px 12px;
      font-size: 7.8pt;
      font-weight: 700;
      color: #1d4ed8;
      margin-bottom: 10px;
    }

    .cover-title {
      font-size: 23pt;
      font-weight: 900;
      color: #0f172a;
      line-height: 1.15;
      letter-spacing: -0.02em;
      margin-bottom: 4px;
      background: linear-gradient(135deg, #1e3a8a 0%, #0284c7 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }

    .cover-subtitle {
      font-size: 10pt;
      font-weight: 700;
      color: #334155;
      line-height: 1.35;
      margin-bottom: 14px;
      border-left: 4px solid #0284c7;
      padding-left: 10px;
    }

    .cover-highlights {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 12px;
    }

    .highlight-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 8px 10px;
      border-top: 4px solid #1e3a8a;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
    }

    .highlight-card .val {
      font-size: 9.8pt;
      font-weight: 800;
      color: #1e3a8a;
      margin-bottom: 2px;
      line-height: 1.25;
    }

    .highlight-card .lbl {
      font-size: 6.9pt;
      color: #64748b;
      font-weight: 600;
      line-height: 1.35;
    }

    .cover-meta {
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
    }

    .cover-meta-item strong {
      color: #0f172a;
      display: block;
      margin-bottom: 1px;
      font-size: 7.2pt;
      letter-spacing: 0.04em;
    }

    /* Cards & Grids */
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 5px;
    }

    .grid-3 {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 5px;
      margin-bottom: 5px;
    }

    .grid-4 {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 4px;
      margin-bottom: 4px;
    }

    .grid-5 {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 4px;
      margin-bottom: 4px;
    }

    .card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 6px;
      padding: 5px 8px;
      margin-bottom: 4px;
    }

    .card-callout {
      border-left: 4px solid #2563eb;
      background: #f8fafc;
    }

    .card-alert {
      border-left: 4px solid #ef4444;
      background: #fef2f2;
    }

    .card-info {
      border-left: 4px solid #3b82f6;
      background: #eff6ff;
    }

    .card-warning {
      border-left: 4px solid #f59e0b;
      background: #fffbeb;
    }

    .card-success {
      border-left: 4px solid #10b981;
      background: #ecfdf5;
    }

    .card-title {
      font-size: 8.6pt;
      font-weight: 700;
      margin-bottom: 2px;
      display: flex;
      align-items: center;
      gap: 5px;
    }

    /* Badges */
    .badge {
      display: inline-block;
      padding: 1.5px 5px;
      border-radius: 3px;
      font-size: 7.1pt;
      font-weight: 700;
      white-space: nowrap;
    }
    .badge-green { background: #dcfce7; color: #15803d; border: 1px solid #86efac; }
    .badge-yellow { background: #fef9c3; color: #a16207; border: 1px solid #fde047; }
    .badge-red { background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; }
    .badge-blue { background: #dbeafe; color: #1d4ed8; border: 1px solid #93c5fd; }
    .badge-gray { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }

    /* Tables */
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 3px 0 5px 0;
      font-size: 7.5pt;
    }

    th {
      background-color: #1e3a8a;
      color: #ffffff;
      text-align: left;
      padding: 3.5px 5.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
    }

    td {
      padding: 3px 5.5px;
      border: 1px solid #cbd5e1;
      color: #334155;
      vertical-align: middle;
    }

    tr:nth-child(even) td {
      background-color: #f8fafc;
    }

    /* Screenshot Box */
    .screenshot-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
      margin: 2px 0 4px 0;
      box-shadow: 0 1px 3px rgba(0,0,0,0.04);
      background: #0f172a;
    }

    .screenshot-header {
      background: #1e293b;
      padding: 3px 7px;
      font-size: 7.4pt;
      font-weight: 700;
      color: #f8fafc;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .screenshot-box img {
      width: 100%;
      object-fit: contain;
      display: block;
      background: #ffffff;
      border-bottom: 1px solid #e2e8f0;
    }

    /* UI Callouts Grid */
    .ui-callouts-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 5px;
      margin-top: 3px;
      margin-bottom: 4px;
    }

    .ui-callout-card {
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      border-radius: 5px;
      padding: 4.5px 6.5px;
    }

    .ui-callout-card strong {
      font-size: 7.7pt;
      color: #1e3a8a;
      display: block;
      margin-bottom: 1.5px;
    }

    .ui-callout-card p {
      font-size: 7.1pt;
      color: #475569;
      margin: 0;
      line-height: 1.3;
    }

    .ui-callout-card ul {
      margin: 1.5px 0 0 11px;
      padding: 0;
      font-size: 7pt;
      color: #475569;
      line-height: 1.28;
    }

    /* SOP & Step Box */
    .sop-box {
      background: #f8fafc;
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: 3.5px 5.5px;
      margin-bottom: 3.5px;
    }

    .sop-title {
      font-size: 7.3pt;
      font-weight: 800;
      color: #1e3a8a;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      margin-bottom: 2.5px;
      display: flex;
      align-items: center;
      gap: 3px;
    }

    .sop-step-card {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      padding: 3px 5px;
    }

    .sop-step-card strong {
      font-size: 7.1pt;
      color: #1d4ed8;
      display: block;
      margin-bottom: 1px;
    }

    .sop-step-card p {
      font-size: 6.8pt;
      color: #334155;
      margin: 0;
      line-height: 1.26;
    }

    /* Feature Highlights */
    .feature-highlight-card {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      border-left: 3.5px solid #16a34a;
      border-radius: 5px;
      padding: 3.5px 6px;
    }

    .feature-highlight-card strong {
      font-size: 7.3pt;
      color: #15803d;
      display: block;
      margin-bottom: 1px;
    }

    .feature-highlight-card p {
      font-size: 6.8pt;
      color: #334155;
      margin: 0;
      line-height: 1.28;
      text-align: justify;
    }

    /* Impact Banner */
    .impact-banner {
      background: #eff6ff;
      border: 1px solid #bfdbfe;
      border-left: 3.5px solid #2563eb;
      border-radius: 5px;
      padding: 3.5px 7px;
      margin-top: 3px;
    }

    .impact-banner strong {
      color: #1e3a8a;
      font-size: 7.3pt;
      display: block;
      margin-bottom: 1px;
    }

    .impact-banner p {
      font-size: 6.9pt;
      color: #334155;
      margin: 0;
      line-height: 1.3;
      text-align: justify;
    }
"""

# Read all 16 pages
page_files = [
    "page_01_cover.html",
    "page_02_akar_masalah.html",
    "page_03_alur_15detik.html",
    "page_04_siklus_h30_teco.html",
    "page_05_pilar_servis.html",
    "page_06_dashboard_macro.html",
    "page_07_dashboard_alert_mekanik.html",
    "page_08_plans_timeline.html",
    "page_09_plans_by_area.html",
    "page_10_plans_modal.html",
    "page_11_data_unit.html",
    "page_12_spare_part_cust.html",
    "page_13_spare_part_bulk_bc.html",
    "page_14_spare_part_pn_mrp.html",
    "page_15_raw_data_sap.html",
    "page_16_rutinitas_teco_faq.html",
]

pages_html = []
for pf in page_files:
    fpath = os.path.join(PAGES_DIR, pf)
    with open(fpath, "r", encoding="utf-8") as f:
        c = f.read()
    # Replace image placeholders
    for k, v in imgs.items():
        c = c.replace(f"{{{k}}}", v)
    pages_html.append(c)

full_html = f"""<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>ServiceOps — Panduan Operasional Penyelarasan Jadwal Servis & Spare Part (PT Bina Pertiwi Cabang Palembang)</title>
  <style>
{css}
  </style>
</head>
<body>
{"".join(pages_html)}
</body>
</html>
"""

# Write combined HTML
with open(HTML_OUT, "w", encoding="utf-8") as f:
    f.write(full_html)
print(f"Combined HTML written: {HTML_OUT} ({len(full_html)} bytes)")

# Assert negative constraints on text content
forbidden = [
    "suku cadang",
    "armada",
    "koli",
    "linimasa rencana",
    "bukan mekanik",
    "demineral",
    "seluruh cabang bina pertiwi",
    "Area Operasi Sumatera",
    "1993",
]

for pf in page_files:
    fpath = os.path.join(PAGES_DIR, pf)
    with open(fpath, "r", encoding="utf-8") as f:
        raw_page_text = f.read()
    for term in forbidden:
        assert term.lower() not in raw_page_text.lower(), f"❌ Found forbidden term '{term}' in {pf}"

print("✅ All negative assertions passed successfully across all 16 page templates!")

# Render PDF via Playwright
print("Rendering 16-page PDF with Playwright...")
chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
with sync_playwright() as p:
    if os.path.exists(chrome_path):
        browser = p.chromium.launch(executable_path=chrome_path)
    else:
        browser = p.chromium.launch()
    page = browser.new_page()
    page.goto(f"file:///{HTML_OUT.replace(os.sep, '/')}", wait_until="networkidle")
    page.pdf(
        path=PDF_OUT,
        format="A4",
        print_background=True,
        margin={"top": "0", "right": "0", "bottom": "0", "left": "0"}
    )
    browser.close()

print(f"✅ PDF rendered: {PDF_OUT} ({os.path.getsize(PDF_OUT)} bytes)")

# Copy to scratch
shutil.copy(PDF_OUT, SCRATCH_PDF)
print(f"✅ Copied to scratch: {SCRATCH_PDF}")

# Verify exact page count
doc = pymupdf.open(PDF_OUT)
page_count = len(doc)
print(f"Total Pages Rendered: {page_count}")
assert page_count == 16, f"Expected 16 pages, got {page_count}"

# Render preview PNGs
for i, page in enumerate(doc):
    pix = page.get_pixmap(dpi=150)
    prev_file = os.path.join(PREVIEWS_DIR, f"page_{i+1:02d}.png")
    pix.save(prev_file)

print(f"✅ All 16 preview PNGs saved in {PREVIEWS_DIR}")
print("🎉 Build 100% completed successfully!")
