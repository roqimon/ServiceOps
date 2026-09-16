import {
  getDB,
  upsert,
  remove,
  newId,
  syncAllOpenPlansWithMatrix,
  bundleCurrentSettingsAndExtras,
} from '../src/db.ts'
import type { Customer, Unit, ServicePlan, Mechanic } from '../src/types.ts'
import { applyWATokens, type WATokenData } from '../src/waTemplates.ts'

const assert = (cond: boolean, msg: string) => {
  if (!cond) {
    console.error('❌ FAIL:', msg)
    process.exit(1)
  }
  console.log('  ✓', msg)
}

console.log('🚀 Memulai Uji Relasional & Sinkronisasi Alur Kerja ServiceOps...\n')

const db = new Proxy({} as ReturnType<typeof getDB>, {
  get: (_target, prop) => (getDB() as any)[prop],
  set: (_target, prop, value) => {
    ;(getDB() as any)[prop] = value
    return true
  },
})

// -------------------------------------------------------------
// TEST 1: Tambah Unit Baru (Auto-infer Product Family & Auto-generate Plans with unitModel & parts)
// -------------------------------------------------------------
console.log('--- TEST 1: Tambah Unit Baru ---')
const testCustId = db.customers[0]?.id || 'cust-test'
const unitId1 = newId()
const newUnit: Unit = {
  id: unitId1,
  customerId: testCustId,
  model: 'MX5100',
  serial: 'TEST-SN-9988',
  productFamily: '', // Sengaja dikosongkan untuk uji auto-infer
  deliveryDate: '2026-09-01',
  hm: 100,
  hmUpdatedAt: '2026-09-01',
  location: 'Lahat',
  areaZone: 'Zona Lahat',
  status: 'active',
}

upsert<Unit>('units', newUnit)

const savedUnit = db.units.find((u) => u.id === unitId1)!
assert(Boolean(savedUnit), 'Unit baru berhasil tersimpan di db.units')
assert(savedUnit.productFamily === 'Kubota', `Product Family auto-inferred jadi Kubota (hasil: ${savedUnit.productFamily})`)

const generatedPlans = db.servicePlans.filter((p) => p.unitId === unitId1)
assert(generatedPlans.length >= 3, `Rantai plan servis otomatis terbentuk (${generatedPlans.length} plan)`)
assert(generatedPlans.every((p) => p.unitModel === 'MX5100'), 'Semua plan yang digenerate otomatis memiliki unitModel MX5100')
assert(generatedPlans.every((p) => p.serial === 'TEST-SN-9988'), 'Semua plan yang digenerate otomatis memiliki serial TEST-SN-9988')

const ps1Plan = generatedPlans.find((p) => p.job === 'PS1')
if (ps1Plan) {
  const ps1Parts = (db.partRequirements || []).filter((pr) => pr.servicePlanId === ps1Plan.id)
  assert(ps1Parts.length > 0, `Plan PS1 otomatis terhubung dengan part dari Service Matrix (${ps1Parts.length} item part)`)
}

// -------------------------------------------------------------
// TEST 1B: Tambah Unit ATEX / ATX (FGC 50 200 400)
// -------------------------------------------------------------
console.log('\n--- TEST 1B: Tambah Unit ATEX / ATX (FGC 50 200 400) ---')
const atexUnitId = newId()
const atexUnit: Unit = {
  id: atexUnitId,
  customerId: testCustId,
  model: 'ATX-511',
  serial: 'ATX-SN-001',
  productFamily: '', // Sengaja kosong untuk tes auto-infer
  deliveryDate: '2026-09-01',
  hm: 10,
  hmUpdatedAt: '2026-09-01',
  location: 'Palembang',
  status: 'active',
}
upsert<Unit>('units', atexUnit)
const savedAtex = db.units.find((u) => u.id === atexUnitId)!
assert(savedAtex.productFamily === 'ATEX Transporter', `Product Family ATX auto-infer ke ATEX Transporter (hasil: ${savedAtex.productFamily})`)

const atexPlans = db.servicePlans.filter((p) => p.unitId === atexUnitId).sort((a, b) => (a.plannedDate || '').localeCompare(b.plannedDate || ''))
assert(atexPlans.length === 4, `Terbentuk 4 rantai servis ATEX (FGC, PS1, PS2, PS3)`)
assert(atexPlans[0].job === 'FGC', `Plan 1 adalah FGC`)
assert(atexPlans[1].job === 'PS1' && atexPlans[1].hmInterval === 50 && atexPlans[1].basisLabel?.includes('50 HM'), `Plan 2 adalah PS1 (50 HM)`)
assert(atexPlans[2].job === 'PS2' && atexPlans[2].hmInterval === 200 && atexPlans[2].basisLabel?.includes('200 HM'), `Plan 3 adalah PS2 (200 HM)`)
assert(atexPlans[3].job === 'PS3' && atexPlans[3].hmInterval === 400 && atexPlans[3].basisLabel?.includes('400 HM'), `Plan 4 adalah PS3 (400 HM)`)

