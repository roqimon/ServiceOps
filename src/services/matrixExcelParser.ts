import * as XLSX from 'xlsx'
import type { ServiceMatrixEntry, MatrixRowItem } from '../types'
import { ensureMatrixRowIds } from '../matrixRowIds'

export interface MatrixParseResult {
  success: boolean
  families: ServiceMatrixEntry[]
  stats: {
    sheetsProcessed: number
    sheetsSkipped: number
    totalFamilies: number
    totalModels: number
    totalParts: number
    modelsList: string[]
  }
  errors: string[]
  previewRows: Array<{
    family: string
    model: string
    material: string
    description: string
    qty: number
    uom: string
    intervals: number[]
    support?: string
    remarks?: string
  }>
}

/**
 * Normalisasi model unit: buang suffix setelah "/" (mis. "MX5100/S2" -> "MX5100", "FD50AYT-10/A2S3005" -> "FD50AYT-10")
 */
export function cleanModel(m?: string | null): string {
  if (!m) return ''
  return String(m).split('/')[0].trim()
}

/**
 * Mencocokkan nama sheet atau title "PRODUCT : ..." ke kategori Family standar
 */
export function normalizeFamilyName(rawTitle: string, sheetName: string): string {
  const combined = `${rawTitle || ''} ${sheetName || ''}`.toUpperCase()
  if (combined.includes('KOMFORK') || (combined.includes('KOMATSU') && combined.includes('FORK'))) {
    return 'Komatsu Forklift'
  }
  if (combined.includes('KUBOTA')) {
    return 'Kubota'
  }
  if (combined.includes('ATEX') || combined.includes('BP511') || combined.includes('TRANSPORTER')) {
    return 'ATEX Transporter'
  }
  if (combined.includes('KIRGENS') || combined.includes('KIRLOSKAR')) {
    return 'Kirloskar Genset'
  }
  if (combined.includes('KOMGENS') || (combined.includes('KOMATSU') && combined.includes('GENS'))) {
    return 'Komatsu Genset'
  }
  if (combined.includes('TOWER') || combined.includes('LTM') || combined.includes('TOWERLAMP')) {
    return 'Towerlamp'
  }
  if (combined.includes('BOMAG')) {
    return 'Bomag'
  }
  if (rawTitle && rawTitle.trim()) {
    return rawTitle.trim()
  }
  return sheetName.trim()
}

interface IntervalColDef {
  colIdx: number
  label: string
  interval: number
}

/**
 * Membaca worksheet matrix secara fleksibel dengan deteksi otomatis header, kolom, interval, dan baris part.
 * Mendukung multiple table section dalam 1 sheet (misal KUBOTA Standard, KUBOTA M-Series, KUBOTA M9540)
 * sehingga setiap kelompok unit memiliki interval HM yang presisi sesuai OMM.
 */
