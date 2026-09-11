// Bandingkan matrix part aplikasi vs Excel — per unit+material, qty, dan interval
import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const XLSX = require('xlsx')
import { MATRIX_FAMILIES } from '../src/seed-data.ts'

const wb = XLSX.readFile('D:/Bina Pertiwi/LLM/Data Tambahan/Revis_Matrix_Parts_Support_Periodical_Service_update26_05_2025.xlsx')

const SHEET_FAMILY = {
  KOMFORK: 'Komatsu Forklift',
  KUBOTA: 'Kubota',
  ATEX: 'ATEX Transporter',
  KOMGENS: 'Komatsu Genset',
  KIRGENS: 'Kirloskar Genset',
  TOWERLAMP: 'Towerlamp',
}

// Struktur kolom per sheet: { qtyCol, psCols: [{idx, interval}] }
const SHEET_STRUCT = {
  KOMFORK: { qtyCol: 3, psCols: [{ idx: 5, interval: 200 }, { idx: 6, interval: 600 }, { idx: 7, interval: 1200 }] },
  KUBOTA: { qtyCol: 4, psCols: [{ idx: 5, interval: 50 }, { idx: 6, interval: 200 }, { idx: 7, interval: 400 }, { idx: 8, interval: 800 }, { idx: 9, interval: 1000 }, { idx: 10, interval: 2000 }] },
  ATEX: { qtyCol: 3, psCols: [{ idx: 4, interval: 50 }, { idx: 5, interval: 200 }, { idx: 6, interval: 400 }, { idx: 7, interval: 600 }, { idx: 8, interval: 800 }] },
  KOMGENS: { qtyCol: 4, psCols: [{ idx: 6, interval: 250 }, { idx: 7, interval: 500 }, { idx: 8, interval: 750 }, { idx: 9, interval: 1000 }, { idx: 10, interval: 1250 }, { idx: 11, interval: 1500 }] },
  KIRGENS: { qtyCol: 3, psCols: [{ idx: 5, interval: 250 }, { idx: 6, interval: 500 }, { idx: 7, interval: 750 }, { idx: 8, interval: 1000 }, { idx: 9, interval: 1250 }, { idx: 10, interval: 1500 }] },
  TOWERLAMP: { qtyCol: 3, psCols: [{ idx: 5, interval: 50 }, { idx: 6, interval: 250 }, { idx: 7, interval: 500 }, { idx: 8, interval: 1000 }] },
}

function parseExcelSheet(sheetName) {
  const ws = wb.Sheets[sheetName]
  if (!ws) return []
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })
  const struct = SHEET_STRUCT[sheetName]
  const out = []
  let currentUnit = ''
  for (const r of rows) {
    const cells = r.map((c) => String(c).trim())
    if (cells[0] && cells[0] !== 'Unit' && !cells[0].startsWith('PRODUCT')) {
      currentUnit = cells[0]
    }
    const material = cells[1]
    if (!material || material === 'Material') continue
    const qty = parseInt(cells[struct.qtyCol] || '1', 10) || 1
    const intervals = []
    for (const pc of struct.psCols) {
      const v = cells[pc.idx]
      if (v && v !== '' && v !== ' ' && v !== '-') {
        intervals.push(pc.interval)
      }
    }
    out.push({ unit: currentUnit, material, qty, intervals })
  }
  return out
}

// Build map aplikasi
const appMap = new Map()
for (const fam of MATRIX_FAMILIES) {
  for (const r of fam.rows) {
    const key = `${fam.family}|${r.unitModel}|${r.material}`
    appMap.set(key, { qty: r.qty, intervals: r.intervals })
  }
}

// Build map excel
const excelMap = new Map()
for (const [sheet, family] of Object.entries(SHEET_FAMILY)) {
  for (const r of parseExcelSheet(sheet)) {
    const key = `${family}|${r.unit}|${r.material}`
    excelMap.set(key, { qty: r.qty, intervals: r.intervals })
  }
}

console.log('=== PERBANDINGAN PER UNIT+MATERIAL ===\n')
let onlyApp = 0
let onlyExcel = 0
let diffCount = 0

for (const [key, av] of appMap) {
  if (!excelMap.has(key)) {
    console.log(`[HANYA DI APLIKASI] ${key} | qty=${av.qty} int=[${av.intervals}]`)
    onlyApp++
  }
}
for (const [key, ev] of excelMap) {
  if (!appMap.has(key)) {
    console.log(`[HANYA DI EXCEL] ${key} | qty=${ev.qty} int=[${ev.intervals}]`)
    onlyExcel++
  }
}
for (const [key, av] of appMap) {
  const ev = excelMap.get(key)
  if (ev) {
    const qtyDiff = av.qty !== ev.qty
    const intDiff = JSON.stringify(av.intervals) !== JSON.stringify(ev.intervals)
    if (qtyDiff || intDiff) {
      console.log(`[BEDA] ${key} | app qty=${av.qty} int=[${av.intervals}] vs excel qty=${ev.qty} int=[${ev.intervals}]`)
      diffCount++
    }
  }
}

console.log(`\n=== RINGKASAN ===`)
console.log(`Total baris aplikasi: ${appMap.size}`)
console.log(`Total baris excel: ${excelMap.size}`)
console.log(`Hanya di aplikasi: ${onlyApp}`)
console.log(`Hanya di excel: ${onlyExcel}`)
console.log(`Beda qty/interval: ${diffCount}`)