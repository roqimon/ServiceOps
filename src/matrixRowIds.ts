import type { ServiceMatrixEntry, MatrixRowItem } from './types'

/**
 * Baris matrix dari data seed (mis. Rental Fleet) tidak memiliki `id`.
 * `undefined` sebagai identitas baris membuat UI memperlakukan SEMUA baris
 * sebagai baris yang sama: hapus 1 baris menghapus seluruh family, edit baris
 * menimpa baris pertama, dan React kehilangan key. Backfill `id` stabil
 * (deterministik dari posisi) supaya aman lintas perangkat & idempoten.
 *
 * @returns true jika ada baris yang baru diberi id (perlu disimpan ke disk).
 */
export function ensureMatrixRowIds(entry: ServiceMatrixEntry): boolean {
  if (!entry || !Array.isArray(entry.rows)) return false
  let changed = false
  entry.rows = entry.rows.map((r: MatrixRowItem, i: number) => {
    if (r?.id) return r
    changed = true
    return { ...r, id: `smrow_${entry.id}_${i}` }
  })
  return changed
}