export function parseMatrixSheet(
  ws: XLSX.WorkSheet,
  sheetName: string,
  sheetIndex: number
): { families: ServiceMatrixEntry[]; models: Set<string> } | null {
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 })
  if (!rawRows || rawRows.length < 3) return null

  // 1. Temukan seluruh baris header tabel di dalam worksheet (mendukung multi-section)
  const headerRowIndices: number[] = []
  for (let r = 0; r < rawRows.length; r++) {
    const row = (rawRows[r] || []).map((c) => String(c || '').toLowerCase().trim())
    const hasMat = row.some((c) =>
      c.includes('material') ||
      c.includes('part number') ||
      c.includes('part no') ||
      c === 'p/n' ||
      c.includes('kode part') ||
      c === 'item'
    )
    const hasUnit = row.some((c) =>
      c === 'unit' ||
      c === 'model' ||
      c.includes('model unit') ||
      c.includes('tipe')
    )
    if (hasMat && (hasUnit || row.some((c) => c.includes('ps') || c.includes('desc') || c.includes('deskripsi')))) {
      headerRowIndices.push(r)
    }
  }

  // Jika tidak ditemukan struktur matrix (mis. sheet order SAP / sheet log), lewati
  if (headerRowIndices.length === 0) return null

  const resultFamilies: ServiceMatrixEntry[] = []
  const detectedModels = new Set<string>()

  // Proses per section header
  for (let sIdx = 0; sIdx < headerRowIndices.length; sIdx++) {
    const headerRowIdx = headerRowIndices[sIdx]
    const nextHeaderRowIdx = sIdx + 1 < headerRowIndices.length ? headerRowIndices[sIdx + 1] : rawRows.length

    // Cari Product Title khusus section ini dari baris di atas header (maksimal sampai batas header sebelumnya)
    const searchStart = sIdx > 0 ? headerRowIndices[sIdx - 1] + 1 : 0
    let productTitle = ''
    for (let r = searchStart; r < headerRowIdx; r++) {
      const row = rawRows[r] || []
      for (let c = 0; c < row.length; c++) {
        const val = String(row[c] || '').trim()
        if (/^product\s*:/i.test(val)) {
          const afterColon = val.replace(/^product\s*:/i, '').trim()
          if (afterColon) {
            productTitle = afterColon
          } else if (row[c + 1]) {
            productTitle = String(row[c + 1]).trim()
          }
          break
        }
      }
      if (productTitle) break
    }

    const familyName = normalizeFamilyName(productTitle, sheetName)

    // Cek subheader (baris angka interval HM, mis. 50, 200, 300, 400...)
    let subHeaderRowIdx = -1
    if (headerRowIdx + 1 < nextHeaderRowIdx) {
      const nextRow = rawRows[headerRowIdx + 1] || []
      let numCount = 0
      for (let c = 0; c < nextRow.length; c++) {
        const v = nextRow[c]
        if (typeof v === 'number' && v > 0 && v < 50000) numCount++
      }
      if (numCount >= 2) {
        subHeaderRowIdx = headerRowIdx + 1
      }
    }

    const headerRow = (rawRows[headerRowIdx] || []).map((c) => String(c || '').trim())
    const subHeaderRow = subHeaderRowIdx !== -1 ? (rawRows[subHeaderRowIdx] || []) : []

    // Deteksi kolom secara dinamis
    let unitCol = -1
    let matCol = -1
    let itcCol = -1
    let descCol = -1
    let qtyCol = -1
    let uomCol = -1
    let supportCol = -1
    let remarksCol = -1
    const intervalCols: IntervalColDef[] = []

    const scanPreHeaders = (rIdx: number) => {
      const r = (rawRows[rIdx] || []).map((c) => String(c || '').trim())
      r.forEach((h, idx) => {
        const low = h.toLowerCase()
        if (supportCol === -1 && (low === 'support' || low.includes('support') || low.includes('dukungan'))) {
          supportCol = idx
        }
        if (remarksCol === -1 && (low === 'remarks' || low.includes('remark') || low.includes('catatan') || low === 'note')) {
          remarksCol = idx
        }
      })
    }
    for (let r = searchStart; r < headerRowIdx; r++) {
      scanPreHeaders(r)
    }

    headerRow.forEach((colName, idx) => {
      const low = colName.toLowerCase()
      if (unitCol === -1 && (low === 'unit' || low === 'model' || low.includes('model unit') || low.includes('tipe unit'))) {
        unitCol = idx
      } else if (matCol === -1 && (low === 'material' || low.includes('part number') || low.includes('part no') || low === 'p/n' || low.includes('kode part'))) {
        matCol = idx
      } else if (itcCol === -1 && (low === 'itc' || low.includes('interchange'))) {
        itcCol = idx
      } else if (descCol === -1 && (low.includes('desc') || low.includes('deskripsi') || low.includes('nama part') || low.includes('nama barang'))) {
        descCol = idx
      } else if (qtyCol === -1 && (low === 'qty' || low.includes('jumlah') || low === 'quantity' || low === "q'ty")) {
        qtyCol = idx
      } else if (uomCol === -1 && (low === 'bun' || low === 'uom' || low === 'satuan' || low === 'pc')) {
        uomCol = idx
      } else if (supportCol === -1 && (low === 'support' || low.includes('support'))) {
        supportCol = idx
      } else if (remarksCol === -1 && (low === 'remarks' || low.includes('remark') || low.includes('catatan') || low === 'note')) {
        remarksCol = idx
      }

      const isInterval =
        low.startsWith('ps') ||
        low.startsWith('initial') ||
        low === 'fgc' ||
        /^\d+(\s*h(m)?)?$/.test(low) ||
        (subHeaderRowIdx !== -1 && typeof subHeaderRow[idx] === 'number')

      if (isInterval) {
        let intervalNum = 0
        if (subHeaderRowIdx !== -1 && typeof subHeaderRow[idx] === 'number') {
          intervalNum = Number(subHeaderRow[idx])
        } else {
          const m = colName.match(/\d+/)
          if (m) intervalNum = parseInt(m[0], 10)
        }
        if (!intervalNum && low.startsWith('initial')) {
          intervalNum = 50
        }
        intervalCols.push({ colIdx: idx, label: colName, interval: intervalNum })
      }
    })

    // Penyesuaian khusus jika template Towerlamp memiliki pergeseran subheader
    if (familyName === 'Towerlamp' && intervalCols.some((c) => c.label.toLowerCase().includes('initial'))) {
      const initCol = intervalCols.find((c) => c.label.toLowerCase().includes('initial'))
      if (initCol) initCol.interval = 50
      const ps1 = intervalCols.find((c) => c.label.toUpperCase() === 'PS1')
      if (ps1) ps1.interval = 250
      const ps2 = intervalCols.find((c) => c.label.toUpperCase() === 'PS2')
      if (ps2) ps2.interval = 500
      const ps3 = intervalCols.find((c) => c.label.toUpperCase() === 'PS3')
      if (ps3) ps3.interval = 1000
    }

    const startDataRow = subHeaderRowIdx !== -1 ? subHeaderRowIdx + 1 : headerRowIdx + 1
    let currentUnit = ''
    const parsedRows: MatrixRowItem[] = []

    for (let r = startDataRow; r < nextHeaderRowIdx; r++) {
      const row = rawRows[r]
      if (!row || row.length === 0) continue

      // Bila ada baris Product Header lain di baris ini, hentikan loop section ini
      const fullRowText = row.map((x: any) => String(x || '').trim().toLowerCase()).join(' ')
      if (fullRowText.includes('product :') || fullRowText.includes('product:')) break

      const rawU = unitCol >= 0 ? String(row[unitCol] || '').trim() : ''
      if (
        rawU &&
        rawU !== 'null' &&
        !rawU.toLowerCase().startsWith('product') &&
        !rawU.toLowerCase().startsWith('unit') &&
        !rawU.toLowerCase().startsWith('total')
      ) {
        currentUnit = cleanModel(rawU)
      }

      const mat = matCol >= 0 ? String(row[matCol] || '').trim() : ''
      if (
        !mat ||
        mat === 'null' ||
        mat.toLowerCase() === 'material' ||
        mat.toLowerCase().startsWith('product') ||
        mat.toLowerCase().startsWith('total') ||
        [...mat].every((c) => c === '.' || c === '-')
      ) {
        continue
      }

      const desc = descCol >= 0 && row[descCol] != null ? String(row[descCol]).trim() : mat
      const itc = itcCol >= 0 && row[itcCol] != null ? String(row[itcCol]).trim() : undefined
      const qty =
        qtyCol >= 0 && !isNaN(Number(row[qtyCol])) && Number(row[qtyCol]) > 0
          ? Number(row[qtyCol])
          : 1

      let uom = uomCol >= 0 && row[uomCol] != null ? String(row[uomCol]).trim() : ''
      if (!uom || uom === 'null' || uom === '-') uom = 'PC'

      const activeInts: number[] = []
      intervalCols.forEach((ic) => {
        const val = row[ic.colIdx]
        if (val !== undefined && val !== null) {
          const strVal = String(val).trim()
          if (
            strVal !== '' &&
            strVal !== '0' &&
            strVal !== '-' &&
            strVal.toLowerCase() !== 'clean' &&
            strVal.toLowerCase() !== 'no'
          ) {
            if (ic.interval && !activeInts.includes(ic.interval)) {
              activeInts.push(ic.interval)
            }
          }
        }
      })

      let support = supportCol >= 0 && row[supportCol] != null ? String(row[supportCol]).trim() : undefined
      if (support === '' || support === 'null' || support === '-') support = undefined

      let remarks = remarksCol >= 0 && row[remarksCol] != null ? String(row[remarksCol]).trim() : undefined
      if (remarks === '' || remarks === 'null' || remarks === '-') remarks = undefined

      if (remarksCol >= 0 && row.length > remarksCol + 1) {
        const extras = row
          .slice(remarksCol + 1)
          .filter((x) => x !== undefined && x !== null && String(x).trim())
          .map((x) => String(x).trim())
        if (extras.length > 0) {
          remarks = remarks ? `${remarks} (${extras.join(' - ')})` : extras.join(' - ')
        }
      }

      const modelName = currentUnit || 'All Models'
      detectedModels.add(modelName)

      const rowId = `mxr_${sheetIndex}_${sIdx + 1}_${parsedRows.length + 1}`
      parsedRows.push({
        id: rowId,
        unitModel: modelName,
        material: mat,
        itc: itc || undefined,
        description: desc || mat,
        qty,
        uom,
        intervals: activeInts,
        support,
        remarks,
      })
    }

    if (parsedRows.length > 0) {
      const allInts = Array.from(new Set(intervalCols.map((c) => c.interval).filter((n) => n > 0))).sort(
        (a, b) => a - b
      )
      const labels = allInts.map((n, idx) => `PS${idx + 1} (${n}H)`)
      const months = allInts.map((_, idx) => (idx + 1) * 3)

      const sectionSuffix = headerRowIndices.length > 1 ? ` (Sec ${sIdx + 1})` : ''
      const sectionLabel = allInts.map((n) => `${n}H`).join(' / ') || familyName

      const familyEntry: ServiceMatrixEntry = {
        id: `mx_${sheetIndex + 1}_${sIdx + 1}`,
        productFamily: familyName,
        label: `${familyName} ${sectionLabel}${sectionSuffix}`,
        intervals: allInts,
        months,
        labels,
        remarks: productTitle || 'Periodical Service Support',
        rows: parsedRows,
      }

      ensureMatrixRowIds(familyEntry)
      resultFamilies.push(familyEntry)
    }
  }

  if (resultFamilies.length === 0) return null
  return { families: resultFamilies, models: detectedModels }
}

