"""BACA-ONLY: bandingkan kondisi cloud PLB vs kandidat sumber pemulihan lokal."""
import json
import urllib.request
import urllib.error
import os

env = dict(l.strip().split('=', 1) for l in open('D:/Apps/ServiceOps/.env', encoding='utf-8') if '=' in l)
KEY = env['VITE_SUPABASE_ANON_KEY']
U = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'


def get(path):
    r = urllib.request.Request(f"{U}/rest/v1/{path}", headers={'apikey': KEY, 'Authorization': f'Bearer {KEY}'})
    try:
        with urllib.request.urlopen(r, timeout=40) as x:
            return json.loads(x.read().decode())
    except urllib.error.HTTPError as e:
        return {"__err": e.read().decode()[:200], "__code": e.code}


def ringkas(d):
    if not isinstance(d, dict):
        return 'BUKAN OBJEK'
    return (f"units={len(d.get('units') or []):<5} plans={len(d.get('servicePlans') or []):<5} "
            f"cust={len(d.get('customers') or []):<4} matrix={len(d.get('serviceMatrix') or []):<2} "
            f"waTpl={'ADA' if d.get('waTemplates') else 'tidak'}")


print("=== 1. CLOUD (semua cabang, ringkas) ===")
rows = get('branch_databases?select=branch_code,data,total_units,total_plans,updated_at')
if isinstance(rows, dict):
    print("  GAGAL:", rows)
else:
    for r in sorted(rows, key=lambda x: x['branch_code']):
        print(f"  {r['branch_code']:<4} {ringkas(r['data']):<58} updated={r['updated_at'][:19]}")

print("\n=== 2. KANDIDAT SUMBER PEMULIHAN (file lokal) ===")
kandidat = [
    'D:/Apps/ServiceOps/data/db_PLB.json',
    'D:/Apps/ServiceOps/data/db_PLB.json.bak',
    'D:/Apps/ServiceOps/data/db_PLB.json.pre_sync.bak',
    'D:/Apps/ServiceOps/backups/db_PLB_pre_auditfix_20260916_234250.json',
    'D:/Apps/ServiceOps/backups/daily/ServiceOps_Daily_PLB_2026-09-16.json',
    'D:/Apps/ServiceOps/backups/daily/ServiceOps_Daily_2026-09-16.json',
    'D:/Apps/ServiceOps/backups/daily/ServiceOps_Daily_PLB_2026-09-15.json',
]
for p in kandidat:
    if not os.path.exists(p):
        print(f"  (tidak ada) {p}")
        continue
    try:
        d = json.load(open(p, encoding='utf-8'))
        tgl = d.get('updatedAt', '-')[:19]
        print(f"  {os.path.basename(p):<52} {ringkas(d):<58} updatedAt={tgl}")
    except Exception as e:
        print(f"  GAGAL baca {p}: {e}")

print("\n=== 3. yang tersisa di cloud PLB sekarang ===")
plb = get('branch_databases?select=data&branch_code=eq.PLB')
if isinstance(plb, list) and plb:
    d = plb[0]['data'] or {}
    print("  keys:", sorted(d.keys()))
    print("  ", ringkas(d))
else:
    print("  ", plb)
