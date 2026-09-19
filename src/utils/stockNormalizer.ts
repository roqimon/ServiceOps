import type { SearchQueryItem } from '../types/stock'

/**
 * Utilitas untuk membersihkan dan menormalkan nomor part (khas SAP & katalog).
 */
export function normalizePartNumber(raw: string): string {
  if (!raw) return ''
  let s = String(raw).trim().toUpperCase()
  // Hapus karakter pemisah umum seperti spasi di dalam, tab, dash, slash, dot
  s = s.replace(/[\s\-_./]/g, '')
  return s
}

/**
 * Normalisasi versi strict tanpa leading zero untuk dual-matching SAP
 */
export function stripLeadingZeros(s: string): string {
  return s.replace(/^0+/, '')
}

/**
 * Format angka ke locale Indonesia (misal: 1.250)
 */
export function fmtNumber(num: number): string {
  return new Intl.NumberFormat('id-ID').format(num)
}

/**
 * Ekstrak nomor part pengganti / ITC / OLD dari teks deskripsi SAP
 * Contoh: "[OS]HYDRAULIC FILTER (OLD HHTA0-37710)" -> ["HHTA0-37710"]
 * Contoh: "[OS]BOLT,SEMS (ITC 01754-50612)" -> ["01754-50612"]
 */
export function extractItcPartNumbers(description: string): string[] {
  if (!description) return []
  const matches = description.match(/(?:ITC|OLD|OLD\s*P\/?N|SUB(?:STITUTE)?)\s*[:=]?\s*([A-Z0-9.\-_/]+)/gi)
  if (!matches) return []
  const results: string[] = []
  for (const m of matches) {
    const sub = m.replace(/^(?:ITC|OLD|OLD\s*P\/?N|SUB(?:STITUTE)?)\s*[:=]?\s*/i, '').trim()
    const clean = sub.replace(/[(),;:]/g, '').trim()
    if (clean.length >= 4) {
      results.push(clean)
    }
  }
  return results
}

/**
 * Cek apakah string adalah angka murni (misal qty: "1", "60", "12.5")
 */
function isNumericString(str: string): boolean {
  if (!str) return false
  const clean = str.replace(/,/g, '').trim()
  return !isNaN(Number(clean)) && isFinite(Number(clean))
}

/**
 * Validasi apakah teks merupakan kandidat Part Number (Kubota, Komatsu, Yanmar, Perkins, dll.)
 * Mencegah nomor urut (1, 2, 3) dan teks deskripsi/header salah dideteksi sebagai PN.
 */
export function isPartNumberCandidate(val: any): boolean {
  if (val === null || val === undefined) return false
  const s = String(val).trim().toUpperCase()
  if (s.length < 3 || s.length > 35) return false

  // Angka kecil murni (1, 2, 3, 99, 1000) adalah nomor urut baris atau kuantitas, BUKAN part number
  if (/^\d{1,5}$/.test(s)) return false

  // Kata kunci tabel/header umum dan metadata dokumen unit
  if (
    /^(NO\.?|NOMOR|ITEM|SEQ|POS|LINE|URUT|BIL|NO\s*URUT|DESCRIPTION|DESC|DESKRIPSI|NAMA|BARANG|PART|PARTS|QTY|QUANTITY|JUMLAH|KEBUTUHAN|TOTAL|UOM|UNIT|SATUAN|REMARKS|NOTE|STATUS|PRICE|HARGA|AMOUNT|MODEL|SERIAL|SMU|HM|HOURS?)$/i.test(
      s
    )
  ) {
    return false
  }

  // Kata deskripsi komponen umum mekanikal
  if (
    /^(REPAIR|KIT|STEERING|CYLINDER|BULB|V-BELT|BELT|O-RING|RING|COVER|FILTER|GASKET|SEAL|BEARING|HOSE|BOLT|NUT|WASHER|VALVE|PUMP|SPRING|PIN|BUSHING|PLATE|DISC|CABLE|SHOE|PAD)$/i.test(
      s
    )
  ) {
    return false
  }

  // Bukan format tanggal seperti 11-Dec-2025, 2023-09-22, 12/09/2022
  if (/^\d{1,4}[-/]([a-zA-Z]{3}|\d{1,2})[-/]\d{2,4}$/.test(s)) return false

  // Wajib memiliki setidaknya 1 angka
  if (!/[0-9]/.test(s)) return false

  // Karakter yang diizinkan: huruf, angka, tanda strip (-), titik (.), slash (/), underscore (_), spasi
  if (!/^[0-9A-Z][0-9A-Z./_\s-]*[0-9A-Z]$/.test(s)) return false

  return true
}

