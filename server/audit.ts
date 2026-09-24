import crypto from 'node:crypto'
import { sysDb } from './db.js'

export interface AuditEntry {
  branch: string
  entity: string
  entity_id: string
  action: 'create' | 'update' | 'delete'
  user: string
  before?: Record<string, any> | null
  after?: Record<string, any> | null
  correlationId?: string
}

/**
 * Menghitung perbedaan field antara sebelum dan sesudah mutasi.
 * Sesuai arahan arsitektur: "Audit hanya changed fields".
 */
export function computeChangedFields(
  action: 'create' | 'update' | 'delete',
  before?: Record<string, any> | null,
  after?: Record<string, any> | null
): Record<string, { old?: any; new?: any }> {
  const diff: Record<string, { old?: any; new?: any }> = {}

  if (action === 'create') {
    if (after) {
      for (const [k, v] of Object.entries(after)) {
        if (v !== undefined && v !== null && v !== '') {
          diff[k] = { new: v }
        }
      }
    }
    return diff
  }

  if (action === 'delete') {
    if (before) {
      for (const [k, v] of Object.entries(before)) {
        diff[k] = { old: v }
      }
    }
    return diff
  }

  // Update: Hanya catat field yang berbeda nilainya
  const b = before || {}
  const a = after || {}
  const allKeys = new Set([...Object.keys(b), ...Object.keys(a)])

  for (const k of allKeys) {
    // Abaikan metadata transient
    if (k.startsWith('_') || k === 'updatedAt' || k === 'updated_at') continue

    const valBefore = b[k]
    const valAfter = a[k]

    const strBefore = typeof valBefore === 'object' ? JSON.stringify(valBefore) : String(valBefore ?? '')
    const strAfter = typeof valAfter === 'object' ? JSON.stringify(valAfter) : String(valAfter ?? '')

    if (strBefore !== strAfter) {
      diff[k] = { old: valBefore, new: valAfter }
    }
  }

  return diff
}

/** Batas ukuran diff yang disimpan (byte JSON) — jaga baris audit tetap ringan. */
const MAX_DIFF_BYTES = 64 * 1024

/**
 * Mencatat log audit mutasi data.
 */
export function recordAuditLog(entry: AuditEntry): void {
  const id = 'aud_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8)
  const diff = computeChangedFields(entry.action, entry.before, entry.after)

  // Jika update tapi tidak ada satu pun field yang berubah, tidak perlu mencemari log
  if (entry.action === 'update' && Object.keys(diff).length === 0) {
    return
  }

  // Batasi ukuran: diff raksasa (mis. nilai yang menampung seluruh koleksi)
  // membuat SQLite membengkak dan UI menggantung saat membuka detail.
  let serialized = JSON.stringify(diff)
  if (serialized.length > MAX_DIFF_BYTES) {
    const keys = Object.keys(diff)
    serialized = JSON.stringify({
      _truncated: true,
      _note: `Diff dipotong karena melebihi ${MAX_DIFF_BYTES} byte.`,
      _fieldCount: keys.length,
      _fields: keys.slice(0, 40),
    })
  }

  sysDb
    .prepare(
      `INSERT INTO audit_logs (id, branch, entity, entity_id, action, user, diff, correlation_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      entry.branch.toUpperCase(),
      entry.entity,
      entry.entity_id,
      entry.action,
      entry.user || 'system',
      serialized,
      entry.correlationId || null,
      Date.now()
    )
}

/**
 * Mencatat perubahan pada SATU record (plan/unit/customer/part), bukan hanya
 * level-database. Tanpa ini, "siapa mengubah plan X" tidak bisa dijawab —
 * log level-database hanya bilang "database cabang PLB berubah".
 *
 * Mengembalikan jumlah entri yang dicatat supaya bisa diverifikasi di test.
 */
export function recordRecordDiffs(
  branch: string,
  collection: 'servicePlans' | 'units' | 'customers' | 'mechanics' | 'partRequirements' | 'serviceExecutions',
  beforeList: any[] | undefined | null,
  afterList: any[] | undefined | null,
  user: string,
  correlationId?: string,
): number {
  const before = Array.isArray(beforeList) ? beforeList : []
  const after = Array.isArray(afterList) ? afterList : []
  const entity = collection.replace(/s$/, '')

  const beforeMap = new Map<string, any>()
  for (const r of before) if (r?.id != null) beforeMap.set(String(r.id), r)
  const afterMap = new Map<string, any>()
  for (const r of after) if (r?.id != null) afterMap.set(String(r.id), r)

  let written = 0

  for (const [id, a] of afterMap) {
    const b = beforeMap.get(id)
    if (!b) {
      recordAuditLog({ branch, entity, entity_id: id, action: 'create', user, before: null, after: a, correlationId })
      written++
    } else {
      const beforeSnap = { ...b }
      const afterSnap = { ...a }
      delete beforeSnap.updatedAt
      delete afterSnap.updatedAt
      if (JSON.stringify(beforeSnap) !== JSON.stringify(afterSnap)) {
        recordAuditLog({ branch, entity, entity_id: id, action: 'update', user, before: b, after: a, correlationId })
        written++
      }
    }
  }

  for (const [id, b] of beforeMap) {
    if (!afterMap.has(id)) {
      recordAuditLog({ branch, entity, entity_id: id, action: 'delete', user, before: b, after: null, correlationId })
      written++
    }
  }

  return written
}

/**
 * Mengambil riwayat audit dengan filter.
 */
export function getAuditLogs(filter?: { branch?: string; entity?: string; entityId?: string; limit?: number }) {
  const limit = Math.min(filter?.limit || 100, 500)
  const conditions: string[] = []
  const params: any[] = []

  if (filter?.branch && filter.branch !== 'HO') {
    conditions.push('branch = ?')
    params.push(filter.branch.toUpperCase())
  }
  if (filter?.entity) {
    conditions.push('entity = ?')
    params.push(filter.entity)
  }
  if (filter?.entityId) {
    conditions.push('entity_id = ?')
    params.push(filter.entityId)
  }

  const whereClause = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : ''
  const query = `SELECT * FROM audit_logs ${whereClause} ORDER BY created_at DESC LIMIT ?`
  params.push(limit)

  const rows = sysDb.prepare(query).all(...params) as any[]
  return rows.map((r) => {
    // Jangan kirim diff raksasa ke client: baris audit lama (sebelum batas
    // MAX_DIFF_BYTES) bisa berisi snapshot database penuh dan membuat UI hang.
    const rawLen = typeof r.diff === 'string' ? r.diff.length : 0
    if (rawLen > MAX_DIFF_BYTES) {
      return {
        ...r,
        diff: {
          _truncated: true,
          _note: `Detail dipotong (${Math.round(rawLen / 1024)} KB) agar halaman tetap responsif.`,
        },
        diff_truncated: true,
      }
    }
    return {
      ...r,
      diff: r.diff ? JSON.parse(r.diff) : {},
      diff_truncated: false,
    }
  })
}
