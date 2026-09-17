import pymupdf

def test_pdf(path, label):
    print(f"\n==========================================")
    print(f"TESTING {label}: {path}")
    print(f"==========================================")
    doc = pymupdf.open(path)
    print(f"Total Pages: {len(doc)}")
    assert len(doc) == 12, f"Expected 12 pages, got {len(doc)}"
    
    full_text = ""
    for i, p in enumerate(doc):
        full_text += f"\n--- PAGE {i+1} ---\n" + p.get_text()
        
    forbidden = [
        "suku cadang",
        "armada",
        "koli",
        "linimasa rencana",
        "bukan mekanik",
        "demineral",
        "seluruh cabang bina pertiwi",
        "Area Operasi Sumatera",
    ]
    
    for f in forbidden:
        if f.lower() in full_text.lower():
            print(f"❌ FAIL: Found forbidden word '{f}' in {label}!")
        else:
            print(f"✅ PASS: Clean of '{f}'")
            
    # Check positive requirements
    if "(done/teco)" in full_text.lower() or "done/teco" in full_text.lower():
        print("✅ PASS: (Done/TECO) present")
    else:
        print("⚠️ WARNING: (Done/TECO) not found")
        
    if "business consultant" in full_text.lower():
        print("✅ PASS: Business Consultant (BC) present")
    else:
        print("⚠️ WARNING: Business Consultant (BC) not found")
        
    if "cabang palembang" in full_text.lower():
        print("✅ PASS: PT Bina Pertiwi Cabang Palembang present")
    else:
        print("⚠️ WARNING: Cabang Palembang not found")
        
    sap_lines = [l.strip() for l in full_text.split("\n") if "sap" in l.lower()]
    print(f"SAP references ({len(sap_lines)} lines):")
    for sl in sap_lines:
        print("  -", sl)

test_pdf("D:/Apps/ServiceOps/ServiceOps_Buku_Panduan_Operasional_Versi1_Klasik.pdf", "VERSI 1 (KLASIK)")
test_pdf("D:/Apps/ServiceOps/ServiceOps_Buku_Panduan_Operasional_Versi2_ExecutiveZoom.pdf", "VERSI 2 (EXECUTIVE ZOOM)")
