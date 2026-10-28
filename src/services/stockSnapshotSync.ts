import type { BranchSummary, StockRecord } from '../types/stock'
import { stockSnapshotApi, type DeletedStockSnapshotManifestEntry, type StockSnapshot, type StockSnapshotManifestEntry } from './stockSnapshotApi'
import {
  clearAllStock,
  deleteBranchStock,
  getAllBranchSummaries,
  getBranchSummary,
  saveBranchStock,
} from './stockDb'

export interface StockSnapshotClient {
  list(): Promise<{ snapshots: StockSnapshotManifestEntry[]; deletedSnapshots: DeletedStockSnapshotManifestEntry[] }>
  get(plant: string): Promise<StockSnapshot>
  put(plant: string, summary: BranchSummary, records: StockRecord[], expectedVersion: string | null): Promise<StockSnapshot>
  remove(plant: string, expectedVersion: string): Promise<void>
  clear(): Promise<void>
}

export interface StockSnapshotCache {
  listSummaries(): Promise<BranchSummary[]>
  getSummary(plant: string): Promise<BranchSummary | null>
  save(plant: string, summary: BranchSummary, records: StockRecord[]): Promise<void>
  remove(plant: string): Promise<void>
  clear(): Promise<void>
}

export interface StockSnapshotSyncResult {
  status: 'online' | 'offline' | 'stale' | 'cache-error'
  summaries: BranchSummary[]
  localOnlyPlants: string[]
  missingOnServerPlants?: string[]
  error?: string
}

const stockDbCache: StockSnapshotCache = {
  listSummaries: getAllBranchSummaries,
  getSummary: getBranchSummary,
  save: saveBranchStock,
  remove: deleteBranchStock,
  clear: clearAllStock,
}

function markedServerSummary(summary: BranchSummary, version: string, revision: number): BranchSummary {
  return {
    ...summary,
    snapshotVersion: version,
    snapshotRevision: revision,
    isLocalOnlySnapshot: false,
  }
}

function isValidServerSummary(value: unknown, plant: string): value is BranchSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const summary = value as BranchSummary
  return String(summary.plant || '').trim().toUpperCase() === plant
    && typeof summary.warehouseNumber === 'string' && Boolean(summary.warehouseNumber.trim())
    && typeof summary.fileName === 'string' && Boolean(summary.fileName.trim()) && summary.fileName.length <= 255
    && Number.isInteger(summary.skuCount) && summary.skuCount >= 1
    && Number.isFinite(summary.totalQty) && summary.totalQty >= 0
    && Number.isInteger(summary.binsCount) && summary.binsCount >= 0
    && typeof summary.uploadedAt === 'string' && Boolean(summary.uploadedAt)
}

function asLocalOnly(summary: BranchSummary): BranchSummary {
  return {
    ...summary,
    snapshotVersion: undefined,
    snapshotRevision: undefined,
    isLocalOnlySnapshot: true,
  }
}

function tombstoneSupersedesCache(tombstone: DeletedStockSnapshotManifestEntry, summary: BranchSummary): boolean {
  const cachedVersion = String(summary.snapshotVersion || '')
  const cachedRevision = Number(summary.snapshotRevision) || 0
  const cachedRecordId = cachedVersion.split(':')[0]
  const tombstoneRecordId = tombstone.version.split(':')[0]
  return cachedRecordId !== tombstoneRecordId || tombstone.revision >= cachedRevision
}

async function cachedSummaries(cache: StockSnapshotCache): Promise<BranchSummary[]> {
  return cache.listSummaries()
}

