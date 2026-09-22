import os from 'node:os'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sysDb } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

interface MetricsState {
  startTime: number
  requestsTotal: number
  responses2xx: number
  responses4xx: number
  responses5xx: number
  latencies: number[] // rolling window of last 2000 request durations
  maxLatencyBuffer: number
  activeSseClients: number
}

const state: MetricsState = {
  startTime: Date.now(),
  requestsTotal: 0,
  responses2xx: 0,
  responses4xx: 0,
  responses5xx: 0,
  latencies: [],
  maxLatencyBuffer: 2000,
  activeSseClients: 0,
}

export function recordRequestMetric(durationMs: number, statusCode: number): void {
  state.requestsTotal++
  if (statusCode >= 200 && statusCode < 300) state.responses2xx++
  else if (statusCode >= 400 && statusCode < 500) state.responses4xx++
  else if (statusCode >= 500) state.responses5xx++

  state.latencies.push(durationMs)
  if (state.latencies.length > state.maxLatencyBuffer) {
    state.latencies.shift()
  }
}

export function setSseClientsCount(count: number): void {
  state.activeSseClients = count
}

function calculatePercentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const index = Math.ceil((p / 100) * sorted.length) - 1
  return Math.round((sorted[Math.max(0, Math.min(index, sorted.length - 1))] ?? 0) * 100) / 100
}

export function getSystemMetrics() {
  const mem = process.memoryUsage()
  const uptimeSeconds = Math.floor((Date.now() - state.startTime) / 1000)

  // 1. Latensi Percentiles
  const sorted = [...state.latencies].sort((a, b) => a - b)
  const latencies = {
    samples: sorted.length,
    p50: calculatePercentile(sorted, 50),
    p95: calculatePercentile(sorted, 95),
    p99: calculatePercentile(sorted, 99),
    min: sorted.length > 0 ? Math.round(sorted[0] * 100) / 100 : 0,
    max: sorted.length > 0 ? Math.round(sorted[sorted.length - 1] * 100) / 100 : 0,
    avg:
      sorted.length > 0
        ? Math.round((sorted.reduce((acc, v) => acc + v, 0) / sorted.length) * 100) / 100
        : 0,
  }

  // 2. Outbox Queue Status
  let outbox = { pending: 0, claiming: 0, sent: 0, failed: 0, skipped: 0, total: 0 }
  try {
    const rows = sysDb
      .prepare('SELECT status, COUNT(*) as count FROM wa_outbox GROUP BY status')
      .all() as { status: string; count: number }[]
    for (const r of rows) {
      if (r.status in outbox) {
        ;(outbox as any)[r.status] = r.count
      }
      outbox.total += r.count
    }
  } catch {}

  // 3. SQLite Storage & WAL Status
  const dbFile = path.join(dataDir, 'serviceops_system.db')
  const walFile = path.join(dataDir, 'serviceops_system.db-wal')
  const shmFile = path.join(dataDir, 'serviceops_system.db-shm')

  let sqlite = {
    dbSizeBytes: fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0,
    walSizeBytes: fs.existsSync(walFile) ? fs.statSync(walFile).size : 0,
    shmSizeBytes: fs.existsSync(shmFile) ? fs.statSync(shmFile).size : 0,
    journalMode: 'wal',
  }

  return {
    service: 'ServiceOps',
    timestamp: new Date().toISOString(),
    uptimeSeconds,
    nodeVersion: process.version,
    platform: process.platform,
    requests: {
      total: state.requestsTotal,
      responses2xx: state.responses2xx,
      responses4xx: state.responses4xx,
      responses5xx: state.responses5xx,
      errorRatePct:
        state.requestsTotal > 0
          ? Math.round((state.responses5xx / state.requestsTotal) * 10000) / 100
          : 0,
    },
    latencyMs: latencies,
    realtime: {
      activeSseClients: state.activeSseClients,
    },
    outbox,
    sqlite,
    memory: {
      rssMb: Math.round((mem.rss / 1024 / 1024) * 100) / 100,
      heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 100) / 100,
      heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 100) / 100,
    },
    cpu: {
      loadAvg: os.loadavg(),
      cores: os.cpus().length,
    },
  }
}