const atexPs1Parts = (db.partRequirements || []).filter((pr) => pr.servicePlanId === atexPlans[1].id)
assert(atexPs1Parts.length > 0, `Plan PS1 ATEX otomatis terhubung dengan part 50 HM (${atexPs1Parts.length} item part)`)

// -------------------------------------------------------------
// TEST 2: Edit Unit (Cascading update ke seluruh Plan terkait)
// -------------------------------------------------------------
console.log('\n--- TEST 2: Edit Unit (Cascading Update ke Plans) ---')
const updatedUnit: Unit = {
  ...savedUnit,
  model: 'MX5200-SPECIAL',
  serial: 'TEST-SN-9988-REV1',
  location: 'Muara Enim Site B',
  areaZone: 'Zona Muara Enim',
}
upsert<Unit>('units', updatedUnit)

const plansAfterUnitEdit = db.servicePlans.filter((p) => p.unitId === unitId1)
assert(plansAfterUnitEdit.every((p) => p.unitModel === 'MX5200-SPECIAL'), 'Seluruh plan servis otomatis ter-update unitModel jadi MX5200-SPECIAL')
assert(plansAfterUnitEdit.every((p) => p.serial === 'TEST-SN-9988-REV1'), 'Seluruh plan servis otomatis ter-update serial jadi TEST-SN-9988-REV1')
assert(plansAfterUnitEdit.every((p) => p.location === 'Muara Enim Site B'), 'Seluruh plan servis otomatis ter-update lokasi jadi Muara Enim Site B')
assert(plansAfterUnitEdit.every((p) => p.areaZone === 'Zona Muara Enim'), 'Seluruh plan servis otomatis ter-update areaZone jadi Zona Muara Enim')

// -------------------------------------------------------------
// TEST 3: Tambah & Edit Customer (Cascading update ke Unit & Plans)
// -------------------------------------------------------------
console.log('\n--- TEST 3: Edit Customer (Cascading Rename & Relokasi) ---')
const custId = newId()
const initialCust: Customer = {
  id: custId,
  code: 'PT-TEST',
  name: 'PT NAMA AWAL CUSTOMER',
  location: 'Palembang',
  areaZone: 'Zona Palembang',
  branch: 'PLB',
}
upsert<Customer>('customers', initialCust)

const unitForCust: Unit = {
  id: newId(),
  customerId: custId,
  model: 'L4018',
  serial: 'SN-CUST-1122',
  productFamily: 'Kubota',
  deliveryDate: '2026-09-10',
  hm: 50,
  hmUpdatedAt: '2026-09-10',
}
upsert<Unit>('units', unitForCust)

const plansForCust = db.servicePlans.filter((p) => p.unitId === unitForCust.id)
assert(plansForCust.length > 0, 'Plan servis unit customer berhasil terbentuk')
assert(plansForCust.every((p) => p.customerName === 'PT NAMA AWAL CUSTOMER'), 'Plan servis memiliki nama customer awal')

// Sekarang rename customer dan ubah lokasinya
const renamedCust: Customer = {
  ...initialCust,
  name: 'PT NAMA BARU CUSTOMER MAKMUR',
  location: 'Tanjung Enim',
  areaZone: 'Zona Muara Enim',
}
upsert<Customer>('customers', renamedCust)

const plansAfterCustRename = db.servicePlans.filter((p) => p.unitId === unitForCust.id)
assert(
  plansAfterCustRename.every((p) => p.customerName === 'PT NAMA BARU CUSTOMER MAKMUR'),
  'Seluruh plan servis otomatis berganti nama customer menjadi PT NAMA BARU CUSTOMER MAKMUR',
)
assert(
  plansAfterCustRename.every((p) => p.location === 'Tanjung Enim'),
  'Seluruh plan servis otomatis mengikuti relokasi customer ke Tanjung Enim',
)

// -------------------------------------------------------------
// TEST 4: Plan plannedDate shift -> partRequirements requiredDate sync
// -------------------------------------------------------------
console.log('\n--- TEST 4: Plan Date Shift -> Part Requirements Sync ---')
const targetPlan = plansAfterCustRename.find((p) => p.job === 'PS1') || plansAfterCustRename[0]
targetPlan.plannedDate = '2026-11-25'
upsert<ServicePlan>('servicePlans', targetPlan)

