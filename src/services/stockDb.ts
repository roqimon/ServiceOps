import type { StockRecord, BranchSummary, SearchResultItem, SearchResultLocation, SearchQueryItem, StockStatusColor } from '../types/stock'
import { normalizePartNumber, stripLeadingZeros, extractItcPartNumbers, parseSingleLine } from '../utils/stockNormalizer'
import { SERVICEOPS_BRANCHES } from '../data/branches'

const DB_NAME = 'ServiceOpsNationalStockDB'
const DB_VERSION = 1

const STORE_RECORDS = 'stock_records'
const STORE_BRANCHES = 'branch_summaries'

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise

  dbPromise = new Promise((resolve, reject) => {
    try {
      if (typeof window === 'undefined' || !window.indexedDB) {
        return reject(new Error('IndexedDB is not available'))
      }

      const request = window.indexedDB.open(DB_NAME, DB_VERSION)

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains(STORE_RECORDS)) {
          const recordStore = db.createObjectStore(STORE_RECORDS, { keyPath: 'id' })
          recordStore.createIndex('plant', 'plant', { unique: false })
          recordStore.createIndex('normalizedMaterial', 'normalizedMaterial', { unique: false })
          recordStore.createIndex('material', 'material', { unique: false })
        }
        if (!db.objectStoreNames.contains(STORE_BRANCHES)) {
          db.createObjectStore(STORE_BRANCHES, { keyPath: 'plant' })
        }
      }

      request.onsuccess = () => {
        const db = request.result
        db.onversionchange = () => {
          try { db.close() } catch {}
          dbPromise = null
        }
        db.onclose = () => {
          dbPromise = null
        }
        resolve(db)
      }

      request.onerror = () => {
        dbPromise = null
        reject(request.error)
      }

      request.onblocked = () => {
        console.warn('[stockDb] IndexedDB open blocked')
      }
    } catch (err) {
      dbPromise = null
      reject(err)
    }
  })

  return dbPromise
}

// Cache memori untuk lookup super cepat (<2ms) tanpa bolak-balik membaca puluhan ribu record dari IndexedDB
let cachedRecords: StockRecord[] | null = null
let cachedIndexes: {
  mapNormalized: Map<string, StockRecord[]>
  mapStripped: Map<string, StockRecord[]>
  mapItc: Map<string, { record: StockRecord; itcPart: string }[]>
} | null = null

export function invalidateStockCache(): void {
  cachedRecords = null
  cachedIndexes = null
}

/**
 * Menyimpan data stok suatu cabang (menggantikan data cabang tersebut secara penuh)
 */
export async function saveBranchStock(
  plant: string,
  summary: BranchSummary,
  records: StockRecord[]
): Promise<void> {
  invalidateStockCache()
  const db = await openDB()
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_RECORDS, STORE_BRANCHES], 'readwrite')
      const recordStore = tx.objectStore(STORE_RECORDS)
      const branchStore = tx.objectStore(STORE_BRANCHES)

      branchStore.put(summary)

      const plantIndex = recordStore.index('plant')
      const getKeysReq = plantIndex.getAllKeys(plant)

      getKeysReq.onsuccess = () => {
        const keys = getKeysReq.result
        for (const k of keys) {
          recordStore.delete(k)
        }
        for (const rec of records) {
          recordStore.put(rec)
        }
      }
      getKeysReq.onerror = () => reject(getKeysReq.error)

      tx.oncomplete = () => {
        invalidateStockCache()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(new Error('Transaction aborted'))
    } catch (err) {
      reject(err)
    }
  })
}

/**
 * Memperbarui stok suatu cabang hanya untuk nomor part (PN) tertentu (Targeted PN Upsert).
 * Menghapus record lama khusus untuk PN yang ada di newRecords pada plant tersebut,
 * lalu menyisipkan newRecords baru, dan memperbarui ringkasan cabang (skuCount, totalQty, binsCount).
 * Part lain di gudang cabang tersebut TETAP DIPERTAHANKAN.
 */
