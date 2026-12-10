import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { BranchSummary, StockRecord } from '../src/types/stock.js'

export interface StockSnapshotCaller {
  identity: string
  branchCode: string
  isSuperUser: boolean
}

export interface StoredStockSnapshot {
  plant: string
  summary: BranchSummary
  records: StockRecord[]
  revision: number
  /** Includes the PocketBase row ID, so a delete/re-create cannot reuse an old version. */
  version: string
  uploadedBy: string
  uploadedAt: string
  deleted: boolean
}

export interface ActiveStockSnapshotManifestEntry {
  plant: string
  summary: BranchSummary
  revision: number
  version: string
  uploadedBy: string
  uploadedAt: string
  deleted: false
}

export interface DeletedStockSnapshotManifestEntry {
  plant: string
  revision: number
  version: string
  uploadedBy: string
  uploadedAt: string
  deleted: true
}

export type StockSnapshotManifestEntry = ActiveStockSnapshotManifestEntry | DeletedStockSnapshotManifestEntry

export interface StockSnapshotStore {
  list(): Promise<StockSnapshotManifestEntry[]>
  get(plant: string): Promise<StoredStockSnapshot | null>
  put(input: {
    plant: string
    summary: BranchSummary
    records: StockRecord[]
    expectedVersion: string | null
    uploadedBy: string
  }): Promise<StoredStockSnapshot | null>
  remove(plant: string, expectedVersion: string, deletedBy: string): Promise<boolean>
  clear(deletedBy: string): Promise<number>
}

export interface StockSnapshotApiDependencies {
  authenticateRead(req: FastifyRequest, reply: FastifyReply): Promise<StockSnapshotCaller | null>
  authenticateWrite(req: FastifyRequest, reply: FastifyReply): Promise<StockSnapshotCaller | null>
  onChanged?: () => void
  store: StockSnapshotStore
}

const MAX_STOCK_RECORDS = 100_000

function normalizePlant(value: unknown): string {
  return String(value || '').trim().toUpperCase()
}