const partsForPlan = (db.partRequirements || []).filter((pr) => pr.servicePlanId === targetPlan.id)
assert(partsForPlan.length > 0, `Plan ${targetPlan.job} memiliki kebutuhan part (${partsForPlan.length} item)`)
assert(
  partsForPlan.every((pr) => pr.requiredDate === '2026-11-25'),
  `Tanggal kebutuhan seluruh spare part otomatis sinkron ke tanggal plan baru (2026-11-25)`,
)

// -------------------------------------------------------------
// TEST 5: Penugasan Karyawan / Mekanik & Cleanup saat Hapus
// -------------------------------------------------------------
console.log('\n--- TEST 5: Karyawan / Mekanik Cleanup saat Dihapus ---')
const mechId = newId()
const newMech: Mechanic = {
  id: mechId,
  name: 'Mekanik Uji Coba Lapangan',
  role: 'Mekanik',
  active: true,
  branch: 'PLB',
}
upsert<Mechanic>('mechanics', newMech)

// Tugaskan mekanik ke plan
targetPlan.mechanicId = mechId
targetPlan.mechanicIds = [mechId]
upsert<ServicePlan>('servicePlans', targetPlan)

assert(
  db.servicePlans.find((p) => p.id === targetPlan.id)?.mechanicId === mechId,
  'Mekanik berhasil ditugaskan pada plan servis',
)

// Hapus mekanik
remove('mechanics', mechId)

const planAfterMechDelete = db.servicePlans.find((p) => p.id === targetPlan.id)!
assert(planAfterMechDelete.mechanicId === undefined, 'mechanicId otomatis dibersihkan (undefined) saat mekanik dihapus')
assert(!planAfterMechDelete.mechanicIds?.includes(mechId), 'mechanicIds tidak lagi memuat ID mekanik yang telah dihapus')

// -------------------------------------------------------------
// TEST 6: Hapus Unit -> Cascade Delete Plans, Part Requirements, Executions
// -------------------------------------------------------------
console.log('\n--- TEST 6: Cascade Delete Unit (No Orphaned Records) ---')
const planIdsBeforeDelete = new Set(db.servicePlans.filter((p) => p.unitId === unitId1).map((p) => p.id))
assert(planIdsBeforeDelete.size > 0, `Terdapat ${planIdsBeforeDelete.size} plan sebelum unit dihapus`)

remove('units', unitId1)

const remainingUnit = db.units.find((u) => u.id === unitId1)
assert(!remainingUnit, 'Unit berhasil dihapus dari db.units')

const remainingPlans = db.servicePlans.filter((p) => planIdsBeforeDelete.has(p.id))
assert(remainingPlans.length === 0, 'Seluruh plan servis milik unit yang dihapus otomatis ikut terhapus bersih (0 ghost plans)')

const remainingParts = (db.partRequirements || []).filter((pr) => planIdsBeforeDelete.has(pr.servicePlanId))
assert(remainingParts.length === 0, 'Seluruh kebutuhan spare part milik plan yang dihapus otomatis ikut terhapus bersih')

// -------------------------------------------------------------
// TEST 7: Custom Pesan WA, Token Dynamic Linking, & Storage/Backup
// -------------------------------------------------------------
console.log('\n--- TEST 7: Custom Pesan WA & Template Sync ---')
const customTemplates = {
  serviceOverdue: 'Pemberitahuan Servis Overdue: #Model (#SN) milik #Customer di #Lokasi terlambat. Hubungi teknisi: #Teknisi.',
}
db.waTemplates = customTemplates
const bundled = bundleCurrentSettingsAndExtras('PLB')
assert(Boolean(bundled.waTemplates), 'Pengaturan template WhatsApp tersertakan dalam bundling backup')

const sampleTokenData: WATokenData = {
  salam: 'Selamat pagi',
  pic: 'Pak Budi',
  customer: 'PT AGRO SEJAHTERA',
  model: 'MX5100',
  sn: 'SN-88221',
  job: 'PS2',
  tanggal: '20/09/2026',
  lokasi: 'Lahat Site',
  hm: '500 HM',
  teknisi: 'Wira Admajaya',
  part: '- Oil Filter (1 pcs)',
  cabang: 'Cabang Palembang',
  garansi: '30/12/2026',
}

const renderedWA = applyWATokens(customTemplates.serviceOverdue, sampleTokenData)
assert(
  renderedWA.includes('MX5100') &&
    renderedWA.includes('SN-88221') &&
    renderedWA.includes('PT AGRO SEJAHTERA') &&
    renderedWA.includes('Lahat Site') &&
    renderedWA.includes('Wira Admajaya'),
  `Pesan WhatsApp kustom berhasil merender seluruh variabel dinamis secara tepat`,
)

console.log('\n======================================================')
console.log('🎉 SEMUA 7 SKENARIO SINKRONISASI RELASIONAL BERHASIL 100%!')
console.log('======================================================\n')
process.exit(0)
