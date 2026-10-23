import { parseInTransitRows } from '../src/services/inTransitParser.ts'

const assert = (condition: boolean, message: string) => {
  if (!condition) {
    console.error('FAIL:', message)
    process.exit(1)
  }
}

const rows = [
  ['Sup.Plants', 'Rec.Plants', 'Delivery No', 'Material Order', 'Material Desc.', 'Quantity GI', 'UoM', 'Eta', 'PO.No', 'PO.Item'],
  ['BJM', 'PLB', 'D-100', 'PN-1', 'FILTER', '3', 'PC', '10/27/26', 'PO-1', '10'],
  ['BJM', 'PLB', 'D-100', 'PN-1', 'FILTER', '3', 'PC', '10/27/26', 'PO-1', '10'],
  ['BJM', 'PLB', 'D-101', 'PN-1', 'FILTER', '4', 'PC', '10/28/26', 'PO-2', '10'],
  ['PLB', 'PLB', 'D-102', 'PN-1', 'FILTER', '8', 'PC', '10/28/26', 'PO-3', '10'],
  ['', '', '', '', '', '95,999', '', '', '', ''],
]

const parsed = parseInTransitRows(rows, 'transit.xlsx')
assert(parsed.records.length === 1, 'duplicate delivery/material line is not double-counted and non-PLB rows are excluded')
const pn = parsed.records.find((record) => record.material === 'PN-1')
assert(pn?.totalQty === 15, `GI qty for deliveries received by PLB is 15, got ${pn?.totalQty}`)
assert(pn?.deliveries.length === 3, 'each delivery received by PLB is retained')
assert(parsed.sourceFile === 'transit.xlsx', 'source filename is retained in snapshot metadata')
const emptySnapshot = parseInTransitRows([rows[0]], 'empty.xlsx')
assert(emptySnapshot.records.length === 0, 'a valid empty transit export can clear the previous snapshot')

let rejected = false
try {
  parseInTransitRows([['Material', 'Qty'], ['PN-1', '2']], 'wrong.xlsx')
} catch {
  rejected = true
}
assert(rejected, 'wrong workbook format is rejected before snapshot replacement')

console.log('OK: transit parser validates headers, filters PLB arrivals, and deduplicates repeated GI lines')