function isValidPlant(value: string): boolean {
  return /^[A-Z0-9]{2,8}$/.test(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function validateSnapshot(
  plant: string,
  summaryValue: unknown,
  recordsValue: unknown,
): { summary: BranchSummary; records: StockRecord[] } | string {
  if (!isValidPlant(plant)) return 'Kode plant tidak valid.'
  if (!isRecord(summaryValue)) return 'Ringkasan stok tidak valid.'
  if (!Array.isArray(recordsValue)) return 'Daftar record stok tidak valid.'
  if (recordsValue.length === 0) return 'File tidak berisi data stok; snapshot lama tidak diubah.'
  if (recordsValue.length > MAX_STOCK_RECORDS) return `Jumlah record melebihi batas ${MAX_STOCK_RECORDS}.`

  const summary = summaryValue as unknown as BranchSummary
  if (normalizePlant(summary.plant) !== plant) return 'Plant pada ringkasan tidak sesuai dengan target.'
  if (typeof summary.warehouseNumber !== 'string' || !summary.warehouseNumber.trim()) return 'Nomor gudang pada ringkasan wajib diisi.'
  if (typeof summary.fileName !== 'string' || !summary.fileName.trim() || summary.fileName.length > 255) return 'Nama file pada ringkasan tidak valid.'
  if (!Number.isInteger(summary.skuCount) || summary.skuCount < 1) return 'Jumlah SKU pada ringkasan tidak valid.'
  if (!Number.isFinite(summary.totalQty) || summary.totalQty < 0) return 'Total stok pada ringkasan tidak valid.'
  if (!Number.isInteger(summary.binsCount) || summary.binsCount < 0) return 'Jumlah bin pada ringkasan tidak valid.'

  const uniqueMaterials = new Set<string>()
  const uniqueBins = new Set<string>()
  const records: StockRecord[] = []
  let totalQty = 0

  for (let index = 0; index < recordsValue.length; index++) {
    const value = recordsValue[index]
    if (!isRecord(value)) return `Record stok ke-${index + 1} tidak valid.`
    const row = value as unknown as StockRecord
    if (normalizePlant(row.plant) !== plant) return `Record stok ke-${index + 1} berasal dari plant lain.`
    if (typeof row.id !== 'string' || !row.id.trim()) return `ID record stok ke-${index + 1} wajib diisi.`
    if (typeof row.material !== 'string' || !row.material.trim()) return `Material record stok ke-${index + 1} wajib diisi.`
    if (typeof row.normalizedMaterial !== 'string' || !row.normalizedMaterial.trim()) return `Nomor material normal record stok ke-${index + 1} wajib diisi.`
    if (typeof row.storageBin !== 'string') return `Bin record stok ke-${index + 1} tidak valid.`
    if (typeof row.qty !== 'number' || !Number.isFinite(row.qty) || row.qty < 0) return `Qty record stok ke-${index + 1} tidak valid.`
    if (typeof row.uom !== 'string' || !row.uom.trim()) return `Satuan record stok ke-${index + 1} wajib diisi.`

    uniqueMaterials.add(row.normalizedMaterial.trim().toUpperCase())
    if (row.storageBin.trim() && row.storageBin.trim() !== '—') uniqueBins.add(row.storageBin.trim())
    totalQty += row.qty
    records.push(row)
  }

  if (summary.skuCount !== uniqueMaterials.size) return 'Jumlah SKU pada ringkasan tidak sesuai dengan record.'
  if (summary.binsCount !== uniqueBins.size) return 'Jumlah bin pada ringkasan tidak sesuai dengan record.'
  const qtyTolerance = Math.max(0.01, Math.abs(totalQty) * 1e-9)
  if (Math.abs(summary.totalQty - totalQty) > qtyTolerance) return 'Total stok pada ringkasan tidak sesuai dengan record.'

  return { summary: { ...summary, plant }, records }
}

function serializeActiveSnapshot(snapshot: ActiveStockSnapshotManifestEntry) {
  return {
    plant: snapshot.plant,
    summary: snapshot.summary,
    revision: snapshot.revision,
    version: snapshot.version,
    uploadedBy: snapshot.uploadedBy,
    uploadedAt: snapshot.uploadedAt,
    deleted: false,
  }
}

function serializeDeletedSnapshot(snapshot: DeletedStockSnapshotManifestEntry) {
  return {
    plant: snapshot.plant,
    revision: snapshot.revision,
    version: snapshot.version,
    uploadedBy: snapshot.uploadedBy,
    uploadedAt: snapshot.uploadedAt,
    deleted: true,
  }
}

function replyStoreUnavailable(reply: FastifyReply) {
  return reply.status(503).send({
    ok: false,
    error: 'Penyimpanan snapshot stok tidak tersedia. Data lokal tidak dihapus.',
    code: 'STOCK_SNAPSHOT_STORE_UNAVAILABLE',
  })
}

export async function registerStockSnapshotsApi(
  app: FastifyInstance,
  dependencies: StockSnapshotApiDependencies,
): Promise<void> {
  app.get('/api/stock-snapshots', async (req, reply) => {
    const caller = await dependencies.authenticateRead(req, reply)
    if (!caller) return reply.sent ? reply : reply.status(401).send({ ok: false, error: 'Sesi login diperlukan.' })

    try {
      const manifest = await dependencies.store.list()
      return {
        ok: true,
        snapshots: manifest.filter((entry): entry is ActiveStockSnapshotManifestEntry => !entry.deleted).map(serializeActiveSnapshot),
        deletedSnapshots: manifest.filter((entry): entry is DeletedStockSnapshotManifestEntry => entry.deleted).map(serializeDeletedSnapshot),
      }
    } catch {
      return replyStoreUnavailable(reply)
    }
  })

  app.get<{ Params: { plant: string } }>('/api/stock-snapshots/:plant', async (req, reply) => {
    const caller = await dependencies.authenticateRead(req, reply)
    if (!caller) return reply.sent ? reply : reply.status(401).send({ ok: false, error: 'Sesi login diperlukan.' })

    const plant = normalizePlant(req.params.plant)
    if (!isValidPlant(plant)) return reply.status(400).send({ ok: false, error: 'Kode plant tidak valid.', code: 'INVALID_PLANT' })
    try {
      const snapshot = await dependencies.store.get(plant)
      if (!snapshot) return reply.status(404).send({ ok: false, error: 'Snapshot stok tidak ditemukan.', code: 'STOCK_SNAPSHOT_NOT_FOUND' })
      return { ok: true, snapshot }
    } catch {
      return replyStoreUnavailable(reply)
    }
  })

  app.put<{ Params: { plant: string }; Body: { summary?: unknown; records?: unknown; expectedVersion?: unknown } }>(
    '/api/stock-snapshots/:plant',
    async (req, reply) => {
      const caller = await dependencies.authenticateWrite(req, reply)
      if (!caller) return reply.sent ? reply : reply.status(401).send({ ok: false, error: 'Sesi editor diperlukan.' })

      const plant = normalizePlant(req.params.plant)
      if (!isValidPlant(plant)) return reply.status(400).send({ ok: false, error: 'Kode plant tidak valid.', code: 'INVALID_PLANT' })
      if (!caller.isSuperUser && normalizePlant(caller.branchCode) !== plant) {
        return reply.status(403).send({ ok: false, error: 'Editor hanya dapat mengubah snapshot stok cabangnya sendiri.', code: 'STOCK_SNAPSHOT_BRANCH_FORBIDDEN' })
      }

      const validated = validateSnapshot(plant, req.body?.summary, req.body?.records)
      if (typeof validated === 'string') return reply.status(400).send({ ok: false, error: validated, code: 'INVALID_STOCK_SNAPSHOT' })

      const expectedVersion = req.body?.expectedVersion
      if (expectedVersion !== null && expectedVersion !== undefined && (typeof expectedVersion !== 'string' || expectedVersion.length > 128)) {
        return reply.status(400).send({ ok: false, error: 'Versi snapshot tidak valid.', code: 'INVALID_STOCK_SNAPSHOT_VERSION' })
      }

      try {
        const snapshot = await dependencies.store.put({
          plant,
          ...validated,
          expectedVersion: typeof expectedVersion === 'string' ? expectedVersion : null,
          uploadedBy: caller.identity,
        })
        if (!snapshot) return reply.status(409).send({ ok: false, error: 'Snapshot telah berubah di server. Muat ulang sebelum mengunggah lagi.', code: 'STOCK_SNAPSHOT_VERSION_CONFLICT' })
        dependencies.onChanged?.()
        return reply.send({ ok: true, snapshot })
      } catch {
        return replyStoreUnavailable(reply)
      }
    },
  )

  app.delete<{ Params: { plant: string }; Body: { expectedVersion?: unknown } }>(
    '/api/stock-snapshots/:plant',
    async (req, reply) => {
      const caller = await dependencies.authenticateWrite(req, reply)
      if (!caller) return reply.sent ? reply : reply.status(401).send({ ok: false, error: 'Sesi editor diperlukan.' })

      const plant = normalizePlant(req.params.plant)
      if (!isValidPlant(plant)) return reply.status(400).send({ ok: false, error: 'Kode plant tidak valid.', code: 'INVALID_PLANT' })
      if (!caller.isSuperUser && normalizePlant(caller.branchCode) !== plant) {
        return reply.status(403).send({ ok: false, error: 'Editor hanya dapat menghapus snapshot stok cabangnya sendiri.', code: 'STOCK_SNAPSHOT_BRANCH_FORBIDDEN' })
      }
      const expectedVersion = req.body?.expectedVersion
      if (typeof expectedVersion !== 'string' || expectedVersion.length > 128) {
        return reply.status(400).send({ ok: false, error: 'Versi snapshot wajib disertakan saat menghapus.', code: 'STOCK_SNAPSHOT_VERSION_REQUIRED' })
      }

      try {
        const removed = await dependencies.store.remove(plant, expectedVersion, caller.identity)
        if (!removed) return reply.status(409).send({ ok: false, error: 'Snapshot telah berubah atau sudah dihapus. Muat ulang daftar stok.', code: 'STOCK_SNAPSHOT_VERSION_CONFLICT' })
        dependencies.onChanged?.()
        return { ok: true, plant }
      } catch {
        return replyStoreUnavailable(reply)
      }
    },
  )

  app.delete('/api/stock-snapshots', async (req, reply) => {
    const caller = await dependencies.authenticateWrite(req, reply)
    if (!caller) return reply.sent ? reply : reply.status(401).send({ ok: false, error: 'Sesi editor diperlukan.' })
    if (!caller.isSuperUser) return reply.status(403).send({ ok: false, error: 'Mengosongkan seluruh snapshot hanya dapat dilakukan superuser.', code: 'STOCK_SNAPSHOT_CLEAR_FORBIDDEN' })

    try {
      const deletedCount = await dependencies.store.clear(caller.identity)
      if (deletedCount > 0) dependencies.onChanged?.()
      return { ok: true, deletedCount }
    } catch {
      return replyStoreUnavailable(reply)
    }
  })
}
