"""BACA-ONLY: bandingkan SEMUA kandidat snapshot PLB, pilih yang paling baru & terlengkap."""
import json
import os
import glob

KANDIDAT = []
KANDIDAT += glob.glob('D:/Apps/ServiceOps/data/db_PLB*.json*')
KANDIDAT += glob.glob('D:/Apps/ServiceOps/data/db.json')
KANDIDAT += glob.glob('D:/Apps/ServiceOps/backups/daily/*PLB*.json')
KANDIDAT += glob.glob('D:/Apps/ServiceOps/backups/intraday/checkpoint_PLB*.json')
KANDIDAT += glob.glob('D:/Apps/ServiceOps/backups/db_PLB*.json')
KANDIDAT += glob.glob('D:/Apps/ServiceOps/backups/incident_*/**/*.json', recursive=True)

baris = []
for p in sorted(set(KANDIDAT)):
    if not os.path.exists(p):
        continue
    try:
        d = json.load(open(p, encoding='utf-8'))
    except Exception as e:
        print(f"  GAGAL baca {os.path.basename(p)}: {e}")
        continue
    if not isinstance(d, dict):
        continue
    # hanya yang benar-benar berisi data PLB
    ma = d.get('momActions') or []
    baris.append({
        'file': p,
        'nama': os.path.basename(p),
        'mtime': os.path.getmtime(p),
        'units': len(d.get('units') or []),
        'plans': len(d.get('servicePlans') or []),
        'cust': len(d.get('customers') or []),
        'matrix': len(d.get('serviceMatrix') or []),
        'moms': len(d.get('moms') or []),
        'momAct': len(ma),
        'parts': len(d.get('partRequirements') or []),
        'updatedAt': (d.get('updatedAt') or d.get('exportedAt') or d.get('seededAt') or '')[:19],
    })

# yang punya plan (bukan file global/agregat kosong untuk PLB)
pk = [b for b in baris if b['plans'] > 0 and b['units'] > 0]
pk.sort(key=lambda b: b['mtime'], reverse=True)

print("=== KANDIDAT SNAPSHOT PLB (urut file terbaru) ===")
print(f"{'file':<52} {'units':>6} {'plans':>6} {'cust':>5} {'matrix':>6} {'momAct':>6} {'updatedAt':<20}")
for b in pk:
    print(f"{b['nama'][:52]:<52} {b['units']:>6} {b['plans']:>6} {b['cust']:>5} {b['matrix']:>6} {b['momAct']:>6} {b['updatedAt']:<20}")

if pk:
    print("\n>>> file paling baru (mtime):", pk[0]['nama'])
    print(">>> file dgn plan terbanyak  :", max(pk, key=lambda b: b['plans'])['nama'])
    print(">>> file dgn unit terbanyak  :", max(pk, key=lambda b: b['units'])['nama'])

# bandingkan tambahan: apakah snapshot terbaru kehilangan sesuatu?
if len(pk) >= 2:
    a = pk[0]
    print(f"\n=== apakah '{a['nama']}' kalah dari kandidat lain? ===")
    for b in pk[1:]:
        kurang = [k for k in ('units', 'plans', 'cust', 'matrix', 'momAct', 'parts') if b[k] > a[k]]
        if kurang:
            print(f"  {b['nama'][:46]:<46} lebih banyak di: {', '.join(f'{k}({b[k]}>{a[k]})' for k in kurang)}")