export async function synchronizeStockSnapshotCache(
  api: StockSnapshotClient = stockSnapshotApi,
  cache: StockSnapshotCache = stockDbCache,
): Promise<StockSnapshotSyncResult> {
  let failureSource: 'server' | 'cache' = 'server'
  try {
    const manifestResult = await api.list()
    if (!Array.isArray(manifestResult?.snapshots) || !Array.isArray(manifestResult?.deletedSnapshots)) throw new Error('Daftar snapshot server tidak valid.')

    const manifest = manifestResult.snapshots
    const serverPlants = new Set(manifest.map((snapshot) => snapshot.plant))
    const deletedByPlant = new Map(manifestResult.deletedSnapshots.map((snapshot) => [snapshot.plant, snapshot]))
    for (const entry of manifest) {
      if (!entry.plant || !entry.version || !Number.isInteger(entry.revision) || entry.revision < 1 || !isValidServerSummary(entry.summary, entry.plant)) {
        throw new Error('Metadata snapshot server tidak valid.')
      }
    }
    for (const tombstone of manifestResult.deletedSnapshots) {
      if (!tombstone.plant || !tombstone.version || !Number.isInteger(tombstone.revision) || tombstone.revision < 1) {
        throw new Error('Metadata penghapusan snapshot server tidak valid.')
      }
    }
    failureSource = 'cache'
    const currentSummaries = new Map((await cachedSummaries(cache)).map((summary) => [summary.plant, summary]))

    for (const entry of manifest) {
      const cached = currentSummaries.get(entry.plant)
      if (cached?.snapshotVersion === entry.version) continue

      failureSource = 'server'
      const snapshot = await api.get(entry.plant)
      if (snapshot.plant !== entry.plant
        || snapshot.version !== entry.version
        || snapshot.revision !== entry.revision
        || !Array.isArray(snapshot.records)
        || snapshot.records.length === 0
        || !isValidServerSummary(snapshot.summary, entry.plant)) {
        throw new Error(`Snapshot server untuk ${entry.plant} tidak valid.`)
      }
      failureSource = 'cache'
      await cache.save(
        snapshot.plant,
        markedServerSummary(snapshot.summary, snapshot.version, snapshot.revision),
        snapshot.records,
      )
      currentSummaries.set(snapshot.plant, markedServerSummary(snapshot.summary, snapshot.version, snapshot.revision))
    }

    // Only a server tombstone is proof of an intentional deletion. A missing row
    // without a tombstone is an inconsistency; keep the cached copy for recovery.
    for (const summary of currentSummaries.values()) {
      const tombstone = deletedByPlant.get(summary.plant)
      if (!serverPlants.has(summary.plant) && tombstone && summary.snapshotVersion) {
        if (!tombstoneSupersedesCache(tombstone, summary)) continue
        failureSource = 'cache'
        await cache.remove(summary.plant)
        currentSummaries.delete(summary.plant)
      }
    }

    failureSource = 'cache'
    const localSummaries = await cachedSummaries(cache)
    const preservedShared = localSummaries.filter((summary) => {
      if (!summary.snapshotVersion || serverPlants.has(summary.plant)) return false
      const tombstone = deletedByPlant.get(summary.plant)
      return !tombstone || !tombstoneSupersedesCache(tombstone, summary)
    })
    const missingOnServerPlants = preservedShared.map((summary) => summary.plant)
    const serverSummaries = manifest.map((entry) => {
      const cached = localSummaries.find((summary) => summary.plant === entry.plant)
      return cached?.snapshotVersion
        ? cached
        : markedServerSummary(entry.summary, entry.version, entry.revision)
    })
    const localOnly = localSummaries
      .filter((summary) => !summary.snapshotVersion && !serverPlants.has(summary.plant))
      .map(asLocalOnly)
    return {
      status: 'online',
      summaries: [...serverSummaries, ...preservedShared, ...localOnly],
      localOnlyPlants: localOnly.map((summary) => summary.plant),
      ...(missingOnServerPlants.length > 0 ? { status: 'stale' as const, missingOnServerPlants } : {}),
    }
  } catch (error: any) {
    const summaries = (await cachedSummaries(cache).catch(() => [])).map((summary) =>
      summary.snapshotVersion ? { ...summary, isLocalOnlySnapshot: false } : asLocalOnly(summary),
    )
    return {
      status: failureSource === 'cache' ? 'cache-error' : 'offline',
      summaries,
      localOnlyPlants: summaries.filter((summary) => !summary.snapshotVersion).map((summary) => summary.plant),
      error: String(error?.message || error || 'Server penyimpanan stok tidak dapat diakses.'),
    }
  }
}

