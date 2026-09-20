import type { StockRecord, BranchSummary } from '../types/stock'
import { normalizePartNumber, extractItcPartNumbers } from '../utils/stockNormalizer'
import { saveBranchStock, getBranchSummary, getBranchStockRecords } from './stockDb'
import { getAllProjects, evaluateProjectReadiness, saveProject } from './projectStorage'
import { saveStockPplb, getStockPplb, type StockItem } from '../db'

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
 * 1. Sinkronisasi dari Stok Lokal PPLB (Spare Part / db.stockPplb) ke Database Nasional (stockDb / IndexedDB)
 * Dipanggil saat user upload stok di menu Spare Part (/parts).
 * Otomatis memperbarui stok PLB se-Indonesia dan me-re-evaluasi seluruh project di RPL Tracker!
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

  const summary: BranchSummary = {
    plant: 'PLB',
    warehouseNumber: 'PLB',
    fileName: sourceFileName,
    skuCount: uniqueMaterials.size,
    totalQty,
    binsCount: records.filter((r) => r.storageBin && r.storageBin !== '—').length,
    uploadedAt: now,
  }

  // Simpan ke IndexedDB National Stock — merge (Parts upload hanya list PN, jangan replace full)
  const existingRecords = await getBranchStockRecords('PLB')
  const materialsInFile = new Set(records.map(r => r.material?.trim().toUpperCase()).filter(Boolean))
  const keptExisting = existingRecords.filter(r => {
    const mat = (r.material || '').trim().toUpperCase()
    return !materialsInFile.has(mat)
  })
  const mergedRecords = [...keptExisting, ...records]
  const mergedSummary: BranchSummary = {
    plant: 'PLB',
    warehouseNumber: 'PLB',
    fileName: sourceFileName,
    skuCount: new Set(mergedRecords.map(r => (r.normalizedMaterial || r.material || ''))).size,
    totalQty: mergedRecords.reduce((s, r) => s + (Number(r.qty) || 0), 0),
    binsCount: mergedRecords.filter(r => r.storageBin && r.storageBin !== '—').length,
    uploadedAt: now,
  }
  await saveBranchStock('PLB', mergedSummary, mergedRecords)

  // Otomatis re-evaluasi seluruh proyek di RPL Tracker
  await reEvaluateAllProjects('PLB', stockMap)

  // Broadcast notifikasi
  dispatchStockUpdatedEvent({ branch: 'PLB', source: 'parts-upload' })

  return { skuCount: uniqueMaterials.size, totalQty }
}

/**
 * 2. Sinkronisasi dari Database Cabang Nasional (Update Stock / stockDb) ke Stok Lokal PPLB (db.stockPplb)
 * Dipanggil saat user upload stok di menu Part Sourcing -> Update Stock (/sourcing).
 * Jika file yang diupload adalah cabang PLB, otomatis memperbarui db.stockPplb & reallocate seluruh plan servis di /plans & /parts!
 */
export async function syncBranchStockToLocalPplb(
  plant: string,
  records: StockRecord[],
  fileName: string
): Promise<boolean> {
  const normPlant = String(plant || '').trim().toUpperCase()

  // Jika cabang yang diupdate adalah PLB (atau PPLB)
  if (normPlant === 'PLB' || normPlant === 'PPLB') {
    const stockItems: Record<string, StockItem> = {}
    const now = new Date().toISOString()

    for (const rec of records) {
      if (!rec.material) continue
      stockItems[rec.material] = {
        material: rec.material,
        description: rec.description || '',
        qty: Number(rec.qty) || 0,
        uom: rec.uom || 'PC',
        storageLocation: rec.storageLocation || 'PPLB',
        storageBin: rec.storageBin || '—',
        plant: 'PLB',
        sourceFile: fileName,
        lastUpdated: rec.uploadedAt || now,
      }
    }

    // Update state global db.stockPplb & reallocate plan service
    saveStockPplb(stockItems, fileName)
  }

  // Apapun cabangnya yang diupdate (PLB, JBI, PKU, dll), re-evaluasi seluruh proyek di RPL Tracker
  await reEvaluateAllProjects('PLB', getStockPplb())

  // Broadcast notifikasi update stok
  dispatchStockUpdatedEvent({ branch: normPlant, source: 'sourcing-upload' })

  return true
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
 * Memastikan jika ada data di db.stockPplb namun belum ada di IndexedDB (atau sebaliknya),
 * keduanya langsung terhubung dan tersinkronisasi secara otomatis.
 */
export async function initializeStockSync(originBranch: string = 'PLB'): Promise<void> {
  try {
    const localStock = getStockPplb()
    const localCount = Object.keys(localStock).length

    const plbSummary = await getBranchSummary('PLB')

    // Kasus A: Ada stok lokal di database ServiceOps tapi IndexedDB PLB masih kosong
    if (localCount > 0 && (!plbSummary || plbSummary.skuCount === 0)) {
      console.log(`[stockSyncService] Mengintegrasikan ${localCount} SKU PPLB ke database nasional...`)
      await syncPplbToNationalStock(localStock, 'Auto-Sync ServiceOps PPLB')
    }
    // Kasus B: IndexedDB memiliki stok PLB tapi db.stockPplb lokal kosong
    else if (localCount === 0 && plbSummary && plbSummary.skuCount > 0) {
      console.log(`[stockSyncService] Memuat ${plbSummary.skuCount} SKU dari database nasional ke stok lokal PPLB...`)
      const records = await getBranchStockRecords('PLB')
      if (records && records.length > 0) {
        await syncBranchStockToLocalPplb('PLB', records, plbSummary.fileName || 'National Stock DB')
      }
    }
  } catch (err) {
    console.warn('[stockSyncService] Inisialisasi sinkronisasi gagal:', err)
  }
}
