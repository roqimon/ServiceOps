import type { StockRecord, BranchSummary } from '../types/stock'
import { normalizePartNumber, extractItcPartNumbers } from '../utils/stockNormalizer'
import { saveBranchStock, getBranchSummary, getBranchStockRecords, upsertBranchStockPartNumbers, getAllBranchSummaries } from './stockDb'
import { getAllProjects, evaluateProjectReadiness, saveProject } from './projectStorage'
import { saveStockPplb, getStockPplb, clearStockPplb, type StockItem } from '../db'

/**
 * Event Name untuk notifikasi realtime antar modul/halaman
 */
export const STOCK_SYNC_EVENT = 'serviceops:stock-updated'
export const PROJECTS_SYNC_EVENT = 'serviceops:projects-updated'

/**
 * Mengirim broadcast event ke seluruh window/tab saat stok berubah
 */
export function dispatchStockUpdatedEvent(detail: { branch: string; source: string; timestamp?: string }) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(STOCK_SYNC_EVENT, {
        detail: { ...detail, timestamp: new Date().toISOString() },
      })
    )
  }
}

/**
 * 1. Sinkronisasi upload dari Menu Spare Part (/parts) ke Central Stock DB (IndexedDB)
 * Menggunakan mode TARGETED PN UPSERT:
 * Hanya menimpa PN yang ada di file untuk Plant tersebut, sedangkan PN lain di gudang cabang
 * tersebut TETAP DIPERTAHANKAN.
 * Juga mengupdate stok lokal untuk Plan Service dan mere-evaluasi seluruh proyek di RPL Tracker.
 */
export async function syncTargetedUploadToCentral(
  plant: string,
  records: StockRecord[],
  fileName: string,
  originBranch: string = 'PLB'
): Promise<{ updatedSkuCount: number; totalBranchSku: number; totalBranchQty: number }> {
  const normPlant = String(plant || originBranch || 'PLB').trim().toUpperCase()
  const normOrigin = String(originBranch || 'PLB').trim().toUpperCase()

  // 1. Simpan dengan mode Targeted PN Upsert ke IndexedDB Central
  const result = await upsertBranchStockPartNumbers(normPlant, fileName, records)

  // 2. Jika plant yang diupdate adalah cabang basis/aktif (misal PLB), update db.stockPplb & alokasikan plan
  if (normPlant === normOrigin || normPlant === 'PLB' || normPlant === 'PPLB') {
    const allBranchRecords = await getBranchStockRecords(normPlant)
    const stockItems: Record<string, StockItem> = {}
    const now = new Date().toISOString()

    for (const rec of allBranchRecords) {
      if (!rec.material) continue
      stockItems[rec.material] = {
        material: rec.material,
        description: rec.description || '',
        qty: Number(rec.qty) || 0,
        uom: rec.uom || 'PC',
        storageLocation: rec.storageLocation || (normPlant === 'PLB' ? 'PPLB' : normPlant),
        storageBin: rec.storageBin || '—',
        plant: normPlant,
        sourceFile: rec.sourceFile || fileName,
        lastUpdated: rec.uploadedAt || now,
      }
    }
    saveStockPplb(stockItems, fileName)
  }

  // 3. Re-evaluasi seluruh proyek di RPL Tracker
  await reEvaluateAllProjects(normOrigin, getStockPplb())

  // 4. Broadcast event
  dispatchStockUpdatedEvent({ branch: normPlant, source: 'parts-upload' })

  return result
}

/**
 * Kompatibilitas mundur: fungsi lama dipetakan ke syncTargetedUploadToCentral
 */
export async function syncPplbToNationalStock(
  stocks?: Record<string, StockItem>,
  sourceFileName: string = 'Stock PPLB (Spare Part)'
): Promise<{ skuCount: number; totalQty: number }> {
  const stockMap = stocks || getStockPplb()
  const entries = Object.entries(stockMap)

  const records: StockRecord[] = []
  const uniqueMaterials = new Set<string>()
  let totalQty = 0
  const now = new Date().toISOString()

  entries.forEach(([matKey, item], idx) => {
    const mat = item.material || matKey
    const normMat = normalizePartNumber(mat)
    if (!normMat) return

    const qty = Number(item.qty) || 0
    const desc = item.description || ''
    const sBin = item.storageBin || '—'
    const sLoc = item.storageLocation || 'PPLB'
    const uom = item.uom || 'PC'
    const itcParts = extractItcPartNumbers(desc)

    records.push({
      id: `PLB_${normMat}_${sBin}_${sLoc}_${idx}`,
      plant: 'PLB',
      warehouseNumber: 'PLB',
      material: mat,
      normalizedMaterial: normMat,
      description: desc,
      itcParts,
      storageLocation: sLoc,
      storageType: '',
      storageBin: sBin,
      qty,
      uom,
      sourceFile: sourceFileName || item.sourceFile || 'Stock PLB',
      uploadedAt: item.lastUpdated || now,
    })

    uniqueMaterials.add(normMat)
    totalQty += qty
  })

  const res = await syncTargetedUploadToCentral('PLB', records, sourceFileName, 'PLB')
  return { skuCount: res.updatedSkuCount, totalQty }
}

