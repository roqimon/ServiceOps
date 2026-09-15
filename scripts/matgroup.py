import openpyxl
from collections import Counter

FILES = {
    "EXPORT": r"C:\Users\Workplus\Downloads\EXPORT.XLSX",
    "EXPORTPS": r"C:\Users\Workplus\Downloads\EXPORTPS.XLSX",
}
# EXPORT: 18 = Material Group, 24 = Serial Number
# EXPORTPS: 12 = MatGroup, 15 = Serial Number
COLS = {
    "EXPORT":   {"mg": 18, "sn": 24, "model": 17},
    "EXPORTPS": {"mg": 12, "sn": 15, "model": 12},
}
def dstr(v):
    if v is None: return ''
    if hasattr(v,'strftime'): return v.strftime('%Y-%m-%d')
    s=str(v).strip(); return '' if s in ('','None') else s

allrows = {}
for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    allrows[tag] = rows

for tag, rows in allrows.items():
    c = COLS[tag]
    mg = Counter()
    seen = set()
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn or sn in seen: continue
        seen.add(sn)
        v = str(r[c['mg']] or '').strip() if c['mg'] < len(r) else ''
        mg[v or '(kosong)'] += 1
    print(f'===== MATGROUP {tag} ({len(mg)} grup) =====')
    for m, n in sorted(mg.items()):
        print(f'  {n:4d}  {m}')
    print()

# Gabungan matgroup + contoh model
print('===== PERBANDINGAN MATGROUP ANTAR FILE =====')
mg_by_file = {}
for tag, rows in allrows.items():
    c = COLS[tag]
    mg = Counter(); seen = set()
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn or sn in seen: continue
        seen.add(sn)
        v = str(r[c['mg']] or '').strip() if c['mg'] < len(r) else ''
        mg[v or '(kosong)'] += 1
    mg_by_file[tag] = mg
allmg = sorted(set(mg_by_file['EXPORT']) | set(mg_by_file['EXPORTPS']))
print(f"{'MATGROUP':20s} {'EXPORT':>8s} {'EXPORTPS':>9s}")
for m in allmg:
    print(f'{m:20s} {mg_by_file["EXPORT"].get(m,0):8d} {mg_by_file["EXPORTPS"].get(m,0):9d}')