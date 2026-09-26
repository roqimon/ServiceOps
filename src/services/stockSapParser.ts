import type { StockRecord, BranchSummary } from '../types/stock'
import { normalizePartNumber, extractItcPartNumbers } from '../utils/stockNormalizer'

/**
 * Ekstrak kode cabang dari nama file jika tidak tertera di kolom Excel
 * Contoh: "Stock PLB.xlsx" -> "PLB", "MB52_SBY.xlsx" -> "SBY"
 */
/**
 * Ekstrak kode cabang dari nama file jika tidak tertera di kolom Excel
 * Contoh: "Stock PLB.xlsx" -> "PLB", "Stok Cabang Jambi.xlsx" -> "JBI", "MB52_SBY.xlsx" -> "SBY"
 */
export function extractBranchCodeFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[^/.]+$/, '').trim()
  const upper = base.toUpperCase()

  const branchAliases: [RegExp, string][] = [
    [/\b(PLB|PALEMBANG)\b/i, 'PLB'],
    [/\b(TKG|LAMPUNG|TANJUNG\s*KARANG)\b/i, 'TKG'],
    [/\b(JBI|JAMBI)\b/i, 'JBI'],
    [/\b(PKB|PKU|PEKANBARU)\b/i, 'PKB'],
    [/\b(PDG|PADANG)\b/i, 'PDG'],
    [/\b(TBT|MDN|MEDAN|TEBING\s*TINGGI)\b/i, 'TBT'],
    [/\b(BLP|BPN|BALIKPAPAN)\b/i, 'BLP'],
    [/\b(SMD|SAMARINDA)\b/i, 'SMD'],
    [/\b(SPT|SAM|SAMPIT)\b/i, 'SPT'],
    [/\b(BJM|BANJARMASIN)\b/i, 'BJM'],
    [/\b(SDP|MKS|MAKASSAR|UPG|SIDRAP)\b/i, 'SDP'],
    [/\b(KDI|KENDARI)\b/i, 'KDI'],
    [/\b(JKT|JAKARTA|PUSAT|HO)\b/i, 'JKT'],
    [/\b(SBY|SURABAYA)\b/i, 'SBY'],
    [/\b(SMG|SEMARANG)\b/i, 'SMG'],
    [/\b(FRP|FREEPORT|TIMIKA|TEMBAGAPURA)\b/i, 'FRP'],
  ]

  for (const [regex, code] of branchAliases) {
    if (regex.test(upper)) {
      return code
    }
  }

  const match = base.match(/(?:stock|mb52|stok|plant|wh)[_\s-]*([a-zA-Z0-9]{2,6})/i)
  if (match && match[1]) {
    return match[1].toUpperCase()
  }

  const parts = base.split(/[\s_\-]+/)
  return parts[parts.length - 1].toUpperCase() || 'CABANG'
}

export interface ParseResult {
  plant: string
  warehouseNumber: string
  fileName: string
  records: StockRecord[]
  summary: BranchSummary
}

/**
 * Membaca file Excel (.xlsx / .xls) stok cabang secara adaptif:
 * - Menangani sheet mana pun yang memuat data stok
 * - Menangani header di baris ke-0, 1, 2, atau baris berikutnya
 * - Menangani berbagai variasi nama kolom (SAP, ERP, Excel manual)
 * - Menangani urutan kolom yang fleksibel
 */