/**
 * 2. Sinkronisasi dari Database Cabang Nasional (Update Stock / stockDb) ke Stok Lokal Plan Service (db.stockPplb)
 * Dipanggil saat user upload stok di menu Part Sourcing -> Update Stock (/sourcing).
 * Menggunakan mode FULL SNAPSHOT REPLACE per cabang.
 * Jika file yang diupload adalah cabang aktif login (e.g. PLB), otomatis memperbarui db.stockPplb & reallocate seluruh plan servis di /plans & /parts!
 */
export async function syncBranchStockToLocal(
  plant: string,
  records: StockRecord[],
  fileName: string,
  originBranch: string = 'PLB'
): Promise<boolean> {
  const normPlant = String(plant || '').trim().toUpperCase()
  const normOrigin = String(originBranch || 'PLB').trim().toUpperCase()

  // Jika cabang yang diupdate adalah cabang aktif atau PLB
  if (normPlant === normOrigin || normPlant === 'PLB' || normPlant === 'PPLB') {
    const stockItems: Record<string, StockItem> = {}
    const now = new Date().toISOString()

    for (const rec of records) {
      if (!rec.material) continue
      stockItems[rec.material] = {
        material: rec.material,
        description: rec.description || '',
        qty: Number(rec.qty) || 0,
        uom: rec.uom || 'PC',
        storageLocation: rec.storageLocation || (normPlant === 'PLB' ? 'PPLB' : normPlant),
        storageBin: rec.storageBin || '—',
        plant: normPlant,
        sourceFile: fileName,
        lastUpdated: rec.uploadedAt || now,
      }
    }

    // Update state global db.stockPplb & reallocate plan service
    saveStockPplb(stockItems, fileName)
  }

  // Apapun cabangnya yang diupdate (PLB, JBI, PKU, SBY, dll), re-evaluasi seluruh proyek di RPL Tracker
  await reEvaluateAllProjects(normOrigin, getStockPplb())

  // Broadcast notifikasi update stok
  dispatchStockUpdatedEvent({ branch: normPlant, source: 'sourcing-upload' })

  return true
}

export const syncBranchStockToLocalPplb = syncBranchStockToLocal

export interface BatchStockSyncItem {
  plant: string
  records: StockRecord[]
  fileName: string
}

/**
 * 2b. Sinkronisasi Batch dari beberapa file cabang sekaligus ke Stok Lokal & RPL Tracker.
 * Menghindari bottleneck dengan hanya melakukan 1 kali re-evaluasi seluruh proyek dan 1 kali broadcast event.
 */
export async function syncBatchBranchStockToLocal(
  batchItems: BatchStockSyncItem[],
  originBranch: string = 'PLB'
): Promise<{ successPlants: string[] }> {
  const normOrigin = String(originBranch || 'PLB').trim().toUpperCase()
  const successPlants: string[] = []

  for (const item of batchItems) {
    const normPlant = String(item.plant || '').trim().toUpperCase()
    if (!successPlants.includes(normPlant)) {
      successPlants.push(normPlant)
    }

    if (normPlant === normOrigin || normPlant === 'PLB' || normPlant === 'PPLB') {
      const stockItems: Record<string, StockItem> = {}
      const now = new Date().toISOString()

      for (const rec of item.records) {
        if (!rec.material) continue
        stockItems[rec.material] = {
          material: rec.material,
          description: rec.description || '',
          qty: Number(rec.qty) || 0,
          uom: rec.uom || 'PC',
          storageLocation: rec.storageLocation || (normPlant === 'PLB' ? 'PPLB' : normPlant),
          storageBin: rec.storageBin || '—',
          plant: normPlant,
          sourceFile: item.fileName,
          lastUpdated: rec.uploadedAt || now,
        }
      }

      saveStockPplb(stockItems, item.fileName)
    }
  }

  // Re-evaluasi seluruh proyek di RPL Tracker satu kali saja untuk seluruh batch
  await reEvaluateAllProjects(normOrigin, getStockPplb())

  // Broadcast notifikasi update stok satu kali saja
  dispatchStockUpdatedEvent({
    branch: successPlants.join(','),
    source: 'sourcing-batch-upload',
  })

  return { successPlants }
}

