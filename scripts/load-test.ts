import { createServer } from '../server/index.js'

interface LoadTestResult {
  concurrency: number
  totalRequests: number
  durationSeconds: number
  rps: number
  latencies: {
    p50: number
    p95: number
    p99: number
    min: number
    max: number
    avg: number
  }
  errors: number
  sqliteBusyErrors: number
  memoryRssMb: number
}

function calculatePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.ceil((p / 100) * sorted.length) - 1
  return Math.round((sorted[Math.max(0, Math.min(index, sorted.length - 1))] ?? 0) * 100) / 100
}

async function runScenario(app: any, concurrency: number, requestsPerUser = 20): Promise<LoadTestResult> {
  const totalRequests = concurrency * requestsPerUser
  const latencies: number[] = []
  let errors = 0
  let sqliteBusyErrors = 0

  console.log(`\n⏳ Menjalankan Load Test dengan ${concurrency} Virtual Users (${totalRequests} total requests)...`)
  const startTime = Date.now()

  // Pekerja virtual user
  const userWorkers = Array.from({ length: concurrency }, async (_, userIdx) => {
    for (let reqIdx = 0; reqIdx < requestsPerUser; reqIdx++) {
      const isMutation = Math.random() < 0.3 // 30% mutasi write, 70% read
      const cid = `c_load_u${userIdx}_r${reqIdx}_${Date.now()}`
      const reqStart = Date.now()

      try {
        let res: any
        if (isMutation) {
          // Mutasi: save-db atau wa/send
          if (reqIdx % 2 === 0) {
            res = await app.inject({
              method: 'POST',
              url: '/api/save-db?branch=PLB&force=true',
              headers: {
                'content-type': 'application/json',
                'x-branch-code': 'PLB',
                'x-correlation-id': cid,
                'x-idempotency-key': `idemp_${cid}`,
              },
              payload: {
                customers: [{ id: `c_u${userIdx}_${reqIdx}`, name: `Customer Load Test ${userIdx}` }],
                units: [],
                servicePlans: [],
              },
            })
          } else {
            res = await app.inject({
              method: 'POST',
              url: '/api/wa/send',
              headers: {
                'content-type': 'application/json',
                'x-branch-code': 'PLB',
                'x-correlation-id': cid,
              },
              payload: {
                phone: `628120000${userIdx.toString().padStart(4, '0')}`,
                text: `Pesan load test user ${userIdx} request ${reqIdx}`,
                taskTitle: 'Load Test Task',
              },
            })
          }
        } else {
          // Read: health, load-db, atau bot-status
          const pick = reqIdx % 3
          if (pick === 0) {
            res = await app.inject({ method: 'GET', url: '/api/health', headers: { 'x-correlation-id': cid } })
          } else if (pick === 1) {
            res = await app.inject({ method: 'GET', url: '/api/load-db?branch=PLB', headers: { 'x-correlation-id': cid } })
          } else {
            res = await app.inject({ method: 'GET', url: '/api/wa/bot-status?branch=PLB', headers: { 'x-correlation-id': cid } })
          }
        }

        const duration = Date.now() - reqStart
        latencies.push(duration)

        if (res.statusCode >= 400 && res.statusCode !== 409) {
          errors++
          const body = res.body || ''
          if (body.includes('busy') || body.includes('SQLITE_BUSY')) {
            sqliteBusyErrors++
          }
        }
      } catch (err: any) {
        errors++
        if (String(err?.message || err).includes('busy')) {
          sqliteBusyErrors++
        }
      }
    }
  })

  await Promise.all(userWorkers)
  const totalDurationSeconds = (Date.now() - startTime) / 1000
  const sorted = [...latencies].sort((a, b) => a - b)
  const mem = process.memoryUsage()

  return {
    concurrency,
    totalRequests,
    durationSeconds: Math.round(totalDurationSeconds * 100) / 100,
    rps: Math.round((totalRequests / totalDurationSeconds) * 10) / 10,
    latencies: {
      p50: calculatePercentile(sorted, 50),
      p95: calculatePercentile(sorted, 95),
      p99: calculatePercentile(sorted, 99),
      min: sorted.length > 0 ? sorted[0] : 0,
      max: sorted.length > 0 ? sorted[sorted.length - 1] : 0,
      avg: sorted.length > 0 ? Math.round((sorted.reduce((a, b) => a + b, 0) / sorted.length) * 100) / 100 : 0,
    },
    errors,
    sqliteBusyErrors,
    memoryRssMb: Math.round((mem.rss / 1024 / 1024) * 100) / 100,
  }
}

async function runBenchmark() {
  console.log('🚀 === LOAD TESTING CONCURRENCY BENCHMARK (10, 25, 50 USERS) ===')
  console.log('Komposisi: 70% Reads + 30% Writes ber-Idempotency & SQLite WAL')

  const app = await createServer()
  const results: LoadTestResult[] = []

  const tiers = [10, 25, 50]
  for (const concurrency of tiers) {
    const result = await runScenario(app, concurrency, 25)
    results.push(result)
    console.log(`  📊 Hasil ${concurrency} Users:`)
    console.log(`     - Throughput: ${result.rps} Req/s (Total ${result.totalRequests} reqs dalam ${result.durationSeconds}s)`)
    console.log(`     - Latency p50: ${result.latencies.p50} ms | p95: ${result.latencies.p95} ms | p99: ${result.latencies.p99} ms (avg: ${result.latencies.avg} ms)`)
    console.log(`     - Error Rate: ${((result.errors / result.totalRequests) * 100).toFixed(2)}% (${result.errors} errors)`)
    console.log(`     - SQLite Lock/Busy: ${result.sqliteBusyErrors} errors`)
    console.log(`     - Memory RSS: ${result.memoryRssMb} MB`)
  }

  console.log('\n=================== TABEL RINGKASAN BENCHMARK ===================')
  console.table(
    results.map((r) => ({
      Concurrency: `${r.concurrency} Users`,
      RPS: `${r.rps} req/s`,
      'p50 (ms)': r.latencies.p50,
      'p95 (ms)': r.latencies.p95,
      'p99 (ms)': r.latencies.p99,
      'Errors': r.errors,
      'SQLite Locks': r.sqliteBusyErrors,
      'RAM (MB)': r.memoryRssMb,
    }))
  )
  console.log('=================================================================')

  await app.close()
}

runBenchmark().catch((err) => {
  console.error('Fatal load test error:', err)
  process.exit(1)
})
