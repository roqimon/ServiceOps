import type { WorkBook } from 'xlsx'

export interface ParsedRplItem {
  id: string
  partNumber: string
  description: string
  neededQty: number
  uom: string
  section?: string
  remarks?: string
}

export interface ParsedRplResult {
  fileName: string
  sheetName: string
  availableSheets: string[]
  customerName: string
  model: string
  serialNo: string
  jobType: string
  date?: string
  items: ParsedRplItem[]
}

import { isPartNumberCandidate, isUnitMetadataRow } from '../utils/stockNormalizer'
export { isPartNumberCandidate, isUnitMetadataRow }

/**
 * Ekstraksi angka kuantitas dan UoM dari teks (e.g. "2pcs", "20 Liter", "1PAIL", 4)
 */
export function cleanQuantity(val: any): { qty: number; uom: string } {
  if (typeof val === 'number') {
    return { qty: Math.max(1, Math.round(val)), uom: 'PC' }
  }
  if (!val) {
    return { qty: 1, uom: 'PC' }
  }

  const str = String(val).trim()
  const numMatch = str.match(/(\d+(?:[.,]\d+)?)/)
  const qty = numMatch ? Math.max(1, Math.round(parseFloat(numMatch[1].replace(',', '.')))) : 1

  let uom = 'PC'
  const lower = str.toLowerCase()
  if (lower.includes('liter') || lower.includes('ltr') || lower.includes('lt')) uom = 'LTR'
  else if (lower.includes('pail')) uom = 'PAIL'
  else if (lower.includes('drum')) uom = 'DRUM'
  else if (lower.includes('can')) uom = 'CAN'
  else if (lower.includes('set')) uom = 'SET'
  else if (lower.includes('kit')) uom = 'KIT'
  else if (lower.includes('box')) uom = 'BOX'
  else if (lower.includes('kg')) uom = 'KG'
  else if (lower.includes('meter') || lower.includes('mtr') || lower.includes('m')) uom = 'M'

  return { qty, uom }
}

/**
 * Normalisasi format string nomor part (huruf kapital, hilangkan spasi berlebih)
 */
export function cleanPartNumber(val: string): string {
  const s = String(val).trim().toUpperCase()
  // Komatsu 10-digit style: "600 211 1231" -> "600-211-1231"
  if (/^\d{3}\s+\d{3}\s+\d{4}$/.test(s)) {
    return s.replace(/\s+/g, '-')
  }
  return s.replace(/\s+/g, ' ')
}

/**
 * Parsing ArrayBuffer Workbook RPL menjadi data terstruktur
 */
