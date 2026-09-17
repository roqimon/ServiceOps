from playwright.sync_api import sync_playwright
import time
import os

chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
out_path = r"D:\Apps\ServiceOps\docs_assets\ss_02_plans_by_area.png"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome_path)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    print("Navigating to https://service-ops-ten.vercel.app/plans ...")
    page.goto("https://service-ops-ten.vercel.app/plans", wait_until="networkidle")
    time.sleep(2)
    
    # Try finding By Area button or tab
    btn = page.get_by_text("By Area")
    if btn.count() > 0:
        print("Found 'By Area' button, clicking...")
        btn.first.click()
        time.sleep(2)
    else:
        print("'By Area' button not found directly, checking buttons...")
        buttons = page.locator("button").all_text_contents()
        print("Buttons found:", buttons)

    page.screenshot(path=out_path)
    print(f"Screenshot saved to: {out_path}")
    browser.close()
