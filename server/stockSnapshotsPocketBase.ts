import type { BranchSummary, StockRecord } from '../src/types/stock.js'
import type {
  StockSnapshotManifestEntry,
  StockSnapshotStore,
  StoredStockSnapshot,
} from './stockSnapshotsApi.js'

export interface PocketBaseStockSnapshotOptions {
  baseUrl: string
  getToken: () => Promise<string | null>
  fetcher?: typeof fetch
  now?: () => Date
}

const COLLECTION = 'stock_branch_snapshots'
const MANIFEST_FIELDS = 'id,branch_code,summary,revision,deleted,uploaded_by,uploaded_at,updated'

function parsePocketBaseJson<T>(value: unknown): T {
  if (typeof value === 'string') return JSON.parse(value) as T
  return value as T
}

function toStoredSnapshot(record: any): StoredStockSnapshot {
  const plant = String(record?.branch_code || '').trim().toUpperCase()
  const revision = Number(record?.revision)
  const id = String(record?.id || '')
  const uploadedAt = String(record?.uploaded_at || record?.updated || '')
  const summary = parsePocketBaseJson<BranchSummary>(record?.summary)
  const records = parsePocketBaseJson<StockRecord[]>(record?.records)
  if (!plant || !Number.isInteger(revision) || revision < 1 || !id || !Array.isArray(records) || !summary || typeof summary !== 'object') {
    throw new Error('Format record stock snapshot di PocketBase tidak valid.')
  }
  return {
    plant,
    summary: { ...summary, plant, uploadedAt },
    records,
    revision,
    version: `${id}:${revision}`,
    uploadedBy: String(record?.uploaded_by || ''),
    uploadedAt,
    deleted: false,
  }
}

function toManifestEntry(record: any): StockSnapshotManifestEntry {
  const plant = String(record?.branch_code || '').trim().toUpperCase()
  const revision = Number(record?.revision)
  const id = String(record?.id || '')
  const uploadedAt = String(record?.uploaded_at || record?.updated || '')
  const deleted = Boolean(record?.deleted)
  if (!plant || !Number.isInteger(revision) || revision < 1 || !id) {
    throw new Error('Format metadata stock snapshot di PocketBase tidak valid.')
  }
  const common = {
    plant,
    revision,
    version: `${id}:${revision}`,
    uploadedBy: String(record?.uploaded_by || ''),
    uploadedAt,
    deleted,
  }
  if (deleted) return common
  const summary = parsePocketBaseJson<BranchSummary>(record?.summary)
  if (!summary || typeof summary !== 'object') throw new Error('Format metadata stock snapshot di PocketBase tidak valid.')
  return {
    ...common,
    summary: { ...summary, plant, uploadedAt },
  }
}