export async function upsertBranchStockPartNumbers(
  plant: string,
  summaryFileName: string,
  newRecords: StockRecord[]
): Promise<{ updatedSkuCount: number; totalBranchSku: number; totalBranchQty: number }> {
  invalidateStockCache()

  // Ambil record yang sudah ada di IndexedDB untuk plant ini
  const existingRecords = await getBranchStockRecords(plant)

  // Ambil kumpulan PN unik yang ada di newRecords
  const newPartNumbers = new Set(
    newRecords
      .map((r) => (r.normalizedMaterial || normalizePartNumber(r.material) || r.material || '').trim().toUpperCase())
      .filter(Boolean)
  )

  // Saring record lama: buang yang PN-nya ada di file baru (supaya rak/bin lama tidak dobel),
  // pertahankan part lain yang tidak disentuh di file upload
  const keptRecords = existingRecords.filter((r) => {
    const matNorm = (r.normalizedMaterial || normalizePartNumber(r.material) || r.material || '').trim().toUpperCase()
    return !newPartNumbers.has(matNorm)
  })

  // Gabungkan record lama yang dipertahankan dengan record baru
  const mergedRecords = [...keptRecords, ...newRecords]

  const uniqueSkus = new Set(
    mergedRecords
      .map((r) => (r.normalizedMaterial || normalizePartNumber(r.material) || r.material || '').trim().toUpperCase())
      .filter(Boolean)
  )
  const totalQty = mergedRecords.reduce((sum, r) => sum + (Number(r.qty) || 0), 0)
  const uniqueBins = new Set(mergedRecords.map((r) => r.storageBin).filter((b) => b && b !== '—'))

  const summary: BranchSummary = {
    plant,
    warehouseNumber: plant,
    fileName: summaryFileName,
    skuCount: uniqueSkus.size,
    totalQty,
    binsCount: uniqueBins.size,
    uploadedAt: new Date().toISOString(),
  }

  // Simpan mergedRecords secara utuh untuk plant ini
  await saveBranchStock(plant, summary, mergedRecords)

  return {
    updatedSkuCount: newPartNumbers.size,
    totalBranchSku: uniqueSkus.size,
    totalBranchQty: totalQty,
  }
}

/**
 * Mengambil ringkasan semua cabang yang sudah diunggah
 */
export async function getAllBranchSummaries(): Promise<BranchSummary[]> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_BRANCHES, 'readonly')
        const store = tx.objectStore(STORE_BRANCHES)
        const req = store.getAll()
        req.onsuccess = () => resolve(req.result || [])
        req.onerror = () => resolve([])
      } catch {
        resolve([])
      }
    })
  } catch {
    return []
  }
}

/**
 * Mengambil ringkasan 1 cabang berdasarkan kode plant
 */
export async function getBranchSummary(plant: string): Promise<BranchSummary | null> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_BRANCHES, 'readonly')
        const store = tx.objectStore(STORE_BRANCHES)
        const req = store.get(plant)
        req.onsuccess = () => resolve(req.result || null)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  } catch {
    return null
  }
}

/**
 * Mengambil seluruh baris data stok 1 cabang
 */
export async function getBranchStockRecords(plant: string): Promise<StockRecord[]> {
  try {
    const db = await openDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_RECORDS, 'readonly')
        const store = tx.objectStore(STORE_RECORDS)
        const idx = store.index('plant')
        const req = idx.getAll(plant)
        req.onsuccess = () => resolve(req.result || [])
        req.onerror = () => resolve([])
      } catch {
        resolve([])
      }
    })
  } catch {
    return []
  }
}

/**
 * Menghapus data stok 1 cabang
 */
export async function deleteBranchStock(plant: string): Promise<void> {
  invalidateStockCache()
  const db = await openDB()
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_RECORDS, STORE_BRANCHES], 'readwrite')
      const recordStore = tx.objectStore(STORE_RECORDS)
      const branchStore = tx.objectStore(STORE_BRANCHES)

      const plantIndex = recordStore.index('plant')
      const getKeysReq = plantIndex.getAllKeys(plant)

      getKeysReq.onsuccess = () => {
        const keys = getKeysReq.result
        for (const k of keys) {
          recordStore.delete(k)
        }
        branchStore.delete(plant)
      }
      getKeysReq.onerror = () => reject(getKeysReq.error)

      tx.oncomplete = () => {
        invalidateStockCache()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    } catch (err) {
      reject(err)
    }
  })
}

/**
 * Mengosongkan seluruh database (Reset)
 */
export async function clearAllStock(): Promise<void> {
  invalidateStockCache()
  const db = await openDB()
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction([STORE_RECORDS, STORE_BRANCHES], 'readwrite')
      tx.objectStore(STORE_RECORDS).clear()
      tx.objectStore(STORE_BRANCHES).clear()
      tx.oncomplete = () => {
        invalidateStockCache()
        resolve()
      }
      tx.onerror = () => reject(tx.error)
    } catch (err) {
      reject(err)
    }
  })
}

