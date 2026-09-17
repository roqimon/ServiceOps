import os, time
from playwright.sync_api import sync_playwright

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=r"C:\Program Files\Google\Chrome\Application\chrome.exe", headless=True)
    page = browser.new_page(viewport={"width": 1400, "height": 950}, device_scale_factor=1.5)
    page.add_init_script("""
        localStorage.setItem('serviceops:auth_token', 'editor');
        localStorage.setItem('serviceops:current_branch', 'PLB');
    """)
    page.goto("https://service-ops-ten.vercel.app/plans", wait_until="networkidle")
    time.sleep(2)
    edit_btn = page.locator("button:has-text('✏️')").first
    if edit_btn.count() > 0:
        edit_btn.click()
        time.sleep(1.5)
        # Target the modal box directly
        # Look for the modal dialog content container
        modals = page.locator("div.bg-white.rounded-xl, div.bg-white.rounded-2xl, div.bg-white.shadow-2xl, div[class*='max-w-']")
        print("Modals found:", modals.count())
        captured = False
        for i in range(modals.count()):
            box = modals.nth(i).bounding_box()
            if box and box['width'] > 400 and box['height'] > 300:
                modals.nth(i).screenshot(path=r"D:\Apps\ServiceOps\docs_assets\zoomed\ss_zoom_04_plans_modal.png")
                print(f"Captured modal element {i} with box {box}!")
                captured = True
                break
        if not captured:
            # Fallback to screenshot with good clip
            page.screenshot(path=r"D:\Apps\ServiceOps\docs_assets\zoomed\ss_zoom_04_plans_modal.png", clip={"x": 200, "y": 20, "width": 1000, "height": 880})
            print("Captured fallback modal clip!")
    browser.close()
print("Done modal capture!")
