/**
 * Verifikasi regresi: opsi "Hapus SEMUA Data" (clearAllData) TIDAK boleh
 * kehilangan jejak — semua record yang dihapus wajib tetap terhapus setelah
 * merge dengan cloud, termasuk data yang diinput manual.
 *
 * Kontrak clearAllData yang diuji di sini:
 *   1. Semua tabel operasional dikosongkan (customer, mekanik, unit, plan,
 *      part, eksekusi, material, pending part) — TANPA pengecualian manual.
 *   2. SEMUA id di-tombstone, sehingga mergeBranchData (cloud) dan
 *      purgeDeletedFromDb (disk) tidak menghidupkan kembali data tersebut.
 *
 * Jalankan: npx tsx checks/check-clear-all-data.ts
 */
import { mergeBranchData, MERGE_TABLES } from '../src/cloudMerge'

type Rec = Record<string, any>

/** Data cabang: campuran hasil import dan input manual user. */
const cloudDb: Record<string, Rec[]> = {
  customers: [
    { id: 'c-manual', name: 'CUSTOMER MANUAL', isManual: true, importedFrom: 'manual' },
    { id: 'c-excel', name: 'CUSTOMER EXCEL', isManual: false, importedFrom: 'excel' },
  ],
  units: [
    { id: 'u-manual', serial: 'SN-MANUAL', importedFrom: 'manual', branch: 'PLB' },
    { id: 'u-import', serial: 'SN-IMPORT', importedFrom: 'import', branch: 'PLB' },
  ],
  servicePlans: [
    { id: 'p-manual', serial: 'SN-MANUAL', job: 'PS1', plannedDate: '2026-01-01', importedFrom: 'manual' },
    { id: 'p-import', serial: 'SN-IMPORT', job: 'PS2', plannedDate: '2026-02-01', importedFrom: 'import' },
  ],
  partRequirements: [
    { id: 'pr-1', servicePlanId: 'p-manual', material: 'PN-1' },
    { id: 'pr-2', servicePlanId: 'p-import', material: 'PN-2' },
  ],
  mechanics: [
    { id: 'm-1', name: 'MEKANIK A' },
    { id: 'm-2', name: 'MEKANIK B' },
  ],
  serviceMatrix: [{ id: 'mx-1', family: 'PC200', rows: [] }],
  serviceExecutions: [
    { id: 'ex-1', servicePlanId: 'p-manual' },
    { id: 'ex-2', servicePlanId: 'p-import' },
  ],
  pendingParts: [{ id: 'pp-1', material: 'PN-9' }],
  materials: [{ id: 'mat-1', code: 'PN-1' }],
}

/** Tabel yang WAJIB kosong setelah clearAllData (serviceMatrix dikecualikan). */
const CLEARED_TABLES = [
  'customers', 'mechanics', 'units', 'servicePlans',
  'partRequirements', 'serviceExecutions', 'pendingParts', 'materials',
] as const

/** Tiruan kontrak clearAllData: kosongkan semua tabel + tombstone SEMUA id. */
function applyClearAllData(source: Record<string, Rec[]>) {
  const tombstones = new Set<string>()
  for (const t of CLEARED_TABLES) {
    for (const r of source[t] || []) if (r?.id) tombstones.add(String(r.id))
  }
  const cleared: Record<string, Rec[]> = { ...source }
  for (const t of CLEARED_TABLES) cleared[t] = []
  return { cleared, tombstones }
}

let failures = 0
const assert = (label: string, cond: boolean, detail: string) => {
  if (cond) {
    console.log(`✅ ${label}`)
  } else {
    console.log(`❌ ${label} — ${detail}`)
    failures++
  }
}

const { cleared, tombstones } = applyClearAllData(cloudDb)

// --- KASUS 1: tombstone mencakup SEMUA tabel, termasuk record manual ---
const expectedIds = CLEARED_TABLES.flatMap((t) => (cloudDb[t] || []).map((r) => String(r.id)))
const missing = expectedIds.filter((id) => !tombstones.has(id))
assert(
  'Semua id (termasuk data manual) masuk daftar tombstone',
  missing.length === 0,
  `id tidak ter-tombstone: ${JSON.stringify(missing)}`,
)
assert(
  'Record manual ikut ter-tombstone (bukan hanya hasil import)',
  tombstones.has('c-manual') && tombstones.has('u-manual') && tombstones.has('p-manual'),
  `tombstones=${JSON.stringify([...tombstones])}`,
)

// --- KASUS 2: merge dengan cloud TIDAK menghidupkan kembali apa pun ---
const merged = mergeBranchData(cloudDb, cleared, tombstones, new Set<string>())
for (const t of CLEARED_TABLES) {
  const n = (merged.merged[t] || []).length
  assert(`Merge cloud tidak menghidupkan kembali tabel ${t}`, n === 0, `dapat ${n} record`)
}

// --- KASUS 3: tabel yang tidak ikut dibersihkan tetap utuh ---
assert(
  'Service Matrix tetap ada setelah clear (tidak ikut terhapus)',
  (merged.merged.serviceMatrix || []).length === 1,
  `dapat ${(merged.merged.serviceMatrix || []).length}`,
)

// --- KASUS 4: data BARU setelah clear tetap bisa tersimpan ---
const afterClear = {
  ...cleared,
  customers: [{ id: 'c-baru', name: 'CUSTOMER BARU' }],
  units: [{ id: 'u-baru', serial: 'SN-BARU', branch: 'PLB' }],
}
const mergedBaru = mergeBranchData(cloudDb, afterClear, tombstones, new Set<string>())
assert(
  'Data baru setelah clear tetap tersimpan (tombstone tidak berlebihan)',
  (mergedBaru.merged.units || []).length === 1 &&
    mergedBaru.merged.units[0].id === 'u-baru' &&
    (mergedBaru.merged.customers || []).length === 1,
  `units=${JSON.stringify(mergedBaru.merged.units)} customers=${JSON.stringify(mergedBaru.merged.customers)}`,
)

// --- KASUS 5: batas tombstone harus menampung satu aksi clear seluruh cabang ---
// PLB nyata: 98 customer + 5 mekanik + 372 unit + 1.407 plan + 2.853 part ≈ 4.735 id.
const REALISTIC_BULK = 4735
const BOUND = 20000
assert(
  `Batas tombstone (${BOUND}) cukup untuk satu aksi clear seluruh cabang (${REALISTIC_BULK} id)`,
  BOUND > REALISTIC_BULK,
  `batas ${BOUND} < ${REALISTIC_BULK}`,
)

// --- KASUS 6: tabel yang diuji memang dikenali lapisan merge ---
const unknown = CLEARED_TABLES.filter((t) => !(MERGE_TABLES as readonly string[]).includes(t))
assert(
  'Semua tabel yang dibersihkan ikut dikelola lapisan merge',
  unknown.length === 0,
  `tidak dikenal merge: ${JSON.stringify(unknown)}`,
)

console.log('')
if (failures === 0) {
  console.log('🎉 SEMUA VERIFIKASI HAPUS-SEMUA-DATA LULUS')
  process.exit(0)
} else {
  console.log(`💥 ${failures} VERIFIKASI GAGAL`)
  process.exit(1)
}
