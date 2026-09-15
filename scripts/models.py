import openpyxl
from collections import Counter, defaultdict

FILES = {
    "EXPORT": r"C:\Users\Workplus\Downloads\EXPORT.XLSX",
    "EXPORTPS": r"C:\Users\Workplus\Downloads\EXPORTPS.XLSX",
}

MODEL_COLS = {
    "EXPORT": {"model": 17, "sn": 24, "wstart": 22, "wend": 23, "deliv": 5, "matgroup": 18},
    "EXPORTPS": {"model": 12, "sn": 15, "wstart": 46, "wend": 47, "deliv": 18, "matgroup": 12},
}

def dstr(v):
    if v is None: return ''
    if hasattr(v, 'strftime'): return v.strftime('%Y-%m-%d')
    s = str(v).strip()
    return s if s and s != 'None' else ''

all_rows = {}
for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    all_rows[tag] = rows
    print(f'== {tag}: {len(rows)-1} baris')

for tag, rows in all_rows.items():
    c = MODEL_COLS[tag]
    models = Counter()
    seen = set()
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn or sn in seen: continue
        seen.add(sn)
        mdl = str(r[c['model']] or '').strip() if c['model'] < len(r) else ''
        models[mdl or '(kosong)'] += 1
    print(f'\n### MODEL UNIK {tag}: {len(models)}')

# Gabung model dari kedua file
combined = Counter()
for tag, rows in all_rows.items():
    c = MODEL_COLS[tag]
    seen = set()
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn or sn in seen: continue
        seen.add(sn)
        mdl = str(r[c['model']] or '').strip() if c['model'] < len(r) else ''
        combined[mdl or '(kosong)'] += 1
print(f'\n### TOTAL MODEL UNIK (gabungan): {len(combined)}')
for m, n in sorted(combined.items()):
    print(f'  {n:4d}  {m}')
