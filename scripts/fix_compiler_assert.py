with open(r"scripts\compile_16pages.py", "r", encoding="utf-8") as f:
    code = f.read()

# Fix the assertion to check raw text before base64 replacement
old_check = """# Assert negative constraints
forbidden = [
    "suku cadang",
    "armada",
    "koli",
    "linimasa rencana",
    "bukan mekanik",
    "demineral",
    "seluruh cabang bina pertiwi",
    "Area Operasi Sumatera",
    "1993",
]

for term in forbidden:
    assert term.lower() not in full_html.lower(), f"❌ Found forbidden term: {term}"

print("✅ All negative assertions passed successfully!")"""

new_check = """# Assert negative constraints on text content
forbidden = [
    "suku cadang",
    "armada",
    "koli",
    "linimasa rencana",
    "bukan mekanik",
    "demineral",
    "seluruh cabang bina pertiwi",
    "Area Operasi Sumatera",
    "1993",
]

for pf in page_files:
    fpath = os.path.join(PAGES_DIR, pf)
    with open(fpath, "r", encoding="utf-8") as f:
        raw_page_text = f.read()
    for term in forbidden:
        assert term.lower() not in raw_page_text.lower(), f"❌ Found forbidden term '{term}' in {pf}"

print("✅ All negative assertions passed successfully across all 16 page templates!")"""

code = code.replace(old_check, new_check)

with open(r"scripts\compile_16pages.py", "w", encoding="utf-8") as f:
    f.write(code)

print("Updated compile_16pages.py successfully!")
