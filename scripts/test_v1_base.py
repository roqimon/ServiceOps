import os
import base64
from playwright.sync_api import sync_playwright
import pymupdf

BASE_DIR = r"D:\Apps\ServiceOps"
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_Versi1_Klasik.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews_v1")
SCRATCH_DIR = r"C:\Users\Workplus\.gemini\antigravity\scratch"
SCRATCH_PDF = os.path.join(SCRATCH_DIR, "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")

os.makedirs(PREVIEWS_DIR, exist_ok=True)
os.makedirs(SCRATCH_DIR, exist_ok=True)

def img_b64(path):
    if not os.path.exists(path):
        return ""
    with open(path, "rb") as f:
        data = f.read()
    ext = os.path.splitext(path)[1].lower().replace(".", "")
    if ext == "jpg": ext = "jpeg"
    return f"data:image/{ext};base64,{base64.b64encode(data).decode('utf-8')}"

# Use authentic images
ss_dash = img_b64(os.path.join(ASSETS_DIR, "ss_01_dashboard.png"))
ss_plans_area = img_b64(os.path.join(ASSETS_DIR, "ss_02_plans_by_area.png"))
ss_plans_tl = img_b64(os.path.join(ASSETS_DIR, "ss_02_plans_timeline.png"))
ss_modal = img_b64(os.path.join(ASSETS_DIR, "ss_03_plans_modal.png"))
ss_units = img_b64(os.path.join(ASSETS_DIR, "ss_04_units_warranty.png"))
ss_parts_cust = img_b64(os.path.join(ASSETS_DIR, "ss_05_parts_customer.png"))
ss_parts_pn = img_b64(os.path.join(ASSETS_DIR, "ss_06_parts_pn.png"))
ss_mom = img_b64(os.path.join(ASSETS_DIR, "screenshot_mom.png"))
ss_master = img_b64(os.path.join(ASSETS_DIR, "ss_07_master_import.png"))

print("Images converted to base64 successfully for V1.")
