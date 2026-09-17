import re

three_cards = """    <div class="grid-3" style="margin-bottom: 4px;">
      <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
        <div class="card-title" style="color: #2563eb; font-size: 8.2pt; margin-bottom: 2px;">🔄 Reschedule Adaptif</div>
        <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
          Pergeseran tanggal karena cuaca, akses site, atau permit <strong>sangat aman</strong>. Logistik mengelola stok secara agregat bulanan melalui <em>List per PN</em>, sehingga fisik part tetap aman di gudang dan dialokasikan ulang saat evaluasi mingguan.
        </p>
      </div>
      <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
        <div class="card-title" style="color: #0284c7; font-size: 8.2pt; margin-bottom: 2px;">💬 Otomasi WhatsApp Terpadu</div>
        <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
          Mendukung 2 mode eksekusi: <strong>Mode 1-Klik Siap Kirim (On-Demand)</strong> untuk konfirmasi kasuistis cepat, dan <strong>Mode Otomasi Terjadwal</strong> untuk dispatch notifikasi H-7 &amp; alert H-30 tanpa beban pengetikan manual.
        </p>
      </div>
      <div class="card no-break" style="margin-bottom: 0; padding: 4.5px 7px;">
        <div class="card-title" style="color: #047857; font-size: 8.2pt; margin-bottom: 2px;">✅ Validasi Pengerjaan &amp; Closing (Done/TECO)</div>
        <p style="font-size: 7.3pt; color: #334155; margin: 0; line-height: 1.34; text-align: justify;">
          Memastikan setiap pekerjaan servis fisik yang telah tuntas dilaksanakan oleh teknisi di site pelanggan segera divalidasi dengan status resmi (Done/TECO), menutup siklus administrasi pemeliharaan secara akuntabel dan tertib.
        </p>
      </div>
    </div>"""

for fpath in ["scripts/run_v1_now.py", "scripts/run_v2_exec.py"]:
    with open(fpath, "r", encoding="utf-8") as f:
        content = f.read()
    
    # Replace the single card grid with the three cards grid
    pattern = r'<div class="grid-3" style="margin-bottom: 4px;">\s*<div class="card no-break".*?</div>\s*</div>'
    content = re.sub(pattern, three_cards, content, flags=re.DOTALL)
    
    with open(fpath, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"Fixed grid-3 in {fpath}")

