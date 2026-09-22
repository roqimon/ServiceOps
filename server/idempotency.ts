import { sysDb } from './db.js'

export interface IdempotencyResult {
  status: 'hit' | 'claimed' | 'in_progress'
  response?: {
    status: number
    body: any
  }
}

/**
 * Memeriksa atau mengklaim idempotency key dengan lease timeout (default 30 detik).
 * Mencegah duplikasi request sekaligus memulihkan request yang terputus di tengah jalan.
 */
export function checkOrClaimIdempotency(
  key: string,
  branch: string,
  action: string,
  leaseDurationMs = 30_000
): IdempotencyResult {
  const now = Date.now()
  const cleanKey = (key || '').trim()
  if (!cleanKey) {
    return { status: 'claimed' }
  }

  const existing = sysDb
    .prepare('SELECT * FROM idempotency_keys WHERE key = ?')
    .get(cleanKey) as any

  if (existing) {
    if (existing.status === 'completed') {
      let body = null
      try {
        body = existing.response_body ? JSON.parse(existing.response_body) : null
      } catch {
        body = existing.response_body
      }
      return {
        status: 'hit',
        response: {
          status: existing.response_status || 200,
          body,
        },
      }
    }

    if (existing.status === 'processing') {
      if (now < existing.lease_expires_at) {
        // Masih dalam batas lease aktif, berarti sedang diproses oleh worker/request lain
        return { status: 'in_progress' }
      }
      // Lease sudah kadaluarsa (misal server/client crash) -> Reclaim lease
      const newLease = now + leaseDurationMs
      sysDb
        .prepare(
          'UPDATE idempotency_keys SET status = ?, lease_expires_at = ?, branch = ?, action = ? WHERE key = ?'
        )
        .run('processing', newLease, branch, action, cleanKey)
      return { status: 'claimed' }
    }
  }

  // Belum pernah ada -> klaim baru
  const newLease = now + leaseDurationMs
  try {
    sysDb
      .prepare(
        'INSERT INTO idempotency_keys (key, branch, action, status, lease_expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(cleanKey, branch, action, 'processing', newLease, now)
    return { status: 'claimed' }
  } catch {
    // Jika race condition insert terjadi bersamaan, periksa kembali
    return { status: 'in_progress' }
  }
}

/**
 * Menandai idempotency request telah berhasil diproses dan menyimpan responnya.
 */
export function completeIdempotency(key: string, responseStatus: number, responseBody: any): void {
  const cleanKey = (key || '').trim()
  if (!cleanKey) return
  const serialized = typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody)
  sysDb
    .prepare('UPDATE idempotency_keys SET status = ?, response_status = ?, response_body = ? WHERE key = ?')
    .run('completed', responseStatus, serialized, cleanKey)
}

/**
 * Menandai idempotency request gagal.
 */
export function failIdempotency(key: string, responseStatus: number, responseBody: any): void {
  const cleanKey = (key || '').trim()
  if (!cleanKey) return
  const serialized = typeof responseBody === 'string' ? responseBody : JSON.stringify(responseBody)
  sysDb
    .prepare('UPDATE idempotency_keys SET status = ?, response_status = ?, response_body = ? WHERE key = ?')
    .run('failed', responseStatus, serialized, cleanKey)
}

/**
 * Melepaskan klaim jika request dibatalkan tanpa respon cached.
 */
export function releaseIdempotency(key: string): void {
  const cleanKey = (key || '').trim()
  if (!cleanKey) return
  sysDb.prepare('DELETE FROM idempotency_keys WHERE key = ? AND status = ?').run(cleanKey, 'processing')
}

/**
 * Memperpanjang batas waktu lease untuk operasi panjang (misal: import data besar).
 * Mencegah timeout dan mencegah request paralel merebut pekerjaan yang masih aktif.
 */
export function extendIdempotencyLease(key: string, extensionMs = 30_000): boolean {
  const cleanKey = (key || '').trim()
  if (!cleanKey) return false
  const now = Date.now()
  const newLease = now + extensionMs
  const res = sysDb
    .prepare('UPDATE idempotency_keys SET lease_expires_at = ? WHERE key = ? AND status = ?')
    .run(newLease, cleanKey, 'processing')
  return res.changes > 0
}

