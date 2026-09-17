"""
Pasang template WA PRODUK ke cloud PLB tanpa menghapus data lain.

Basis = data cloud PLB SAAT INI (baca-lalu-tulis). Data rusak disimpan ke file dulu.
Pakai POST + Prefer: resolution=merge-duplicates (upsert), bukan PATCH sebagian.
"""
import json
import os
import urllib.request
import urllib.error
from datetime import datetime, timezone

ROOT = 'D:/Apps/ServiceOps'
STAMP = f"{datetime.now():%Y%m%d_%H%M%S}"
BRANCH = 'PLB'

env = dict(l.strip().split('=', 1) for l in open(f'{ROOT}/.env', encoding='utf-8') if '=' in l)
KEY = env['VITE_SUPABASE_ANON_KEY']
U = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'


def rest(method, path, body=None, extra=None):
    h = {'apikey': KEY, 'Authorization': f'Bearer {KEY}', 'Content-Type': 'application/json'}
    if extra:
        h.update(extra)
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
            f"cust={len(d.get('customers') or [])} parts={len(d.get('partRequirements') or [])} "
            f"matrix={len(d.get('serviceMatrix') or [])} waTpl={'ADA' if d.get('waTemplates') else 'tidak'}")


# 1. basis = kondisi cloud sekarang
st, cur = rest('GET', f'branch_databases?select=data&branch_code=eq.{BRANCH}')
data = (cur[0].get('data') if isinstance(cur, list) and cur else None) or {}
print(f"[1] basis cloud {BRANCH} sekarang: {ringkas(data)}")
json.dump(data, open(f'{ROOT}/backups/PLB_basis_{STAMP}.json', 'w', encoding='utf-8'), ensure_ascii=False)
print(f"    salinan disimpan -> PLB_basis_{STAMP}.json")

# 2. sisipkan template PRODUK
wa = json.load(open(f'{ROOT}/backups/PLB_watemplates_produk.json', encoding='utf-8'))
data['waTemplates'] = wa
print(f"[2] waTemplates disisipkan ({len(wa)}): {', '.join(wa)}")

# 3. upsert penuh (merge-by-PK)
now = datetime.now(timezone.utc).isoformat()
st, res = rest('POST', 'branch_databases', {
    'branch_code': BRANCH,
    'data': data,
    'total_units': len(data.get('units') or []),
    'total_plans': len(data.get('servicePlans') or []),
    'last_sync': now,
    'updated_at': now,
}, extra={'Prefer': 'resolution=merge-duplicates,return=representation'})
print(f"\n[3] upsert -> status={st} {str(res)[:120]}")

# 4. bukti baca balik
st, after = rest('GET', f'branch_databases?select=data,total_units,total_plans&branch_code=eq.{BRANCH}')
d = (after[0].get('data') if isinstance(after, list) and after else None) or {}
print(f"[4] BACA BALIK: {ringkas(d)}")
print(f"    kolom total_units={after[0].get('total_units') if after else '-'} total_plans={after[0].get('total_plans') if after else '-'}")
wa_ok = d.get('waTemplates') and all(d['waTemplates'].get(k) == v for k, v in wa.items())
data_ok = (len(d.get('units') or []) == len(data.get('units') or []) and
           len(d.get('servicePlans') or []) == len(data.get('servicePlans') or []))
print(f"\n>>> data utuh   : {'LULUS' if data_ok else 'GAGAL'}")
print(f">>> template WA : {'LULUS' if wa_ok else 'GAGAL'}")
