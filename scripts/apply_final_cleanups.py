import os

def update_file(filepath):
    print(f"Updating {filepath}...")
    with open(filepath, "r", encoding="utf-8") as f:
        c = f.read()
        
    # Replace Cover "6 Provinsi"
    c = c.replace("Wilayah Kerja 6 Provinsi", "Wilayah Operasional Cabang Palembang")
    
    # Replace Page 12 title
    c = c.replace("Keamanan PIN, &amp; FAQ", "Validasi (Done/TECO), &amp; FAQ")
    c = c.replace("Keamanan PIN, & FAQ", "Validasi (Done/TECO), & FAQ")
    
    # Replace PIN 1993 card
    old_pin_card = """    <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
      <div class="card-title" style="color: #d97706; font-size: 8.2pt; margin-bottom: 2px;">🔐 Keamanan Data PIN Cabang</div>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Mencegah modifikasi data tanpa sengaja dengan mode viewer default. Masukkan PIN resmi cabang: <code>1993</code> di menu Setting untuk membuka seluruh otoritas edit jadwal, zonasi area, ubah massal status part, dan impor SAP.
      </p>
    </div>"""
    
    new_teco_card = """    <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
      <div class="card-title" style="color: #047857; font-size: 8.2pt; margin-bottom: 2px;">✅ Validasi Pengerjaan &amp; Closing (Done/TECO)</div>
      <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
        Memastikan setiap pekerjaan servis fisik yang telah tuntas dilaksanakan oleh teknisi di site pelanggan segera divalidasi dengan status resmi (Done/TECO), menutup siklus administrasi pemeliharaan secara akuntabel dan tertib.
      </p>
    </div>"""
    
    if old_pin_card in c:
        c = c.replace(old_pin_card, new_teco_card)
        print("  ✅ Replaced PIN 1993 card with Validasi (Done/TECO) card")
    else:
        print("  ⚠️ Exact match for old_pin_card not found, using regex...")
        import re
        c = re.sub(
            r'<div class="card no-break"[^>]*>\s*<div class="card-title"[^>]*>.*?Keamanan Data PIN Cabang.*?</div>\s*<p[^>]*>.*?1993.*?</p>\s*</div>',
            new_teco_card,
            c,
            flags=re.DOTALL
        )
        print("  ✅ Regex replaced PIN card")
        
    # Replace Q3 "di 6 provinsi"
    c = c.replace("operasional cabang di 6 provinsi?", "operasional cabang Palembang?")
    
    with open(filepath, "w", encoding="utf-8") as f:
        f.write(c)
        
update_file("scripts/run_v1_now.py")
update_file("scripts/run_v2_exec.py")
