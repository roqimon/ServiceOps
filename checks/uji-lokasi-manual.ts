// Uji logika lokasi site: getActualSiteLocation + penandaan locationManual.
// Import dari Units.tsx sungguhan, jalankan dengan data fiktif — tidak menyentuh DB.
import { getActualSiteLocation } from '../src/pages/Units'
import type { Unit, Customer } from '../src/types'

let pass = 0
let fail = 0
function cek(nama: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (ok) { pass++; console.log(`  OK   ${nama}`) }
  else { fail++; console.log(`  FAIL ${nama}: dapat ${JSON.stringify(got)}, harusnya ${JSON.stringify(want)}`) }
}

const cust: Customer = {
  id: 'c1', name: 'PT UNITED TRACTORS TBK', code: 'UTT',
  location: 'Palembang', areaZone: 'Zona Palembang', branch: 'PLB',
}

const base: Unit = {
  id: 'u1', customerId: 'c1', model: 'M9540', serial: 'SN1', productFamily: 'Kubota',
  deliveryDate: '2024-01-01', hm: 0, hmUpdatedAt: '2024-01-01', branch: 'PLB',
}

console.log('--- getActualSiteLocation ---')
// 1. Tanpa tanda manual: peta/ master customer yang menang (perilaku lama tetap)
cek('tanpa manual -> dari customer', getActualSiteLocation({ ...base }, cust), 'Palembang')

// 2. Tanda manual true: nilai unit dipakai apa adanya (inti perbaikan)
cek('manual true -> pakai lokasi unit',
  getActualSiteLocation({ ...base, location: 'Site Baru Kami', locationManual: true }, cust),
  'Site Baru Kami')

// 3. manual true tapi lokasi kosong -> jatuh ke resolusi otomatis, tidak jadi string kosong
cek('manual true + lokasi kosong -> fallback customer',
  getActualSiteLocation({ ...base, location: '', locationManual: true }, cust),
  'Palembang')

// 4. manual false eksplisit -> dianggap belum diubah manual
cek('manual false -> dari customer',
  getActualSiteLocation({ ...base, location: 'Site Baru Kami', locationManual: false }, cust),
  'Palembang')

// 5. Nilai manual tetap dibersihkan lewat cleanZoneName — prefiks "Zona " dibuang karena
//    field Lokasi Site menyimpan nama kota/site, sedangkan zona punya field sendiri (areaZone).
cek('manual true -> dibersihkan cleanZoneName (prefiks Zona dibuang)',
  getActualSiteLocation({ ...base, location: 'zona muara enim', locationManual: true }, cust),
  'Muara Enim')
cek('manual true -> ejaan dirapikan',
  getActualSiteLocation({ ...base, location: '  tanjung   enim  ', locationManual: true }, cust),
  'Tanjung Enim')

console.log('--- penandaan manual saat simpan (logika saveUnitEdit) ---')
// Tirukan: autoLoc = resolve dari state yang lokasinya dikosongkan
function tandaiManual(target: Unit, locField: string, cust?: Customer) {
  const autoLoc = getActualSiteLocation({ ...target, location: '', locationManual: false }, cust)
  return Boolean(locField) && locField.toLowerCase() !== autoLoc.toLowerCase()
}
cek('lokasi sama dgn otomatis -> tidak ditandai manual', tandaiManual(base, 'Palembang', cust), false)
cek('lokasi beda -> ditandai manual', tandaiManual(base, 'Site Baru Kami', cust), true)
cek('lokasi kosong -> tidak ditandai manual', tandaiManual(base, '', cust), false)
cek('lokasi sama tapi beda huruf besar -> tidak ditandai manual', tandaiManual(base, 'palembang', cust), false)

console.log('--- kasus unit tanpa customer (di data ada unit customerId kosong) ---')
cek('tanpa customer + manual true -> pakai lokasi unit',
  getActualSiteLocation({ ...base, customerId: '', location: 'Bangka', locationManual: true }, undefined),
  'Bangka')

console.log(`\nHASIL: ${pass} lulus, ${fail} gagal`)
if (fail > 0) process.exit(1)
