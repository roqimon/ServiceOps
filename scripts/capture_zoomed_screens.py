import os
import time
from playwright.sync_api import sync_playwright

OUT_DIR = r"D:\Apps\ServiceOps\docs_assets\zoomed"
os.makedirs(OUT_DIR, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        headless=True
    )
    # 1.5x device_scale_factor creates crisp Retina/print-quality images
    context = browser.new_context(
        viewport={"width": 1400, "height": 900},
        device_scale_factor=1.5
    )
    context.add_init_script("""
        localStorage.setItem('serviceops:auth_token', 'editor');
        localStorage.setItem('serviceops:current_branch', 'PLB');
        localStorage.setItem('serviceops:sidebar', '1'); // collapse sidebar
    """)
    page = context.new_page()

    # 1. Dashboard Focus (KPI, Pipeline, Health, Urgent Alerts)
    print("1. Dashboard...")
    page.goto("https://service-ops-ten.vercel.app/", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_01_dashboard.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 2. Plans Timeline
    print("2. Plans Timeline...")
    page.goto("https://service-ops-ten.vercel.app/plans", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_02_plans_timeline.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 3. Plans By Area (Real 12 Zonal Clusters)
    print("3. Plans By Area...")
    btn_area = page.get_by_text("By Area")
    if btn_area.count() > 0:
        btn_area.first.click()
        time.sleep(1.5)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_03_plans_by_area.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 4. Plan Modal Detail (Focused on dialog)
    print("4. Plan Modal...")
    btn_timeline = page.get_by_text("By Timeline")
    if btn_timeline.count() > 0:
        btn_timeline.first.click()
        time.sleep(1)
    edit_btns = page.locator("button:has-text('✏️'), button:has-text('Edit')")
    if edit_btns.count() > 0:
        edit_btns.first.click()
        time.sleep(1.5)
        page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_04_plans_modal.png"), clip={"x": 280, "y": 30, "width": 840, "height": 840})
        page.keyboard.press("Escape")
        time.sleep(0.8)

    # 5. Units Warranty Tracker
    print("5. Units...")
    page.goto("https://service-ops-ten.vercel.app/units", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_05_units_warranty.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 6. Parts List per Cust (with Selection Checkboxes)
    print("6. Parts Cust...")
    page.goto("https://service-ops-ten.vercel.app/parts", wait_until="networkidle")
    time.sleep(2)
    cbs = page.locator("input[type='checkbox']")
    cb_count = cbs.count()
    if cb_count > 3:
        for idx in range(1, 4):
            try:
                cbs.nth(idx).check()
            except Exception:
                pass
    time.sleep(1)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_06_parts_cust.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 7. Parts List per PN
    print("7. Parts PN...")
    btn_pn = page.get_by_text("List per PN")
    if btn_pn.count() > 0:
        btn_pn.first.click()
        time.sleep(1.5)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_07_parts_pn.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 8. MOM
    print("8. MOM...")
    page.goto("https://service-ops-ten.vercel.app/mom", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_08_mom.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    # 9. Master / Import
    print("9. Master Import...")
    page.goto("https://service-ops-ten.vercel.app/master", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_zoom_09_master_import.png"), clip={"x": 56, "y": 0, "width": 1344, "height": 860})

    browser.close()

print("All 9 zoomed screenshots successfully captured!")
