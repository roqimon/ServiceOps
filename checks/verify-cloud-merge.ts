// Uji pengaman MULTI-SESI: snapshot sesi lama tidak boleh menghapus data sesi lain.
import { mergeBranchData } from '../src/cloudMerge'

let lulus = 0, gagal = 0
function cek(nama: string, syarat: boolean, detail = '') {
  if (syarat) { console.log('OK  ', nama); lulus++ }
  else { console.log('GAGAL', nama, detail); gagal++ }
}

// --- skenario 1: sesi B (memori lama) menyimpan setelah sesi A menambah unit ---
const cloud = {
  customers: [{ id: 'c1', name: 'PT A' }, { id: 'c2', name: 'PT BARU' }],
  units: [{ id: 'u1', model: 'L5018' }, { id: 'u2', model: 'MX5100' }],
  waTemplates: { serviceOverdue: 'TEKS PRODUK' },
}
const localLama = {
  customers: [{ id: 'c1', name: 'PT A' }],
  units: [{ id: 'u1', model: 'L5018' }],
}
const r1 = mergeBranchData(cloud, localLama)
cek('unit baru dari sesi lain tidak hilang', r1.merged.units.some((u: any) => u.id === 'u2'))
cek('customer baru dari sesi lain tidak hilang', r1.merged.customers.some((c: any) => c.id === 'c2'))
cek('data sesi ini tetap ada', r1.merged.units.some((u: any) => u.id === 'u1'))
cek('jumlah dilaporkan benar', r1.totalDiselamatkan === 2, `dapat ${r1.totalDiselamatkan}`)
cek('waTemplates tidak hilang', r1.merged.waTemplates?.serviceOverdue === 'TEKS PRODUK')

// --- skenario 2: edit di id yang sama -> versi sesi ini yang menang ---
const cloud2 = { units: [{ id: 'u1', model: 'LAMA' }] }
const local2 = { units: [{ id: 'u1', model: 'BARU-DIEDit' }] }
const r2 = mergeBranchData(cloud2, local2)
cek('edit sesi ini menang', r2.merged.units[0].model === 'BARU-DIEDit')
cek('tidak ada duplikat', r2.merged.units.length === 1, `dapat ${r2.merged.units.length}`)

// --- skenario 3: hapus data -> tidak dihidupkan lagi (id dibuang dari lokal tidak dianggap baru) ---
const cloud3 = { units: [{ id: 'u1' }, { id: 'u2' }, { id: 'u3' }] }
const local3 = { units: [{ id: 'u1' }] }
const r3a = mergeBranchData(cloud3, local3)
cek('record cloud yang tidak dikenal tetap diselamatkan tanpa deletedIds', r3a.merged.units.length === 3, `dapat ${r3a.merged.units.length}`)
const r3b = mergeBranchData(cloud3, local3, new Set(['u2', 'u3']))
cek('record yang dihapus (deletedIds) TIDAK dihidupkan kembali', r3b.merged.units.length === 1 && !r3b.merged.units.some((u: any) => u.id === 'u2' || u.id === 'u3'))

// --- skenario 4: tabel baru sepenuhnya (local kosong) ---
const r4 = mergeBranchData({ partRequirements: [{ id: 'pr1' }] }, {})
cek('tabel kosong di lokal terisi dari cloud', Array.isArray(r4.merged.partRequirements) && r4.merged.partRequirements.length === 1)

// --- skenario 5: cloud kosong / null -> tidak merusak apa pun ---
const r5 = mergeBranchData(null, { units: [{ id: 'u1' }] })
cek('cloud null aman', r5.merged.units.length === 1 && r5.totalDiselamatkan === 0)
const r6 = mergeBranchData({}, undefined)
cek('local undefined aman', typeof r6.merged === 'object')

// --- skenario 6: record tanpa id tidak dianggap duplikat ---
const r7 = mergeBranchData({ units: [{ model: 'tanpa-id-cloud' }] }, { units: [{ id: 'u1' }] })
cek('record tanpa id tetap diselamatkan', r7.merged.units.length === 2, `dapat ${r7.merged.units.length}`)

console.log(`\nHASIL: ${lulus} lulus, ${gagal} gagal`)
process.exit(gagal === 0 ? 0 : 1)
