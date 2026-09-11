// Generate src/seed-data.ts dari dua xlsx (matriks part + PLB Performance Monitoring FGC & PS). Pakai `npm run seed`.
import * as XLSX from 'xlsx'
import { readFileSync, writeFileSync } from 'node:fs'

const FILES = {
  matrix: 'D:/Bina Pertiwi/LLM/Data Tambahan/Revis_Matrix_Parts_Support_Periodical_Service_update26_05_2025.xlsx',
  plb: 'C:/Users/Workplus/Downloads/PLB_Performance Monitoring_FGC&PS_update31.08.2026.XLSX',
}
const read = (p: string) => XLSX.read(readFileSync(p), { type: 'buffer' })

// Normalisasi model unit: buang suffix setelah "/" (mis. "MX5100/S2" -> "MX5100", "FD50AYT-10/A2S3005" -> "FD50AYT-10")
const cleanModel = (m?: string | null): string => {
  if (!m) return ''
  return m.split('/')[0].trim()
}

// tanggal Excel serial (45504) -> 'YYYY-MM-DD'
const excelDate = (s: number | string | undefined | null) => {
  if (!s || isNaN(Number(s))) return ''
  const d = new Date(Math.round((Number(s) - 25569) * 86400 * 1000))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export interface SeedMatrixRow {
  unitModel: string
  material: string
  itc?: string
  description: string
  qty: number
  uom?: string
  intervals: number[]
  support?: string
  remarks?: string
}

export interface SeedMatrixFamily {
  family: string
  intervals: number[]
  months: number[]
  labels: string[]
  rows: SeedMatrixRow[]
}

export interface SeedCustomer { id: string; name: string; code: string }
export interface SeedUnit { id: string; customerName: string; model: string; serial: string; delivery: string; location?: string }
export interface SeedPlan { id: string; serial: string; model: string; customerName: string; ps: string; planDate: string; woStatus?: string }

// ---- MATRIX PARTS: kumpulkan per family secara akurat dari Revis_Matrix_Parts...
const SHEET_CONFIGS: Record<
  string,
  {
    family: string
    intCols: number[]
    ints: number[]
    labels: string[]
    months: number[]
    descCol: number
    qtyCol: number
    uomCol: number
    itcCol: number
    supportCol: number
    remCol: number
  }
> = {
  KOMFORK: {
    family: 'Komatsu Forklift',
    intCols: [5, 6, 7],
    ints: [200, 600, 1200],
    labels: ['PS1 (200H)', 'PS2 (600H)', 'PS3 (1200H)'],
    months: [1, 3, 6],
    descCol: 2,
    qtyCol: 3,
    uomCol: 4,
    itcCol: -1,
    supportCol: 8,
    remCol: 9,
  },
  KUBOTA: {
    family: 'Kubota',
    intCols: [5, 6, 7, 8, 9, 10],
    ints: [50, 200, 400, 800, 1000, 2000],
    labels: ['Initial = PS1 (50H)', 'PS2 (200H)', 'PS3 (400H)', 'PS4 (800H)', 'PS5 (1000H)', 'PS6 (2000H)'],
    months: [1, 3, 6, 12, 15, 24],
    descCol: 3,
    qtyCol: 4,
    uomCol: -1,
    itcCol: 2,
    supportCol: 11,
    remCol: 12,
  },
  ATEX: {
    family: 'ATEX Transporter',
    intCols: [4, 5, 6, 7, 8],
    ints: [50, 200, 400, 600, 800],
    labels: ['PS1 (50H)', 'PS2 (200H)', 'PS3 (400H)', 'PS4 (600H)', 'PS5 (800H)'],
    months: [1, 3, 6, 9, 12],
    descCol: 2,
    qtyCol: 3,
    uomCol: -1,
    itcCol: -1,
    supportCol: -1,
    remCol: 9,
  },
  KOMGENS: {
    family: 'Komatsu Genset',
    intCols: [6, 7, 8, 9, 10, 11],
    ints: [250, 500, 750, 1000, 1250, 1500],
    labels: ['PS1 (250H)', 'PS2 (500H)', 'PS3 (750H)', 'PS4 (1000H)', 'PS5 (1250H)', 'PS6 (1500H)'],
    months: [3, 6, 9, 12, 15, 18],
    descCol: 3,
    qtyCol: 4,
    uomCol: 5,
    itcCol: 2,
    supportCol: 12,
    remCol: 13,
  },
  KIRGENS: {
    family: 'Kirloskar Genset',
    intCols: [5, 6, 7, 8, 9, 10],
    ints: [250, 500, 750, 1000, 1250, 1500],
    labels: ['PS1 (250H)', 'PS2 (500H)', 'PS3 (750H)', 'PS4 (1000H)', 'PS5 (1250H)', 'PS6 (1500H)'],
    months: [3, 6, 9, 12, 15, 18],
    descCol: 2,
    qtyCol: 3,
    uomCol: 4,
    itcCol: -1,
    supportCol: 11,
    remCol: 12,
  },
  TOWERLAMP: {
    family: 'Towerlamp',
    intCols: [5, 6, 7, 8],
    ints: [50, 250, 500, 1000],
    labels: ['Initial (50H)', 'PS1 (250H)', 'PS2 (500H)', 'PS3 (1000H)'],
    months: [1, 3, 6, 12],
    descCol: 2,
    qtyCol: 3,
    uomCol: 4,
    itcCol: -1,
    supportCol: -1,
    remCol: 9,
  },
}

const matrixFamilies: SeedMatrixFamily[] = []
const wbM = read(FILES.matrix)

for (const [sheet, cfg] of Object.entries(SHEET_CONFIGS)) {
  const ws = wbM.Sheets[sheet]
  if (!ws) continue
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 })
  let currentUnit = ''
  const parsedRows: SeedMatrixRow[] = []

  for (let i = 3; i < rawRows.length; i++) {
    const r = rawRows[i]
    if (!r || r.length === 0) continue
    const u = String(r[0] || '').trim()
    if (u && u !== 'null' && !u.startsWith('PRODUCT') && !u.startsWith('Unit')) {
      currentUnit = u
    }
    const mat = String(r[1] || '').trim()
        if (!mat || mat === 'null' || mat === 'Material' || [...mat].every((c) => c === '.')) continue

    const desc = String((cfg.descCol >= 0 ? r[cfg.descCol] : '') || mat).trim()
    const itc = cfg.itcCol >= 0 ? String(r[cfg.itcCol] || '').trim() : ''
    const qty = Number(r[cfg.qtyCol]) || 1

    let uom = ''
    if (cfg.uomCol >= 0 && r[cfg.uomCol]) {
      const rawUom = String(r[cfg.uomCol]).trim()
      if (rawUom && rawUom !== 'null' && rawUom !== '-') {
        uom = rawUom
      }
    }
    if (!uom) {
      uom = 'PC'
    }

    const activeInts: number[] = []
        cfg.intCols.forEach((colIdx, idx) => {
          const val = r[colIdx]
          const v = val !== undefined && val !== null ? String(val).trim() : ''
          // "-" = cleaning only (bukan penggantian part) → tidak dihitung sebagai interval aktif
          if (v !== '' && v !== '0' && v !== '-') {
            activeInts.push(cfg.ints[idx])
          }
        })

    let support = ''
    if (cfg.supportCol >= 0 && r[cfg.supportCol]) {
      support = String(r[cfg.supportCol]).trim()
    }
    let remarks = ''
    if (cfg.remCol >= 0 && r[cfg.remCol]) {
      remarks = String(r[cfg.remCol]).trim()
    }
    if (cfg.remCol >= 0 && r.length > cfg.remCol + 1) {
      const extras = r.slice(cfg.remCol + 1).filter((x) => x !== undefined && x !== null && String(x).trim()).map((x) => String(x).trim())
      if (extras.length > 0) {
        remarks = remarks ? `${remarks} (${extras.join(' - ')})` : extras.join(' - ')
      }
    }

    parsedRows.push({
      unitModel: cleanModel(currentUnit) || 'All Models',
      material: mat,
      itc: itc || undefined,
      description: desc,
      qty,
      uom,
      intervals: activeInts,
      support: support || undefined,
      remarks: remarks || undefined,
    })
  }

  matrixFamilies.push({
    family: cfg.family,
    intervals: cfg.ints,
    months: cfg.months,
    labels: cfg.labels,
    rows: parsedRows,
  })
  console.log(`  Matrix [${cfg.family}]: ${parsedRows.length} parts mapped.`)
}