export function parseRplWorkbook(
  wb: WorkBook,
  fileName: string = '',
  preferredSheet?: string,
  xlsxMod?: any
): ParsedRplResult {
  const availableSheets = wb.SheetNames
  const xlsxUtils = xlsxMod?.utils || (window as any).XLSX?.utils

  // 1. Tentukan sheet terbaik yang memiliki data part paling banyak
  let targetSheetName = preferredSheet && availableSheets.includes(preferredSheet) ? preferredSheet : ''
  let bestSheetData: any[][] | null = null
  let maxPartsFound = -1

  for (const sheetName of availableSheets) {
    if (preferredSheet && sheetName !== preferredSheet) continue
    const sheet = wb.Sheets[sheetName]
    if (!sheet) continue
    const data = xlsxUtils ? xlsxUtils.sheet_to_json(sheet, { header: 1 }) : []
    
    let partCount = 0
    for (const row of data) {
      if (!Array.isArray(row)) continue
      for (const cell of row) {
        if (isPartNumberCandidate(cell)) partCount++
      }
    }

    if (partCount > maxPartsFound) {
      maxPartsFound = partCount
      targetSheetName = sheetName
      bestSheetData = data
    }
  }

  if (!bestSheetData) {
    targetSheetName = availableSheets[0] || 'Sheet1'
    const sheet = wb.Sheets[targetSheetName]
    bestSheetData = sheet && xlsxUtils ? xlsxUtils.sheet_to_json(sheet, { header: 1 }) : []
  }

  // 2. Ekstraksi Metadata (Customer, Model, Serial Number, Job/Project Name)
  let customerName = ''
  let model = ''
  let serialNo = ''
  let jobType = ''
  let docDate = ''

  for (let r = 0; r < Math.min(bestSheetData.length, 30); r++) {
    const row = bestSheetData[r]
    if (!Array.isArray(row)) continue

    for (let c = 0; c < row.length; c++) {
      const cellText = String(row[c] || '').trim()

      const getNextNonEmpty = (): string => {
        for (let next = c + 1; next < row.length; next++) {
          const v = row[next]
          if (v !== null && v !== undefined) {
            const s = String(v).trim()
            if (s !== '' && s !== '-' && s !== ':') return s
          }
        }
        return ''
      }

      if (/customer/i.test(cellText) && !customerName) {
        customerName = getNextNonEmpty()
      }
      if (/^(machine\s*model|model\s*unit|model)$/i.test(cellText) && !model) {
        model = getNextNonEmpty()
      }
      if (/^(machine\s*serial\s*no|s\/n|serial\s*no)$/i.test(cellText) && !serialNo) {
        serialNo = getNextNonEmpty()
      }
      if (/^(jenis\s*.*pekerjaan|pekerjaan|comp\s*name)$/i.test(cellText) && !jobType) {
        jobType = getNextNonEmpty()
      }
      if (/^(date|tanggal)$/i.test(cellText) && !docDate) {
        const d = getNextNonEmpty()
        if (d && !/^(nama|email|hp|customer)/i.test(d)) docDate = d
      }
    }
  }

  // Fallback metadata jika dari nama file ada indikasi
  if (!customerName) {
    const custMatch = fileName.match(/PT\s+([A-Za-z0-9_]+)/i)
    if (custMatch) customerName = `PT ${custMatch[1].replace(/_/g, ' ')}`
  }
  if (!model) {
    const modelMatch = fileName.match(/(L\d{4}|MX\d{4}|DC\s*\d{2}|EGS\d+|FD\d+[-\w]*)/i)
    if (modelMatch) model = modelMatch[1].toUpperCase()
  }
  if (!jobType) {
    if (/overhaul/i.test(fileName)) jobType = 'Overhaul'
    else if (/clutch|brake/i.test(fileName)) jobType = 'Replace Clutch & Brake'
    else if (/general\s*service/i.test(fileName)) jobType = 'General Service'
  }

  // 3. Deteksi Kolom Header Tabel (Part Number, Description, Qty, Section)
  let seqCol = -1
  let pnCol = -1
  let descCol = -1
  let qtyCol = -1
  let startRow = 0

  for (let r = 0; r < Math.min(bestSheetData.length, 35); r++) {
    const row = bestSheetData[r]
    if (!Array.isArray(row)) continue

    let hSeq = -1, hPn = -1, hDesc = -1, hQty = -1

    for (let c = 0; c < row.length; c++) {
      const txt = String(row[c] || '').trim().toLowerCase()
      if (/^(no\.?|nomor|nr\.?|#|item|seq|pos|line|urut|bil|no\s*urut)$/i.test(txt)) hSeq = c
      if (/parts?\s*no\.?|part\s*number|p\/n|^pn$|material|item\s*code|kode\s*part|nomor\s*part/i.test(txt)) hPn = c
      if (/description|nama\s*part|deskripsi|nama\s*barang|part\s*name|item\s*description/i.test(txt)) hDesc = c
      if (/^qty|^q'ty|jumlah|quantity|kebutuhan|total\s*qty/i.test(txt)) hQty = c
    }

    if (hPn !== -1 && (hQty !== -1 || hDesc !== -1)) {
      seqCol = hSeq
      pnCol = hPn
      descCol = hDesc
      qtyCol = hQty
      startRow = r + 1
      break
    } else if ((hDesc !== -1 && hQty !== -1) || (hSeq !== -1 && (hDesc !== -1 || hQty !== -1))) {
      // Header tabel terdeteksi meski kolom PN berisi nama non-standar (misal PN unit/assembly)
      seqCol = hSeq
      pnCol = hPn
      descCol = hDesc
      qtyCol = hQty
      startRow = r + 1
      break
    }
  }

  // Jika kolom Part Number belum pasti terdeteksi, lakukan scoring frekuensi PN per kolom data
  if (pnCol === -1 || pnCol === seqCol) {
    const candidateDataRows = bestSheetData.slice(startRow)
    const maxCols = Math.max(...candidateDataRows.map((r) => (Array.isArray(r) ? r.length : 0)), 1)
    const pnScores = new Array(maxCols).fill(0)

    for (const r of candidateDataRows) {
      if (!Array.isArray(r)) continue
      for (let c = 0; c < maxCols; c++) {
        if (c === seqCol) continue // Eksklusi kolom nomor urut!
        if (isPartNumberCandidate(r[c])) {
          pnScores[c]++
        }
      }
    }

    let bestPnCol = -1
    let maxPnScore = 0
    for (let c = 0; c < maxCols; c++) {
      if (c === seqCol) continue
      if (pnScores[c] > maxPnScore) {
        maxPnScore = pnScores[c]
        bestPnCol = c
      }
    }
    if (bestPnCol !== -1) {
      pnCol = bestPnCol
    }
  }

  // Posisi fallback untuk desc dan qty jika header tidak bertuliskan spesifik
  if (descCol === -1 && pnCol !== -1) descCol = [pnCol + 1, pnCol + 2].find((c) => c !== seqCol && c !== pnCol) ?? pnCol + 1
  if (qtyCol === -1 && pnCol !== -1) qtyCol = [pnCol + 2, pnCol + 1].find((c) => c !== seqCol && c !== pnCol && c !== descCol) ?? pnCol + 2

  // 4. Ekstraksi Daftar Part Items
  const items: ParsedRplItem[] = []
  let currentSection = ''
  let idCounter = 1

  for (let r = startRow; r < bestSheetData.length; r++) {
    const row = bestSheetData[r]
    if (!Array.isArray(row) || row.length === 0) continue

    // Deteksi baris section (misal: "ENGINE", "TRANSMISSION", dsb.)
    const nonNulls = row.filter((c) => c !== null && c !== undefined && String(c).trim() !== '')
    if (nonNulls.length === 1 && typeof nonNulls[0] === 'string') {
      const s = nonNulls[0].trim()
      if (!isPartNumberCandidate(s) && isNaN(Number(s))) {
        currentSection = s
        continue
      }
    }

    let rawPn = pnCol !== -1 ? row[pnCol] : null
    let candidateCol = pnCol

    // Jika di kolom pnCol bukan nomor part, cari di seluruh sel dalam baris ini (KECUALI seqCol)
    if (!isPartNumberCandidate(rawPn)) {
      for (let c = 0; c < row.length; c++) {
        if (c === seqCol) continue // Lindungi agar kolom nomor urut tidak pernah diambil sebagai part number
        if (isPartNumberCandidate(row[c])) {
          rawPn = row[c]
          candidateCol = c
          break
        }
      }
    }

    if (!isPartNumberCandidate(rawPn)) continue

    const pn = cleanPartNumber(String(rawPn))

    // Tentukan deskripsi
    let desc = ''
    if (descCol !== -1 && descCol !== candidateCol && row[descCol]) {
      desc = String(row[descCol]).trim()
    } else {
      // Cari sel teks yang paling panjang di baris ini yang bukan nomor part
      for (let c = 0; c < row.length; c++) {
        if (c !== candidateCol && typeof row[c] === 'string') {
          const val = row[c].trim()
          if (val.length > desc.length && !/^(total|amount|price|0|null)$/i.test(val) && isNaN(Number(val))) {
            desc = val
          }
        }
      }
    }

    // Mitigasi Metadata Unit: Abaikan Model, Serial No, Component Hours, Jenis Pekerjaan, dsb.
    if (isUnitMetadataRow(String(rawPn), desc)) {
      const descUpper = desc.toUpperCase()
      if (/MODEL/i.test(descUpper) && !model) model = String(rawPn).trim()
      if (/SERIAL|S\/?N/i.test(descUpper) && !serialNo) serialNo = String(rawPn).trim()
      continue
    }

    // Tentukan Qty
    let rawQty: any = qtyCol !== -1 && qtyCol !== candidateCol ? row[qtyCol] : 1
    if (rawQty === null || rawQty === undefined || rawQty === '') {
      // Cari sel numerik pertama selain nomor urut baris (kolom 0)
      for (let c = 1; c < row.length; c++) {
        if (c !== candidateCol && c !== descCol) {
          const v = row[c]
          if (typeof v === 'number' || (typeof v === 'string' && /^\d+\s*(?:pcs|liter|pail|set)?$/i.test(v.trim()))) {
            rawQty = v
            break
          }
        }
      }
    }

    const { qty, uom } = cleanQuantity(rawQty)

    items.push({
      id: `rpl_item_${idCounter++}_${pn}`,
      partNumber: pn,
      description: desc,
      neededQty: qty,
      uom,
      section: currentSection || undefined,
    })
  }

  return {
    fileName,
    sheetName: targetSheetName,
    availableSheets,
    customerName,
    model,
    serialNo,
    jobType: jobType || 'Overhaul / Project',
    date: docDate || undefined,
    items,
  }
}

/**
 * Baca File binary dari input file HTML dan kembalikan hasil parse
 */
export async function parseRplFile(file: File, preferredSheet?: string): Promise<ParsedRplResult> {
  const XLSX = await import('xlsx')
  const buffer = await file.arrayBuffer()
  const wb = XLSX.read(buffer, { type: 'array' })
  return parseRplWorkbook(wb, file.name, preferredSheet, XLSX)
}

