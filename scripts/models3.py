import openpyxl
from collections import Counter

FILES = {
    "EXPORT": r"C:\Users\Workplus\Downloads\EXPORT.XLSX",
    "EXPORTPS": r"C:\Users\Workplus\Downloads\EXPORTPS.XLSX",
}
COLS = {
    "EXPORT":   {"model": 17, "sn": 24},
    "EXPORTPS": {"model": 12, "sn": 15},
}
def dstr(v):
    if v is None: return ''
    if hasattr(v,'strftime'): return v.strftime('%Y-%m-%d')
    s=str(v).strip(); return '' if s in ('','None') else s

# Model detail dari EXPORT (Material Description) dikelompokkan ke prefix merek
sn_model = {}
for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    c = COLS[tag]
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn: continue
        m = str(r[c['model']] or '').strip() if c['model'] < len(r) else ''
        sn_model.setdefault(sn, {})[tag] = m

print("=== DAFTAR MODEL DETAIL (dari EXPORT.XLSX, Material Description) ===")
det = Counter()
seen=set()
for sn,d in sn_model.items():
    if 'EXPORT' not in d: continue
    if sn in seen: continue
    seen.add(sn)
    det[d['EXPORT'] or '(kosong)'] += 1
print(f"Total model detail unik: {len(det)}\n")
for i,(m,n) in enumerate(sorted(det.items()),1):
    print(f"{i:3d}. {n:4d} unit  {m}")

print()
print("=== DAFTAR KODE MATGROUP/GRUP (dari EXPORTPS.XLSX) ===")
grp = Counter(); seen=set()
for sn,d in sn_model.items():
    if 'EXPORTPS' not in d: continue
    if sn in seen: continue
    seen.add(sn)
    grp[d['EXPORTPS'] or '(kosong)'] += 1
print(f"Total grup unik: {len(grp)}\n")
for i,(m,n) in enumerate(sorted(grp.items()),1):
    print(f"{i:3d}. {n:4d} unit  {m}")
