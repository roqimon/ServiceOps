import * as XLSX from 'xlsx'
import { todayISO } from './dates'
import { normalizeBranchCode } from './rules'
import { BRANCH_NAME_TO_CODE, RENTAL_CUSTOMER, buildRentalEntities, type ParsedRentalRow, type RentalImportResult } from './rentalImport'

function parseExcelDate(val: unknown): string {
  if (!val) return ''
  if (typeof val === 'number' && val > 20000) {
    const utcDays = Math.floor(val - 25569)
    const d = new Date(utcDays * 86400 * 1000)
    if (!isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    }
  }
  const s = String(val).trim()
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  const ddmmyyyy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  if (ddmmyyyy) return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`
  return ''
}

/**
 * Membaca worksheet Excel Rental ('PLAN PS Rental 2026' atau format sejenis)
 * dan menghasilkan struktur data Unit, 3 Plan Servis, serta Part Requirements.
 */
export function parseRentalWorksheet(
  ws: XLSX.WorkSheet,
  targetBranch = 'PLB'
): RentalImportResult {
  const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '', blankrows: false })
  const normTarget = normalizeBranchCode(targetBranch) || targetBranch.toUpperCase()

  // 1. Cari baris header
  let headerRow = -1
  let colIdx: Record<string, number> = {
    kodeUnit: -1,
    cabang: -1,
    typeUnit: -1,
    unitSub: -1,
    model: -1,
    serial: -1,
    customer: -1,
    lokasi: -1,
    date1: -1,
    job1: -1,
    partPn1: -1,
    hm: -1,
  }

  for (let r = 0; r < Math.min(25, aoa.length); r++) {
    const row = aoa[r]
    if (!row || !Array.isArray(row)) continue
    const strRow = row.map((c) => String(c).toLowerCase().trim())
    const sIdx = strRow.findIndex((c) => c === 's/n2' || c === 'serial number' || c === 'serial' || c === 's/n')
    if (sIdx >= 0) {
      headerRow = r
      colIdx.serial = sIdx
      colIdx.kodeUnit = strRow.findIndex((c) => c.includes('kode unit'))
      colIdx.cabang = strRow.findIndex((c) => c === 'cabang' || c.includes('plant') || c.includes('branch'))
      colIdx.typeUnit = strRow.findIndex((c) => c.includes('type unit'))
      colIdx.unitSub = strRow.findIndex((c) => c === 'unit')
      colIdx.model = strRow.findIndex((c) => c === 'model' || c.includes('model unit'))
      colIdx.customer = strRow.findIndex((c) => c === 'customer' || c.includes('nama customer'))
      colIdx.lokasi = strRow.findIndex((c) => c === 'lokasi' || c.includes('lokasi unit'))
      colIdx.date1 = strRow.findIndex((c) => c === 'date' || c.includes('plan ps date') || c.includes('plan date'))
      colIdx.job1 = strRow.findIndex((c) => c === 'plan ps' || c === 'job' || c.includes('activity'))
      colIdx.partPn1 = strRow.findIndex((c) => c.includes('part number 1x') || c.includes('kit') || c === 'part number')
      colIdx.hm = strRow.findIndex((c) => c.includes('hm') || c.includes('hour meter'))
      break
    }
  }

  const rawRows: ParsedRentalRow[] = []
  const startRow = headerRow >= 0 ? headerRow + 1 : 13

  for (let r = startRow; r < aoa.length; r++) {
    const row = aoa[r]
    if (!row || !Array.isArray(row)) continue

    const serialRaw = String(colIdx.serial >= 0 ? row[colIdx.serial] : row[8] || '').trim()
    if (!serialRaw || serialRaw.toLowerCase().includes('total') || serialRaw.toLowerCase().includes('null')) continue

    const rawCabang = String(colIdx.cabang >= 0 ? row[colIdx.cabang] : row[4] || '').trim()
    const branchCode = BRANCH_NAME_TO_CODE[rawCabang.toLowerCase()] || normalizeBranchCode(rawCabang) || rawCabang.toUpperCase()

    // Filter cabang jika bukan HO
    if (normTarget && normTarget !== 'HO' && branchCode !== normTarget) {
      continue
    }

    const kodeUnit = String(colIdx.kodeUnit >= 0 ? row[colIdx.kodeUnit] : row[2] || '').trim()
    const typeUnit = String(colIdx.typeUnit >= 0 ? row[colIdx.typeUnit] : row[5] || 'Forklift').trim()
    const unitSub = String(colIdx.unitSub >= 0 ? row[colIdx.unitSub] : row[6] || '').trim()
    const model = String(colIdx.model >= 0 ? row[colIdx.model] : row[7] || '').trim()
    const customer = String(colIdx.customer >= 0 ? row[colIdx.customer] : row[9] || '').trim()
    const lokasi = String(colIdx.lokasi >= 0 ? row[colIdx.lokasi] : row[10] || '').trim()
    const dateRaw = colIdx.date1 >= 0 ? row[colIdx.date1] : row[13]
    const jobRaw = String(colIdx.job1 >= 0 ? row[colIdx.job1] : row[14] || 'PM').trim().toUpperCase()
    const partPnRaw = String(colIdx.partPn1 >= 0 ? row[colIdx.partPn1] : row[15] || '').trim()
    const hmRaw = colIdx.hm >= 0 ? Number(row[colIdx.hm]) || 0 : Number(row[27]) || 0

    const planDate1 = parseExcelDate(dateRaw) || todayISO()

    rawRows.push({
      kodeUnit,
      cabang: rawCabang,
      typeUnit,
      unitSub,
      model,
      serial: serialRaw,
      customer,
      lokasi,
      planDate1,
      job1: jobRaw || 'PM',
      kitPn1: partPnRaw,
      hm: hmRaw,
    })
  }

  // Jika file bukan sheet 'PLAN PS Rental 2026' atau tidak ada baris yang lolos filter,
  // JANGAN diam-diam fallback ke data baku 13 unit Palembang — upload file kosong/salah
  // tidak boleh menimpa rencana servis yang sudah ada (risiko: plan bulan ini ke-reset
  // ke tanggal baseline September yang di-hardcode). Laporkan warning, hasil kosong.
  if (rawRows.length === 0) {
    return {
      units: [],
      plans: [],
      parts: [],
      customer: RENTAL_CUSTOMER,
      branch: normTarget || targetBranch,
      totalRows: 0,
      warning:
        'Tidak ada baris rental yang terbaca dari file. Periksa sheet/format (harus berisi kolom S/N, dan kolom Cabang sesuai cabang aktif). ' +
        'Import dibatalkan, data existing tidak diubah.',
    }
  }

  return buildRentalEntities(rawRows, normTarget || 'PLB')
}
