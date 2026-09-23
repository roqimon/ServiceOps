import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

import {
  getWaBotStatus,
  getWaBotHistory,
  initWaBot,
  disconnectWa,
  sendTextMessage,
  clearWaBotHistory,
  getBranchesWithSavedSessions,
} from './waBotService.js'
import {
  getAlertSettings,
  saveAlertSettings,
  checkAndDispatchServiceAlerts,
} from './waAlertService.js'
import {
  getFonnteConfig,
  saveFonnteConfig,
  checkFonnteDevice,
  getFonnteQR,
  sendFonnteMessage,
} from './waFonnteService.js'
import { enqueueWaOutbox } from './waOutbox.js'
import { recordAuditLog, getAuditLogs } from './audit.js'
import { sysDb } from './db.js'
import { getSystemMetrics, setSseClientsCount } from './metrics.js'

const PB_URL = (process.env.POCKETBASE_URL || 'https://bpservice.biz.id/pb').replace(/\/$/, '')

/** Verifikasi JWT token PocketBase: kembalikan user identity jika valid, null tidak.
 *  Token via header `Authorization: Bearer <token>`. Minimal parse payload + cek expiry.
 */
async function verifyAuthToken(token: string): Promise<{ identity: string } | null> {
  if (!token || !token.startsWith('Bearer ')) return null
  const jwt = token.slice(7).trim()
  if (!jwt) return null
  try {
    const payloadB64 = jwt.split('.')[1]
    if (!payloadB64) return null
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
    // Expired?
    if (payload.exp && payload.exp * 1000 < Date.now()) return null
    // Harus dari PB users auth collection
    if (payload.collectionId !== '_pb_users_auth_') return null
    return { identity: payload.email || payload.id || 'unknown' }
  } catch { return null }
}

/** Middleware save-db: periksa Authorization header JWT. Tolak 401 bila tidak valid. */
async function requireDbMutationAuth(req: FastifyRequest, reply: FastifyReply): Promise<{ identity: string } | null> {
  const auth = req.headers.authorization as string | undefined
  const user = await verifyAuthToken(auth || '')
  if (!user) {
    reply.status(401).send({
      ok: false,
      error: 'Unauthorized: Token akses tidak valid atau kedaluwarsa. Silakan login ulang.',
      code: 'AUTH_REQUIRED',
    })
    return null
  }
  return user
}

interface SseClient {
  id: string
  branch?: string
  raw: any
}

export const sseClients = new Set<SseClient>()

export function broadcastRealtimeEvent(event: {
  type: string
  branch?: string
  payload?: any
  timestamp?: string
  correlationId?: string
}) {
  const payload = {
    ...event,
    timestamp: event.timestamp || new Date().toISOString(),
  }
  const str = `data: ${JSON.stringify(payload)}\n\n`
  for (const client of sseClients) {
    try {
      if (!client.branch || client.branch === 'HO' || !event.branch || client.branch === event.branch) {
        client.raw.write(str)
      }
    } catch {
      sseClients.delete(client)
      setSseClientsCount(sseClients.size)
    }
  }
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')
const backupsDir = path.resolve(projectRoot, 'backups')
const dailyDir = path.join(backupsDir, 'daily')
const intradayDir = path.join(backupsDir, 'intraday')
const dailyBaselineDir = path.join(dailyDir, 'baseline')
const scheduledDir = path.join(backupsDir, 'scheduled')
const quarantineDir = path.join(backupsDir, 'quarantine')

for (const dir of [dataDir, backupsDir, dailyDir, intradayDir, dailyBaselineDir, scheduledDir, quarantineDir]) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

let lastSaved = Date.now()
let lastIntradayTime = 0
const summaryCache = new Map<string, any>()

function getLocalIp(): string {
  const interfaces = os.networkInterfaces()
  for (const name of Object.keys(interfaces)) {
    if (/wi-fi|wlan|wireless/i.test(name)) {
      for (const iface of interfaces[name] || []) {
        if (iface.family === 'IPv4' && !iface.internal) return iface.address
      }
    }
  }
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('172.20.')) {
        return iface.address
      }
    }
  }
  return '127.0.0.1'
}

