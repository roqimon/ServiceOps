"""
PULIHKAN cloud PLB dari snapshot GOOD (baca-lalu-tulis, satu upsert penuh).

Pengaman:
 1. Isi cloud PLB saat ini (yang rusak) disimpan dulu ke file lokal — tidak hilang.
 2. Sumber yang dipakai divalidasi & disalin ke file rescue bertanggal.
 3. waTemplates (template PRODUK) disisipkan agar chat WA sesuai template.
 4. Setelah tulis: baca balik + tampilkan jumlah unit/plan/customer sebagai bukti.
"""
import json
import os
import shutil
import urllib.request
import urllib.error
from datetime import datetime

ROOT = 'D:/Apps/ServiceOps'
SUMBER = f'{ROOT}/backups/incident_20260916/GOOD_db_PLB_666plans_143units.json'
STAMP = f"{datetime.now():%Y%m%d_%H%M%S}"

env = dict(l.strip().split('=', 1) for l in open(f'{ROOT}/.env', encoding='utf-8') if '=' in l)
KEY = env['VITE_SUPABASE_ANON_KEY']
U = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'
BRANCH = 'PLB'


def rest(method, path, body=None, prefer='return=representation'):
    h = {'apikey': KEY, 'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json'}
    if prefer:
        h['Prefer'] = prefer
    r = urllib.request.Request(f"{U}/rest/v1/{path}", method=method, headers=h,
                               data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(r, timeout=90) as x:
            t = x.read().decode()
            return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]


def ringkas(d):
    return (f"units={len(d.get('units') or [])} plans={len(d.get('servicePlans') or [])} "
            f"cust={len(d.get('customers') or [])} matrix={len(d.get('serviceMatrix') or [])} "
            f"parts={len(d.get('partRequirements') or [])} moms={len(d.get('moms') or [])} "
            f"momActions={len(d.get('momActions') or [])}")


# ---------- 1. simpan kondisi rusak (kalau nanti perlu diaudit) ----------
st, cur = rest('GET', f'branch_databases?select=data,total_units,total_plans&branch_code=eq.{BRANCH}')
rusak = (cur[0].get('data') if isinstance(cur, list) and cur else None) or {}
path_rusak = f'{ROOT}/backups/PLB_RUSAK_sebelum_pulih_{STAMP}.json'
json.dump(rusak, open(path_rusak, 'w', encoding='utf-8'), ensure_ascii=False)
print(f"[1] kondisi cloud rusak disimpan -> {os.path.basename(path_rusak)}  ({ringkas(rusak)})")

# ---------- 2. validasi sumber ----------
src = json.load(open(SUMBER, encoding='utf-8'))
assert isinstance(src, dict), 'sumber bukan objek DB'
for k in ('customers', 'units', 'servicePlans'):
    assert isinstance(src.get(k), list) and src[k], f'sumber tidak punya {k}'
print(f"[2] sumber GOOD valid -> {ringkas(src)}")

# template PRODUK (bukan karangan) — sesuai arahan: chat WA harus sesuai template
wa_tpl = json.load(open(f'{ROOT}/backups/PLB_watemplates_produk.json', encoding='utf-8'))
src['waTemplates'] = wa_tpl
print(f"[3] waTemplates disisipkan: {len(wa_tpl)} template produk -> {', '.join(wa_tpl)}")

path_rescue = f'{ROOT}/backups/PLB_SUMBER_pulih_{STAMP}.json'
shutil.copy(SUMBER, path_rescue)

print("\nTULIS ke cloud... (upsert penuh dengan merge-by-primary-key)")
now = datetime.utcnow().isoformat() + 'Z'
st, res = rest('POST', 'branch_databases', {
    'branch_code': BRANCH,
    'data': src,
    'total_units': len(src.get('units') or []),
    'total_plans': len(src.get('servicePlans') or []),
    'last_sync': now,
    'updated_at': now,
}, prefer='resolution=merge-duplicates,return=representation')
print(f"  status={st}  {str(res)[:150]}")

# ---------- 4. bukti: baca balik ----------
st2, after = rest('GET', f'branch_databases?select=data,total_units,total_plans,updated_at&branch_code=eq.{BRANCH}')
d2 = (after[0].get('data') if isinstance(after, list) and after else None) or {}
print(f"\n[4] BACA BALIK cloud {BRANCH}: {ringkas(d2)}")
print(f"    total_units kolom = {after[0].get('total_units') if after else '-'} | total_plans kolom = {after[0].get('total_plans') if after else '-'}")
print(f"    waTemplates = {'ADA' if d2.get('waTemplates') else 'tidak ada'}")
ok = (len(d2.get('units') or []) == len(src.get('units') or []) and
      len(d2.get('servicePlans') or []) == len(src.get('servicePlans') or []))
print(f"\n>>> PEMULIHAN: {'LULUS' if ok else 'TIDAK COCOK'}")
