import https from 'https'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'

const dbPath = path.resolve('data/serviceops_system.db')
const sysDb = new DatabaseSync(dbPath)

// Create a valid branch session token directly in SQLite
const sessionToken = 'live_bench_' + Date.now()
const expires = Date.now() + 600000

sysDb.prepare(`
  INSERT INTO branch_sessions (token, identity, branch_code, is_super_user, expires)
  VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(token) DO UPDATE SET
    identity = excluded.identity,
    branch_code = excluded.branch_code,
    is_super_user = excluded.is_super_user,
    expires = excluded.expires
`).run(sessionToken, 'tester-hp', 'PLB', 0, expires)

console.log(`[Benchmark] Created valid test session: ${sessionToken}`)
console.log(`[Benchmark] Testing realtime sync latency against https://bpservice.biz.id...`)

async function runTest() {
  const urlObj = new URL('https://bpservice.biz.id')

  // 1. Connect SSE listener (simulating Laptop)
  console.log('[Step 1] Connecting Laptop SSE listener to https://bpservice.biz.id/api/realtime/events...')
  const sseReq = https.request({
    hostname: urlObj.hostname,
    port: 443,
    path: '/api/realtime/events',
    method: 'GET',
    headers: {
      'Accept': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  })

  const measurements = []
  let activeResolve = null
  let activeMutationId = null
  let sendTimestamp = 0

  sseReq.on('response', (res) => {
    if (res.statusCode !== 200) {
      console.error(`[SSE Error] Status: ${res.statusCode}`)
      process.exit(1)
    }
    console.log('[Laptop SSE] Connected (HTTP 200), listening for production events...')

    let buffer = ''
    res.on('data', (chunk) => {
      buffer += chunk.toString()
      const lines = buffer.split('\n\n')
      buffer = lines.pop()

      for (const block of lines) {
        for (const line of block.split('\n')) {
          if (line.startsWith('data: ')) {
            try {
              const event = JSON.parse(line.slice(6))
              if (event.type === 'delta_mutation') {
                const receivedAt = Date.now()
                const mutId = event.payload?.item?.id
                if (mutId && mutId === activeMutationId && activeResolve) {
                  const latency = receivedAt - sendTimestamp
                  measurements.push(latency)
                  console.log(`  -> [Laptop SSE] Received delta for ${mutId} in ${latency} ms!`)
                  activeResolve(latency)
                  activeResolve = null
                }
              }
            } catch (err) {}
          }
        }
      }
    })
  })

  sseReq.on('error', (err) => console.error('[SSE Error]', err))
  sseReq.end()

  // Wait for SSE connection to be fully ready over HTTPS
  await new Promise((r) => setTimeout(r, 1500))

  // 2. Perform 5 mutations simulating HP updates
  console.log('\n[Step 2] Sending 5 delta mutations from HP via https://bpservice.biz.id/api/mutate...')
  for (let i = 1; i <= 5; i++) {
    const testPlanId = `live_job_${Date.now()}_${i}`
    activeMutationId = testPlanId

    const postData = JSON.stringify({
      branch: 'PLB',
      table: 'servicePlans',
      op: 'upsert',
      item: {
        id: testPlanId,
        job: 'PM',
        status: 'done',
        updatedAt: new Date().toISOString(),
      },
      clientSessionId: `hp_session_${Date.now()}`,
    })

    const latencyPromise = new Promise((resolve) => {
      activeResolve = resolve
    })

    sendTimestamp = Date.now()
    const mutReq = https.request({
      hostname: urlObj.hostname,
      port: 443,
      path: '/api/mutate',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
        'x-branch-code': 'PLB',
        'x-branch-session': sessionToken,
      },
    }, (res) => {
      let body = ''
      res.on('data', (d) => body += d)
      res.on('end', () => {})
    })

    mutReq.on('error', (err) => console.error('[POST Error]', err))
    mutReq.write(postData)
    mutReq.end()

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Timeout waiting for SSE event (> 3000ms)')), 3000)
    )

    await Promise.race([latencyPromise, timeoutPromise])

    // Clean up test record
    const cleanData = JSON.stringify({
      branch: 'PLB',
      table: 'servicePlans',
      op: 'delete',
      ids: [testPlanId],
    })
    const delReq = https.request({
      hostname: urlObj.hostname,
      port: 443,
      path: '/api/mutate',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(cleanData),
        'x-branch-code': 'PLB',
        'x-branch-session': sessionToken,
      },
    })
    delReq.write(cleanData)
    delReq.end()

    await new Promise((r) => setTimeout(r, 400))
  }

  sseReq.destroy()

  // Clean up session token
  sysDb.prepare('DELETE FROM branch_sessions WHERE token = ?').run(sessionToken)

  const avg = Math.round(measurements.reduce((a, b) => a + b, 0) / measurements.length)
  const min = Math.min(...measurements)
  const max = Math.max(...measurements)

  console.log('\n======================================================')
  console.log(' LIVE PRODUCTION BENCHMARK (https://bpservice.biz.id)')
  console.log(' Target Latency: Strictly < 3000 ms (< 3 detik)')
  console.log('======================================================')
  console.log(`Total Test Runs : ${measurements.length}`)
  console.log(`Average Latency : ${avg} ms (${(avg / 1000).toFixed(2)} detik)`)
  console.log(`Minimum Latency : ${min} ms`)
  console.log(`Maximum Latency : ${max} ms (${(max / 1000).toFixed(2)} detik)`)
  console.log('======================================================')
  if (max < 3000) {
    console.log(`🏆 RESULT: PASSED! Maximum latency is ${max} ms (>> ${(3000 / max).toFixed(1)}x lebih cepat dari target 3 detik)!`)
  } else {
    console.log(`❌ RESULT: FAILED! Exceeded 3000 ms.`)
    process.exit(1)
  }
}

runTest().catch((err) => {
  console.error(err)
  process.exit(1)
})
