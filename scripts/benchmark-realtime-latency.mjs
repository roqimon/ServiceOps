import http from 'http'
import https from 'https'

const targetUrl = process.argv[2] || 'http://127.0.0.1:5174'
console.log(`[Benchmark] Testing realtime sync latency against ${targetUrl}...`)

async function runTest() {
  const isHttps = targetUrl.startsWith('https')
  const clientLib = isHttps ? https : http
  const urlObj = new URL(targetUrl)

  // 1. Establish SSE listener (simulating Laptop/HP receiver)
  console.log('[Step 1] Connecting SSE listener...')
  const sseReq = clientLib.request({
    hostname: urlObj.hostname,
    port: urlObj.port || (isHttps ? 443 : 80),
    path: '/api/realtime/events',
    method: 'GET',
    headers: {
      'Accept': 'text/event-stream',
      'Cache-Control': 'no-cache',
    },
  })

  let sseReady = false
  const measurements = []
  let activeResolve = null
  let activeMutationId = null
  let sendTimestamp = 0

  sseReq.on('response', (res) => {
    if (res.statusCode !== 200) {
      console.error(`[SSE Error] Status: ${res.statusCode}`)
      process.exit(1)
    }
    console.log('[SSE] Connection established, listening for events...')
    sseReady = true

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
                  console.log(`  -> SSE Received delta for ${mutId}: latency = ${latency} ms`)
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

  sseReq.on('error', (err) => {
    console.error('[SSE Error]', err)
  })

  sseReq.end()

  // Wait for SSE to open
  await new Promise((r) => setTimeout(r, 1000))

  // Run 5 test mutations
  console.log('\n[Step 2] Sending delta mutations (simulating HP marking job Done)...')
  for (let i = 1; i <= 5; i++) {
    const testPlanId = `latency_test_plan_${Date.now()}_${i}`
    activeMutationId = testPlanId

    const postData = JSON.stringify({
      branch: 'PLB',
      table: 'servicePlans',
      op: 'upsert',
      item: {
        id: testPlanId,
        job: 'TEST_JOB',
        status: 'done',
        updatedAt: new Date().toISOString(),
      },
      clientSessionId: `tester_session_${Date.now()}`,
    })

    const latencyPromise = new Promise((resolve) => {
      activeResolve = resolve
    })

    sendTimestamp = Date.now()
    const mutReq = clientLib.request({
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: '/api/mutate',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
        'x-branch-code': 'PLB',
      },
    }, (res) => {
      let body = ''
      res.on('data', (d) => body += d)
      res.on('end', () => {})
    })

    mutReq.on('error', (err) => console.error('[POST Error]', err))
    mutReq.write(postData)
    mutReq.end()

    // Wait for SSE round-trip with 5s timeout
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Timeout waiting for SSE event (> 5s)')), 5000)
    )

    await Promise.race([latencyPromise, timeoutPromise])

    // Clean up test record
    const cleanData = JSON.stringify({
      branch: 'PLB',
      table: 'servicePlans',
      op: 'delete',
      ids: [testPlanId],
    })
    const delReq = clientLib.request({
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: '/api/mutate',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(cleanData),
        'x-branch-code': 'PLB',
      },
    })
    delReq.write(cleanData)
    delReq.end()

    await new Promise((r) => setTimeout(r, 400))
  }

  sseReq.destroy()

  const avg = Math.round(measurements.reduce((a, b) => a + b, 0) / measurements.length)
  const min = Math.min(...measurements)
  const max = Math.max(...measurements)

  console.log('\n=========================================')
  console.log(' BENCHMARK RESULTS (Target: < 3000 ms)')
  console.log('=========================================')
  console.log(`Runs:    ${measurements.length}`)
  console.log(`Average: ${avg} ms`)
  console.log(`Min:     ${min} ms`)
  console.log(`Max:     ${max} ms`)
  if (max < 3000) {
    console.log(`\n✅ PASSED! Max latency (${max}ms) is strictly under 3 seconds!`)
  } else {
    console.log(`\n❌ FAILED! Max latency (${max}ms) exceeded 3 seconds!`)
    process.exit(1)
  }
}

runTest().catch((err) => {
  console.error(err)
  process.exit(1)
})
