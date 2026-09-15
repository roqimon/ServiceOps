import time
import os
from playwright.sync_api import sync_playwright

OUT_DIR = r"D:\Apps\ServiceOps\docs_assets"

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

    page.goto("https://service-ops-ten.vercel.app/parts", wait_until="networkidle")
    time.sleep(2)

    page.locator("text='List per PN'").click()
    time.sleep(2)

    page.screenshot(path=os.path.join(OUT_DIR, "ss_06_parts_pn.png"))
    print("Saved ss_06_parts_pn.png successfully!")

    browser.close()
