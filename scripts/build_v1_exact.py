import os
import re
import pymupdf
from playwright.sync_api import sync_playwright

BASE_DIR = r"D:\Apps\ServiceOps"
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews_v1")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_Versi1_Klasik.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")
SCRATCH_PDF = r"C:\Users\Workplus\.gemini\antigravity\scratch\ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf"

os.makedirs(PREVIEWS_DIR, exist_ok=True)

with open(os.path.join(BASE_DIR, "scripts", "create_pdf_manual.py"), "r", encoding="utf-8") as f:
    code = f.read()

# Replace outputs
code = code.replace("Buku_Panduan_ServiceOps_SPV_LIS.html", "Buku_Panduan_Versi1_Klasik.html")
code = code.replace("ServiceOps_Buku_Panduan_Operasional_SPV_LIS.pdf", "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")
code = code.replace("pdf_previews", "pdf_previews_v1")
code = code.replace("<title>ServiceOps — Panduan Operasional & Penyelarasan Jadwal Servis</title>", "<title>ServiceOps — Panduan Operasional Penyelarasan Jadwal Servis & Spare Part (Versi Klasik)</title>")

# 1. Exact removal of SAP comparison callout on Page 3
sap_callout = """    <div class="card card-callout no-break" style="margin-top: 4px; background: #f8fafc; border-color: #cbd5e1 #cbd5e1 #cbd5e1 #2563eb; padding: 5px 8px;">
      <strong style="color: #1e3a8a; font-size: 8pt; display: block; margin-bottom: 2px;">⚖️ KLARIFIKASI BATASAN SISTEM: SERVICEOPS VS. SAP</strong>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        <strong>SAP (Sistem ERP Transaksional Resmi Perusahaan):</strong> Otoritas utama untuk master data aset, pencatatan transaksi pembelian (PO), mutasi fisik stok aktual gudang (<em>stock control</em>), penagihan/billing, dan pembukuan finansial resmi.<br>
        <strong>ServiceOps (Platform Pendukung Keputusan Operasional Cabang):</strong> Alat bantu analisa visual dan kolaborasi kerja harian bagi SPV Service, LIS/COP, dan Business Consultant (BC) untuk merencanakan jadwal servis, memetakan rute teknisi, memproyeksikan estimasi kebutuhan spare part (<em>Material Requirement Planning</em>), dan mengotomasi komunikasi pelanggan sebelum transaksi resmi difinalisasi ke SAP.
      </p>
    </div>"""
if sap_callout in code:
    code = code.replace(sap_callout, "")
    print("✅ Removed Page 3 SAP callout")
else:
    print("⚠️ Exact match for sap_callout not found, using regex...")
    code = re.sub(r'<div class="card card-callout no-break"[^>]*>.*?KLARIFIKASI BATASAN SISTEM: SERVICEOPS VS\. SAP.*?</div>\s*</div>', '', code, flags=re.DOTALL)

# 2. Exact removal of Q5 on Page 12
q5_block = """    <div class="card no-break" style="margin-bottom: 3px; padding: 3.5px 7px;">
      <strong style="font-size: 7.8pt; color: #0f172a;">Q5: Apa perbedaan mendasar antara platform ServiceOps dan sistem SAP di PT Bina Pertiwi?</strong><br>
      <span style="font-size: 7.4pt; color: #334155; line-height: 1.32; display: block; margin-top: 1px;">
        <strong>Jawab:</strong> SAP adalah sistem ERP resmi transaksional yang mengelola master data aset, pembukuan keuangan, faktur penagihan, dan mutasi fisik gudang resmi (<em>stock control</em>). Sedangkan ServiceOps adalah platform pendukung keputusan (<em>decision support tool</em>) di tingkat cabang yang memvisualisasikan jadwal servis, memetakan rute teknisi, memproyeksikan estimasi kebutuhan spare part (<em>Material Requirement Planning</em>), dan mengotomasi komunikasi pelanggan sebelum transaksi resmi dicatatkan di SAP.
      </span>
    </div>"""
if q5_block in code:
    code = code.replace(q5_block, "")
    print("✅ Removed Page 12 Q5")
else:
    print("⚠️ Exact match for q5_block not found, using regex...")
    code = re.sub(r'<div class="card no-break"[^>]*>\s*<strong[^>]*>Q5: Apa perbedaan mendasar antara platform ServiceOps dan sistem SAP.*?</div>', '', code, flags=re.DOTALL)

# 3. Clean removal of op-deep-dive blocks from module pages
# Each op-deep-dive is:
# <div class="op-deep-dive no-break"> ... </div> (contains op-grid-2 and 2 op-blocks)
code = re.sub(r'\s*<div class="op-deep-dive no-break">.*?</div>\s*</div>\s*</div>', '', code, flags=re.DOTALL)
print("✅ Removed op-deep-dive blocks from module pages")

# Write temporary script and execute
with open(os.path.join(BASE_DIR, "scripts", "run_v1_now.py"), "w", encoding="utf-8") as f:
    f.write(code)

print("✅ run_v1_now.py written, executing build...")
