import * as XLSX from 'xlsx'
import fs from 'fs'

const FILES = [
  'C:/Users/Workplus/Downloads/EXPORT.XLSX',
  'C:/Users/Workplus/Downloads/EXPORTPS.XLSX',
]

function clampWorksheetRange(ws) {
  if (!ws['!ref']) return
  const range = XLSX.utils.decode_range(ws['!ref'])
  // Batasi ke 200 baris pertama untuk deteksi header (performa)
  if (range.e.r > 200) range.e.r = 200
  ws['!ref'] = XLSX.utils.encode_range(range)
}

function isSapMonitoringSheet(ws, sheetName) {
  const sNameLower = sheetName.toLowerCase()
  if (
    sNameLower.includes('reason') || sNameLower.includes('achiev') ||
    sNameLower.includes('pending plan') || sNameLower.includes('pending fgc') ||
    sNameLower.includes('summary') || sNameLower.includes('ringkasan') ||
    sNameLower.includes('grafik') || sNameLower.includes('chart') || sNameLower.includes('pivot')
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

for (const f of FILES) {
  console.log('='.repeat(100))
  console.log(f.split('/').pop())
  const buf = fs.readFileSync(f)
  const wb = XLSX.read(buf, { type: 'buffer' })
  for (const s of wb.SheetNames) {
    const ws = wb.Sheets[s]
    const sap = isSapMonitoringSheet(ws, s)
    console.log(`  [${sap ? 'SAP ' : 'SKIP'}] sheet="${s}"`)
  }
}