/**
 * Parsing seluruh file workbook Excel Service Matrix
 */
export function parseMatrixWorkbook(data: ArrayBuffer | Uint8Array | XLSX.WorkBook): MatrixParseResult {
  const errors: string[] = []
  try {
    let wb: XLSX.WorkBook
    if ('SheetNames' in data && 'Sheets' in data) {
      wb = data as XLSX.WorkBook
    } else {
      wb = XLSX.read(data, { type: 'array' })
    }

    const families: ServiceMatrixEntry[] = []
    const allModels = new Set<string>()
    let sheetsProcessed = 0
    let sheetsSkipped = 0

    for (let sIdx = 0; sIdx < wb.SheetNames.length; sIdx++) {
      const sheetName = wb.SheetNames[sIdx]
      const ws = wb.Sheets[sheetName]
      if (!ws) {
        sheetsSkipped++
        continue
      }

      const res = parseMatrixSheet(ws, sheetName, sIdx)
      if (res && res.families && res.families.length > 0) {
        res.families.forEach((fam) => {
          if (fam.rows && fam.rows.length > 0) {
            families.push(fam)
          }
        })
        res.models.forEach((m) => allModels.add(m))
        sheetsProcessed++
      } else {
        sheetsSkipped++
      }
    }

    if (families.length === 0) {
      return {
        success: false,
        families: [],
        stats: {
          sheetsProcessed: 0,
          sheetsSkipped,
          totalFamilies: 0,
          totalModels: 0,
          totalParts: 0,
          modelsList: [],
        },
        errors: ['Tidak ditemukan sheet dengan format tabel Service Matrix yang valid di file Excel ini.'],
        previewRows: [],
      }
    }

    // Buat sampel baris preview untuk konfirmasi user
    const previewRows: MatrixParseResult['previewRows'] = []
    for (const fam of families) {
      for (const row of (fam.rows || []).slice(0, 5)) {
        previewRows.push({
          family: fam.productFamily,
          model: row.unitModel || 'All Models',
          material: row.material,
          description: row.description,
          qty: row.qty,
          uom: row.uom || 'PC',
          intervals: row.intervals || [],
          support: row.support,
          remarks: row.remarks,
        })
      }
    }

    const totalParts = families.reduce((acc, f) => acc + (f.rows?.length || 0), 0)

    return {
      success: true,
      families,
      stats: {
        sheetsProcessed,
        sheetsSkipped,
        totalFamilies: families.length,
        totalModels: allModels.size,
        totalParts,
        modelsList: Array.from(allModels).sort(),
      },
      errors,
      previewRows,
    }
  } catch (err: any) {
    return {
      success: false,
      families: [],
      stats: {
        sheetsProcessed: 0,
        sheetsSkipped: 0,
        totalFamilies: 0,
        totalModels: 0,
        totalParts: 0,
        modelsList: [],
      },
      errors: [err?.message || 'Gagal membaca file Excel.'],
      previewRows: [],
    }
  }
}
