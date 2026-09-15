import * as XLSX from 'xlsx'
import fs from 'fs'

const FILES = [
  'C:/Users/Workplus/Downloads/EXPORTPS.XLSX',
]

function clampWorksheetRange(ws) {
  if (!ws['!ref']) return
  const ref = XLSX.utils.decode_range(ws['!ref'])
  if (ref.e_r > 2000) {
    ws['!ref'] = XLSX.utils.encode_range({ s: ref.s, e: { r: 2000, c: ref.e_c } })
  }
}

function cellDate(row, idx) {
  if (idx < 0 || !row) return ''
  const v = row[idx]
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'number' && v > 20000) {
    const utcDays = Math.floor(v - 25569)
    const d = new Date(utcDays * 86400 * 1000)
    if (!isNaN(d.getTime())) {
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    }
  }
  const s = String(v).trim()
  const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  const ddmmyyyy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
  if (ddmmyyyy) return `${ddmmyyyy[3]}-${ddmmyyyy[2].padStart(2, '0')}-${ddmmyyyy[1].padStart(2, '0')}`
  return ''
}

for (const f of FILES) {
  const tag = f.split('/').pop()
  const buffer = fs.readFileSync(f)
  const wb = XLSX.read(buffer, { type: 'buffer' })
  console.log(`\n===== ${tag} =====`)
  for (const s of wb.SheetNames) {
    const ws = wb.Sheets[s]
    if (!ws) continue
    const lower = s.toLowerCase()
    if (lower.includes('dashboard') || lower.includes('achiev') || lower.includes('reason') || lower.includes('pending') || lower.includes('summary') || lower.includes('2025')) continue
    clampWorksheetRange(ws)
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false })
    // Cari header row
    let headerRow = -1, matGroupIdx = -1, serialIdx = -1
    for (let r = 0; r < Math.min(25, aoa.length); r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue
      const strRow = row.map(c => String(c).toLowerCase().trim())
      const sIdx = strRow.findIndex(c => c === 'serial number' || c === 'serial' || c === 'sn')
      if (sIdx >= 0) {
        headerRow = r
        serialIdx = sIdx
        matGroupIdx = strRow.findIndex(c => c === 'matgroup' || c === 'material group' || c === 'mat group')
        break
      }
    }
    if (headerRow < 0) continue
    const startRow = headerRow + 1
    let total = 0, skipped = 0, opt = 0, imptrac = 0
    for (let r = startRow; r < aoa.length; r++) {
      const row = aoa[r]
      if (!row || !Array.isArray(row)) continue
      const serial = String(row[serialIdx] || '').trim()
      if (!serial || !/^[A-Za-z0-9][A-Za-z0-9-./]*$/.test(serial)) continue
      if (['serial', 'serial number', 'sn', 'total', 'grand total'].includes(serial.toLowerCase())) continue
      total++
      const mg = matGroupIdx >= 0 ? String(row[matGroupIdx] || '').trim().toUpperCase() : ''
      if (mg === 'OPT') { opt++; skipped++; continue }
      if (mg === 'IMPTRAC') { imptrac++; skipped++; continue }
    }
    console.log(`  sheet="${s}" total=${total} skipped=${skipped} (OPT=${opt} IMPTRAC=${imptrac})`)
  }
}