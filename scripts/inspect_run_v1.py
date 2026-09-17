import re

with open(r"scripts\run_v1_now.py", "r", encoding="utf-8") as f:
    text = f.read()

matches = re.findall(r'<img\s+src="\{([^}]+)\}"', text)
print("Image placeholders in run_v1_now.py:", matches)

titles = re.findall(r'<h2>([^<]+)</h2>', text)
print("Page titles in run_v1_now.py:")
for i, t in enumerate(titles):
    print(f"  P{i+2}: {t}")
