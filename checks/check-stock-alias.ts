/**
 * check-stock-alias.ts — regresi pencocokan stok alias-aware (PN pengganti OLD/ITC).
 *
 * Kasus nyata yang dilindungi (data PLB):
 *   stok key "W9501-45101", description "[OS]HYDRAULIC FILTER (OLD HHTA0-37710)"
 *   → kebutuhan PN lama HHTA0-37710 HARUS membaca stok 31 tsb.
 * Sekaligus memastikan tidak ada double-count: pool fisik tetap satu.
 */
import { buildStockAliasMap, poolKeyFor, stockQtyFor } from '../src/utils/stockAlias.ts'

const assert = (cond: boolean, msg: string) => { if (!cond) { console.error('FAIL:', msg); process.exit(1) } }

const stock = {
  'W9501-45101': { qty: 31, description: '[OS]HYDRAULIC FILTER (OLD HHTA0-37710)' },
  '01754-50612': { qty: 7, description: '[OS]BOLT,SEMS (ITC 01754-50612)' },
  '600-211-1231': { qty: 18, description: 'OIL FILTER' },
  'TC499-80150': { qty: 4, description: '[OS]SEAL (SUB TC499-80150)' },
  'ELEMENT': { qty: 5, description: 'ELEMENT (OLD ELEMENT)' },
}

const alias = buildStockAliasMap(stock)

// 1. PN lama menemukan stok PN baru
assert(stockQtyFor(stock, alias, 'HHTA0-37710') === 31, 'OLD alias -> stock 31')
assert(poolKeyFor(stock, alias, 'HHTA0-37710') === 'W9501-45101', 'OLD alias -> pool key')
// 2. ITC & SUB juga dikenali
assert(stockQtyFor(stock, alias, '01754-50612') === 7, 'ITC alias -> stock 7')
assert(stockQtyFor(stock, alias, 'TC499-80150') === 4, 'SUB alias -> stock 4')
// 3. key asli tidak pernah ditimpa alias
assert(stockQtyFor(stock, alias, 'W9501-45101') === 31, 'real key still resolves')
assert(poolKeyFor(stock, alias, '600-211-1231') === '600-211-1231', 'no alias for plain PN')
// 4. anti-junk: token non-PN ("ELEMENT") tidak jadi alias
assert(!alias.has('ELEMENT'), 'junk token not registered as alias')
// 5. PN tanpa stok tetap 0
assert(stockQtyFor(stock, alias, '15521-43160') === 0, 'unknown PN -> 0')
// 6. key stok qty 0 TIDAK menutup alias dari key lain (lubang yang pernah ada)
const stock2 = {
  ...stock,
  '600-211-2110': { qty: 0, description: 'X' },
  '600-211-2111': { qty: 3, description: '[OS]GASKET (OLD 600-211-2110)' },
}
const alias2 = buildStockAliasMap(stock2)
assert(stockQtyFor(stock2, alias2, '600-211-2110') === 3, 'alias resolvable via qty>0 pool even when own key exists with qty 0')

// 7. anti double-count: jumlah pool = jumlah key asli (alias tidak menambah pool)
const poolTotal = Object.entries(stock)
  .filter(([k]) => !alias.has(k))
  .reduce((s, [, v]) => s + (v.qty || 0), 0)
assert(poolTotal === 65, `pool total stays 31+7+18+4+5 = 65, got ${poolTotal}`)

console.log('✅ STOCK ALIAS CHECKS PASSED')
console.log('   OLD/ITC/SUB terdeteksi, key asli menang, token junk diabaikan, pool tidak digandakan')