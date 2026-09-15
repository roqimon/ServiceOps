import * as XLSX from 'xlsx'
import fs from 'fs'

const FILES = [
  'C:/Users/Workplus/Downloads/EXPORTPS.XLSX',
  'C:/Users/Workplus/Downloads/Copy of _Performance Monitoring_FGCPS_update 11 08.xlsx',
  'C:/Users/Workplus/Downloads/PLB_Performance Monitoring_FGC&PS_update31.08.2026.XLSX',
]

function clampWorksheetRange(ws) {
  if (!ws || !ws['!ref']) return
  const range = XLSX.utils.decode_range(ws['!ref'])
  const MAX = 1000
  if (range.e.r > MAX) range.e.r = MAX
  if (range.e.c > 120) range.e.c = 120
  ws['!ref'] = XLSX.utils.encode_range(range)
}

// ==== salinan logika isSapMonitoringSheet + parseSapSheet (setelah patch) ====
function isSapMonitoringSheet(ws, sheetName) {
  const sNameLower = sheetName.toLowerCase()
  if (
    sNameLower.includes('reason') ||
    sNameLower.includes('achiev') ||
    sNameLower.includes('pending plan') ||
    sNameLower.includes('pending fgc') ||
    sNameLower.includes('summary') ||
    sNameLower.includes('ringkasan') ||
    sNameLower.includes('grafik') ||
    sNameLower.includes('chart') ||
    sNameLower.includes('pivot')
  ) return false
  if (sNameLower.includes('fgc_ps')) return true
  clampWorksheetRange(ws)
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false })
  for (let r = 0; r < Math.min(25, aoa.length); r++) {
    const row = aoa[r]
    if (!row || !Array.isArray(row)) continue
    const rowStr = row.map((c) => String(c).toLowerCase().trim())
    const hasPs = rowStr.some((c) => c.includes('ps1 plan') || c.includes('ps 1 plan') || c.includes('plan ps 1') || c.includes('plan ps1') || c.includes('ps1 completion') || c.includes('ps 1 completion') || c.includes('actual ps1'))
    const hasSerial = rowStr.some((c) => c.includes('serial') || c === 'sn' || c === 'equipment')
    if (hasPs && hasSerial) return true
    if (rowStr.some((c) => c.includes('maintenance plan ps') || c.includes('standard ps'))) return true
  }
  return false
}

function detectColumns(ws) {
  clampWorksheetRange(ws)
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false })
  let headerRow = -1
  let out = null
  for (let r = 0; r < Math.min(25, aoa.length); r++) {
    const row = aoa[r]
    if (!row || !Array.isArray(row)) continue
    const strRow = row.map((c) => String(c).toLowerCase().trim())
    const sIdx = strRow.findIndex((c) => c === 'serial number' || c === 'serial' || c === 'sn')
    if (sIdx >= 0) {
      headerRow = r
      const findCol = (names) => strRow.findIndex((c) => names.some((n) => c === n || c.includes(n)))
      const p1Plan = findCol(['ps1 plan date', 'ps 1 plan date', 'plan ps 1', 'plan ps1 date'])
      const p1Comp = findCol(['ps1 completion date', 'ps 1 completion date', 'actual ps1 date', 'actual ps 1 date'])
      const p1Wo = findCol(['ps1 wo status', 'ps 1 wo status', 'status wo ps1', 'status wo ps 1'])
      const p2Plan = findCol(['ps2 plan date', 'ps 2 plan date', 'plan ps 2', 'plan ps2 date'])
      const p2Comp = findCol(['ps2 completion date', 'ps 2 completion date', 'actual ps2 date', 'actual ps 2 date'])
      const p3Plan = findCol(['ps3 plan date', 'ps 3 plan date', 'plan ps 3', 'plan ps3 date'])
      const p3Comp = findCol(['ps3 completion date', 'ps 3 completion date', 'actual ps3 date', 'actual ps 3 date'])
      const base1 = p1Plan >= 0 ? p1Plan : 29
      const base2 = p2Plan >= 0 ? p2Plan : base1 + 8
      const base3 = p3Plan >= 0 ? p3Plan : base2 + 8
      out = {
        headerRow,
        serialIdx: sIdx,
        delivIdx: (() => {
          const e = findCol(['delivery date', 'tgl delivery', 'tanggal delivery'])
          return e >= 0 ? e : -1
        })(),
        custIdx: (() => { const i = findCol(['customer name', 'customer', 'pelanggan']); return i >= 0 ? i : 9 })(),
        plantIdx: (() => { const i = findCol(['plant', 'cabang', 'branch']); return i >= 0 ? i : 15 })(),
        matIdx: (() => { const i = findCol(['material', 'kode material']); return i >= 0 ? i : 19 })(),
        psConfigs: [
          { planIdx: base1, compIdx: p1Comp >= 0 ? p1Comp : base1 + 2, woIdx: p1Wo >= 0 ? p1Wo : base1 + 4, psNum: 1, hit: { plan: p1Plan >= 0, comp: p1Comp >= 0, wo: p1Wo >= 0 } },
          { planIdx: base2, compIdx: p2Comp >= 0 ? p2Comp : base2 + 2, woIdx: -1, psNum: 2, hit: { plan: p2Plan >= 0, comp: p2Comp >= 0 } },
          { planIdx: base3, compIdx: p3Comp >= 0 ? p3Comp : base3 + 2, woIdx: -1, psNum: 3, hit: { plan: p3Plan >= 0, comp: p3Comp >= 0 } },
        ],
        aoa,
      }
      break
    }
  }
  return out
}

for (const f of FILES) {
  console.log('='.repeat(100))
  console.log(f.split('/').pop())
  const buf = fs.readFileSync(f)
  const wb = XLSX.read(buf, { type: 'buffer' })
  for (const s of wb.SheetNames) {
    const ws = wb.Sheets[s]
    const detected = isSapMonitoringSheet(ws, s)
    if (!detected) {
      console.log(`  [SKIP] ${s}`)
      continue
    }
    const d = detectColumns(ws)
    console.log(`  [SAP ] sheet="${s}" headerRow=${d.headerRow} serial=${d.serialIdx} deliv=${d.delivIdx} cust=${d.custIdx} plant=${d.plantIdx} mat=${d.matIdx}`)
    for (const c of d.psConfigs) {
      console.log(`         PS${c.psNum}: plan=${c.planIdx}(hdr:${c.hit.plan}) comp=${c.compIdx}(hdr:${c.hit.comp}) wo=${c.woIdx}(hdr:${c.hit.wo ?? false})`)
    }
    // sample baca 3 baris pertama setelah header
    const hdr = d.aoa[d.headerRow]
    for (const c of d.psConfigs) {
      const names = []
      names.push('plan=' + (hdr[c.planIdx] !== undefined ? hdr[c.planIdx] : '<kosong>'))
      names.push('comp=' + (hdr[c.compIdx] !== undefined ? hdr[c.compIdx] : '<kosong>'))
      if (c.woIdx >= 0) names.push('wo=' + (hdr[c.woIdx] !== undefined ? hdr[c.woIdx] : '<kosong>'))
      console.log(`         header PS${c.psNum} -> ${names.join(' | ')}`)
    }
  }
}