/**
 * Cek apakah baris atau kombinasi part number + deskripsi merupakan metadata unit/mesin
 * (misal: Machine Model: FD30C-17, Machine Serial No: 302677, Component Hours: 20386),
 * sehingga TIDAK dicek ke database stok spare part dan tidak dimasukkan ke daftar part.
 */
export function isUnitMetadataRow(partNumber: any, description?: any): boolean {
  const pn = String(partNumber ?? '').trim().toUpperCase()
  const desc = String(description ?? '').trim().toUpperCase()

  // 1. Evaluasi dari teks Deskripsi
  if (desc) {
    // Model Mesin / Machine Model / Unit Model / Equipment Model
    if (
      /^(MACHINE\s*MODEL|UNIT\s*MODEL|MODEL\s*(?:UNIT|MESIN|ALAT|FORKLIFT|TRAKTOR|ENGINE)?|EQUIPMENT\s*MODEL|ENGINE\s*MODEL)$/i.test(
        desc
      )
    ) {
      return true
    }
    // Serial Number / Nomor Seri / S/N / Chassis / Frame / No Rangka / No Mesin
    if (
      /^(MACHINE\s*SERIAL(?:\s*NO\.?|\s*NUMBER)?|SERIAL\s*NO\.?|SERIAL\s*NUMBER|NO\.?\s*SERI|NOMOR\s*SERI|S\/?N|ENGINE\s*(?:SERIAL|S\/?N|NO\.?)|CHASSIS\s*NO\.?|FRAME\s*NO\.?|VIN|NO\.?\s*RANGKA|NOMOR\s*RANGKA|NO\.?\s*MESIN|NOMOR\s*MESIN)$/i.test(
        desc
      )
    ) {
      return true
    }
    // Component Hours / Operating Hours / Hour Meter / SMU / Jam Kerja (Kecuali jika part fisik: GAUGE, ASSY, SENSOR, CABLE)
    if (
      /^(COMPONENT\s*HOURS?|OPERATING\s*HOURS?|WORKING\s*HOURS?|RUNNING\s*HOURS?|HOUR\s*METER|HOURS?|JAM\s*(?:OPERASI|KERJA)?|HM|SMU)$/i.test(
        desc
      )
    ) {
      if (!/ASSY|GAUGE|SENSOR|CABLE|HARNESS|SWITCH|LAMP|BRACKET|HOUSING/i.test(desc)) {
        return true
      }
    }
    // Jenis pekerjaan / Job Type / Inspeksi
    if (
      /^(JENIS\s*(?:\(DETAIL\)\s*)?PEKERJAAN|TIPE\s*PEKERJAAN|JOB\s*(?:TYPE|DESCRIPTION)|DETAIL\s*PEKERJAAN|INSPEKSI\s*UNIT|GENERAL\s*SERVICE|OVERHAUL)$/i.test(
        desc
      )
    ) {
      return true
    }
    // Unit Code / Customer / Location / Mechanic / WO
    if (
      /^(UNIT\s*CODE|KODE\s*UNIT|NO\.?\s*UNIT|NOMOR\s*UNIT|CUSTOMER(?:\s*\(LENGKAP\))?|NAMA\s*CUSTOMER|PELANGGAN|NAMA\s*PELANGGAN|LOKASI|SITE|MEKANIK|TECHNICIAN|WORK\s*ORDER|NO\.?\s*WO|NOMOR\s*WO)$/i.test(
        desc
      )
    ) {
      return true
    }
  }

  // 2. Evaluasi dari Part Number itu sendiri (jika kolom PN berisi label metadata dokumen)
  if (
    /^(MACHINE\s*MODEL|UNIT\s*MODEL|MODEL\s*UNIT|MACHINE\s*SERIAL|SERIAL\s*NUMBER|SERIAL\s*NO|COMPONENT\s*HOURS|OPERATING\s*HOURS|HOUR\s*METER|INSPEKSI\s*UNIT|JENIS\s*PEKERJAAN|NAMA\s*CUSTOMER|KODE\s*UNIT|NO\s*UNIT|NOMOR\s*UNIT)$/i.test(
      pn
    )
  ) {
    return true
  }

  // 3. Evaluasi jika Part Number berformat model unit umum dan Deskripsi mengandung kata MODEL
  if (/MODEL/i.test(desc) && /^(FD\d+|L\d{4}|MX\d{4}|PC\d+|WA\d+|D\d+|SK\d+|GD\d+)/i.test(pn)) {
    return true
  }

  // 4. Evaluasi jika input adalah gabungan seperti "Machine Model FD30C-17" atau "Machine Serial No 302677"
  if (
    /^(?:MACHINE\s*MODEL|UNIT\s*MODEL|MODEL\s*UNIT|MACHINE\s*SERIAL|SERIAL\s*NO|COMPONENT\s*HOURS)\s*[:=]?\s*[A-Z0-9\-_]+$/i.test(
      pn
    )
  ) {
    return true
  }

  return false
}

