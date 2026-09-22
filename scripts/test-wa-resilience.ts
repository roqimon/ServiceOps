import { sysDb } from '../server/db.js'
import {
  enqueueWaOutbox,
  claimNextOutboxItem,
  extendOutboxLease,
  sweepAndRecoverOrphanedClaims,
  processOutboxItem,
  isDuplicateRecentlySent,
  type WaOutboxRecord,
} from '../server/waOutbox.js'

async function runResilienceTests() {
  console.log('🧪 === MENJALANKAN TEST RESILIENSI WHATSAPP OUTBOX & ACK-LOSS ===\n')

  let passed = 0
  let failed = 0

  function assert(condition: boolean, msg: string) {
    if (condition) {
      console.log(`  ✅ [PASS] ${msg}`)
      passed++
    } else {
      console.error(`  ❌ [FAIL] ${msg}`)
      failed++
    }
  }

  // Bersihkan sisa outbox test/benchmark agar antrean bersih
  sysDb.exec("DELETE FROM wa_outbox WHERE recipient_phone LIKE '628120000%' OR recipient_phone LIKE '628129999%';")
  sysDb.exec("DELETE FROM wa_history_records WHERE recipient_phone LIKE '628120000%' OR recipient_phone LIKE '628129999%';")

  // TEST 1: Enqueue & Atomic Claim
  console.log('--- TEST 1: Enqueue & Atomic Claim ---')
  const testPhone = '6281299990001'
  const text1 = `Test Message 1: ${Date.now()}`
  const outboxId1 = enqueueWaOutbox({
    branch: 'PLB',
    recipientPhone: testPhone,
    text: text1,
    metadata: { test: true },
  })
  assert(Boolean(outboxId1), `Pesan berhasil dimasukkan ke Outbox (ID: ${outboxId1})`)

  const claimedItem1 = claimNextOutboxItem(30_000)
  assert(Boolean(claimedItem1 && claimedItem1.id === outboxId1), 'Worker 1 berhasil mengklaim item outbox pertama')

  // Worker 2 mencoba klaim item yang sama secara concurrent -> harus NULL (tidak boleh double claim)
  const concurrentClaim = claimNextOutboxItem(30_000)
  assert(concurrentClaim === null, 'Worker 2 ditolak mengklaim item yang sedang dikerjakan Worker 1')

  // TEST 2: Lease Extension (Heartbeat)
  console.log('\n--- TEST 2: Lease Extension (Heartbeat untuk operasi lambat) ---')
  const extended = extendOutboxLease(outboxId1, 120_000)
  assert(extended, 'Berhasil memperpanjang lease outbox aktif sebesar 120 detik')

  const updatedRec = sysDb.prepare('SELECT lease_expires_at FROM wa_outbox WHERE id = ?').get(outboxId1) as any
  assert(updatedRec.lease_expires_at > Date.now() + 100_000, 'Timestamp lease_expires_at di database terbukti bertambah')

  // TEST 3: Worker Crash Recovery (Sweeper)
  console.log('\n--- TEST 3: Worker Crash Recovery (Sweeper) ---')
  // Simulasikan worker mati mendadak: set lease_expires_at ke masa lalu (expired)
  sysDb.prepare('UPDATE wa_outbox SET lease_expires_at = ? WHERE id = ?').run(Date.now() - 5000, outboxId1)

  const recoveredCount = sweepAndRecoverOrphanedClaims()
  assert(recoveredCount > 0, `Sweeper mendeteksi worker crash dan memulihkan ${recoveredCount} pesan ke status 'pending'`)

  const checkStatus = sysDb.prepare('SELECT status, last_error FROM wa_outbox WHERE id = ?').get(outboxId1) as any
  assert(checkStatus.status === 'pending', "Status pesan otomatis pulih menjadi 'pending'")

  // TEST 4: ACK-Loss Protection (Mencegah pengiriman ganda jika ACK jaringan hilang)
  console.log('\n--- TEST 4: ACK-Loss Protection ---')
  const outboxIdAck = enqueueWaOutbox({
    branch: 'PLB',
    recipientPhone: '6281299990002',
    text: `Pesan ACK Loss Test: ${Date.now()}`,
  })

  // Simulasikan: socket berhasil menulis provider_msg_id, tetapi worker crash sebelum commit 'sent'
  const mockProviderMsgId = 'BAILEYS_ACK_MOCK_12345'
  sysDb
    .prepare('UPDATE wa_outbox SET provider_msg_id = ?, status = ? WHERE id = ?')
    .run(mockProviderMsgId, 'claiming', outboxIdAck)

  // Simulasikan history sudah ada (tercatat di history Baileys)
  sysDb.prepare(
    `INSERT INTO wa_history_records (id, branch, recipient_phone, recipient_name, text, text_hash, provider_msg_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'hist_' + Date.now(),
    'PLB',
    '6281299990002',
    '',
    'Pesan ACK Loss Test',
    'mock_hash',
    mockProviderMsgId,
    'sent',
    Date.now()
  )

  const ackLossItem = sysDb.prepare('SELECT * FROM wa_outbox WHERE id = ?').get(outboxIdAck) as WaOutboxRecord
  await processOutboxItem(ackLossItem)

  const finalOutboxState = sysDb.prepare('SELECT status FROM wa_outbox WHERE id = ?').get(outboxIdAck) as any
  assert(
    finalOutboxState.status === 'sent',
    "Pesan dengan ACK-loss langsung ditandai 'sent' tanpa transmisi ganda ke WhatsApp provider!"
  )

  // TEST 5: Sliding-Window Deduplication (15 Menit)
  console.log('\n--- TEST 5: Sliding-Window Deduplication ---')
  const dedupPhone = '6281299990003'
  const dedupText = 'Pesan Peringatan Servis Rutin #1'
  const textHash = (await import('crypto')).createHash('sha256').update(`${dedupPhone}::${dedupText}`).digest('hex')

  // Catat pesan baru saja dikirim ke history
  sysDb.prepare(
    `INSERT INTO wa_history_records (id, branch, recipient_phone, recipient_name, text, text_hash, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('hist_dedup_' + Date.now(), 'PLB', dedupPhone, '', dedupText, textHash, 'sent', Date.now())

  const isDup = isDuplicateRecentlySent(dedupPhone, textHash, 15 * 60 * 1000)
  assert(isDup === true, 'Sistem mendeteksi pesan identik dalam rentang 15 menit sebagai DUPLIKAT')

  // Masukkan pesan duplikat ke outbox dan proses -> harus otomatis diskip
  const dupOutboxId = enqueueWaOutbox({
    branch: 'PLB',
    recipientPhone: dedupPhone,
    text: dedupText,
  })
  const dupItem = sysDb.prepare('SELECT * FROM wa_outbox WHERE id = ?').get(dupOutboxId) as WaOutboxRecord
  await processOutboxItem(dupItem)

  const dupFinal = sysDb.prepare('SELECT status, last_error FROM wa_outbox WHERE id = ?').get(dupOutboxId) as any
  assert(dupFinal.status === 'skipped', "Pesan duplikat diubah statusnya menjadi 'skipped' (tidak dikirim ke jaringan)")

  console.log(`\n==================================================`)
  console.log(`HASIL TEST RESILIENSI: ${passed} PASSED, ${failed} FAILED`)
  console.log(`==================================================`)

  if (failed > 0) {
    process.exit(1)
  }
}

runResilienceTests().catch((err) => {
  console.error('Fatal test error:', err)
  process.exit(1)
})
