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

def parse_date(v):
    if v is None: return None
    if hasattr(v, 'strftime'): return v
    s = str(v).strip()
    if not s or s == 'None': return None
    from datetime import datetime
    for fmt in ['%Y-%m-%d', '%Y-%m-%d %H:%M:%S', '%d/%m/%Y', '%m/%d/%Y']:
        try: return datetime.strptime(s, fmt)
        except: pass
    return None

all_rows = {}
for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    all_rows[tag] = rows

# Kumpulkan data per SN
sn_data = {}
for tag, rows in all_rows.items():
    c = MODEL_COLS[tag]
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn: continue
        if sn not in sn_data:
            sn_data[sn] = {}
        mdl = str(r[c['model']] or '').strip() if c['model'] < len(r) else ''
        wend = parse_date(r[c['wend']]) if c['wend'] < len(r) else None
        wstart = parse_date(r[c['wstart']]) if c['wstart'] < len(r) else None
        deliv = parse_date(r[c['deliv']]) if c['deliv'] < len(r) else None
        mg = str(r[c['matgroup']] or '').strip() if c['matgroup'] < len(r) else ''
        sn_data[sn][tag] = {'model': mdl, 'wend': wend, 'wstart': wstart, 'deliv': deliv, 'matgroup': mg}

# Analisis warranty
print("=== MODEL DENGAN WARRANTY < 1 TAHUN (atau tidak ada warranty) ===")
print()
no_warranty = []
short_warranty = []
for sn, data in sn_data.items():
    # Ambil warranty dari file mana pun yang ada
    wend = None
    wstart = None
    deliv = None
    model = ''
    for tag in ['EXPORTPS', 'EXPORT']:
        if tag in data:
            wend = data[tag]['wend'] or wend
            wstart = data[tag]['wstart'] or wstart
            deliv = data[tag]['deliv'] or deliv
            model = data[tag]['model'] or model
    if not wend:
        no_warranty.append((sn, model, wstart, deliv))
    elif wstart and deliv:
        days = (wend - wstart).days
        if days < 360:
            short_warranty.append((sn, model, wstart, wend, deliv, days))

print(f"Unit tanpa Warranty End Date: {len(no_warranty)}")
print(f"Unit dengan warranty < 1 tahun: {len(short_warranty)}")
print()

# Group by model
model_no_warranty = Counter()
for sn, model, ws, d in no_warranty:
    model_no_warranty[model or '(kosong)'] += 1
print("--- Model tanpa Warranty End ---")
for m, n in sorted(model_no_warranty.items()):
    print(f"  {n:4d}  {m}")

print()
model_short = Counter()
for sn, model, ws, we, d, days in short_warranty:
    model_short[model or '(kosong)'] += 1
print("--- Model dengan warranty < 1 tahun ---")
for m, n in sorted(model_short.items()):
    print(f"  {n:4d}  {m}")

print()
print("=== DETAIL WARRANTY < 1 TAHUN ===")
for sn, model, ws, we, d, days in sorted(short_warranty, key=lambda x: x[5]):
    print(f"  {sn:30s} {model:45s} deliv={d.date() if d else '?'} wstart={ws.date() if ws else '?'} wend={we.date() if we else '?'} ({days}d)")

print()
print("=== DETAIL TANPA WARRANTY END ===")
for sn, model, ws, d in sorted(no_warranty):
    print(f"  {sn:30s} {model:45s} deliv={d.date() if d else '?'} wstart={ws.date() if ws else '?'}")