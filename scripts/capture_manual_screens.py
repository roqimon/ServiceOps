import time
import os
from playwright.sync_api import sync_playwright

OUT_DIR = r"D:\Apps\ServiceOps\docs_assets"
os.makedirs(OUT_DIR, exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        headless=True
    )
    context = browser.new_context(viewport={"width": 1366, "height": 850})
    context.add_init_script("""
        localStorage.setItem('serviceops:auth_token', 'editor');
        localStorage.setItem('serviceops:current_branch', 'PLB');
    """)
    page = context.new_page()

    # 1. Dashboard Overview
    print("Capturing 01_Dashboard...")
    page.goto("https://service-ops-ten.vercel.app/", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_01_dashboard.png"))

    # 2. Plan Service Timeline
    print("Capturing 02_Plan_Timeline...")
    page.goto("https://service-ops-ten.vercel.app/plans", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_02_plans_timeline.png"))

    # 3. Plan Service Edit/Detail Modal
    print("Capturing 03_Plan_Modal...")
    edit_btn = page.query_selector("button:has-text('✏️'), button:has-text('Edit'), td:has-text('FD50AYT')")
    if edit_btn:
        edit_btn.click()
        time.sleep(1.5)
        page.screenshot(path=os.path.join(OUT_DIR, "ss_03_plans_modal.png"))
        # close modal
        close_btn = page.query_selector("button:has-text('Batal'), button:has-text('Tutup'), button:has-text('✕')")
        if close_btn:
            close_btn.click()
            time.sleep(1)

    # 4. Data Unit & Warranty Tracker
    print("Capturing 04_Units_Warranty...")
    page.goto("https://service-ops-ten.vercel.app/units", wait_until="networkidle")
    time.sleep(2)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_04_units_warranty.png"))

    # 5. Spare Parts - By Customer with Selection Checkbox & Bulk Edit bar
    print("Capturing 05_Parts_Customer...")
    page.goto("https://service-ops-ten.vercel.app/parts", wait_until="networkidle")
    time.sleep(2)
    cbs = page.query_selector_all("input[type='checkbox']")
    for cb in cbs[1:4]:
        try:
            cb.check()
        except Exception:
            pass
    time.sleep(1)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_05_parts_customer.png"))

    # 6. Spare Parts - Format By PN (List per PN)
    print("Capturing 06_Parts_PN...")
    list_pn_btn = page.query_selector("button:has-text('List per PN'), div:has-text('List per PN')")
    if list_pn_btn:
        list_pn_btn.click()
        time.sleep(1.5)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_06_parts_pn.png"))

    # 7. Master Data & SAP Import (Editor Mode unlocked!)
    print("Capturing 07_Master_Import...")
    page.goto("https://service-ops-ten.vercel.app/master", wait_until="networkidle")
    time.sleep(2)
    import_tab = page.query_selector("button:has-text('Import'), button:has-text('Unggah'), button:has-text('SAP')")
    if import_tab:
        import_tab.click()
        time.sleep(1.5)
    page.screenshot(path=os.path.join(OUT_DIR, "ss_07_master_import.png"))

    browser.close()
    print("All screenshots refreshed successfully with editor authentication!")
