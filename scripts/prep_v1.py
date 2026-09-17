import re

with open(r"scripts\create_pdf_manual.py", "r", encoding="utf-8") as f:
    c = f.read()

# Replace outputs
c = c.replace("Buku_Panduan_ServiceOps_SPV_LIS.html", "Buku_Panduan_Versi1_Klasik.html")
c = c.replace("ServiceOps_Buku_Panduan_Operasional_SPV_LIS.pdf", "ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf")
c = c.replace("pdf_previews", "pdf_previews_v1")

# Remove SAP comparison box on Page 3
c = re.sub(r'<div class="card card-warning no-break"[^>]*>\s*<strong[^>]*>⚖️ KLARIFIKASI BATASAN SISTEM: SERVICEOPS VS\. SAP.*?</div>\s*</div>', '</div>', c, flags=re.DOTALL)

# Remove Q5 about SAP on Page 12
c = re.sub(r'<div class="card no-break"[^>]*>\s*<strong[^>]*>Q5: Apa perbedaan mendasar antara platform ServiceOps dan sistem SAP.*?</div>', '', c, flags=re.DOTALL)

# Remove op-block from module pages (the dense SAP correlation and checklist blocks)
c = re.sub(r'<div class="op-block no-break">.*?</div>\s*</div>\s*</div>', '', c, flags=re.DOTALL)

with open(r"scripts\build_v1.py", "w", encoding="utf-8") as f:
    f.write(c)

print("build_v1.py created successfully!")