/**
 * 3. Re-evaluasi seluruh Proyek di RPL Tracker terhadap data stok terbaru
 * Menjamin status kesiapan, diagram persentase, dan rekomendasi STO selalu akurat dan sinkron!
 */
export async function reEvaluateAllProjects(
  originBranch: string = 'PLB',
  localStock?: Record<string, { qty: number }>
): Promise<number> {
  try {
    const projects = getAllProjects()
    if (!projects || projects.length === 0) return 0

    const activeLocalStock = localStock || getStockPplb()
    let updatedCount = 0

    for (const proj of projects) {
      await evaluateProjectReadiness(proj, originBranch, activeLocalStock)
      updatedCount++
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(PROJECTS_SYNC_EVENT, {
          detail: { updatedCount, timestamp: new Date().toISOString() },
        })
      )
    }

    return updatedCount
  } catch (err) {
    console.warn('[stockSyncService] Gagal re-evaluasi proyek:', err)
    return 0
  }
}

/**
 * 4. Inisialisasi Sinkronisasi Otomatis saat Aplikasi Dimuat
 * Memastikan status stok konsisten di seluruh modul (Spare Part, Plan Service, Project & RPL Tracker):
 * - Jika Central Stock (IndexedDB) KOSONG (0 SKU nasional):
 *   Kosongkan stok fisik db.stockPplb, re-alokasikan seluruh plan service ke not-ready,
 *   dan evaluasi ulang seluruh project di RPL Tracker menjadi empty (0 pcs).
 * - Jika Central Stock BERISI stok:
 *   Sinkronkan stok cabang origin (PLB) ke db.stockPplb dan re-evaluasi project.
 */
export async function initializeStockSync(originBranch: string = 'PLB'): Promise<void> {
  try {
    const normOrigin = originBranch.trim().toUpperCase()
    const allSummaries = await getAllBranchSummaries()
    const totalNationalSku = allSummaries.reduce((sum, b) => sum + (b.skuCount || 0), 0)
    const originSummary = allSummaries.find((b) => (b.plant || '').toUpperCase() === normOrigin)

    // KASUS 1: Central Stock KOSONG (tidak ada cabang yang memiliki file stock / 0 SKU)
    if (totalNationalSku === 0) {
      const localStock = getStockPplb()
      const localCount = Object.keys(localStock).length
      let didChange = false

      if (localCount > 0) {
        clearStockPplb(true)
        didChange = true
      }

      const currentProjects = getAllProjects()
      const hasNonEmpty = currentProjects.some(
        (p) => (p.summary?.readyLocalSku || 0) > 0 || (p.summary?.sourcingSku || 0) > 0
      )
      if (hasNonEmpty) {
        await reEvaluateAllProjects(normOrigin, {})
        didChange = true
      }

      if (didChange) {
        dispatchStockUpdatedEvent({ branch: 'ALL', source: 'empty-init' })
      }
      return
    }

    // KASUS 2: Central Stock memiliki data
    const localStock = getStockPplb()
    const localCount = Object.keys(localStock).length
    let didSync = false

    if (originSummary && originSummary.skuCount > 0) {
      if (localCount === 0) {
        console.log(`[stockSyncService] Memuat ${originSummary.skuCount} SKU dari database nasional ke stok lokal ${normOrigin}...`)
        const records = await getBranchStockRecords(normOrigin)
        if (records && records.length > 0) {
          await syncBranchStockToLocalPplb(normOrigin, records, originSummary.fileName || 'National Stock DB')
          didSync = true
        }
      }
    } else {
      if (localCount > 0) {
        clearStockPplb(true)
        didSync = true
      }
    }

    if (didSync) {
      await reEvaluateAllProjects(normOrigin)
    }
  } catch (err) {
    console.warn('[stockSyncService] Inisialisasi sinkronisasi gagal:', err)
  }
}