// ---- PLB WORKBOOK: Metadata dari sheet 'FGC_PS 2020sd2026' & Data Utama MURNI dari sheet 'Pending'
const wbP = read(FILES.plb)
const mainRows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wbP.Sheets['FGC_PS 2020sd2026'], { range: 12 })
const pendingRows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wbP.Sheets['Pending'])

console.log('PLB Pending rows:', pendingRows.length)

// Metadata serial number map dari sheet main (hanya untuk enrich delivery date & lokasi 36 unit pending)
interface UnitMeta {
  cust: string
  model: string
  delivery: string
  address: string
  location: string
  sales: string
  group: string
  warrantyEnd?: string
}
const serialMeta = new Map<string, UnitMeta>()
const warrantyMap: Record<string, string> = {}
const warrantyList: { serial: string; warrantyEnd: string; warrantyStart?: string; deliveryDate?: string; customer?: string; model?: string }[] = []

for (const r of mainRows) {
  const sn = String(r['Serial Number'] ?? '').trim()
  if (!sn) continue
  const cust = String(r['Customer Name'] ?? '').trim()
  const model = String(r['Material'] ?? r['Material Description'] ?? '').trim()
  const del = excelDate(r['Delivery Date'] as number | undefined ?? r['Invoice Date'] as number | undefined)
  const we = excelDate(r['Equipment Warranty End'] as number | undefined)
  const wsDate = excelDate(r['Equipment Warranty Start'] as number | undefined)
  const addr = [r['Address'], r['Street 2'], r['Street 3']].filter(Boolean).map((s) => String(s).trim()).join(', ')
  const loc = String(r['Location'] ?? r['Plant'] ?? 'Cabang Palembang').trim()
  const sales = String(r['Sales Employee'] ?? '').trim()
  const group = String(r['Material Group'] ?? '').trim()

  serialMeta.set(sn, { cust, model, delivery: del, address: addr, location: loc, sales, group, warrantyEnd: we })

  if (we) {
    const snUpper = sn.toUpperCase()
    warrantyMap[snUpper] = we
    warrantyList.push({
      serial: sn,
      warrantyEnd: we,
      warrantyStart: wsDate || undefined,
      deliveryDate: del || undefined,
      customer: cust || undefined,
      model: model || undefined,
    })
  }
}