export async function saveStockSnapshotToServer(
  api: StockSnapshotClient,
  cache: StockSnapshotCache,
  plant: string,
  summary: BranchSummary,
  records: StockRecord[],
): Promise<{ snapshot: StockSnapshot; cacheUpdated: boolean }> {
  const normalizedPlant = String(plant || '').trim().toUpperCase()
  if (!normalizedPlant || records.length === 0) throw new Error('Snapshot kosong atau kode plant tidak valid.')
  const manifest = await api.list()
  const current = manifest.snapshots.find((snapshot) => snapshot.plant === normalizedPlant)
      || manifest.deletedSnapshots.find((snapshot) => snapshot.plant === normalizedPlant)
  const snapshot = await api.put(normalizedPlant, summary, records, current?.version || null)

  let cacheUpdated = true
  try {
    await cache.save(
      snapshot.plant,
      markedServerSummary(snapshot.summary, snapshot.version, snapshot.revision),
      snapshot.records,
    )
  } catch {
    cacheUpdated = false
  }
  return { snapshot, cacheUpdated }
}

export async function deleteStockSnapshotFromServer(
  api: StockSnapshotClient,
  cache: StockSnapshotCache,
  plant: string,
): Promise<{ cacheUpdated: boolean; localOnly?: boolean }> {
  const normalizedPlant = String(plant || '').trim().toUpperCase()
  const manifest = await api.list()
  const current = manifest.snapshots.find((snapshot) => snapshot.plant === normalizedPlant)
  if (!current) {
    const local = await cache.getSummary(normalizedPlant)
    if (!local?.isLocalOnlySnapshot) throw new Error(`Snapshot ${normalizedPlant} tidak terdaftar di server.`)
    await cache.remove(normalizedPlant)
    return { cacheUpdated: true, localOnly: true }
  }

  await api.remove(normalizedPlant, current.version)
  try {
    await cache.remove(normalizedPlant)
    return { cacheUpdated: true }
  } catch {
    return { cacheUpdated: false }
  }
}

export async function clearStockSnapshotsFromServer(
  api: StockSnapshotClient,
  cache: StockSnapshotCache,
): Promise<{ cacheUpdated: boolean }> {
  await api.clear()
  try {
    await cache.clear()
    return { cacheUpdated: true }
  } catch {
    return { cacheUpdated: false }
  }
}

let stockSnapshotSyncInFlight: Promise<StockSnapshotSyncResult> | null = null

export function synchronizeStockSnapshotsFromServer(): Promise<StockSnapshotSyncResult> {
  if (!stockSnapshotSyncInFlight) {
    stockSnapshotSyncInFlight = synchronizeStockSnapshotCache(stockSnapshotApi, stockDbCache)
      .finally(() => { stockSnapshotSyncInFlight = null })
  }
  return stockSnapshotSyncInFlight
}

export function saveStockSnapshot(
  plant: string,
  summary: BranchSummary,
  records: StockRecord[],
): Promise<{ snapshot: StockSnapshot; cacheUpdated: boolean }> {
  return saveStockSnapshotToServer(stockSnapshotApi, stockDbCache, plant, summary, records)
}

export function deleteStockSnapshot(plant: string): Promise<{ cacheUpdated: boolean; localOnly?: boolean }> {
  return deleteStockSnapshotFromServer(stockSnapshotApi, stockDbCache, plant)
}

export function clearStockSnapshots(): Promise<{ cacheUpdated: boolean }> {
  return clearStockSnapshotsFromServer(stockSnapshotApi, stockDbCache)
}
