"""Uji akar masalah: setelah app menyimpan ke cloud, apakah waTemplates PLB selamat?"""
import json
import time
import urllib.request
import urllib.error

env = dict(l.strip().split('=', 1) for l in open('D:/Apps/ServiceOps/.env', encoding='utf-8') if '=' in l)
KEY = env['VITE_SUPABASE_ANON_KEY']
U = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'


def get(path):
    r = urllib.request.Request(f"{U}/rest/v1/{path}", headers={'apikey': KEY, 'Authorization': f'Bearer {KEY}'})
    with urllib.request.urlopen(r, timeout=40) as x:
        return json.loads(x.read().decode())


def cek(label):
    d = get('branch_databases?select=data&branch_code=eq.PLB')[0]['data'] or {}
    wa = d.get('waTemplates')
    print(f"{label:<22} units={len(d.get('units') or []):<4} plans={len(d.get('servicePlans') or []):<4} "
          f"cust={len(d.get('customers') or []):<4} waTemplates={'ADA (' + str(len(wa)) + ' tpl)' if wa else 'HILANG!'}")
    return bool(wa)


from playwright.sync_api import sync_playwright

sebelum = cek('SEBELUM app dibuka')

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    # buka app, biarkan ia memuat + menyimpan ke cloud
    pg.goto('http://127.0.0.1:5174/', wait_until='domcontentloaded')
    time.sleep(12)
    # picu penyimpanan nyata: buka halaman yang memanggil save
    pg.goto('http://127.0.0.1:5174/settings', wait_until='domcontentloaded')
    time.sleep(8)
    b.close()

# tunggu sinkronisasi disk/cloud selesai
time.sleep(20)
sesudah = cek('SESUDAH app dipakai')

print()
if sebelum and sesudah:
    print('>>> LULUS: waTemplates SELAMAT melewati siklus simpan app')
else:
    print('>>> GAGAL: waTemplates terhapus lagi oleh save app')
