import type { BranchSummary, StockRecord } from '../types/stock'
import { authHeadersForApi } from '../db'
import { getBranchSession, getSuperSession } from '../pocketbase'

export interface StockSnapshotManifestEntry {
  plant: string
  summary: BranchSummary
  revision: number
  version: string
  uploadedBy: string
  uploadedAt: string
  deleted?: false
}

export interface DeletedStockSnapshotManifestEntry {
  plant: string
  revision: number
  version: string
  uploadedBy: string
  uploadedAt: string
  deleted: true
}

export interface StockSnapshot {
  plant: string
  summary: BranchSummary
  records: StockRecord[]
  revision: number
  version: string
  uploadedBy: string
  uploadedAt: string
}

export class StockSnapshotApiError extends Error {
  status: number
  code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'StockSnapshotApiError'
    this.status = status
    this.code = code
  }
}

async function apiHeaders(): Promise<Record<string, string>> {
  const branchSession = getBranchSession()
  const superSession = getSuperSession()
  let headers: Record<string, string> = {}
  if (!branchSession && !superSession) {
    try {
      headers = await authHeadersForApi()
    } catch {
      // A verified server session is sufficient when PocketBase bootstrap is offline.
    }
  }

  if (branchSession) headers['x-branch-session'] = branchSession
  if (superSession) headers['x-super-session'] = superSession
  if (!headers.Authorization && !headers.authorization && !branchSession && !superSession) {
    throw new Error('Sesi login diperlukan untuk mengakses snapshot stok.')
  }
  return headers
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await apiHeaders()
  const response = await fetch(`/api/stock-snapshots${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(init.headers || {}),
    },
  })
  const payload = await response.json().catch(() => null) as any
  if (!response.ok || !payload?.ok) {
    throw new StockSnapshotApiError(
      String(payload?.error || `Gagal mengakses penyimpanan stok (${response.status}).`),
      response.status,
      typeof payload?.code === 'string' ? payload.code : undefined,
    )
  }
  return payload as T
}

function plantPath(plant: string): string {
  return `/${encodeURIComponent(String(plant || '').trim().toUpperCase())}`
}

export const stockSnapshotApi = {
  async list(): Promise<{ snapshots: StockSnapshotManifestEntry[]; deletedSnapshots: DeletedStockSnapshotManifestEntry[] }> {
    const result = await request<{ snapshots?: StockSnapshotManifestEntry[]; deletedSnapshots?: DeletedStockSnapshotManifestEntry[] }>('', { method: 'GET' })
    if (!Array.isArray(result.snapshots) || !Array.isArray(result.deletedSnapshots)) throw new Error('Server mengembalikan daftar snapshot yang tidak valid.')
    return { snapshots: result.snapshots, deletedSnapshots: result.deletedSnapshots }
  },

  async get(plant: string): Promise<StockSnapshot> {
    const result = await request<{ snapshot?: StockSnapshot }>(plantPath(plant), { method: 'GET' })
    if (!result.snapshot || !Array.isArray(result.snapshot.records)) throw new Error('Server mengembalikan snapshot yang tidak valid.')
    return result.snapshot
  },

  async put(
    plant: string,
    summary: BranchSummary,
    records: StockRecord[],
    expectedVersion: string | null,
  ): Promise<StockSnapshot> {
    const result = await request<{ snapshot?: StockSnapshot }>(plantPath(plant), {
      method: 'PUT',
      body: JSON.stringify({ summary, records, expectedVersion }),
    })
    if (!result.snapshot || !Array.isArray(result.snapshot.records)) throw new Error('Server mengembalikan snapshot tersimpan yang tidak valid.')
    return result.snapshot
  },

  async remove(plant: string, expectedVersion: string): Promise<void> {
    await request(plantPath(plant), {
      method: 'DELETE',
      body: JSON.stringify({ expectedVersion }),
    })
  },

  async clear(): Promise<void> {
    await request('', { method: 'DELETE' })
  },
}
