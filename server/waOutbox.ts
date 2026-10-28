import crypto from 'node:crypto'
import { sysDb, withBusyRetry } from './db.js'
import { sendTextMessage } from './waBotService.js'

export interface EnqueueOutboxParams {
  branch: string
  recipientPhone: string
  recipientName?: string
  text: string
  metadata?: Record<string, any>
  correlationId?: string
}

export interface WaOutboxRecord {
  id: string
  branch: string
  recipient_phone: string
  recipient_name: string
  text: string
  text_hash: string
  provider_msg_id?: string | null
  ack_status?: string | null
  metadata: string
  status: 'pending' | 'claiming' | 'sent' | 'failed' | 'skipped'
  lease_expires_at: number
  retry_count: number
  max_retries: number
  last_error: string
  correlation_id: string
  created_at: number
  sent_at: number | null
}

/**
 * Menghitung hash unik untuk pesan (nomor tujuan + teks normalisasi).
 * Digunakan untuk deduplikasi sliding-window (at-least-once + best-effort dedup).
 */
export function computeMessageHash(phone: string, text: string): string {
  const normPhone = phone.replace(/\D/g, '')
  const normText = text.replace(/\s+/g, ' ').trim()
  return crypto.createHash('sha256').update(`${normPhone}::${normText}`).digest('hex')
}

/**
 * Memasukkan pesan ke Transactional Outbox.
 * Mutasi database commit lebih dulu; pesan dimasukkan ke outbox untuk diproses asinkron.
 * Kegagalan pengiriman WhatsApp TIDAK AKAN PERNAH membatalkan mutasi bisnis utama.
 */
