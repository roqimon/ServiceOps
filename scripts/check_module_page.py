with open(r"scripts\run_v1_now.py", "r", encoding="utf-8") as f:
    text = f.read()

# Print lines 400 to 550 to see how a module page is structured
lines = text.split("\n")
print(f"Total lines: {len(lines)}")
for i in range(len(lines)):
    if "TAMPILAN 1:" in lines[i] or "TAMPILAN 3:" in lines[i]:
        print(f"\n--- Found {lines[i].strip()} at line {i+1} ---")
        for j in range(max(0, i-5), min(len(lines), i+30)):
            print(f"{j+1}: {lines[j]}")
