/**
 * Verifikasi regresi: data yang sengaja dikosongkan user TIDAK boleh dihidupkan
 * kembali oleh sinkronisasi cloud/disk.
 *
 * Skenario nyata yang dilaporkan user:
 *   1. User kosongkan semua data (unit, karyawan, customer).
 *   2. User upload data karyawan.
 *   3. Data unit MUNCUL KEMBALI.
 *
 * Jalankan: npx tsx checks/check-clear-resurrection.ts
 */
import { mergeBranchData } from '../src/cloudMerge'

type Rec = { id: string; serial?: string; name?: string; job?: string; plannedDate?: string }

const cloudDb = {
  units: [
    { id: 'u1', serial: '138268', branch: 'PLB' },
    { id: 'u2', serial: '347856', branch: 'PLB' },
  ] as Rec[],
  customers: [{ id: 'c1', name: 'CUSTOMER LAMA A' }, { id: 'c2', name: 'CUSTOMER LAMA B' }] as Rec[],
  mechanics: [{ id: 'm1', name: 'MEKANIK LAMA' }] as Rec[],
  servicePlans: [] as Rec[],
}

// Kondisi SETELAH user mengosongkan data, lalu upload karyawan baru.
const localDbAfterClear = {
  units: [] as Rec[],
  customers: [] as Rec[],
  mechanics: [{ id: 'm-new', name: 'KARYAWAN BARU HASIL UPLOAD' }] as Rec[],
  servicePlans: [] as Rec[],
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

// --- KASUS 1 (BUG LAMA): tanpa tombstone, unit/customer lama dihidupkan kembali ---
const tanpaTombstone = mergeBranchData(cloudDb, localDbAfterClear, new Set<string>(), new Set<string>())
assert(
  'BUG TERBUKTI: tanpa tombstone, unit lama dihidupkan kembali oleh cloud',
  tanpaTombstone.merged.units.length === 2,
  `diharapkan 2 (bug), dapat ${tanpaTombstone.merged.units.length}`,
)

// --- KASUS 2 (PERBAIKAN): tombstone durable membuat unit/customer lama TETAP terhapus ---
const tombstones = new Set<string>(['u1', 'u2', 'c1', 'c2'])
const denganTombstone = mergeBranchData(cloudDb, localDbAfterClear, tombstones, new Set<string>())
assert(
  'PERBAIKAN: unit lama tidak dihidupkan kembali',
  denganTombstone.merged.units.length === 0,
  `diharapkan 0, dapat ${denganTombstone.merged.units.length}`,
)
assert(
  'PERBAIKAN: customer lama tidak dihidupkan kembali',
  denganTombstone.merged.customers.length === 0,
  `diharapkan 0, dapat ${denganTombstone.merged.customers.length}`,
)
assert(
  'PERBAIKAN: karyawan hasil upload user TETAP ADA (tidak ikut terhapus)',
  denganTombstone.merged.mechanics.some((m: Rec) => m.name === 'KARYAWAN BARU HASIL UPLOAD'),
  `dapat ${JSON.stringify(denganTombstone.merged.mechanics)}`,
)

// --- KASUS 2b: karyawan yang DIHAPUS user (di-tombstone) tidak boleh dihidupkan kembali ---
const tombstonesMekanik = new Set<string>(['m1'])
const hasilMekanikTerhapus = mergeBranchData(cloudDb, localDbAfterClear, tombstonesMekanik, new Set<string>())
assert(
  'PERBAIKAN: karyawan yang dihapus user tidak dihidupkan kembali dari cloud',
  !hasilMekanikTerhapus.merged.mechanics.some((m: Rec) => m.name === 'MEKANIK LAMA'),
  `dapat ${JSON.stringify(hasilMekanikTerhapus.merged.mechanics)}`,
)

// --- KASUS 3: jalur TANPA pending mutation (applyRemoteBranchData langsung timpa db) ---
// Di jalur ini mergeBranchData tidak dipakai; hanya purgeDeletedFromDb yang menyelamatkan.
// Simulasi isi purgeDeletedFromDb (filter id tombstone + buang part/eksekusi yatim).
function purge(d: any, del: Set<string>) {
  for (const t of ['customers', 'units', 'servicePlans', 'partRequirements', 'mechanics']) {
    if (Array.isArray(d[t])) d[t] = d[t].filter((r: any) => !(r && r.id && del.has(String(r.id))))
  }
  return d
}
const jalurLangsung = purge({ ...structuredClone(cloudDb) }, tombstones)
assert(
  'PERBAIKAN: jalur timpa-langsung dari cloud juga tersaring',
  jalurLangsung.units.length === 0 && jalurLangsung.customers.length === 0,
  `units=${jalurLangsung.units.length} customers=${jalurLangsung.customers.length}`,
)

// --- KASUS 4: unit BARU yang diupload user setelah clear tidak boleh tersaring ---
const tombstonesDenganUnitBaru = new Set<string>(['u1', 'u2', 'c1', 'c2'])
const dbDenganUnitBaru = {
  units: [{ id: 'u-baru-1', serial: '999001', branch: 'PLB' }] as Rec[],
  customers: [{ id: 'c-baru-1', name: 'CUSTOMER BARU' }] as Rec[],
  mechanics: [] as Rec[],
  servicePlans: [] as Rec[],
}
const hasilUnitBaru = mergeBranchData(cloudDb, dbDenganUnitBaru, tombstonesDenganUnitBaru, new Set<string>())
assert(
  'PERBAIKAN: unit & customer BARU milik user tetap tersimpan',
  hasilUnitBaru.merged.units.length === 1 &&
    hasilUnitBaru.merged.units[0].id === 'u-baru-1' &&
    hasilUnitBaru.merged.customers.length === 1,
  `units=${JSON.stringify(hasilUnitBaru.merged.units)} customers=${JSON.stringify(hasilUnitBaru.merged.customers)}`,
)

console.log('')
if (failures === 0) {
  console.log('🎉 SEMUA VERIFIKASI CLEAR-DATA LULUS')
  process.exit(0)
} else {
  console.log(`💥 ${failures} VERIFIKASI GAGAL`)
  process.exit(1)
}
