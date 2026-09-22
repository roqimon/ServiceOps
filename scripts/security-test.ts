import { createServer } from '../server/index.js'

async function runSecurityTests() {
  console.log('🛡️ === MENJALANKAN PENETRATION & SECURITY ABUSE TEST SUITE ===\n')

  const app = await createServer()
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

  // TEST 1: Cross-Branch Authorization (Isolasi Cabang)
  console.log('--- TEST 1: Cross-Branch Authorization Enforcement ---')
  const crossBranchRes = await app.inject({
    method: 'POST',
    url: '/api/save-db?branch=JKT',
    headers: {
      'content-type': 'application/json',
      'x-branch-code': 'PLB', // Sesi cabang PLB mencoba menimpa data cabang JKT
      'x-user-name': 'operator_plb',
    },
    payload: {
      customers: [{ id: 'hack_1', name: 'Unauthorized Customer' }],
      units: [],
      servicePlans: [],
    },
  })
  assert(
    crossBranchRes.statusCode === 403,
    `Percobaan cross-branch write (PLB -> JKT) berhasil DITOLAK dengan HTTP 403 Forbidden (Actual: ${crossBranchRes.statusCode})`
  )
  const crossBranchBody = crossBranchRes.json()
  assert(
    crossBranchBody.code === 'CROSS_BRANCH_FORBIDDEN',
    `Pesan error otorisasi valid: "${crossBranchBody.error}"`
  )

  // HO / Superuser tetap diizinkan
  const hoSuperRes = await app.inject({
    method: 'POST',
    url: '/api/save-db?branch=JKT&force=true',
    headers: {
      'content-type': 'application/json',
      'x-branch-code': 'HO',
      'x-user-name': 'roqimon',
    },
    payload: {
      customers: [{ id: 'c_valid_1', name: 'HO Valid Update' }],
      units: [],
      servicePlans: [],
    },
  })
  assert(
    hoSuperRes.statusCode === 200,
    `Akun Superuser / HO diizinkan mengelola data cabang (HTTP 200)`
  )

  // TEST 2: Cron Secret Protection (Endpoint Internal)
  console.log('\n--- TEST 2: Internal Cron Endpoint Protection ---')
  const cronUnauthorized = await app.inject({
    method: 'GET',
    url: '/api/cron/wa-alert',
    headers: {
      'x-forwarded-for': '203.0.113.195', // IP publik eksternal
    },
  })
  assert(
    cronUnauthorized.statusCode === 401,
    `Request cron dari IP eksternal tanpa secret DITOLAK dengan HTTP 401 (Actual: ${cronUnauthorized.statusCode})`
  )

  const cronAuthorized = await app.inject({
    method: 'GET',
    url: '/api/cron/wa-alert',
    headers: {
      'x-cron-secret': process.env.CRON_SECRET || 'serviceops-cron-secret-2026',
    },
  })
  assert(
    cronAuthorized.statusCode === 200,
    `Request cron dengan secret valid DIIZINKAN (HTTP 200)`
  )

  // TEST 3: Static File Traversal & Sensitive File Exposure
  console.log('\n--- TEST 3: Sensitive File Traversal & Leakage Protection ---')
  const sensitiveFiles = [
    '/data/serviceops_system.db',
    '/data/db_PLB.json',
    '/.pb_app_cred',
    '/serviceops_system.db-wal',
  ]

  for (const file of sensitiveFiles) {
    const fileRes = await app.inject({
      method: 'GET',
      url: file,
    })
    assert(
      fileRes.statusCode === 404 || fileRes.statusCode === 403,
      `Akses langsung ke ${file} DIBLOKIR (HTTP ${fileRes.statusCode})`
    )
  }

  // TEST 4: Idempotency Protection Replay
  console.log('\n--- TEST 4: Idempotency Protection & Cache Replay ---')
  const idempotencyKey = 'sec_test_idemp_' + Date.now()
  const firstMutation = await app.inject({
    method: 'POST',
    url: '/api/save-db?branch=PLB&force=true',
    headers: {
      'content-type': 'application/json',
      'x-branch-code': 'PLB',
      'x-idempotency-key': idempotencyKey,
    },
    payload: {
      customers: [{ id: 'c_plb_1', name: 'PT Multi Test' }],
      units: [],
      servicePlans: [],
    },
  })
  assert(firstMutation.statusCode === 200, 'Mutasi pertama berhasil diproses (HTTP 200)')

  const secondMutation = await app.inject({
    method: 'POST',
    url: '/api/save-db?branch=PLB&force=true',
    headers: {
      'content-type': 'application/json',
      'x-branch-code': 'PLB',
      'x-idempotency-key': idempotencyKey,
    },
    payload: {
      customers: [{ id: 'c_plb_1', name: 'PT Multi Test' }],
      units: [],
      servicePlans: [],
    },
  })
  assert(secondMutation.statusCode === 200, 'Replay request yang sama berhasil')
  assert(
    secondMutation.headers['x-cache'] === 'HIT-IDEMPOTENCY',
    'Respon kedua dilayani dari IDEMPOTENCY CACHE (Header X-Cache: HIT-IDEMPOTENCY)'
  )

  console.log(`\n==================================================`)
  console.log(`HASIL SECURITY & PENETRATION TEST: ${passed} PASSED, ${failed} FAILED`)
  console.log(`==================================================`)

  await app.close()
  if (failed > 0) process.exit(1)
}

runSecurityTests().catch((err) => {
  console.error('Fatal security test error:', err)
  process.exit(1)
})