// Map Customers, Units & Plans HANYA dari sheet 'Pending'
const custMap = new Map<string, { id: string; name: string; code: string }>()
const unitsMap = new Map<string, { id: string; customerName: string; model: string; serial: string; delivery: string; location: string; warrantyEnd?: string }>()
const plansList: { id: string; serial: string; model: string; customerName: string; ps: string; planDate: string; woStatus?: string }[] = []

for (const r of pendingRows) {
  const sn = String(r['Serial Number'] ?? '').trim()
  const custName = String(r['Customer Name'] ?? '').trim()
  const model = String(r['Material'] ?? '').trim()
  const job = String(r['Pending'] ?? '').trim()
  const pendingWO = String(r['Pending WO'] ?? '').trim()

  const meta = serialMeta.get(sn)
  const del = excelDate(r['Delivery Date'] as number | undefined) || meta?.delivery || ''
  const we = meta?.warrantyEnd || excelDate(r['Equipment Warranty End'] as number | undefined) || ''
  const planDate = excelDate(r['Plan PS'] as number | undefined) || del || '2026-08-31'
  const loc = meta?.address || meta?.location || 'Cabang Palembang'

  if (custName && !custMap.has(custName)) {
    const idx = custMap.size + 1
    custMap.set(custName, {
      id: `c${idx}`,
      name: custName,
      code: `CUST-${String(idx).padStart(2, '0')}`,
    })
  }

  if (sn && !unitsMap.has(sn)) {
    const idx = unitsMap.size + 1
    unitsMap.set(sn, {
      id: `u${idx}`,
      customerName: custName,
      model: cleanModel(model) || cleanModel(meta?.model) || 'Unit',
      serial: sn,
      delivery: del,
      location: loc,
      warrantyEnd: we || undefined,
    })
  }

  plansList.push({
    id: `p${plansList.length + 1}`,
    serial: sn,
    model: cleanModel(model) || cleanModel(meta?.model) || 'Unit',
    customerName: custName,
    ps: job,
    planDate,
    woStatus: pendingWO || undefined,
  })
}

