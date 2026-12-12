import './loadEnv.js'
import Fastify from 'fastify'
import cors from '@fastify/cors'
import rateLimit from '@fastify/rate-limit'
import fastifyStatic from '@fastify/static'
import path from 'node:path'
import fs from 'node:fs'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

import { registerApiRoutes, broadcastRealtimeEvent } from './api.js'
import { registerStIntegrationRoutes } from './stIntegrationApi.js'
import { registerAutoTicketRoutes } from './autoTicketApi.js'
import { startBitrixKeepAlive, stopBitrixKeepAlive } from './bitrixSessionService.js'
import {
  startBitrixWoSyncScheduler,
  startWoDigestScheduler,
  stopBitrixWoSyncScheduler,
  stopWoDigestScheduler,
} from './monitorWoService.js'
import { startWaOutboxWorker, stopWaOutboxWorker } from './waOutbox.js'
import { initWaBot, getBranchesWithSavedSessions } from './waBotService.js'
import { checkOrClaimIdempotency, completeIdempotency, releaseIdempotency } from './idempotency.js'
import { cleanupIdempotencyKeys } from './db.js'
import { recordRequestMetric } from './metrics.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const distDir = path.join(projectRoot, 'dist')

const PORT = parseInt(process.env.PORT || '5174', 10)
const HOST = process.env.HOST || '0.0.0.0'

export async function createServer() {
  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || 'info',
      serializers: {
        req(req) {
          return {
            method: req.method,
            url: req.url,
            correlationId: (req as any).correlationId,
            ip: req.ip,
          }
        },
      },
    },
    bodyLimit: 50 * 1024 * 1024, // Dukung 50MB payload untuk sinkronisasi database
  })

  // 1. CORS — whitelist origin yang dikenal
  const ALLOWED_ORIGINS = [
    'https://bpservice.web.id',
    'https://www.bpservice.web.id',
    'http://bpservice.web.id',
    'http://www.bpservice.web.id',
    'https://bpservice.biz.id',
    'http://bpservice.biz.id',
    'http://localhost:5173',
    'http://localhost:5174',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:5174',
  ]
  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow requests with no origin (server-to-server, curl, etc.)
      if (!origin) return cb(null, true)
      if (ALLOWED_ORIGINS.includes(origin)) return cb(null, true)
      console.warn(`[CORS] Blocked origin: ${origin}`)
      return cb(null, false)
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Correlation-ID',
      'X-Idempotency-Key',
      'X-Branch-Code',
      'X-Force-Save',
      'X-User-Name',
      'X-Cron-Secret',
      'X-Branch-Session',
      'X-Super-Session',
      'X-Db-Version',
      'X-Client-Session-Id',
    ],
    exposedHeaders: ['X-Correlation-ID', 'X-Cache'],
  })

  // 2. Rate Limiter (Proteksi Brute-force & Abuse)
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    allowList: ['127.0.0.1', '::1'],
    errorResponseBuilder: () => ({
      ok: false,
      error: 'Batas permintaan terlampaui (Too Many Requests). Harap tunggu sejenak.',
      code: 'RATE_LIMIT_EXCEEDED',
    }),
  })

  // 3. Correlation ID & Timestamp Hook
  app.addHook('onRequest', async (req, reply) => {
    ;(req as any).startTime = Date.now()
    let cid = req.headers['x-correlation-id'] as string
    if (!cid || typeof cid !== 'string' || cid.length > 64 || !/^[\w-]+$/.test(cid)) {
      cid = 'c_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex')
    }
    ;(req as any).correlationId = cid
    reply.header('x-correlation-id', cid)
  })

  // 4. Request Duration & Metrics Hook
  app.addHook('onResponse', async (req, reply) => {
    const start = (req as any).startTime || Date.now()
    const duration = Date.now() - start
    recordRequestMetric(duration, reply.statusCode)
  })

  // 5. Idempotency Middleware (untuk mutasi POST/PUT/PATCH/DELETE yang membawa X-Idempotency-Key)
  app.addHook('preHandler', async (req, reply) => {
    const method = req.method.toUpperCase()
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return

    // Kunci bisa datang dari header (fetch biasa) atau dari body (sendBeacon,
    // yang secara desain tidak bisa mengirim header kustom).
    let key = req.headers['x-idempotency-key'] as string
    if (!key && req.body && typeof req.body === 'object') {
      const b = req.body as any
      if (typeof b.__idempotencyKey === 'string') key = b.__idempotencyKey
    }
    if (!key) return

    const branch = (req.headers['x-branch-code'] as string) || (req.body as any)?.__branch || 'HO'
    const result = checkOrClaimIdempotency(key, branch, `${method} ${req.url}`)

    if (result.status === 'hit' && result.response) {
      reply
        .header('x-cache', 'HIT-IDEMPOTENCY')
        .status(result.response.status)
        .send(result.response.body)
      return reply
    }

    if (result.status === 'in_progress') {
      return reply.status(409).send({
        ok: false,
        error: 'Permintaan sedang diproses oleh request lain. Harap tunggu.',
        code: 'IDEMPOTENCY_IN_PROGRESS',
      })
    }

    ;(req as any).idempotencyKey = key
  })

  // Simpan respon idempotency jika mutasi BERHASIL.
  // KENAPA hanya 2xx: kunci idempotency diturunkan dari ISI payload, jadi bila
  // respons gagal (409 safety gate / 403 / 500) ikut di-cache, retry yang sah
  // dengan payload sama akan selamanya dibalas kegagalan yang sudah basi.
  // Yang perlu dijamin idempoten hanyalah operasi yang benar-benar tereksekusi.
  app.addHook('onSend', async (req, reply, payload) => {
    const key = (req as any).idempotencyKey
    if (!key) return
    if (reply.statusCode >= 200 && reply.statusCode < 300) {
      try {
        const bodyToCache = typeof payload === 'string' ? payload : JSON.stringify(payload)
        completeIdempotency(key, reply.statusCode, bodyToCache)
      } catch {}
    } else {
      // Lepaskan klaim supaya request berikutnya boleh mencoba lagi.
      try {
        releaseIdempotency(key)
      } catch {}
    }
  })

  // 6. Daftarkan API routes
  await registerApiRoutes(app)
  await registerStIntegrationRoutes(app)
  await registerAutoTicketRoutes(app)

  // 7. Sajikan Static Files (SPA) jika dist/ tersedia (Production)
  if (fs.existsSync(distDir)) {
    await app.register(fastifyStatic, {
      root: distDir,
      prefix: '/',
      wildcard: true,
    })

    // SPA fallback & Security traversal guard
    app.setNotFoundHandler((req, reply) => {
      // Tolak akses langsung ke file sensitif (.db, .json, .pb_app_cred, dsb.)
      if (/\.(db|db-wal|db-shm|bak|tmp|env|pb_app_cred)$/i.test(req.url) || req.url.includes('/data/')) {
        return reply.status(404).send({ ok: false, error: 'File tidak ditemukan' })
      }
      if (req.url.startsWith('/api')) {
        return reply.status(404).send({ ok: false, error: 'API endpoint not found' })
      }
      return reply.sendFile('index.html', distDir)
    })
  }

  return app
}

