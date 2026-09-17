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

# 1. Update title and paths
code = code.replace("Buku_Panduan_ServiceOps_SPV_LIS.html", "Buku_Panduan_Versi1_Klasik.html")
code = code.replace("ServiceOps_Buku_Panduan_Operasional_SPV_LIS.pdf", "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")
code = code.replace("pdf_previews", "pdf_previews_v1")
code = code.replace("<title>ServiceOps — Panduan Operasional & Penyelarasan Jadwal Servis</title>", "<title>ServiceOps — Panduan Operasional Penyelarasan Jadwal Servis & Spare Part (Versi Klasik)</title>")

# 2. Remove SAP comparison callout box on Page 3
code = re.sub(r'<div class="card card-callout no-break"[^>]*>\s*<strong[^>]*>⚖️ KLARIFIKASI BATASAN SISTEM: SERVICEOPS VS\. SAP.*?</div>\s*</div>', '</div>', code, flags=re.DOTALL)

# 3. Remove Q5 on Page 12
code = re.sub(r'<div class="card no-break"[^>]*>\s*<strong[^>]*>Q5: Apa perbedaan mendasar antara platform ServiceOps dan sistem SAP.*?</div>\s*</div>', '</div>', code, flags=re.DOTALL)

# 4. Remove the heavy op-deep-dive blocks from module pages
code = re.sub(r'<div class="op-deep-dive no-break">.*?</div>\s*</div>\s*</div>', '', code, flags=re.DOTALL)

# 5. Save and execute
with open(os.path.join(BASE_DIR, "scripts", "run_v1_build.py"), "w", encoding="utf-8") as f:
    f.write(code)

print("✅ run_v1_build.py prepared.")