export async function parseSapStockFile(file: File): Promise<ParseResult> {
  const XLSX = await import('xlsx')
  const buffer = await file.arrayBuffer()
  const wb = XLSX.read(buffer, { type: 'array' })

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error(`File ${file.name} tidak memiliki sheet yang valid.`)
  }

  // 1. Pilih sheet terbaik yang memuat paling banyak baris terisi
  let targetSheetName = wb.SheetNames[0]
  let maxRows = 0
  let rawSheetData: any[][] = []

  for (const sheetName of wb.SheetNames) {
    const s = wb.Sheets[sheetName]
    if (!s) continue
    const data = XLSX.utils.sheet_to_json<any[]>(s, { header: 1 })
    if (data.length > maxRows) {
      maxRows = data.length
      targetSheetName = sheetName
      rawSheetData = data
    }
  }

  if (rawSheetData.length === 0) {
    throw new Error(`File ${file.name} tidak memiliki baris data.`)
  }

  // 2. Deteksi baris Header secara adaptif (scan baris 0..20)
  let headerRowIdx = -1
  let colMaterial = -1
  let colDesc = -1
  let colQty = -1
  let colPlant = -1
  let colWh = -1
  let colBin = -1
  let colSLoc = -1
  let colUom = -1
  let colAging = -1
  let colGrDate = -1
  let colLastMovement = -1
  let colMaterialGroup = -1
  let colArea = -1

  const kwMaterial = /^(material|material\s*number|material\s*no|part\s*number|part\s*no|p\/n|pn|item\s*code|kode\s*barang|kode\s*part|nomor\s*part|partno|no\s*part)$/i
  const kwDesc = /^(material\s*description|description|deskripsi|nama\s*barang|nama\s*part|part\s*name|item\s*description|item\s*name|uraian)$/i
  const kwQty = /^(available\s*stock|available|unrestricted|stock|stok|qty|quantity|jumlah|saldo|saldo\s*akhir|soh|balance|free\s*stock|on\s*hand|physic|total\s*qty|q'ty)$/i
  const kwPlant = /^(plant|werk|cabang|branch|plnt)$/i
  const kwWh = /^(warehouse\s*number|warehouse|wh|depo|gudang)$/i
  const kwBin = /^(storage\s*bin|bin|rak|lokasi\s*rak|bin\s*location|alamat\s*rak|bin\s*loc)$/i
  const kwSLoc = /^(storage\s*location|sloc|storage\s*loc|lokasi\s*simpan)$/i
  const kwUom = /^(base\s*unit\s*of\s*measure|base\s*unit|uom|unit|satuan|sat)$/i
  const kwAging = /^(aging|aging\s*1|umur\s*barang)$/i
  const kwGrDate = /^(gr\s*date|good\s*receipt\s*date|tgl\s*masuk)$/i
  const kwMovement = /^(last\s*movement|last\s*mvt|tgl\s*keluar)$/i
  const kwMatGroup = /^(material\s*group|group|kategori)$/i
  const kwArea = /^(area|zona|sektor)$/i

  for (let r = 0; r < Math.min(rawSheetData.length, 25); r++) {
    const row = rawSheetData[r]
    if (!Array.isArray(row)) continue

    let fMat = -1, fDesc = -1, fQty = -1, fPlant = -1, fWh = -1, fBin = -1, fSLoc = -1, fUom = -1
    let fAging = -1, fGr = -1, fMvt = -1, fGrp = -1, fArea = -1

    row.forEach((c, idx) => {
      if (c === null || c === undefined) return
      const txt = String(c).trim()
      if (kwMaterial.test(txt)) fMat = idx
      else if (kwDesc.test(txt)) fDesc = idx
      else if (kwQty.test(txt)) fQty = idx
      else if (kwPlant.test(txt)) fPlant = idx
      else if (kwWh.test(txt)) fWh = idx
      else if (kwBin.test(txt)) fBin = idx
      else if (kwSLoc.test(txt)) fSLoc = idx
      else if (kwUom.test(txt)) fUom = idx
      else if (kwAging.test(txt)) fAging = idx
      else if (kwGrDate.test(txt)) fGr = idx
      else if (kwMovement.test(txt)) fMvt = idx
      else if (kwMatGroup.test(txt)) fGrp = idx
      else if (kwArea.test(txt)) fArea = idx
    })

    // Jika kolom Material atau (Desc + Qty) terdeteksi, jadikan baris ini sebagai Header
    if (fMat !== -1 || (fDesc !== -1 && fQty !== -1)) {
      headerRowIdx = r
      colMaterial = fMat
      colDesc = fDesc
      colQty = fQty
      colPlant = fPlant
      colWh = fWh
      colBin = fBin
      colSLoc = fSLoc
      colUom = fUom
      colAging = fAging
      colGrDate = fGr
      colLastMovement = fMvt
      colMaterialGroup = fGrp
      colArea = fArea
      break
    }
  }

  // 3. Heuristic Fallback jika header tidak menggunakan kata kunci standar
  if (colMaterial === -1) {
    for (let r = 0; r < Math.min(rawSheetData.length, 25); r++) {
      const row = rawSheetData[r]
      if (!Array.isArray(row)) continue
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] || '').trim()
        if (val.length >= 4 && normalizePartNumber(val).length >= 4) {
          colMaterial = c
          headerRowIdx = Math.max(0, r - 1)
          break
        }
      }
      if (colMaterial !== -1) break
    }
  }

  if (colMaterial === -1) {
    colMaterial = 0
    headerRowIdx = 0
  }

  if (colDesc === -1 && colMaterial !== 1) colDesc = colMaterial + 1
  if (colQty === -1) {
    // Cari kolom pertama setelah material yang berisi angka
    for (let r = headerRowIdx + 1; r < Math.min(rawSheetData.length, headerRowIdx + 10); r++) {
      const row = rawSheetData[r]
      if (!Array.isArray(row)) continue
      for (let c = 0; c < row.length; c++) {
        if (c !== colMaterial && c !== colDesc) {
          const num = Number(row[c])
          if (!isNaN(num) && num >= 0) {
            colQty = c
            break
          }
        }
      }
      if (colQty !== -1) break
    }
  }

  const fallbackPlantFromFileName = extractBranchCodeFromFileName(file.name)
  let detectedPlant = ''
  let detectedWarehouse = ''

  // Cek nilai plant dari beberapa baris data
  const dataStartRow = headerRowIdx + 1
  for (let r = dataStartRow; r < Math.min(rawSheetData.length, dataStartRow + 20); r++) {
    const row = rawSheetData[r]
    if (!Array.isArray(row)) continue
    if (colPlant !== -1 && row[colPlant]) {
      detectedPlant = String(row[colPlant]).trim().toUpperCase()
    }
    if (colWh !== -1 && row[colWh]) {
      detectedWarehouse = String(row[colWh]).trim().toUpperCase()
    }
    if (detectedPlant && detectedWarehouse) break
  }

  if (!detectedPlant) detectedPlant = detectedWarehouse || fallbackPlantFromFileName
  if (!detectedWarehouse) detectedWarehouse = detectedPlant

  const records: StockRecord[] = []
  const uniqueBins = new Set<string>()
  const uniqueMaterials = new Set<string>()
  let totalQty = 0
  const now = new Date().toISOString()

  for (let r = dataStartRow; r < rawSheetData.length; r++) {
    const row = rawSheetData[r]
    if (!Array.isArray(row) || row.length === 0) continue

    const matRaw = colMaterial !== -1 ? row[colMaterial] : null
    if (matRaw === null || matRaw === undefined) continue
    const mat = String(matRaw).trim()
    if (!mat) continue

    const normMat = normalizePartNumber(mat)
    if (!normMat) continue

    const desc = colDesc !== -1 && row[colDesc] ? String(row[colDesc]).trim() : ''
    const plant = colPlant !== -1 && row[colPlant] ? String(row[colPlant]).trim().toUpperCase() : detectedPlant
    const wh = colWh !== -1 && row[colWh] ? String(row[colWh]).trim().toUpperCase() : detectedWarehouse
    const sBin = colBin !== -1 && row[colBin] ? String(row[colBin]).trim() : '—'
    const sLoc = colSLoc !== -1 && row[colSLoc] ? String(row[colSLoc]).trim() : ''

    // Ambil Qty
    let qty = 0
    if (colQty !== -1 && row[colQty] !== null && row[colQty] !== undefined) {
      const qVal = row[colQty]
      if (typeof qVal === 'number') {
        qty = Math.max(0, qVal)
      } else {
        const cleanStr = String(qVal).replace(/,/g, '.').replace(/[^\d.-]/g, '').trim()
        const parsed = parseFloat(cleanStr)
        qty = isNaN(parsed) ? 0 : Math.max(0, parsed)
      }
    }

    const uom = colUom !== -1 && row[colUom] ? String(row[colUom]).trim().toUpperCase() : 'PC'
    const aging = colAging !== -1 ? row[colAging] || '' : ''
    const grDate = colGrDate !== -1 && row[colGrDate] ? String(row[colGrDate]).trim() : ''
    const lastMovement = colLastMovement !== -1 && row[colLastMovement] ? String(row[colLastMovement]).trim() : ''
    const materialGroup = colMaterialGroup !== -1 && row[colMaterialGroup] ? String(row[colMaterialGroup]).trim() : ''
    const area = colArea !== -1 && row[colArea] ? String(row[colArea]).trim() : ''

    const itcParts = extractItcPartNumbers(desc)
    const recordId = `${plant}_${mat}_${sBin}_${sLoc}_${r}`

    records.push({
      id: recordId,
      plant,
      warehouseNumber: wh,
      material: mat,
      normalizedMaterial: normMat,
      description: desc,
      itcParts,
      storageLocation: sLoc,
      storageType: '',
      storageBin: sBin,
      qty,
      uom,
      aging,
      grDate,
      lastMovement,
      materialGroup,
      area,
      sourceFile: file.name,
      uploadedAt: now,
    })

    uniqueMaterials.add(normMat)
    if (sBin && sBin !== '—') uniqueBins.add(sBin)
    totalQty += qty
  }

  const summary: BranchSummary = {
    plant: detectedPlant,
    warehouseNumber: detectedWarehouse,
    fileName: file.name,
    skuCount: uniqueMaterials.size,
    totalQty,
    binsCount: uniqueBins.size,
    uploadedAt: now,
  }

  return {
    plant: detectedPlant,
    warehouseNumber: detectedWarehouse,
    fileName: file.name,
    records,
    summary,
  }
}
