import openpyxl, sys
from collections import defaultdict

FILES = {
    "EXPORTPS": r"C:\Users\Workplus\Downloads\EXPORTPS.XLSX",
    "COPY_PERF": r"C:\Users\Workplus\Downloads\Copy of _Performance Monitoring_FGCPS_update 11 08.xlsx",
    "PLB_PERF": r"C:\Users\Workplus\Downloads\PLB_Performance Monitoring_FGC&PS_update31.08.2026.XLSX",
}

def norm(v):
    if v is None: return ""
    s = str(v).strip()
    if s.endswith(" 00:00:00"): s = s[:-9]
    return s.upper()

def dnorm(v):
    if v is None: return ""
    s = str(v).strip()
    if s.endswith(" 00:00:00"): s = s[:-9]
    return s

def read_sap_rows(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    out = {}
    for name in wb.sheetnames:
        ln = name.lower()
        if any(k in ln for k in ["reason","achiev","summary","ringkasan","grafik","chart","pivot","dashboard"]): continue
        ws = wb[name]
        rows = list(ws.iter_rows(values_only=True))
        if not rows: continue
        # cari header row: ada 'serial number'
        hidx = -1
        for i, r in enumerate(rows[:25]):
            if not r: continue
            cells = [norm(c) for c in r]
            if any(c in ("SERIAL NUMBER","SERIAL","SN") for c in cells): hidx = i; break
        if hidx < 0: continue
        hdr = [norm(c) for c in rows[hidx]]
        def col(*names):
            for n in names:
                for i,c in enumerate(hdr):
                    if c == n: return i
            for n in names:
                for i,c in enumerate(hdr):
                    if n in c: return i
            return -1
        si = col("SERIAL NUMBER","SERIAL","SN")
        out[name] = {"hidx": hidx, "hdr": hdr, "rows": rows[hidx+1:], "si": si}
    return out

DATA = {}
for tag, p in FILES.items():
    sheets = read_sap_rows(p)
    for sname, meta in sheets.items():
        hdr = meta["hdr"]; si = meta["si"]
        def col(*names):
            for n in names:
                for i,c in enumerate(hdr):
                    if c == n: return i
            for n in names:
                for i,c in enumerate(hdr):
                    if n in c: return i
            return -1
        ci = {
            "delivery_date": col("DELIVERY DATE","TGL DELIVERY","TANGGAL DELIVERY"),
            "customer": col("CUSTOMER NAME","CUSTOMER","PELANGGAN"),
            "material": col("MATERIAL DESCRIPTION","DESKRIPSI UNIT","MODEL"),
            "serial": si,
            "ps1_plan": col("PLAN PS1 DATE","PS1 PLAN DATE","PLAN PS 1"),
            "ps1_act": col("ACTUAL PS1 DATE","PS1 COMPLETION DATE"),
            "ps2_plan": col("PLAN PS2 DATE","PS2 PLAN DATE","PLAN PS 2"),
            "ps2_act": col("ACTUAL PS2 DATE","PS2 COMPLETION DATE"),
            "ps3_plan": col("PLAN PS3 DATE","PS3 PLAN DATE","PLAN PS 3"),
            "ps3_act": col("ACTUAL PS3 DATE","PS3 COMPLETION DATE"),
        }
        key = sname + " :: " + tag
        DATA[key] = {"idx": ci, "rows": meta["rows"], "path": p, "hidx": meta["hidx"]}

for key, d in DATA.items():
    print("="*90)
    print(key, "| headerRow 0-idx:", d["hidx"], "| cols:", {k:v for k,v in d["idx"].items()})
    # sample 3 rows
    n = 0
    for r in d["rows"]:
        sn = d["idx"]["serial"]
        if sn < 0 or sn >= len(r): continue
        s = dnorm(r[sn])
        if not s: continue
        print("  SN:", s, "| Deliv:", dnorm(r[d["idx"]["delivery_date"]]), "| PS1 plan:", dnorm(r[d["idx"]["ps1_plan"]]), "| PS1 act:", dnorm(r[d["idx"]["ps1_act"]]))
        n += 1
        if n >= 3: break
