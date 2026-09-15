import openpyxl
from collections import Counter
from datetime import datetime

FILES = {
    "EXPORT": r"C:\Users\Workplus\Downloads\EXPORT.XLSX",
    "EXPORTPS": r"C:\Users\Workplus\Downloads\EXPORTPS.XLSX",
}

# Kolom berdasarkan header sebenarnya:
# EXPORT  : 17=Material Description, 18=Material Group, 24=Serial Number, 22=Warranty Start, 23=Warranty End, 5=Delivery Date
# EXPORTPS: 12=Description Unit,     12=MatGroup,       15=Serial Number, 46=Warranty Start, 47=Warranty End, 18=Delivery Date
COLS = {
    "EXPORT":   {"model": 17, "matgroup": 18, "sn": 24, "wstart": 22, "wend": 23, "deliv": 5},
    "EXPORTPS": {"model": 12, "matgroup": 12, "sn": 15, "wstart": 46, "wend": 47, "deliv": 18},
}

def dstr(v):
    if v is None: return ''
    if hasattr(v, 'strftime'): return v.strftime('%Y-%m-%d')
    s = str(v).strip()
    return s if s and s != 'None' else ''

def pdate(v):
    if v is None: return None
    if hasattr(v, 'strftime'): return v
    s = str(v).strip()
    if not s or s == 'None': return None
    for fmt in ['%Y-%m-%d', '%Y-%m-%d %H:%M:%S', '%d/%m/%Y', '%m/%d/%Y']:
        try: return datetime.strptime(s, fmt)
        except: pass
    return None

sn_data = {}
for tag, path in FILES.items():
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb[wb.sheetnames[0]]
    rows = list(ws.iter_rows(values_only=True))
    c = COLS[tag]
    for r in rows[1:]:
        if not r: continue
        sn = dstr(r[c['sn']]) if c['sn'] < len(r) else ''
        if not sn: continue
        sn_data.setdefault(sn, {})[tag] = {
            'model': str(r[c['model']] or '').strip() if c['model'] < len(r) else '',
            'wstart': pdate(r[c['wstart']]) if c['wstart'] < len(r) else None,
            'wend': pdate(r[c['wend']]) if c['wend'] < len(r) else None,
            'deliv': pdate(r[c['deliv']]) if c['deliv'] < len(r) else None,
        }

# Model unik per file
for tag in FILES:
    models = Counter()
    seen = set()
    for sn, d in sn_data.items():
        if tag not in d: continue
        if sn in seen: continue
        seen.add(sn)
        models[d[tag]['model'] or '(kosong)'] += 1
    print(f'### MODEL UNIK {tag}: {len(models)}')
    for m, n in sorted(models.items()):
        print(f'  {n:4d}  {m}')
    print()

# Gabungan
combined = Counter()
for sn, d in sn_data.items():
    mdl = ''
    for tag in ['EXPORTPS', 'EXPORT']:
        if tag in d and d[tag]['model']:
            mdl = d[tag]['model']; break
    combined[mdl or '(kosong)'] += 1
print(f'### TOTAL MODEL UNIK GABUNGAN: {len(combined)}  (total SN unik: {len(sn_data)})')
for m, n in sorted(combined.items()):
    print(f'  {n:4d}  {m}')

# Warranty
print()
print('=== WARRANTY ANALYSIS ===')
no_wend, short, ok = [], [], []
for sn, d in sn_data.items():
    mdl = ''; ws_ = None; we_ = None; dv_ = None
    for tag in ['EXPORTPS', 'EXPORT']:
        if tag in d:
            mdl = d[tag]['model'] or mdl
            ws_ = d[tag]['wstart'] or ws_
            we_ = d[tag]['wend'] or we_
            dv_ = d[tag]['deliv'] or dv_
    if not we_:
        no_wend.append((sn, mdl, ws_, dv_))
    else:
        base = ws_ or dv_
        if base:
            days = (we_ - base).days
            (short if days < 360 else ok).append((sn, mdl, base, we_, days))
        else:
            ok.append((sn, mdl, ws_, we_, None))

print(f'Warranty normal (>=360 hari): {len(ok)}')
print(f'Warranty < 1 tahun         : {len(short)}')
print(f'Tanpa Warranty End Date    : {len(no_wend)}')
print()

if short:
    print('--- DETAIL WARRANTY < 1 TAHUN ---')
    m = Counter()
    for sn, mdl, base, we, days in sorted(short, key=lambda x: x[4]):
        print(f'  {sn:30s} {mdl[:42]:42s} start={base.date()} end={we.date()} ({days}d)')
        m[mdl] += 1
    print()
    print('--- MODEL DENGAN WARRANTY < 1 TAHUN ---')
    for k, v in sorted(m.items()):
        print(f'  {v:4d}  {k}')

print()
print('--- MODEL TANPA WARRANTY END ---')
m2 = Counter()
for sn, mdl, ws_, dv_ in no_wend:
    m2[mdl or '(kosong)'] += 1
for k, v in sorted(m2.items()):
    print(f'  {v:4d}  {k}')