export async function start() {
  const app = await createServer()

  // Mulai Background Outbox Worker, Scheduler Digest WO Pagi (08:00 WIB), & Auto-Sync Bitrix WO (5 menit)
  startWaOutboxWorker(4000)
  startWoDigestScheduler()
  startBitrixKeepAlive()
  startBitrixWoSyncScheduler(5 * 60 * 1000, () => broadcastRealtimeEvent({ type: 'monitor_wo_changed' }))

  // Auto-connect WhatsApp bot untuk seluruh cabang yang memiliki sesi tersimpan
  try {
    const savedBranches = getBranchesWithSavedSessions()
    if (savedBranches.length > 0) {
      console.info(`[WA-BOT] 🔄 Memulihkan koneksi bot untuk ${savedBranches.length} cabang: ${savedBranches.join(', ')}`)
      for (const branch of savedBranches) {
        initWaBot(false, branch).catch((err) => {
          console.warn(`[WA-BOT-${branch}] Gagal auto-connect saat startup:`, err?.message || err)
        })
      }
    }
  } catch (err) {
    console.warn('[WA-BOT] Gagal memeriksa sesi tersimpan:', err)
  }

  // Bersihkan idempotency key basi secara berkala (tabel tumbuh tiap save).
  cleanupIdempotencyKeys()
  const idemCleanupTimer = setInterval(() => {
    try {
      const removed = cleanupIdempotencyKeys()
      if (removed > 0) console.info(`[idempotency] ${removed} key basi dibersihkan`)
    } catch {}
  }, 60 * 60 * 1000)
  idemCleanupTimer.unref?.()

  const address = await app.listen({ port: PORT, host: HOST })
  console.info(`[ServiceOps Server] 🚀 Siap melayani pada ${address} (Port: ${PORT})`)

  const shutdown = async (signal: string) => {
    console.info(`[ServiceOps Server] Menerima ${signal}, memulai graceful shutdown...`)
    stopWaOutboxWorker()
    stopWoDigestScheduler()
    stopBitrixWoSyncScheduler()
    stopBitrixKeepAlive()
    await app.close()
    process.exit(0)
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

// Jalankan jika dipanggil langsung via CLI
const isDirectEntry = Boolean(
  process.argv[1] && (
    /server[\\/]index\.[tj]s$/i.test(process.argv[1]) ||
    process.argv[1].endsWith('server') ||
    process.env.RUN_SERVER === 'true'
  )
)

if (isDirectEntry) {
  start().catch((err) => {
    console.error('[ServiceOps Server] Fatal start error:', err)
    process.exit(1)
  })
}
