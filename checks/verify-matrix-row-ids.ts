// Bukti fix: baris matrix tanpa id menyebabkan hapus 1 baris = hapus SEMUA baris family.
import { ensureMatrixRowIds } from '../src/matrixRowIds'
import rentalMatrixData from '../src/rentalMatrixFamily.json'

let fail = 0
const check = (label: string, cond: boolean) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${label}`)
  if (!cond) fail++
}

// --- 1. Kondisi asli: data seed Rental Fleet tidak punya id ---
const rawRows = (rentalMatrixData as any).rows as any[]
const withoutId = rawRows.filter((r) => !r.id).length
console.log(`Seed Rental Fleet: ${rawRows.length} baris, ${withoutId} tanpa id`)

// --- 2. Reproduksi bug lama (filter dengan id undefined) ---
const buggy = rawRows.filter((r) => r.id !== undefined)
check('bug lama tereproduksi: hapus 1 baris -> 0 baris tersisa', buggy.length === 0)

// --- 3. Setelah backfill ---
const entry: any = { id: 'sm_rental_fleet', productFamily: 'Rental Fleet', intervals: [250, 500, 1000], rows: rawRows }
const changed = ensureMatrixRowIds(entry)
check('ensureMatrixRowIds melaporkan perubahan', changed === true)
check('semua baris kini punya id', entry.rows.every((r: any) => !!r.id))
check('jumlah baris tidak berubah', entry.rows.length === rawRows.length)

const ids = entry.rows.map((r: any) => r.id)
check('id unik semua', new Set(ids).size === ids.length)

// --- 4. Simulasi handleDeleteMatrixRow SETELAH fix ---
const targetId = entry.rows[0].id
const after = entry.rows.filter((r: any) => r.id !== targetId)
check('hapus 1 baris -> sisa 71 (hilang tepat 1)', after.length === entry.rows.length - 1)

// --- 5. Idempoten: pemanggilan kedua tidak mengubah apa pun ---
const before = JSON.stringify(entry.rows.map((r: any) => r.id))
const changed2 = ensureMatrixRowIds(entry)
const afterIds = JSON.stringify(entry.rows.map((r: any) => r.id))
check('pemanggilan kedua tidak mengubah id', before === afterIds)
check('pemanggilan kedua return false', changed2 === false)

// --- 6. Data cacat tidak meledak ---
check('rows kosong aman', ensureMatrixRowIds({ id: 'x', productFamily: 'X', intervals: [], rows: [] } as any) === false)
check('rows undefined aman', ensureMatrixRowIds({ id: 'x', productFamily: 'X', intervals: [] } as any) === false)
check('entry null aman', ensureMatrixRowIds(null as any) === false)

// --- 7. Baris yang sudah punya id TIDAK diubah ---
const keep: any = { id: 'sm_k', productFamily: 'K', intervals: [], rows: [{ id: 'row-1', material: 'A', description: 'B', qty: 1, intervals: [1] }] }
ensureMatrixRowIds(keep)
check('id existing dipertahankan', keep.rows[0].id === 'row-1')

console.log(fail === 0 ? '\nSEMUA LULUS: hapus/edit baris matrix aman & idempoten' : `\n${fail} GAGAL`)
process.exit(fail === 0 ? 0 : 1)