/**
 * Ekstraksi 1 baris input yang fleksibel.
 * Mendukung mitigasi nomor urut di awal ("1. 15521-43160", "1 3EB-64-59940 REPAIR...", "No. 1 15521-43160")
 * Format:
 * - "15521-43160 1" (PN + Qty dipisahkan spasi)
 * - "15521-43160: 5", "15521-43160 = 5", "15521-43160 x 5", "15521-43160 - 5"
 * - "15521-43160 (5)"
 * - "15521-43160 2 PC" (PN + Qty + Satuan)
 * - "15521-43160, 1" atau "15521-43160; 1"
 * - "15521-43160 ASSY FILTER 8" (PN + Deskripsi + Qty)
 * - "15521-43160" (Hanya PN)
 */
export function parseSingleLine(line: string): SearchQueryItem | null {
  const trimmed = line.trim()
  if (!trimmed) return null

  // Mitigasi No Urut 1: Format kurung siku atau kurung biasa: "[1] PN...", "(1) PN..."
  let workingLine = trimmed.replace(/^(?:\[\d{1,4}\]|\(\d{1,4}\))\s*/, '').trim()

  // Mitigasi No Urut 2: Prefix dengan keyword nomor: "No. 1 ", "No 1: ", "Nomor 1 ", "#1 "
  workingLine = workingLine.replace(/^(?:no\.?|nomor|#|item|seq|urut)\s*\d{1,4}\s*[:.)\-\]]?\s*/i, '').trim()

  // Mitigasi No Urut 3: Prefix nomor urut dengan tanda baca: "1. ", "1) ", "1 - ", "1: "
  workingLine = workingLine.replace(/^\d{1,4}\s*[:.)\-\]]\s*/, '').trim()

  // Mitigasi No Urut 4: Jika diawali angka urut murni + spasi + kandidat PN (misal: "1 3EB-64-59940 REPAIR KIT...")
  const spaceSeqMatch = workingLine.match(/^(\d{1,4})\s+([A-Za-z0-9_.\-/]{3,})\b(.*)$/)
  if (spaceSeqMatch) {
    const candidatePn = spaceSeqMatch[2]
    if (isPartNumberCandidate(candidatePn)) {
      workingLine = `${candidatePn}${spaceSeqMatch[3]}`.trim()
    }
  }

  let item: SearchQueryItem | null = null

  // 1. Format: PN (Qty) -> misal "15521-43160 (1)"
  const parenMatch = workingLine.match(/^([A-Za-z0-9_.\-/]+)\s*\(([0-9]+(?:[.,][0-9]+)?)\)$/)
  if (parenMatch) {
    const q = Number(parenMatch[2].replace(/,/g, ''))
    item = {
      partNumber: parenMatch[1],
      requestedQty: !isNaN(q) && q > 0 ? q : undefined,
    }
  } else {
    // 2A. Format: PN + simbol pemisah (:, =, ;, ,) + Qty + [UoM opsional]
    const pnPunctMatch = workingLine.match(/^([A-Za-z0-9_.\-/]+)\s*[:=;,]\s*([0-9]+(?:[.,][0-9]+)?)(?:\s*([A-Za-z]{1,5}))?$/)
    if (pnPunctMatch) {
      const q = Number(pnPunctMatch[2].replace(/,/g, ''))
      item = {
        partNumber: pnPunctMatch[1],
        requestedQty: !isNaN(q) && q > 0 ? q : undefined,
        uom: pnPunctMatch[3]?.toUpperCase(),
      }
    } else {
      // 2B. Format: PN + SPASI WAJIB (\s+) + [opsional x, *, -] + Qty + [UoM opsional]
      const pnSpaceMatch = workingLine.match(/^([A-Za-z0-9_.\-/]+)\s+(?:[x*\-]\s*)?([0-9]+(?:[.,][0-9]+)?)(?:\s*([A-Za-z]{1,5}))?$/)
      if (pnSpaceMatch) {
        const q = Number(pnSpaceMatch[2].replace(/,/g, ''))
        item = {
          partNumber: pnSpaceMatch[1],
          requestedQty: !isNaN(q) && q > 0 ? q : undefined,
          uom: pnSpaceMatch[3]?.toUpperCase(),
        }
      } else {
        // 3. Format: PN + Deskripsi + Qty + [UoM opsional]
        const pnDescQtyMatch = workingLine.match(/^([A-Za-z0-9_.\-/]+)\s+(.+?)\s+([0-9]+(?:[.,][0-9]+)?)(?:\s*([A-Za-z]{1,5}))?$/)
        if (pnDescQtyMatch) {
          const q = Number(pnDescQtyMatch[3].replace(/,/g, ''))
          item = {
            partNumber: pnDescQtyMatch[1],
            description: pnDescQtyMatch[2].trim(),
            requestedQty: !isNaN(q) && q > 0 ? q : undefined,
            uom: pnDescQtyMatch[4]?.toUpperCase(),
          }
        } else {
          // 4. Cek jika format: PN + Deskripsi (tanpa Qty)
          const spaceTokens = workingLine.split(/\s+/)
          if (spaceTokens.length >= 2 && isPartNumberCandidate(spaceTokens[0])) {
            item = {
              partNumber: spaceTokens[0],
              description: spaceTokens.slice(1).join(' '),
            }
          } else {
            // Default: Seluruh baris dianggap nomor part
            item = {
              partNumber: workingLine,
            }
          }
        }
      }
    }
  }

  if (!item || !item.partNumber) return null

  // Mitigasi Metadata Unit: Abaikan Model, Serial No, Jam Kerja, atau Info Proyek
  if (isUnitMetadataRow(item.partNumber, item.description)) {
    return null
  }

  return item
}