export function enqueueWaOutbox(params: EnqueueOutboxParams): string {
  const id = 'out_' + Date.now() + '_' + Math.random().toString(36).substring(2, 8)
  const now = Date.now()
  const branch = (params.branch || 'PLB').toUpperCase()
  const textHash = computeMessageHash(params.recipientPhone, params.text)

  withBusyRetry(() => {
    sysDb
      .prepare(
        `INSERT INTO wa_outbox (
          id, branch, recipient_phone, recipient_name, text, text_hash,
          metadata, status, lease_expires_at, retry_count, max_retries,
          correlation_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        branch,
        params.recipientPhone,
        params.recipientName || '',
        params.text,
        textHash,
        params.metadata ? JSON.stringify(params.metadata) : null,
        'pending',
        0,
        0,
        3,
        params.correlationId || null,
        now
      )
  })

  return id
}

/**
 * Memeriksa apakah pesan serupa sudah pernah terkirim dalam sliding window (default 15 menit).
 * Mencegah duplikasi ganda akibat reload/retry multi-device.
 */
export function isDuplicateRecentlySent(
  phone: string,
  textHash: string,
  windowMs = 15 * 60 * 1000
): boolean {
  const cutoff = Date.now() - windowMs
  const cleanPhone = phone.replace(/\D/g, '')
  const row = sysDb
    .prepare(
      `SELECT COUNT(*) as cnt FROM wa_history_records
       WHERE (recipient_phone = ? OR REPLACE(REPLACE(recipient_phone, '+', ''), ' ', '') = ?)
         AND text_hash = ? AND status = 'sent' AND created_at > ?`
    )
    .get(phone, cleanPhone, textHash, cutoff) as { cnt: number }

  return Boolean(row && row.cnt > 0)
}

/**
 * Memperpanjang batas waktu lease aktif (heartbeat) jika eksekusi memakan waktu lama.
 */
export function extendOutboxLease(id: string, extensionMs = 60_000): boolean {
  const now = Date.now()
  const newLease = now + extensionMs
  const res = withBusyRetry(() =>
    sysDb
      .prepare(
        `UPDATE wa_outbox SET lease_expires_at = ? WHERE id = ? AND status = 'claiming'`
      )
      .run(newLease, id)
  )
  return res.changes > 0
}

/**
 * Recovery Mechanism: Mengembalikan record 'claiming' yang ditinggalkan worker mati (crash) ke antrian 'pending'.
 */
export function sweepAndRecoverOrphanedClaims(): number {
  const now = Date.now()
  const res = withBusyRetry(() =>
    sysDb
      .prepare(
        `UPDATE wa_outbox
         SET status = 'pending', lease_expires_at = 0, last_error = 'Recovered from orphaned worker crash'
         WHERE status = 'claiming' AND lease_expires_at < ?`
      )
      .run(now)
  )
  if (res.changes > 0) {
    console.warn(`[WA Outbox Recovery] ♻️ Memulihkan ${res.changes} pesan dari worker yang terputus (crashed).`)
  }
  return res.changes
}

/**
 * Melakukan klaim atomik satu pesan tertunda menggunakan lease lock.
 * Jika dua worker berjalan bersamaan, hanya satu yang berhasil mengklaim baris ini.
 */
export function claimNextOutboxItem(leaseDurationMs = 60_000): WaOutboxRecord | null {
  const now = Date.now()
  const newLease = now + leaseDurationMs

  // 1. Cari kandidat yang pending dan lease-nya sudah siap dieksekusi
  const candidate = sysDb
    .prepare(
      `SELECT * FROM wa_outbox
       WHERE (status = 'pending' AND lease_expires_at <= ?)
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .get(now) as WaOutboxRecord | undefined

  if (!candidate) return null

  // 2. Klaim atomik
  const updateResult = withBusyRetry(() =>
    sysDb
      .prepare(
        `UPDATE wa_outbox
         SET status = 'claiming', lease_expires_at = ?
         WHERE id = ? AND status = 'pending' AND lease_expires_at <= ?`
      )
      .run(newLease, candidate.id, now)
  )

  if (updateResult.changes === 0) {
    // Kalah balapan claim dengan worker lain
    return null
  }

  return candidate
}

/**
 * Memproses 1 item outbox dengan proteksi deduplikasi, ACK-loss detection, dan penanganan retry.
 */
export async function processOutboxItem(item: WaOutboxRecord): Promise<void> {
  const now = Date.now()
  const cleanPhone = item.recipient_phone.replace(/\D/g, '')

  // 1. ACK-Loss Check: Apakah provider_msg_id sudah tersimpan dari eksekusi sebelumnya?
  // Jika worker crash saat kirim ke WA tetapi sebelum update status selesai, provider_msg_id ada.
  if (item.provider_msg_id) {
    const existingHistory = sysDb
      .prepare('SELECT id FROM wa_history_records WHERE provider_msg_id = ? OR id = ?')
      .get(item.provider_msg_id, item.provider_msg_id) as any

    if (existingHistory) {
      console.info(`[WA Outbox] 🛡️ ACK-loss pulih: Pesan ${item.id} (provider: ${item.provider_msg_id}) telah tercatat di history. Menandai 'sent'.`)
      withBusyRetry(() => {
        sysDb.prepare('UPDATE wa_outbox SET status = ?, sent_at = ? WHERE id = ?').run('sent', now, item.id)
      })
      return
    }
  }

  // 2. Best-effort sliding-window deduplication check
  if (isDuplicateRecentlySent(cleanPhone, item.text_hash)) {
    console.info(`[WA Outbox] ⏭️ Duplikat terdeteksi dalam jendela 15m untuk ${cleanPhone}. Dilewati.`)
    withBusyRetry(() => {
      sysDb
        .prepare(
          `UPDATE wa_outbox
           SET status = 'skipped', last_error = 'Skipped: Duplicate within sliding window', sent_at = ?
           WHERE id = ?`
        )
        .run(now, item.id)

      sysDb
        .prepare(
          `INSERT INTO wa_history_records (
            id, branch, recipient_phone, recipient_name, text, text_hash, status, error, correlation_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          'hist_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
          item.branch,
          item.recipient_phone,
          item.recipient_name,
          item.text,
          item.text_hash,
          'skipped_duplicate',
          'Skipped by deduplication window',
          item.correlation_id,
          now
        )
    })
    return
  }

  // 3. Eksekusi pengiriman
  let meta: any = null
  try {
    meta = item.metadata ? JSON.parse(item.metadata) : null
  } catch {}

  const taskTitle = meta?.taskTitle || meta?.title
  const taskId = meta?.taskId || meta?.planId

  // Mulai perpanjangan lease periodik jika pengiriman lambat
  const heartbeatInterval = setInterval(() => {
    extendOutboxLease(item.id, 60_000)
  }, 20_000)

  try {
    const res = await sendTextMessage(
      item.recipient_phone,
      item.text,
      taskTitle,
      taskId,
      item.branch
    )

    clearInterval(heartbeatInterval)

    if (res.ok) {
      const providerMsgId = res.messageId || null

      withBusyRetry(() => {
        sysDb
          .prepare('UPDATE wa_outbox SET status = ?, sent_at = ?, provider_msg_id = ?, ack_status = ?, last_error = NULL WHERE id = ?')
          .run('sent', now, providerMsgId, 'delivered', item.id)

        sysDb
          .prepare(
            `INSERT INTO wa_history_records (
              id, branch, recipient_phone, recipient_name, text, text_hash, provider_msg_id, status, error, task_id, task_title, correlation_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            providerMsgId || 'hist_' + Date.now(),
            item.branch,
            item.recipient_phone,
            item.recipient_name,
            item.text,
            item.text_hash,
            providerMsgId,
            'sent',
            null,
            taskId || null,
            taskTitle || null,
            item.correlation_id,
            now
          )
      })
      console.info(`[WA Outbox] ✅ Pesan ${item.id} terkirim ke ${item.recipient_phone} (providerId: ${providerMsgId})`)
    } else {
      // Gagal terkirim -> Evaluasi Retry Lease dengan interval AMAN (lebih lama dari waktu eksekusi)
      const newRetries = item.retry_count + 1
      const errorMsg = res.error || 'Pengiriman gagal'

      // Retry backoff bertingkat: 60 detik, 120 detik, 180 detik
      const backoffMs = Math.max(newRetries * 60_000, 60_000)
      const nextLease = now + backoffMs

      withBusyRetry(() => {
        if (newRetries < item.max_retries) {
          sysDb
            .prepare(
              `UPDATE wa_outbox
               SET status = 'pending', retry_count = ?, lease_expires_at = ?, last_error = ?
               WHERE id = ?`
            )
            .run(newRetries, nextLease, errorMsg, item.id)
          console.warn(`[WA Outbox] ⚠️ Pesan ${item.id} gagal (${newRetries}/${item.max_retries}). Retry terjadwal dalam ${backoffMs / 1000}s: ${errorMsg}`)
        } else {
          sysDb
            .prepare(
              `UPDATE wa_outbox
               SET status = 'failed', retry_count = ?, last_error = ?
               WHERE id = ?`
            )
            .run(newRetries, errorMsg, item.id)
          console.error(`[WA Outbox] ❌ Pesan ${item.id} gagal permanen setelah ${newRetries} percobaan: ${errorMsg}`)
        }
      })
    }
  } catch (err: any) {
    clearInterval(heartbeatInterval)
    const newRetries = item.retry_count + 1
    const errorMsg = String(err?.message || err)
    const backoffMs = Math.max(newRetries * 60_000, 60_000)

    withBusyRetry(() => {
      sysDb
        .prepare(
          `UPDATE wa_outbox
           SET status = ?, retry_count = ?, lease_expires_at = ?, last_error = ?
           WHERE id = ?`
        )
        .run(newRetries < item.max_retries ? 'pending' : 'failed', newRetries, now + backoffMs, errorMsg, item.id)
    })
  }
}

let workerTimer: NodeJS.Timeout | null = null
let isWorkerBusy = false

/**
 * Memulai loop worker outbox di latar belakang.
 */
export function startWaOutboxWorker(intervalMs = 4000): void {
  if (workerTimer) return

  workerTimer = setInterval(async () => {
    if (isWorkerBusy) return
    isWorkerBusy = true
    try {
      // 1. Pulihkan pekerjaan yatim (orphaned) dari worker yang crash
      sweepAndRecoverOrphanedClaims()

      // 2. Ambil dan proses pesan satu per satu sampai antrian selesai
      let item = claimNextOutboxItem()
      while (item) {
        await processOutboxItem(item)
        item = claimNextOutboxItem()
      }
    } catch (err) {
      console.error('[WA Outbox Worker] Loop error:', err)
    } finally {
      isWorkerBusy = false
    }
  }, intervalMs)

  console.info('[WA Outbox] 🚀 Background worker aktif dengan proteksi ACK-loss & crash recovery (interval: ' + intervalMs + 'ms)')
}

/**
 * Menghentikan worker outbox saat shutdown server.
 */
export function stopWaOutboxWorker(): void {
  if (workerTimer) {
    clearInterval(workerTimer)
    workerTimer = null
  }
}