/**
 * Pencarian batch untuk sejumlah query input (bisa string biasa atau SearchQueryItem dengan requestedQty & desc)
 */
export async function searchStockBatch(
  queryInputs: (string | SearchQueryItem)[],
  activeBranches: string[],
  originBranch = 'PLB'
): Promise<SearchResultItem[]> {
  // Pastikan daftar cabang minimal mencakup 12 cabang ServiceOps
  const branchList = activeBranches && activeBranches.length > 0
    ? activeBranches
    : SERVICEOPS_BRANCHES.map((b) => b.code)

  // 1. Cek apakah index memori sudah tersedia di cache
  if (!cachedIndexes) {
    let allRecords: StockRecord[] = cachedRecords || []

    if (allRecords.length === 0) {
      // Baca dari IndexedDB dengan safety timeout 3 detik
      try {
        const db = await openDB()
        allRecords = await new Promise<StockRecord[]>((resolve) => {
          const timer = setTimeout(() => resolve([]), 3000)
          try {
            const tx = db.transaction(STORE_RECORDS, 'readonly')
            const store = tx.objectStore(STORE_RECORDS)
            const req = store.getAll()
            req.onsuccess = () => {
              clearTimeout(timer)
              resolve(req.result || [])
            }
            req.onerror = () => {
              clearTimeout(timer)
              resolve([])
            }
          } catch {
            clearTimeout(timer)
            resolve([])
          }
        })
      } catch (err) {
        console.warn('[stockDb] IndexedDB read failed, using memory fallback:', err)
      }

      // Catatan: tidak ada auto-load data sampel di sini. Database kosong berarti user
      // memang belum mengunggah stok (atau sengaja menghapusnya) -> hasil pencarian
      // harus jujur melaporkan kosong, bukan menampilkan part dari data contoh.

      cachedRecords = allRecords
    }

    // Bangun lookup index di memori sekali saja
    const mapNormalized = new Map<string, StockRecord[]>()
    const mapStripped = new Map<string, StockRecord[]>()
    const mapItc = new Map<string, { record: StockRecord; itcPart: string }[]>()

    for (const rec of allRecords) {
      const norm = rec.normalizedMaterial
      const strip = stripLeadingZeros(norm)

      if (!mapNormalized.has(norm)) mapNormalized.set(norm, [])
      mapNormalized.get(norm)!.push(rec)

      if (!mapStripped.has(strip)) mapStripped.set(strip, [])
      mapStripped.get(strip)!.push(rec)

      const itcList = rec.itcParts || extractItcPartNumbers(rec.description)
      for (const itc of itcList) {
        const itcNorm = normalizePartNumber(itc)
        const itcStrip = stripLeadingZeros(itcNorm)
        if (itcNorm) {
          if (!mapItc.has(itcNorm)) mapItc.set(itcNorm, [])
          mapItc.get(itcNorm)!.push({ record: rec, itcPart: itc })
        }
        if (itcStrip && itcStrip !== itcNorm) {
          if (!mapItc.has(itcStrip)) mapItc.set(itcStrip, [])
          mapItc.get(itcStrip)!.push({ record: rec, itcPart: itc })
        }
      }
    }

    cachedIndexes = { mapNormalized, mapStripped, mapItc }
  }

  const { mapNormalized, mapStripped, mapItc } = cachedIndexes

  const results: SearchResultItem[] = []

  for (const rawQuery of queryInputs) {
    let queryItem: SearchQueryItem = typeof rawQuery === 'string'
      ? { partNumber: rawQuery }
      : { ...rawQuery }

    // Jika partNumber ternyata masih mengandung trailing angka (misal "15521-43160 1")
    if (queryItem.requestedQty === undefined && /\s+[0-9]+/.test(queryItem.partNumber)) {
      const parsed = parseSingleLine(queryItem.partNumber)
      if (parsed && parsed.partNumber) {
        queryItem.partNumber = parsed.partNumber
        if (parsed.requestedQty !== undefined) {
          queryItem.requestedQty = parsed.requestedQty
        }
        if (parsed.uom) {
          queryItem.uom = parsed.uom
        }
      }
    }

    const rawPn = queryItem.partNumber
    const normInput = normalizePartNumber(rawPn)
    const stripInput = stripLeadingZeros(normInput)
    const requestedQty = queryItem.requestedQty

    // 1. Cari kecocokan di nomor part utama (Material)
    let matchedRecords = mapNormalized.get(normInput)
    let isSubstitute = false

    if (!matchedRecords || matchedRecords.length === 0) {
      matchedRecords = mapStripped.get(stripInput) || []
    }

    // 2. Jika tidak ditemukan di nomor part utama, cari di part pengganti / ITC / OLD!
    if (matchedRecords.length === 0) {
      const itcMatches = mapItc.get(normInput) || mapItc.get(stripInput)
      if (itcMatches && itcMatches.length > 0) {
        matchedRecords = itcMatches.map((m) => m.record)
        isSubstitute = true
      }
    }

    if (matchedRecords.length === 0) {
      // Part tidak ditemukan di database manapun
      const branchQuantities: Record<string, number> = {}
      for (const b of branchList) {
        branchQuantities[b] = 0
      }

      results.push({
        queryInput: rawPn,
        normalized: normInput,
        found: false,
        material: rawPn,
        description: queryItem.description || 'Tidak Ditemukan di Database',
        uom: queryItem.uom || 'PC',
        totalNationalQty: 0,
        requestedQty,
        deficitQty: requestedQty !== undefined ? requestedQty : undefined,
        statusColor: 'red',
        statusLabel: 'Kosong Se-IW',
        branchQuantities,
        locations: [],
      })
      continue
    }

    // Hitung stok per cabang & kumpulkan lokasi bin
    let totalNational = 0
    let primaryDesc = queryItem.description || ''
    let primaryMat = rawPn
    let primaryUom = queryItem.uom || 'PC'
    const branchQuantities: Record<string, number> = {}
    for (const b of branchList) {
      branchQuantities[b] = 0
    }

    const locations: SearchResultLocation[] = []

    for (const rec of matchedRecords) {
      if (!primaryDesc && rec.description) primaryDesc = rec.description
      if (rec.material) primaryMat = rec.material
      if (rec.uom) primaryUom = rec.uom

      const plant = rec.plant || rec.warehouseNumber || 'UNKNOWN'
      const qty = rec.qty || 0

      branchQuantities[plant] = (branchQuantities[plant] || 0) + qty
      totalNational += qty

      if (qty > 0) {
        locations.push({
          plant,
          storageLocation: rec.storageLocation || '',
          storageBin: rec.storageBin || '—',
          qty,
          uom: rec.uom || 'PC',
          aging: rec.aging,
        })
      }
    }

    // Hitung Defisit & Status Warna (Hijau/Biru/Orange/Merah)
    const localStock = branchQuantities[originBranch] || 0
    const otherBranchesStock = totalNational - localStock
    let deficitQty: number | undefined = undefined

    let statusColor: StockStatusColor = 'red'
    let statusLabel = 'Kosong Se-IW'

    if (totalNational === 0) {
      statusColor = 'red'
      statusLabel = 'Kosong Se-IW'
      deficitQty = requestedQty
    } else if (requestedQty !== undefined && requestedQty > 0) {
      if (localStock >= requestedQty) {
        statusColor = 'green'
        statusLabel = `Full ${originBranch}`
        deficitQty = 0
      } else if (localStock > 0 && localStock < requestedQty) {
        statusColor = 'blue'
        statusLabel = `Partial (${localStock}/${requestedQty})`
        deficitQty = requestedQty - totalNational > 0 ? requestedQty - totalNational : 0
      } else if (localStock === 0 && otherBranchesStock > 0) {
        statusColor = 'orange'
        statusLabel = 'Hanya di Cabang Lain'
        deficitQty = requestedQty - totalNational > 0 ? requestedQty - totalNational : 0
      } else {
        statusColor = 'red'
        statusLabel = 'Kosong Se-IW'
        deficitQty = requestedQty
      }
    } else {
      if (localStock > 0) {
        statusColor = 'green'
        statusLabel = `Full ${originBranch}`
      } else if (otherBranchesStock > 0) {
        statusColor = 'orange'
        statusLabel = 'Hanya di Cabang Lain'
      } else {
        statusColor = 'red'
        statusLabel = 'Kosong Se-IW'
      }
    }

    results.push({
      queryInput: rawPn,
      normalized: normInput,
      found: true,
      isSubstitute,
      substituteOriginalQuery: isSubstitute ? rawPn : undefined,
      actualMaterial: primaryMat,
      material: isSubstitute ? `${primaryMat} (Substitusi / ITC untuk ${rawPn})` : primaryMat,
      description: primaryDesc || 'Spare Part',
      uom: primaryUom,
      totalNationalQty: totalNational,
      requestedQty,
      deficitQty,
      statusColor,
      statusLabel,
      branchQuantities,
      locations,
    })
  }

  return results
}
