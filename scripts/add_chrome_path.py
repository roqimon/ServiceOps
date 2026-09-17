with open(r"scripts\compile_16pages.py", "r", encoding="utf-8") as f:
    code = f.read()

old_launch = """print("Rendering 16-page PDF with Playwright...")
with sync_playwright() as p:
    browser = p.chromium.launch()"""

new_launch = """print("Rendering 16-page PDF with Playwright...")
chrome_path = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
with sync_playwright() as p:
    if os.path.exists(chrome_path):
        browser = p.chromium.launch(executable_path=chrome_path)
    else:
        browser = p.chromium.launch()"""

code = code.replace(old_launch, new_launch)

with open(r"scripts\compile_16pages.py", "w", encoding="utf-8") as f:
    f.write(code)

print("Added chrome_path to compile_16pages.py!")
