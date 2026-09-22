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
      JSON.stringify(diff),
      entry.correlationId || null,
      Date.now()
    )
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
  return rows.map((r) => ({
    ...r,
    diff: r.diff ? JSON.parse(r.diff) : {},
  }))
}
