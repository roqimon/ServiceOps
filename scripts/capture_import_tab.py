import os, time
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True)
    page = browser.new_page(viewport={"width": 1400, "height": 900}, device_scale_factor=1.5)
    page.add_init_script("""
        localStorage.setItem('serviceops:auth_token', 'editor');
        localStorage.setItem('serviceops:current_branch', 'PLB');
        localStorage.setItem('serviceops:sidebar', '1');
    """)
    page.goto("https://service-ops-ten.vercel.app/master", wait_until="networkidle")
    time.sleep(2)
    tab_import = page.locator("button:has-text('Import/Export'), div:has-text('Import/Export')").first
    if tab_import.count() > 0:
        tab_import.click()
        time.sleep(1.5)
    page.screenshot(path=r"D:\Apps\ServiceOps\docs_assets\zoomed\ss_zoom_09_master_import.png", clip={"x": 56, "y": 0, "width": 1344, "height": 860})
    browser.close()
print("Captured Import/Export tab!")
