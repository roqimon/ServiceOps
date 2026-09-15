import openpyxl
from collections import Counter

FILES = {
    "EXPORT": r"C:\Users\Workplus\Downloads\EXPORT.XLSX",
    "EXPORTPS": r"C:\Users\Workplus\Downloads\EXPORTPS.XLSX",
}

for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    print(f'===== {tag} =====')
    hits = 0
    for i, r in enumerate(rows):
        s = ' | '.join(str(x) for x in r if x is not None)
        if 'AUTOLUBE' in s.upper().replace(' ', '') or 'AUTO LUBE' in s.upper():
            print(f'  row {i+1}: {s[:400]}')
            hits += 1
    print(f'  hits: {hits}')
    print()

# Cari semua nilai unik kolom model di kedua file untuk melihat apakah ada yang mengandung AUTO
for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    print(f'===== UNIQUE VALUES mengandung "AUTO" atau "LUBE" di {tag} =====')
    vals = Counter()
    for r in rows:
        for v in r:
            if v is None: continue
            sv = str(v).strip()
            if 'AUTO' in sv.upper() or 'LUBE' in sv.upper():
                vals[sv] += 1
    for v, n in sorted(vals.items()):
        print(f'  {n:4d}  {v}')
    print()
