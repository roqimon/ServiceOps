import * as XLSX from 'xlsx'

// Replicate parseSapSheet logic from UploadDataView.tsx
const wb = XLSX.readFile("C:/Users/Workplus/Downloads/PLB_Performance Monitoring_FGC&PS_update31.08.2026.XLSX")
const ws = wb.Sheets['FGC_PS 2020sd2026']
const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })

const cell = (row: unknown[], idx: number): string => {
  const v = row[idx]
  if (v === null || v === undefined || v === '') return ''
  return String(v).trim()
}
const cellDate = (row: unknown[], idx: number): string => {
  const v = row[idx]
  if (v === null || v === undefined || v === '') return ''
  if (typeof v === 'number' && v > 20000) {
    const d = new Date(Math.round((v - 25569) * 86400 * 1000))
    if (!isNaN(d.getTime())) return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const s = String(v).trim()
  const m = s.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  return ''
}

const today = '2026-09-06'
const statuses: Record<string, number> = {}
let total = 0
for (let r = 13; r < aoa.length; r++) {
  const row = aoa[r]
  if (!row) continue
  const serial = cell(row, 24)
  if (!serial || !/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(serial)) continue
  const psCols: [number, number, number][] = [[29, 30, 33], [36, 37, 40], [43, 44, 47]]
  for (const [planIdx, compIdx, woIdx] of psCols) {
    const planDate = cellDate(row, planIdx)
    if (!planDate) continue
    const woStatus = cell(row, woIdx)
    const completion = cellDate(row, compIdx)
    let status: string
    if (woStatus === 'TECO' || completion) status = 'done'
    else if (planDate < today) status = 'pending'
    else status = 'planned'
    statuses[status] = (statuses[status] || 0) + 1
    total++
  }
}
console.log('total plans parsed:', total)
console.log('statuses:', statuses)
console.log('in-progress:', statuses['in-progress'] || 0)