console.log(`✅ Extracted MURNI Sheet Pending: ${custMap.size} Customers, ${unitsMap.size} Units, ${plansList.length} Pending Plans`)

// ---- tulis seed-data.ts
const out = `// GENERATED oleh scripts/build-seed.ts — jangan edit manual.
// Data: matriks part (Revis_Matrix_Parts...) + PLB Performance Monitoring FGC & PS (Sheet Pending)

export interface SeedMatrixRow {
  unitModel: string
  material: string
  itc?: string
  description: string
  qty: number
  uom?: string
  intervals: number[]
  support?: string
  remarks?: string
}

export interface SeedMatrixFamily {
  family: string
  intervals: number[]
  months: number[]
  labels: string[]
  rows: SeedMatrixRow[]
}
export interface SeedCustomer { id: string; name: string; code: string }
export interface SeedUnit { id: string; customerName: string; model: string; serial: string; delivery: string; location?: string; warrantyEnd?: string }
export interface SeedPlan { id: string; serial: string; model: string; customerName: string; ps: string; planDate: string; woStatus?: string }

export const MATRIX_FAMILIES: SeedMatrixFamily[] = ${JSON.stringify(matrixFamilies, null, 1).replace(/^/gm, '')}
export const SEED_CUSTOMERS: SeedCustomer[] = ${JSON.stringify([...custMap.values()], null, 1)}
export const SEED_UNITS: SeedUnit[] = ${JSON.stringify([...unitsMap.values()], null, 1)}
export const SEED_PLANS: SeedPlan[] = ${JSON.stringify(plansList, null, 1)}
`

writeFileSync(new URL('../src/seed-data.ts', import.meta.url), out)
console.log('✅ wrote src/seed-data.ts', (out.length / 1024).toFixed(1) + 'kb')

// ---- tulis src/warrantyData.ts
const warrantyOut = `// GENERATED dari "C:/Users/Workplus/Downloads/PLB_Performance Monitoring_FGC&PS_update31.08.2026.XLSX"
// Sheet: FGC_PS 2020sd2026, Kolom: "Equipment Warranty End"

export interface EquipmentWarrantyEntry {
  serial: string
  warrantyEnd: string
  warrantyStart?: string
  deliveryDate?: string
  customer?: string
  model?: string
}

export const EQUIPMENT_WARRANTY_MAP: Record<string, string> = ${JSON.stringify(warrantyMap, null, 2)}

export const EQUIPMENT_WARRANTY_LIST: EquipmentWarrantyEntry[] = ${JSON.stringify(warrantyList, null, 2)}

/**
 * Mengambil tanggal Equipment Warranty End (YYYY-MM-DD) berdasarkan Serial Number unit.
 * Sumber data: Excel PLB Performance Monitoring FGC&PS sheet 2/FGC_PS 2020sd2026.
 */
export function getEquipmentWarrantyEnd(serial?: string | null): string | undefined {
  if (!serial) return undefined
  const s = serial.trim().toUpperCase()
  return EQUIPMENT_WARRANTY_MAP[s]
}
`
writeFileSync(new URL('../src/warrantyData.ts', import.meta.url), warrantyOut)
console.log('✅ wrote src/warrantyData.ts', (warrantyOut.length / 1024).toFixed(1) + 'kb with', Object.keys(warrantyMap).length, 'entries')

