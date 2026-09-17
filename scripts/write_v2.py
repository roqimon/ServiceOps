import os

BASE_DIR = r"D:\Apps\ServiceOps"
v2_script_path = os.path.join(BASE_DIR, "scripts", "build_v2_full.py")

part1 = """import os
import base64
import re
import pymupdf
from playwright.sync_api import sync_playwright

BASE_DIR = r"D:\\Apps\\ServiceOps"
ASSETS_DIR = os.path.join(BASE_DIR, "docs_assets")
ZOOM_DIR = os.path.join(ASSETS_DIR, "zoomed")
PREVIEWS_DIR = os.path.join(ASSETS_DIR, "pdf_previews_v2")
HTML_OUT = os.path.join(ASSETS_DIR, "Buku_Panduan_Versi2_ExecutiveZoom.html")
PDF_OUT = os.path.join(BASE_DIR, "ServiceOps_Buku_Panduan_Operasional_Versi2_ExecutiveZoom.pdf")
SCRATCH_PDF = r"C:\\Users\\Workplus\\.gemini\\antigravity\\scratch\\ServiceOps_Buku_Panduan_Operasional_Versi2_ExecutiveZoom.pdf"

os.makedirs(PREVIEWS_DIR, exist_ok=True)

def b64(folder, filename):
    p = os.path.join(folder, filename)
    if not os.path.exists(p):
        p = os.path.join(ASSETS_DIR, filename)
    if not os.path.exists(p): return ""
    with open(p, "rb") as f: data = f.read()
    mime = "image/jpeg" if filename.lower().endswith((".jpg", ".jpeg")) else "image/png"
    return f"data:{mime};base64,{base64.b64encode(data).decode('utf-8')}"

img_dash = b64(ZOOM_DIR, "ss_zoom_01_dashboard.png")
img_plans_tl = b64(ZOOM_DIR, "ss_zoom_02_plans_timeline.png")
img_plans_modal = b64(ZOOM_DIR, "ss_zoom_04_plans_modal.png")
img_plans_area = b64(ZOOM_DIR, "ss_zoom_03_plans_by_area.png")
img_parts_pn = b64(ZOOM_DIR, "ss_zoom_07_parts_pn.png")
img_parts_cust = b64(ZOOM_DIR, "ss_zoom_06_parts_cust.png")
img_units = b64(ZOOM_DIR, "ss_zoom_05_units_warranty.png")
img_mom = b64(ZOOM_DIR, "ss_zoom_08_mom.png")
img_master = b64(ZOOM_DIR, "ss_zoom_09_master_import.png")
"""

with open(v2_script_path, "w", encoding="utf-8") as f:
    f.write(part1)

print("Part 1 written successfully!")
