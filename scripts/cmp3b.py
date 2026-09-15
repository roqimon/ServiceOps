import openpyxl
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

def load(path):
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    recs = []
    for name in wb.sheetnames:
        ln = name.lower()
        if any(k in ln for k in ["reason","achiev","summary","ringkasan","grafik","chart","pivot","dashboard","pending"]): continue
        ws = wb[name]
        rows = list(ws.iter_rows(values_only=True))
        if not rows: continue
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
        ci = {
            "delivery_date": col("DELIVERY DATE","TGL DELIVERY"),
            "customer": col("CUSTOMER NAME","CUSTOMER"),
            "material": col("MATERIAL DESCRIPTION","DESKRIPSI UNIT"),
            "plant": col("PLANT","CABANG"),
            "ps1_plan": col("PLAN PS1 DATE","PS1 PLAN DATE"),
            "ps1_act": col("ACTUAL PS1 DATE","PS1 COMPLETION DATE"),
            "ps2_plan": col("PLAN PS2 DATE","PS2 PLAN DATE"),
            "ps2_act": col("ACTUAL PS2 DATE","PS2 COMPLETION DATE"),
            "ps3_plan": col("PLAN PS3 DATE","PS3 PLAN DATE"),
            "ps3_act": col("ACTUAL PS3 DATE","PS3 COMPLETION DATE"),
        }
        for r in rows[hidx+1:]:
            if not r or si < 0 or si >= len(r): continue
            sn = norm(r[si])
            if not sn: continue
            if sn in ("SERIAL","SERIAL NUMBER","SN","TOTAL","GRAND TOTAL"): continue
            g = lambda k: dnorm(r[ci[k]]) if ci[k] >= 0 and ci[k] < len(r) else ""
            recs.append({
                "sn": sn, "sheet": name,
                "delivery": g("delivery_date"), "customer": g("customer"),
                "material": g("material"), "plant": g("plant"),
                "ps1_plan": g("ps1_plan"), "ps1_act": g("ps1_act"),
                "ps2_plan": g("ps2_plan"), "ps2_act": g("ps2_act"),
                "ps3_plan": g("ps3_plan"), "ps3_act": g("ps3_act"),
            })
    return recs

D = {tag: load(p) for tag, p in FILES.items()}
for tag, recs in D.items():
    print(tag, "rows:", len(recs), "| unique SN:", len(set(r["sn"] for r in recs)))

idx = {tag: {} for tag in D}
for tag, recs in D.items():
    for r in recs:
        idx[tag].setdefault(r["sn"], []).append(r)

sn_e = set(idx["EXPORTPS"]); sn_c = set(idx["COPY_PERF"]); sn_p = set(idx["PLB_PERF"])
print()
print("EXPORTPS SN:", len(sn_e))
print("COPY_PERF SN:", len(sn_c))
print("PLB_PERF SN:", len(sn_p))
print()
print("Overlap EXPORTPS & COPY_PERF:", len(sn_e & sn_c))
print("Overlap EXPORTPS & PLB_PERF:", len(sn_e & sn_p))
print("Overlap COPY_PERF & PLB_PERF:", len(sn_c & sn_p))
print("Overlap all 3:", len(sn_e & sn_c & sn_p))
print()
print("Hanya EXPORTPS:", len(sn_e - sn_c - sn_p))
print("Hanya COPY_PERF:", len(sn_c - sn_e - sn_p))
print("Hanya PLB_PERF:", len(sn_p - sn_e - sn_c))

# Bandingkan nilai untuk SN yang ada di ketiga file
common = sorted(sn_e & sn_c & sn_p)
print()
print("="*100)
print("SN ADA DI 3 FILE:", len(common))
FIELDS = ["delivery","ps1_plan","ps1_act","ps2_plan","ps2_act","ps3_plan","ps3_act"]
diffs = defaultdict(int)
samples = []
for sn in common:
    a = idx["EXPORTPS"][sn][0]
    b = idx["COPY_PERF"][sn][0]
    c = idx["PLB_PERF"][sn][0]
    for f in FIELDS:
        va, vb, vc = a[f], b[f], c[f]
        if not (va == vb == vc):
            diffs[f] += 1
            if len(samples) < 25:
                samples.append((sn, f, va, vb, vc))
print("Jumlah SN yang nilainya BEDA per field:")
for f in FIELDS:
    print(f"  {f:10s}: {diffs[f]}")
print()
for s in samples:
    print("  DIFF SN=%s field=%s | EXPORTPS=%s | COPY_PERF=%s | PLB_PERF=%s" % s)
