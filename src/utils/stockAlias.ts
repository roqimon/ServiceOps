import { extractItcPartNumbers, isPartNumberCandidate } from './stockNormalizer'

/**
 * Pencocokan stok PPLB alias-aware (PN pengganti / OLD / ITC).
 *
 * Stok SAP bisa terkunci di bawah PN BARU sementara plan/matrix masih memakai PN
 * LAMA, contoh nyata di db PLB:
 *   key "W9501-45101", description "[OS]HYDRAULIC FILTER (OLD HHTA0-37710)"
 * → kebutuhan HHTA0-37710 harus membaca stok pool W9501-45101.
 *
 * Aturan:
 * - Key stok asli SELALU menang (tidak pernah ditimpa alias) → anti double-count:
 *   seluruh konsumsi pemakaian part dilakukan lewat SATU pool fisik.
 * - Alias hanya aktif bila PN yang dicari tidak punya key asli di stok.
 * - Kandidat alias difilter (isPartNumberCandidate) supaya token junk dari regex
 *   (mis. "ELEMENT", "FROM") tidak dijadikan kunci stok.
 */

export interface StockLike {
  qty?: number
  description?: string
}

const normKey = (s: string): string => (s || '').trim().toUpperCase()

/** Peta alias PN → key stok asli (pool). */
export function buildStockAliasMap(stock?: Record<string, StockLike>): Map<string, string> {
  const aliasToPool = new Map<string, string>()
  if (!stock) return aliasToPool
  for (const [key, item] of Object.entries(stock)) {
    if (!item || typeof item.qty !== 'number' || item.qty <= 0) continue
    const base = normKey(key)
    if (!base) continue
    for (const raw of extractItcPartNumbers(item.description || '')) {
      const alias = normKey(raw)
      if (!alias || alias === base) continue
      if (!isPartNumberCandidate(alias)) continue
      const direct = stock[alias]
      if (direct && Number(direct.qty) > 0) continue // key stok asli (berisi) menang — jangan alias ke atasnya
      if (!aliasToPool.has(alias)) aliasToPool.set(alias, base)
    }
  }
  return aliasToPool
}

/** Key pool stok yang harus dipakai untuk kebutuhan `material` (asli atau via alias). */
export function poolKeyFor(
  stock: Record<string, StockLike> | undefined,
  aliasMap: Map<string, string>,
  material: string,
): string {
  const key = normKey(material)
  const direct = stock?.[key]
  if (direct && Number(direct.qty) > 0) return key
  return aliasMap.get(key) || key
}

/** Jumlah stok yang terlihat untuk `material` (0 bila tidak ada key sama sekali). */
export function stockQtyFor(
  stock: Record<string, StockLike> | undefined,
  aliasMap: Map<string, string>,
  material: string,
): number {
  if (!stock) return 0
  const key = normKey(material)
  const direct = stock[key]
  if (direct && Number(direct.qty) > 0) return Number(direct.qty)
  const pool = aliasMap.get(key)
  if (pool) {
    const it = stock[pool]
    if (it) return Number(it.qty) || 0
  }
  return Number(direct?.qty) || 0
}