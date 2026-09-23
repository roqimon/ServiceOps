import * as XLSX from 'xlsx'
import { parseRentalWorksheet } from '../src/rentalImport.ts'

const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error('❌ FAIL:', msg)
    process.exit(1)
  }
  console.log('✅', msg)
}

// 1. File benar-benar kosong / tanpa header rental (mis. pilih sheet salah) -> warning + kosong
const blankWs = XLSX.utils.aoa_to_sheet([
  ['a', 'b', 'c'],
  [1, 2, 3],
])
const blankRes = parseRentalWorksheet(blankWs, 'PLB')
assert(Boolean(blankRes.warning), 'File tanpa header rental -> warning')
assert(blankRes.units.length === 0, 'File tanpa header rental -> tidak ada unit (tanpa fallback September)')
assert(blankRes.plans.length === 0, 'File tanpa header rental -> tidak ada plan')

// 3. File valid dengan kolom sesuai -> harus parse berhasil, tanpa warning
const validWs = XLSX.utils.aoa_to_sheet([
  ['Kode Unit', 'Cabang', 'Type Unit', 'Unit', 'Model Unit', 'Customer', 'S/N', 'Lokasi Unit', 'Plan PS Date', 'Plan PS', 'HM'],
  ['FR0585', 'Palembang', 'Forklift', 'Forklift Diesel', 'FD50AYT-10', 'PT United Tractors Tbk', '138268', 'Tanjung Enim', new Date(2026, 9, 15), 'PM', 0],
])
const validRes = parseRentalWorksheet(validWs, 'PLB')
assert(!validRes.warning, 'File valid -> tanpa warning')
assert(validRes.units.length === 1, `File valid -> 1 unit parse (got ${validRes.units.length})`)
assert(validRes.units[0].customerId === 'cust-rental', 'Unit valid -> customerId cust-rental')

// 4. File dengan cabang berbeda target -> warning (tidak silent-skip jadi kosong)
const wrongBranchWs = XLSX.utils.aoa_to_sheet([
  ['Kode Unit', 'Cabang', 'Type Unit', 'Unit', 'Model Unit', 'Customer', 'S/N', 'Lokasi Unit', 'Plan PS Date', 'Plan PS', 'HM'],
  ['FR0585', 'Jakarta', 'Forklift', 'Forklift Diesel', 'FD50AYT-10', 'PT UT', '138268', 'JKT', new Date(2026, 9, 15), 'PM', 0],
])
const wrongRes = parseRentalWorksheet(wrongBranchWs, 'PLB')
assert(Boolean(wrongRes.warning), 'File hanya berisi cabang lain (target PLB) -> warning, tidak diam-diam timpa data PLB')
assert(wrongRes.units.length === 0, 'File cabang lain -> tidak menerapkan unit cabang lain ke PLB')

console.log('\n🎉 RENTAL FILE UPLOAD SAFEGUARD VERIFIED — no silent fallback, no data overwrite on empty/wrong file')