function getLocalYMD(d = new Date()): string {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getLocalTimeCode(d = new Date()): string {
  const hours = String(d.getHours()).padStart(2, '0')
  const mins = String(d.getMinutes()).padStart(2, '0')
  const secs = String(d.getSeconds()).padStart(2, '0')
  return `${hours}-${mins}-${secs}`
}

function getDbPaths(branchCode?: string) {
  const code = (branchCode || '').trim().toUpperCase()
  const suffix = code && code !== 'HO' ? `_${code}` : ''
  const bDbFile = path.join(dataDir, `db${suffix}.json`)
  const bBakFile = path.join(dataDir, `db${suffix}.json.bak`)
  const bTmpFile = path.join(dataDir, `db${suffix}.json.tmp`)
  return { dbFile: bDbFile, bakFile: bBakFile, tmpFile: bTmpFile, suffix, code }
}

function extractSummary(data: any) {
  return {
    plans: Array.isArray(data?.servicePlans) ? data.servicePlans.length : 0,
    units: Array.isArray(data?.units) ? data.units.length : 0,
    customers: Array.isArray(data?.customers) ? data.customers.length : 0,
    mechanics: Array.isArray(data?.mechanics) ? data.mechanics.length : 0,
    partRequirements: Array.isArray(data?.partRequirements) ? data.partRequirements.length : 0,
    matrix: Array.isArray(data?.serviceMatrix) ? data.serviceMatrix.length : 0,
    hasWaSettings: Boolean(data?.waAlertSettings),
  }
}

function pruneDirectory(dir: string, maxFiles: number) {
  try {
    if (!fs.existsSync(dir)) return
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort((a, b) => a.localeCompare(b))

    while (files.length > maxFiles) {
      const oldest = files.shift()
      if (oldest) {
        try {
          fs.unlinkSync(path.join(dir, oldest))
          summaryCache.delete(oldest)
        } catch { /* non-fatal */ }
      }
    }
  } catch (err) {
    console.error('[disk-storage] Error pruning backup dir:', dir, err)
  }
}

const SHRINK_MIN_COUNT = 25
// 20% (bukan 50%): penurunan 45% (2.620 -> 1.455 plan) pernah LOLOS gerbang ini
// dan menghapus riwayat servis. Penurunan wajar dari edit/import manual jauh di bawah 20%;
// pemulihan yang sah tetap bisa lewat `?force=true`.
const SHRINK_RATIO = 0.2

function countRows(d: any) {
  return {
    units: Array.isArray(d?.units) ? d.units.length : 0,
    plans: Array.isArray(d?.servicePlans) ? d.servicePlans.length : 0,
    customers: Array.isArray(d?.customers) ? d.customers.length : 0,
    parts: Array.isArray(d?.partRequirements) ? d.partRequirements.length : 0,
  }
}

function safetyCheck(existing: any, incoming: any, force: boolean) {
  const ex = countRows(existing)
  const inc = countRows(incoming)
  const res = { allow: true, reason: '', existing: ex, incoming: inc }
  if (force || !existing) return res

  const kinds: Array<'units' | 'plans' | 'customers' | 'parts'> = ['units', 'plans', 'customers', 'parts']
  for (const k of kinds) {
    const before = ex[k]
    const after = inc[k]
    if (before < SHRINK_MIN_COUNT) continue
    if (after >= before) continue
    const drop = (before - after) / before
    if (drop > SHRINK_RATIO) {
      res.allow = false
      res.reason = `Penurunan drastis pada ${k}: ${before} -> ${after} (${Math.round(drop * 100)}% hilang)`
      return res
    }
  }
  return res
}

function quarantinePayload(branchCode: string, payload: any, reason: string, check: any) {
  try {
    const stamp = `${getLocalYMD()}_${getLocalTimeCode()}`
    const name = `REJECTED_${branchCode || 'HO'}_${stamp}.json`
    const full = path.join(quarantineDir, name)
    fs.writeFileSync(full, JSON.stringify(payload, null, 2), 'utf8')
    const logFile = path.join(quarantineDir, 'rejections.log')
    const line = `${new Date().toISOString()}\t${branchCode || 'HO'}\t${name}\t${reason}\texisting=${JSON.stringify(check.existing)}\tincoming=${JSON.stringify(check.incoming)}\n`
    fs.appendFileSync(logFile, line, 'utf8')
    pruneDirectory(quarantineDir, 200)
    return name
  } catch (err) {
    console.error('[safety-gate] gagal menyimpan karantina:', err)
    return ''
  }
}

function performAutoBackup(data: any, branchCodeOrForce: string | boolean = '', forceIntraday = false) {
  try {
    let branchCode = ''
    if (typeof branchCodeOrForce === 'boolean') {
      forceIntraday = branchCodeOrForce
      branchCode = ''
    } else {
      branchCode = typeof branchCodeOrForce === 'string' ? branchCodeOrForce : ''
    }
    const now = new Date()
    const ymd = getLocalYMD(now)
    const timeCode = getLocalTimeCode(now)
    const content = JSON.stringify(data, null, 2)
    const summary = extractSummary(data)
    const prefix = branchCode && branchCode !== 'HO' ? `${branchCode.toUpperCase()}_` : ''

    const baselineName = `Baseline_${prefix}${ymd}.json`
    const baselinePath = path.join(dailyBaselineDir, baselineName)
    if (!fs.existsSync(baselinePath)) {
      fs.writeFileSync(baselinePath, content, 'utf8')
      summaryCache.set(`baseline/${baselineName}`, summary)
    }
    pruneDirectory(dailyBaselineDir, 60)

    const dailyFileName = `ServiceOps_Daily_${prefix}${ymd}.json`
    const dailyPath = path.join(dailyDir, dailyFileName)
    fs.writeFileSync(dailyPath, content, 'utf8')
    summaryCache.set(dailyFileName, summary)
    pruneDirectory(dailyDir, 50)

    const currentHour = now.getHours()
    const oneHour = 60 * 60 * 1000
    const isWorkTime = currentHour >= 8
    const shouldSaveIntraday = forceIntraday || (isWorkTime && Date.now() - lastIntradayTime >= oneHour)

    if (shouldSaveIntraday) {
      const intradayFileName = `checkpoint_${prefix}${ymd}_${timeCode}.json`
      const intradayPath = path.join(intradayDir, intradayFileName)
      fs.writeFileSync(intradayPath, content, 'utf8')
      lastIntradayTime = Date.now()
      summaryCache.set(intradayFileName, summary)
      pruneDirectory(intradayDir, 48)
    }
  } catch (err) {
    console.error('[disk-storage] Auto-backup failed:', err)
  }
}

export async function registerApiRoutes(app: FastifyInstance) {
  // 1. Health & Status
  app.get('/api/health', async (req, reply) => {
    const mem = process.memoryUsage()
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      memoryMb: Math.round(mem.rss / 1024 / 1024),
      nodeVersion: process.version,
      timestamp: new Date().toISOString(),
      correlationId: (req as any).correlationId,
    }
  })

  // 1b. Secure Cloud Auth Token Exchange (JWT Token, TIDAK PERNAH membocorkan password)
  app.post('/api/auth/token', async (req, reply) => {
    const pbUrl = process.env.POCKETBASE_URL || 'https://bpservice.biz.id/pb'
    try {
      const credPath = path.join(projectRoot, '.pb_app_cred')
      if (!fs.existsSync(credPath)) {
        return reply.status(503).send({ ok: false, error: 'Kredensial cloud belum dikonfigurasi di server.', code: 'PB_CRED_MISSING' })
      }
      let cred: { identity: string; password: string }
      try {
        cred = JSON.parse(fs.readFileSync(credPath, 'utf8'))
      } catch {
        return reply.status(503).send({ ok: false, error: 'Kredensial cloud tidak dapat dibaca.', code: 'PB_CRED_INVALID' })
      }
      if (!cred?.identity || !cred?.password) {
        return reply.status(503).send({ ok: false, error: 'Kredensial cloud tidak lengkap.', code: 'PB_CRED_INVALID' })
      }

      const res = await fetch(`${pbUrl}/api/collections/users/auth-with-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cred),
      })

      if (res.ok) {
        const data = (await res.json()) as any
        return reply.send({ ok: true, token: data.token, record: data.record })
      }
      return reply.status(401).send({ ok: false, error: 'Autentikasi cloud ditolak' })
    } catch (err: any) {
      return reply.status(500).send({ ok: false, error: String(err?.message || err) })
    }
  })

  // 1c. Realtime Multi-User Server-Sent Events (SSE)
  app.get('/api/realtime/events', async (req, reply) => {
    const branch = (((req.query as any)?.branch as string) || '').trim().toUpperCase()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    })

    reply.raw.write(
      `data: ${JSON.stringify({ type: 'connected', branch: branch || 'all', timestamp: new Date().toISOString() })}\n\n`
    )

    const client: SseClient = {
      id: 'sse_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      branch,
      raw: reply.raw,
    }
    sseClients.add(client)
    setSseClientsCount(sseClients.size)

    const heartbeatTimer = setInterval(() => {
      try {
        client.raw.write(`:heartbeat ${Date.now()}\n\n`)
      } catch {
        clearInterval(heartbeatTimer)
        sseClients.delete(client)
        setSseClientsCount(sseClients.size)
      }
    }, 25000)

    req.raw.on('close', () => {
      clearInterval(heartbeatTimer)
      sseClients.delete(client)
      setSseClientsCount(sseClients.size)
    })
  })

  // 1d. Production System Metrics & Diagnostics
  app.get('/api/metrics', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    return getSystemMetrics()
  })

  // 2. Audit Logs
  app.get('/api/audit-logs', async (req: FastifyRequest<{ Querystring: { branch?: string; entity?: string; entityId?: string; limit?: string } }>, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const q = req.query
    const limit = q.limit ? parseInt(q.limit, 10) : 100
    const logs = getAuditLogs({ branch: q.branch, entity: q.entity, entityId: q.entityId, limit })
    return { ok: true, logs, total: logs.length }
  })

  // 3. WhatsApp Outbox Status
  app.get('/api/wa/outbox', async (req: FastifyRequest<{ Querystring: { branch?: string; status?: string; limit?: string } }>, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const q = req.query
    const limit = Math.min(q.limit ? parseInt(q.limit, 10) : 50, 200)
    const conditions: string[] = []
    const params: any[] = []

    if (q.branch && q.branch !== 'HO') {
      conditions.push('branch = ?')
      params.push(q.branch.toUpperCase())
    }
    if (q.status) {
      conditions.push('status = ?')
      params.push(q.status)
    }

    const where = conditions.length > 0 ? 'WHERE ' + conditions.join(' AND ') : ''
    params.push(limit)

    const items = sysDb.prepare(`SELECT * FROM wa_outbox ${where} ORDER BY created_at DESC LIMIT ?`).all(...params)
    return { ok: true, items, count: items.length }
  })

  // 4. WhatsApp Send (Transactional Outbox)
  app.post('/api/wa/send', async (req: FastifyRequest<{ Body: { phone: string; text: string; taskTitle?: string; taskId?: string; branchCode?: string; immediate?: boolean } }>, reply) => {
    const body = req.body || {}
    const phone = (body.phone || '').trim()
    const text = (body.text || '').trim()
    const branchCode = (body.branchCode || 'PLB').toUpperCase()
    const correlationId = (req as any).correlationId

    if (!phone || !text) {
      return reply.status(400).send({ ok: false, error: 'Phone number and text are required' })
    }

    // Jika request meminta immediate (misal uji koneksi manual), kirim langsung
    if (body.immediate) {
      const res = await sendTextMessage(phone, text, body.taskTitle, body.taskId, branchCode)
      return res
    }

    // Default arsitektur: Enqueue ke transactional outbox
    const outboxId = enqueueWaOutbox({
      branch: branchCode,
      recipientPhone: phone,
      text,
      metadata: { taskTitle: body.taskTitle, taskId: body.taskId },
      correlationId,
    })

    return reply.status(202).send({
      ok: true,
      queued: true,
      outboxId,
      message: 'Pesan telah dimasukkan ke outbox untuk pengiriman andal (at-least-once + dedup).',
      correlationId,
    })
  })

  // 5. WhatsApp Bot Controls
  app.get('/api/wa/bot-status', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const b = req.query.branch || 'PLB'
    return getWaBotStatus(b)
  })

  app.get('/api/wa/bot-qr', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const b = req.query.branch || 'PLB'
    const st = getWaBotStatus(b)
    return { qr: st.currentQR, qrDataUrl: st.currentQRDataUrl }
  })

  app.post('/api/wa/bot-init', async (req: FastifyRequest<{ Body: { branchCode?: string } }>, reply) => {
    const b = req.body?.branchCode || 'PLB'
    return initWaBot(b)
  })

  app.post('/api/wa/bot-disconnect', async (req: FastifyRequest<{ Body: { branchCode?: string } }>, reply) => {
    const b = req.body?.branchCode || 'PLB'
    return disconnectWa(b)
  })

  app.get('/api/wa/saved-sessions', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    return { ok: true, branches: getBranchesWithSavedSessions() }
  })

  app.get('/api/wa/history', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const b = req.query.branch || 'PLB'
    return { ok: true, history: getWaBotHistory(b) }
  })

  app.post('/api/wa/clear-history', async (req: FastifyRequest<{ Body: { branchCode?: string } }>, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const b = req.body?.branchCode || 'PLB'
    clearWaBotHistory(b)
    return { ok: true }
  })

  // 6. WhatsApp Alert Settings & Sync
  app.get('/api/wa/alert-settings', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const b = req.query.branch || 'PLB'
    return { ok: true, settings: getAlertSettings(b) }
  })

  app.post('/api/wa/alert-settings', async (req: FastifyRequest<{ Body: any; Querystring: { branch?: string } }>) => {
    const b = req.query?.branch || req.body?.branchCode || 'PLB'
    saveAlertSettings(req.body, b)
    return { ok: true, settings: getAlertSettings(b) }
  })

  app.get('/api/wa/settings-sync', async (req: FastifyRequest<{ Querystring: { branch?: string } }>) => {
    const branch = (req.query.branch || 'PLB').toUpperCase()
    const file = path.join(dataDir, `wa_alert_settings_${branch}.json`)
    if (!fs.existsSync(file)) return { ok: true, branch, exists: false }
    const stat = fs.statSync(file)
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return {
      ok: true,
      branch,
      exists: true,
      savedAt: stat.mtime.toISOString(),
      savedAtWib: new Date(stat.mtime.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(11, 16),
      settings: parsed,
    }
  })

  app.post('/api/wa/test-alert', async (req: FastifyRequest<{ Body: { type: any; phone: string; branchCode?: string } }>) => {
    const { type, phone, branchCode } = req.body || {}
    if (!phone) return { ok: false, error: 'Nomor telepon tujuan tidak boleh kosong' }
    const res = await sendTextMessage(
      phone,
      `[TEST] Halo! Ini adalah pesan uji coba alert ServiceOps untuk Cabang ${branchCode || 'PLB'}.`,
      `Tes Alert: ${type}`,
      undefined,
      branchCode
    )
    return res
  })

  // 7. WhatsApp Fonnte Service
  app.get('/api/wa/fonnte/config', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    return { ok: true, config: getFonnteConfig() }
  })
  app.post('/api/wa/fonnte/config', async (req: FastifyRequest<{ Body: any }>) => {
    saveFonnteConfig(req.body)
    return { ok: true, config: getFonnteConfig() }
  })
  app.get('/api/wa/fonnte/qr', async () => {
    const cfg = getFonnteConfig()
    if (!cfg.token) return { ok: false, error: 'Token Fonnte belum diatur' }
    return getFonnteQR(cfg.token)
  })
  app.get('/api/wa/fonnte/device', async () => {
    const cfg = getFonnteConfig()
    if (!cfg.token) return { ok: false, error: 'Token Fonnte belum diatur' }
    return checkFonnteDevice(cfg.token)
  })
  app.post('/api/wa/fonnte/send', async (req: FastifyRequest<{ Body: { phone: string; text: string } }>) => {
    const { phone, text } = req.body || {}
    const cfg = getFonnteConfig()
    if (!cfg.token) return { ok: false, error: 'Token Fonnte belum diatur' }
    return sendFonnteMessage(phone, text, cfg.token)
  })

  // 8. Cron WA Alert
  app.all('/api/cron/wa-alert', async (req: FastifyRequest<{ Querystring: { force?: string } }>, reply) => {
    const secret = req.headers['x-cron-secret'] || (req.query as any)?.secret
    const envSecret = process.env.CRON_SECRET
    if (!envSecret) {
      console.error('[cron] CRON_SECRET tidak diatur di environment — endpoint wa-alert dinonaktifkan.')
      return reply.status(503).send({ ok: false, error: 'Cron secret belum dikonfigurasi di server.', code: 'CRON_SECRET_MISSING' })
    }
    
    // Wajib membawa secret yang valid
    if (secret !== envSecret) {
      return reply.status(401).send({ ok: false, error: 'Unauthorized: Invalid cron secret' })
    }

    try {
      const forceDispatch = req.query.force === 'true'
      const report = await checkAndDispatchServiceAlerts(forceDispatch)
      return { ok: true, report }
    } catch (err: any) {
      return { ok: true, report: { dispatched: 0, skipped: 0, note: String(err?.message || err) } }
    }
  })

  // 9. Database & Disk APIs
  app.get('/api/db-meta', async () => {
    return { ok: true, lastSaved, hostIp: getLocalIp() }
  })

  app.get('/api/db-status', async (req: FastifyRequest<{ Querystring: { branch?: string } }>) => {
    const b = req.query.branch || 'PLB'
    const { dbFile } = getDbPaths(b)
    const exists = fs.existsSync(dbFile)
    const stat = exists ? fs.statSync(dbFile) : null
    return {
      ok: true,
      branch: b,
      exists,
      sizeBytes: stat?.size || 0,
      updatedAt: stat?.mtime.toISOString() || null,
      lastSaved,
    }
  })

  app.get('/api/load-db', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    // Auth check: tanpa token JWT valid, data tidak dikirim
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const branchParam = req.query.branch || (req.headers['x-branch-code'] as string) || ''
    const { dbFile, bakFile, code: targetBranch } = getDbPaths(branchParam)

    if (fs.existsSync(dbFile)) {
      try {
        const content = fs.readFileSync(dbFile, 'utf8')
        JSON.parse(content)
        return reply.type('application/json').send(content)
      } catch (err) {
        console.error('[disk-storage] db file rusak, mencoba memulihkan dari .bak:', err)
      }
    }
    if (fs.existsSync(bakFile)) {
      try {
        const content = fs.readFileSync(bakFile, 'utf8')
        JSON.parse(content)
        return reply.type('application/json').send(content)
      } catch { /* non-fatal */ }
    }
    return reply.status(404).send({ ok: false, message: `Branch ${targetBranch || 'default'} file not found on disk` })
  })

  app.post('/api/save-db', async (req: FastifyRequest<{ Querystring: { branch?: string; force?: string } }>, reply) => {
    // Auth check wajib: tanpa token JWT valid, simpan ditolak
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return

    const branchParam = req.query.branch || (req.headers['x-branch-code'] as string) || ''
    const { dbFile, bakFile, tmpFile, code: targetBranch } = getDbPaths(branchParam)

    // Proteksi Keamanan: Otorisasi isolasi antar-cabang
    const callerBranch = ((req.headers['x-branch-code'] as string) || '').trim().toUpperCase()
    const callerUser = ((req.headers['x-user-name'] as string) || '').trim().toLowerCase()
    const isSuper = callerUser === 'roqimon' || callerBranch === 'HO'
    if (callerBranch && !isSuper && targetBranch && targetBranch !== 'HO' && callerBranch !== targetBranch) {
      return reply.status(403).send({
        ok: false,
        error: `Otorisasi Ditolak: Sesi cabang ${callerBranch} dilarang memodifikasi database cabang ${targetBranch}.`,
        code: 'CROSS_BRANCH_FORBIDDEN',
      })
    }

    const parsed = req.body as any

    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.customers)) {
      return reply.status(400).send({ ok: false, error: 'Invalid database payload' })
    }

    const forceSave = req.query.force === 'true' || req.headers['x-force-save'] === 'true'
    let existingData: any = null
    try {
      if (fs.existsSync(dbFile)) {
        existingData = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
      }
    } catch { /* file lama rusak */ }

    const check = safetyCheck(existingData, parsed, forceSave)
    if (!check.allow) {
      const qname = quarantinePayload(targetBranch, parsed, check.reason, check)
      console.error(`[safety-gate] SIMPAN DITOLAK (${targetBranch || 'HO'}): ${check.reason} -> karantina: ${qname}`)
      return reply.status(409).send({
        ok: false,
        blocked: true,
        reason: check.reason,
        quarantine: qname,
        existing: check.existing,
        incoming: check.incoming,
      })
    }

    // Tulis atomik
    fs.writeFileSync(tmpFile, JSON.stringify(parsed, null, 2), 'utf8')
    if (fs.existsSync(dbFile)) {
      try { fs.copyFileSync(dbFile, bakFile) } catch {}
    }
    fs.renameSync(tmpFile, dbFile)
    lastSaved = Date.now()

    performAutoBackup(parsed, targetBranch)

    // Audit log
    const user = (req.headers['x-user-name'] as string) || 'operator'
    const correlationId = (req as any).correlationId
    recordAuditLog({
      branch: targetBranch || 'HO',
      entity: 'database',
      entity_id: targetBranch || 'HO',
      action: 'update',
      user,
      before: existingData,
      after: parsed,
      correlationId,
    })

    // Sinyal Realtime: Broadcast pembaruan ke seluruh browser/device terhubung
    broadcastRealtimeEvent({
      type: 'db_updated',
      branch: targetBranch,
      payload: { counts: check.incoming, timestamp: new Date().toISOString() },
      correlationId,
    })

    return {
      ok: true,
      timestamp: new Date().toISOString(),
      lastSaved,
      branch: targetBranch,
      counts: check.incoming,
      correlationId,
    }
  })

  // 10. Backups Management
  app.get('/api/backups', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const readFolder = (dir: string, type: 'daily' | 'intraday') => {
      if (!fs.existsSync(dir)) return []
      return fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .map((name) => {
          const full = path.join(dir, name)
          const stat = fs.statSync(full)
          let summary = summaryCache.get(name)
          if (!summary) {
            try {
              summary = extractSummary(JSON.parse(fs.readFileSync(full, 'utf8')))
              summaryCache.set(name, summary)
            } catch { summary = {} }
          }
          return { name, type, size: stat.size, mtime: stat.mtime.toISOString(), summary }
        })
    }
    const daily = readFolder(dailyDir, 'daily')
    const intraday = readFolder(intradayDir, 'intraday')
    return { ok: true, daily, intraday, totalDaily: daily.length, totalIntraday: intraday.length }
  })

  app.get('/api/backup-status', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    let lastRun: any = null
    try {
      const statusFile = path.join(backupsDir, 'backup_status.json')
      if (fs.existsSync(statusFile)) lastRun = JSON.parse(fs.readFileSync(statusFile, 'utf8'))
    } catch {}

    const branches: any[] = []
    try {
      for (const f of fs.readdirSync(dataDir).filter((x) => /^db(_[A-Z]+)?\.json$/.test(x))) {
        const full = path.join(dataDir, f)
        const stat = fs.statSync(full)
        let summary: any = {}
        try { summary = extractSummary(JSON.parse(fs.readFileSync(full, 'utf8'))) } catch {}
        branches.push({
          file: f,
          code: f === 'db.json' ? 'HO' : f.slice(3, -5),
          size: stat.size,
          mtime: stat.mtime.toISOString(),
          summary,
        })
      }
    } catch {}

    return { ok: true, lastRun, branches }
  })
}