export function createPocketBaseStockSnapshotStore(options: PocketBaseStockSnapshotOptions): StockSnapshotStore {
  const baseUrl = options.baseUrl.replace(/\/$/, '')
  const fetcher = options.fetcher || fetch
  const now = options.now || (() => new Date())
  let mutationQueue: Promise<unknown> = Promise.resolve()

  const serializeMutation = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = mutationQueue.then(operation, operation)
    mutationQueue = result.then(() => undefined, () => undefined)
    return result
  }

  const withToken = async <T>(operation: (token: string) => Promise<T>): Promise<T> => {
    const token = await options.getToken()
    if (!token) throw new Error('Kredensial penyimpanan snapshot server belum tersedia.')
    return operation(token)
  }

  const request = async (token: string, url: string, method = 'GET', body?: unknown): Promise<any> => {
    const response = await fetcher(url, {
      method,
      headers: {
        Authorization: token,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      throw new Error(`PocketBase stock snapshot request failed (${response.status}): ${detail.slice(0, 300)}`)
    }
    if (response.status === 204) return null
    return response.json()
  }

  const writeTombstone = async (token: string, record: any, deletedBy: string): Promise<void> => {
    const revision = Number(record?.revision)
    if (!record?.id || !String(record?.branch_code || '').trim() || !Number.isInteger(revision) || revision < 1) {
      throw new Error('Versi snapshot PocketBase tidak valid.')
    }
    const uploadedAt = now().toISOString()
    const plant = String(record.branch_code).trim().toUpperCase()
    const tombstoneSummary: BranchSummary = {
      plant,
      warehouseNumber: plant,
      fileName: '',
      skuCount: 0,
      totalQty: 0,
      binsCount: 0,
      uploadedAt,
    }
    await request(token, `${baseUrl}/api/collections/${COLLECTION}/records/${encodeURIComponent(record.id)}`, 'PATCH', {
      summary: tombstoneSummary,
      records: [],
      revision: revision + 1,
      deleted: true,
      uploaded_by: deletedBy,
      uploaded_at: uploadedAt,
    })
  }

  const fetchRows = async (token: string, plant?: string, fields?: string): Promise<any[]> => {
    const rows: any[] = []
    let page = 1
    let totalPages = 1
    do {
      const query = new URLSearchParams({ page: String(page), perPage: '500', sort: 'branch_code' })
      if (plant) query.set('filter', `branch_code="${plant}"`)
      if (fields) query.set('fields', fields)
      const result = await request(token, `${baseUrl}/api/collections/${COLLECTION}/records?${query.toString()}`)
      if (!Array.isArray(result?.items)) throw new Error('PocketBase tidak mengembalikan daftar snapshot yang valid.')
      rows.push(...result.items)
      totalPages = Math.max(1, Number(result.totalPages) || 1)
      page++
    } while (page <= totalPages)
    return rows
  }

  return {
    async list() {
      return withToken(async (token) =>
        (await fetchRows(token, undefined, MANIFEST_FIELDS)).map(toManifestEntry),
      )
    },
    async get(plant) {
      return withToken(async (token) => {
        const rows = await fetchRows(token, plant)
        if (rows.length > 1) throw new Error(`Duplikat snapshot untuk plant ${plant}.`)
        return rows[0] && !rows[0].deleted ? toStoredSnapshot(rows[0]) : null
      })
    },
    async put(input) {
      return serializeMutation(() => withToken(async (token) => {
        const rows = await fetchRows(token, input.plant, 'id,branch_code,revision,deleted')
        if (rows.length > 1) throw new Error(`Duplikat snapshot untuk plant ${input.plant}.`)
        const existing = rows[0] || null
        const currentRevision = Number(existing?.revision)
        const currentVersion = existing ? `${existing.id}:${currentRevision}` : null
        if (existing && (!Number.isInteger(currentRevision) || currentRevision < 1)) throw new Error('Versi snapshot PocketBase tidak valid.')
        if (existing ? input.expectedVersion !== currentVersion : input.expectedVersion !== null) return null

        const uploadedAt = now().toISOString()
        const fileName = input.summary.fileName.trim()
        const summary: BranchSummary = {
          plant: input.plant,
          warehouseNumber: input.summary.warehouseNumber,
          fileName,
          skuCount: input.summary.skuCount,
          totalQty: input.summary.totalQty,
          binsCount: input.summary.binsCount,
          uploadedAt,
        }
        const records = input.records.map((record) => ({
          ...record,
          plant: input.plant,
          sourceFile: fileName,
          uploadedAt,
        }))
        const payload = {
          branch_code: input.plant,
          summary,
          records,
          revision: (currentRevision || 0) + 1,
          deleted: false,
          uploaded_by: input.uploadedBy,
          uploaded_at: uploadedAt,
        }
        const endpoint = existing
          ? `${baseUrl}/api/collections/${COLLECTION}/records/${encodeURIComponent(existing.id)}`
          : `${baseUrl}/api/collections/${COLLECTION}/records`
        const saved = await request(token, endpoint, existing ? 'PATCH' : 'POST', payload)
        return toStoredSnapshot(saved)
      }))
    },
    async remove(plant, expectedVersion, deletedBy) {
      return serializeMutation(() => withToken(async (token) => {
        const rows = await fetchRows(token, plant, 'id,branch_code,revision,deleted')
        if (rows.length > 1) throw new Error(`Duplikat snapshot untuk plant ${plant}.`)
        const existing = rows[0]
        const revision = Number(existing?.revision)
        if (!existing || existing.deleted || !Number.isInteger(revision) || `${existing.id}:${revision}` !== expectedVersion) return false
        await writeTombstone(token, existing, deletedBy)
        return true
      }))
    },
    async clear(deletedBy) {
      return serializeMutation(() => withToken(async (token) => {
        const rows = await fetchRows(token, undefined, 'id,branch_code,revision,deleted')
        const activeRows = rows.filter((row) => !row.deleted)
        for (const row of activeRows) {
          await writeTombstone(token, row, deletedBy)
        }
        return activeRows.length
      }))
    },
  }
}