/**
 * Parsing Pintar Multi-Kolom (Smart Table Parser).
 * Otomatis menangani berbagai variasi input/paste:
 * - Tabel dengan kolom No urut (No. 1, 2, 3...)
 * - Header kustom atau tanpa header
 * - Kolom dalam urutan bebas (No, PN, Desc, Qty / PN, Desc, Qty / PN, Qty, Desc / dsb.)
 * - Pemisah Tab (\t), Multi-Spasi (\s{2,}), Pipe (|), atau Semicolon (;)
 * - Single-line dengan atau tanpa nomor urut
 */
export function parseSmartInput(rawText: string): {
  items: SearchQueryItem[]
  detectedFormat: string
  hasQty: boolean
  hasDesc: boolean
  columnMapping: { pnCol: number; descCol: number; qtyCol: number }
} {
  const cleaned = rawText.replace(/\uFEFF/g, '').replace(/\0/g, '').trim()
  if (!cleaned) {
    return {
      items: [],
      detectedFormat: 'Kosong',
      hasQty: false,
      hasDesc: false,
      columnMapping: { pnCol: 0, descCol: -1, qtyCol: -1 },
    }
  }

  const rawLines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (rawLines.length === 0) {
    return {
      items: [],
      detectedFormat: 'Kosong',
      hasQty: false,
      hasDesc: false,
      columnMapping: { pnCol: 0, descCol: -1, qtyCol: -1 },
    }
  }

  const firstFew = rawLines.slice(0, 5)
  const hasTabs = firstFew.some((l) => l.includes('\t'))
  const hasPipes = firstFew.some((l) => l.includes('|'))
  const hasSemicolons = firstFew.some((l) => l.includes(';'))
  const hasMultiSpaces = firstFew.some((l) => /\s{2,}/.test(l))

  // A. JIKA TIDAK ADA PEMISAH KOLOM TABEL (Single-line space separated text)
  if (!hasTabs && !hasPipes && !hasSemicolons && !hasMultiSpaces) {
    const headerKeywordsPN = /^(part\s*no\.?|part\s*number|material|material\s*no|material\s*number|pn|kode\s*part|item\s*no|no\s*part)$/i
    let startIndex = 0
    let hasHeader = false

    // Cek apakah ada baris header di awal
    for (let r = 0; r < Math.min(rawLines.length, 3); r++) {
      const firstLineTokens = rawLines[r].split(/\s+/)
      if (headerKeywordsPN.test(firstLineTokens[0]) || headerKeywordsPN.test(rawLines[r])) {
        startIndex = r + 1
        hasHeader = true
        break
      }
    }

    const items: SearchQueryItem[] = []
    const seenPn = new Set<string>()

    for (let i = startIndex; i < rawLines.length; i++) {
      const parsed = parseSingleLine(rawLines[i])
      if (!parsed || !parsed.partNumber) continue

      // Abaikan jika ternyata teks header atau nomor urut murni
      const lower = parsed.partNumber.toLowerCase()
      if (['part number', 'material', 'pn', 'part no', 'material number', 'no', 'part', 'qty', 'description'].includes(lower)) {
        continue
      }
      if (/^\d{1,5}$/.test(parsed.partNumber) || !isPartNumberCandidate(parsed.partNumber)) {
        continue
      }
      if (isUnitMetadataRow(parsed.partNumber, parsed.description)) {
        continue
      }

      const norm = normalizePartNumber(parsed.partNumber)
      if (!norm) continue

      if (seenPn.has(norm)) {
        if (parsed.requestedQty !== undefined) {
          const existing = items.find((it) => normalizePartNumber(it.partNumber) === norm)
          if (existing) {
            existing.requestedQty = (existing.requestedQty || 0) + parsed.requestedQty
          }
        }
        continue
      }

      seenPn.add(norm)
      items.push(parsed)
    }

    const hasQty = items.some((it) => it.requestedQty !== undefined)
    const hasDesc = items.some((it) => !!it.description)

    let detectedFormat = '1 Kolom (Hanya Part Number)'
    if (hasDesc && hasQty) {
      detectedFormat = 'Format Bebas (Part Number + Deskripsi + Qty)'
    } else if (hasQty) {
      detectedFormat = 'Format Bebas (Part Number + Qty)'
    } else if (hasDesc) {
      detectedFormat = 'Format Bebas (Part Number + Deskripsi)'
    }
    if (hasHeader) detectedFormat += ' [Header Terdeteksi]'

    return {
      items,
      detectedFormat,
      hasQty,
      hasDesc,
      columnMapping: { pnCol: 0, descCol: hasDesc ? 1 : -1, qtyCol: hasQty ? 2 : -1 },
    }
  }

  // B. JIKA FORMAT TABEL MULTI-KOLOM (Tab, Pipe, Multi-Spasi, atau Semicolon)
  let parsedRows: string[][]
  if (hasTabs) {
    parsedRows = rawLines.map((line) => line.split('\t').map((c) => c.trim()))
  } else if (hasPipes) {
    parsedRows = rawLines.map((line) => line.split('|').map((c) => c.trim()).filter(Boolean))
  } else if (hasMultiSpaces) {
    parsedRows = rawLines.map((line) => line.split(/\s{2,}/).map((c) => c.trim()))
  } else {
    parsedRows = rawLines.map((line) => line.split(';').map((c) => c.trim()))
  }

  // Kata kunci header
  const headerKeywordsSeq = /^(no\.?|nomor|nr\.?|#|item|seq|pos|line|urut|bil|no\s*urut)$/i
  const headerKeywordsPN = /^(part\s*no\.?|part\s*number|p\/n|p\.n\.?|material|material\s*no|material\s*number|pn|kode\s*part|item\s*code|no\s*part|kode\s*barang)$/i
  const headerKeywordsDesc = /^(material\s*description|description|desc|nama\s*barang|nama\s*part|part\s*name|keterangan|item\s*description|nama)$/i
  const headerKeywordsQty = /^(total\s*qty|qty|quantity|jumlah|kebutuhan|total|qty\s*needed|req\s*qty|order\s*qty|q'ty|jml)$/i
  const headerKeywordsUom = /^(uom|unit|satuan|bme|base\s*uom|sat)$/i

  let headerRowIdx = -1
  let hasHeader = false
  let seqCol = -1
  let pnCol = -1
  let descCol = -1
  let qtyCol = -1
  let uomCol = -1

  // 1. Deteksi Baris Header (di baris 0..4)
  for (let r = 0; r < Math.min(parsedRows.length, 5); r++) {
    const row = parsedRows[r]
    let hSeq = -1, hPn = -1, hDesc = -1, hQty = -1, hUom = -1
    let matchCount = 0

    row.forEach((colText, idx) => {
      const clean = colText.trim()
      if (headerKeywordsSeq.test(clean)) { hSeq = idx; matchCount++ }
      else if (headerKeywordsPN.test(clean)) { hPn = idx; matchCount++ }
      else if (headerKeywordsDesc.test(clean)) { hDesc = idx; matchCount++ }
      else if (headerKeywordsQty.test(clean)) { hQty = idx; matchCount++ }
      else if (headerKeywordsUom.test(clean)) { hUom = idx; matchCount++ }
    })

    if (hPn !== -1 || matchCount >= 2 || (hDesc !== -1 && hQty !== -1)) {
      headerRowIdx = r
      hasHeader = true
      seqCol = hSeq
      pnCol = hPn
      descCol = hDesc
      qtyCol = hQty
      uomCol = hUom
      break
    }
  }

  const dataRows = hasHeader ? parsedRows.slice(headerRowIdx + 1) : parsedRows
  const maxCols = Math.max(...dataRows.map((r) => r.length), 1)

  // 2. Analisis Skor Konten per Kolom (Content-Based Heuristic Analysis)
  const pnCandidateScore: number[] = new Array(maxCols).fill(0)
  const numericScore: number[] = new Array(maxCols).fill(0)
  const sequentialScore: number[] = new Array(maxCols).fill(0)
  const textScore: number[] = new Array(maxCols).fill(0)

  dataRows.forEach((row, rowIdx) => {
    for (let c = 0; c < maxCols; c++) {
      const val = row[c] ? row[c].trim() : ''
      if (!val) continue

      if (isPartNumberCandidate(val)) {
        pnCandidateScore[c]++
      }

      if (isNumericString(val)) {
        numericScore[c]++
        const numVal = parseInt(val, 10)
        if (numVal === rowIdx + 1 || numVal === rowIdx) {
          sequentialScore[c]++
        }
      } else if (val.length > 2 && !isPartNumberCandidate(val)) {
        textScore[c]++
      }
    }
  })

  // Deteksi kolom nomor urut (seqCol) jika belum terdeteksi dari header:
  // Kolom dengan sequential numbers (1, 2, 3...) dan skor PN = 0
  if (seqCol === -1) {
    for (let c = 0; c < maxCols; c++) {
      if (sequentialScore[c] >= Math.min(dataRows.length, 3) * 0.6 && pnCandidateScore[c] === 0) {
        seqCol = c
        break
      }
    }
  }

  // Deteksi pnCol: Kolom dengan kandidat Part Number terbanyak (Bukan seqCol!)
  if (pnCol === -1 || pnCol === seqCol) {
    let bestPnCol = -1
    let maxPnMatches = 0
    for (let c = 0; c < maxCols; c++) {
      if (c === seqCol) continue
      if (pnCandidateScore[c] > maxPnMatches) {
        maxPnMatches = pnCandidateScore[c]
        bestPnCol = c
      }
    }
    if (bestPnCol !== -1) {
      pnCol = bestPnCol
    }
  }

  // Deteksi qtyCol: Kolom numerik terbaik (Bukan seqCol dan Bukan pnCol)
  if (qtyCol === -1 || qtyCol === pnCol || qtyCol === seqCol) {
    let bestQtyCol = -1
    let maxQtyMatches = 0
    // Cari dari kanan ke kiri
    for (let c = maxCols - 1; c >= 0; c--) {
      if (c === seqCol || c === pnCol || c === descCol) continue
      if (numericScore[c] > maxQtyMatches) {
        maxQtyMatches = numericScore[c]
        bestQtyCol = c
      }
    }
    if (bestQtyCol !== -1) qtyCol = bestQtyCol
  }

  // Deteksi descCol: Kolom teks terbaik (Bukan seqCol, Bukan pnCol, Bukan qtyCol)
  if (descCol === -1 || descCol === pnCol || descCol === qtyCol || descCol === seqCol) {
    let bestDescCol = -1
    let maxDescMatches = 0
    for (let c = 0; c < maxCols; c++) {
      if (c === seqCol || c === pnCol || c === qtyCol) continue
      if (textScore[c] > maxDescMatches) {
        maxDescMatches = textScore[c]
        bestDescCol = c
      }
    }
    if (bestDescCol !== -1) descCol = bestDescCol
  }

  // Fallback pengaman mutlak: pnCol jangan pernah menjadi seqCol
  if (pnCol === -1 || pnCol === seqCol) {
    pnCol = [0, 1, 2, 3].find((c) => c !== seqCol && c < maxCols) ?? 0
  }

  // 3. Ekstraksi Data Part Items Terstruktur
  const items: SearchQueryItem[] = []
  const seenPn = new Set<string>()

  for (const row of dataRows) {
    let rawPn = row[pnCol]?.trim()
    if (!rawPn) continue

    // Abaikan jika ternyata teks header yang terlewat
    const lower = rawPn.toLowerCase()
    if (['part number', 'material', 'pn', 'part no', 'material number', 'no', 'part', 'qty', 'description'].includes(lower)) {
      continue
    }

    let desc: string | undefined = undefined
    if (descCol !== -1 && row[descCol]) {
      const d = row[descCol].trim()
      if (d && !headerKeywordsDesc.test(d)) desc = d
    }

    // Mitigasi Metadata Unit: Abaikan Model, Serial No, Component Hours, Jenis Pekerjaan, dll.
    if (isUnitMetadataRow(rawPn, desc)) {
      continue
    }

    // Abaikan jika berupa nomor urut murni (1, 2, 3), jam kerja murni, atau bukan format PN
    if (/^\d{1,5}$/.test(rawPn) || !isPartNumberCandidate(rawPn)) {
      continue
    }

    const norm = normalizePartNumber(rawPn)
    if (!norm) continue

    let requestedQty: number | undefined = undefined
    if (qtyCol !== -1 && row[qtyCol]) {
      const qVal = Number(row[qtyCol].replace(/,/g, '').trim())
      if (!isNaN(qVal) && qVal > 0) {
        requestedQty = qVal
      }
    }

    let uom: string | undefined = undefined
    if (uomCol !== -1 && row[uomCol]) {
      const u = row[uomCol].trim().toUpperCase()
      if (u && !headerKeywordsUom.test(u)) uom = u
    }

    // Jika sudah ada sebelumnya (duplicate input), gabungkan Qty jika ada
    if (seenPn.has(norm)) {
      if (requestedQty !== undefined) {
        const existing = items.find((it) => normalizePartNumber(it.partNumber) === norm)
        if (existing) {
          existing.requestedQty = (existing.requestedQty || 0) + requestedQty
        }
      }
      continue
    }

    seenPn.add(norm)
    items.push({
      partNumber: rawPn,
      description: desc,
      requestedQty,
      uom,
    })
  }

  // 4. Deteksi Format Deskripsi
  let detectedFormat = '1 Kolom (Hanya Part Number)'
  const hasQty = qtyCol !== -1 && items.some((it) => it.requestedQty !== undefined)
  const hasDesc = descCol !== -1 && items.some((it) => !!it.description)

  if (hasDesc && hasQty) {
    detectedFormat = seqCol !== -1 ? '4 Kolom (No + Part Number + Deskripsi + Qty)' : '3 Kolom (Part Number + Deskripsi + Qty)'
  } else if (hasQty) {
    detectedFormat = seqCol !== -1 ? '3 Kolom (No + Part Number + Qty)' : '2 Kolom (Part Number + Qty)'
  } else if (hasDesc) {
    detectedFormat = seqCol !== -1 ? '3 Kolom (No + Part Number + Deskripsi)' : '2 Kolom (Part Number + Deskripsi)'
  }

  if (hasHeader) {
    detectedFormat += ' [Header Terdeteksi]'
  }

  return {
    items,
    detectedFormat,
    hasQty,
    hasDesc,
    columnMapping: { pnCol, descCol, qtyCol },
  }
}
