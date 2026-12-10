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
import { executeWaAlertCron } from '../api/cron/wa-alert.ts'
import {
  getFonnteConfig,
  saveFonnteConfig,
  checkFonnteDevice,
  getFonnteQR,
  sendFonnteMessage,
} from './waFonnteService.js'
import { enqueueWaOutbox } from './waOutbox.js'
import { recordAuditLog, recordRecordDiffs, getAuditLogs } from './audit.js'
import {
  sysDb,
  saveBranchSessionDb,
  getBranchSessionDb,
  deleteBranchSessionDb,
  cleanupExpiredBranchSessionsDb,
} from './db.js'
import { getSystemMetrics, setSseClientsCount } from './metrics.js'
import { registerStockSnapshotsApi } from './stockSnapshotsApi.js'
import { createPocketBaseStockSnapshotStore } from './stockSnapshotsPocketBase.js'

const PB_URL = (process.env.POCKETBASE_URL || 'https://bpservice.biz.id/pb').replace(/\/$/, '')

/** Rate limiter percobaan login per IP (anti brute-force PIN cabang). */
const loginAttempts = new Map<string, number>()

/**
 * Sesi superuser server-side.
 * KENAPA: PIN cabang TIDAK BOLEH lagi sampai ke browser. Server yang memverifikasi,
 * lalu menerbitkan token sesi singkat yang hanya berlaku untuk endpoint istimewa
 * (lihat daftar cabang + PIN). Token tidak pernah berisi PIN itu sendiri.
 */
const superSessions = new Map<string, number>()
const SU_SESSION_TTL_MS = 8 * 60 * 60 * 1000

function issueSuperSession(): string {
  const token = crypto.randomBytes(24).toString('hex')
  superSessions.set(token, Date.now() + SU_SESSION_TTL_MS)
  if (superSessions.size > 200) {
    const now = Date.now()
    for (const [k, exp] of superSessions) if (exp < now) superSessions.delete(k)
  }
  return token
}

function isSuperSessionValid(token: string | undefined): boolean {
  if (!token) return false
  const exp = superSessions.get(token)
  if (!exp || exp < Date.now()) {
    superSessions.delete(token)
    return false
  }
  return true
}

/**
 * Sesi CABANG server-side. Ini gerbang otorisasi sebenarnya untuk data cabang.
 *
 * KENAPA bukan token PocketBase: `/api/auth/token` adalah endpoint bootstrap publik
 * (client memanggilnya tanpa kredensial) yang mengembalikan token akun app cloud.
 * Selama gerbang tulis memakai "token ini sah di PB", token bootstrap itu ikut lolos
 * sehingga siapa pun yang tahu URL-nya bisa MEMBACA dan MENULIS seluruh data cabang.
 * Token PB membuktikan "aplikasi ini terdaftar", bukan "user ini berhak atas cabang X".
 *
 * Sesi ini hanya diterbitkan /api/verify-branch-credentials setelah PIN cabang atau
 * PIN superuser diverifikasi terhadap PIN yang hidup di cloud (branch_secrets),
 * dan PIN-nya sendiri tidak pernah ikut ke browser.
 */
interface BranchSession {
  identity: string
  branchCode: string
  isSuperUser: boolean
  expires: number
}
const branchSessions = new Map<string, BranchSession>()
const BRANCH_SESSION_TTL_MS = 12 * 60 * 60 * 1000

function issueBranchSession(identity: string, branchCode: string, isSuperUser: boolean): string {
  const token = crypto.randomBytes(24).toString('hex')
  const expires = Date.now() + BRANCH_SESSION_TTL_MS
  branchSessions.set(token, {
    identity,
    branchCode,
    isSuperUser,
    expires,
  })
  saveBranchSessionDb(token, identity, branchCode, isSuperUser, expires)

  if (branchSessions.size > 500) {
    const now = Date.now()
    for (const [k, s] of branchSessions) if (s.expires < now) branchSessions.delete(k)
    cleanupExpiredBranchSessionsDb()
  }
  return token
}

function readBranchSession(token: string | undefined): BranchSession | null {
  if (!token) return null
  const now = Date.now()
  let s = branchSessions.get(token)
  if (!s) {
    // Jika tidak ada di memory cache (misalnya server baru di-restart), cari di SQLite
    const fromDb = getBranchSessionDb(token)
    if (fromDb) {
      s = fromDb
      branchSessions.set(token, s)
    }
  }
  if (!s) return null
  if (s.expires < now) {
    branchSessions.delete(token)
    deleteBranchSessionDb(token)
    return null
  }
  return s
}

let pbSuTokenCache: { token: string; expires: number } | null = null

/**
 * Ambil token superuser PocketBase untuk operasi tulis server-side.
 * Kredensial dibaca dari file di luar git (.pb_su_cred, chmod 600) — TIDAK PERNAH di-bundle.
 * Token di-cache 20 menit supaya tidak login berulang tiap request.
 */
async function getPbSuperuserToken(): Promise<string | null> {
  if (pbSuTokenCache && pbSuTokenCache.expires > Date.now()) return pbSuTokenCache.token
  try {
    const credPath = path.join(projectRoot, '.pb_su_cred')
    if (!fs.existsSync(credPath)) {
      console.error('[pb-su] file .pb_su_cred tidak ada — penulisan cloud dinonaktifkan.')
      return null
    }
    const cred = JSON.parse(fs.readFileSync(credPath, 'utf8')) as { identity?: string; password?: string }
    if (!cred?.identity || !cred?.password) {
      console.error('[pb-su] .pb_su_cred tidak lengkap.')
      return null
    }
    const res = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identity: cred.identity, password: cred.password }),
    })
    if (!res.ok) {
      console.error('[pb-su] login superuser gagal:', res.status)
      return null
    }
    const data = (await res.json()) as any
    if (!data?.token) return null
    pbSuTokenCache = { token: data.token, expires: Date.now() + 20 * 60 * 1000 }
    return data.token
  } catch (err) {
    console.error('[pb-su] error:', err)
    return null
  }
}

const pocketBaseStockSnapshotStore = createPocketBaseStockSnapshotStore({
  baseUrl: PB_URL,
  getToken: getPbSuperuserToken,
})

/**
 * Verifikasi JWT token PocketBase secara OTORITATIF ke PB.
 *
 * JANGAN pernah mem-parse payload JWT lokal lalu mempercayainya: signature tidak
 * diverifikasi, sehingga token buatan sendiri (header.payload.<garbage>) lolos dan
 * membuka seluruh endpoint data. Satu-satunya sumber kebenaran adalah PB sendiri.
 * Hasil di-cache singkat (5 menit) agar tidak menambah latensi per request.
 */
const authCache = new Map<string, { identity: string; expires: number }>()
const AUTH_CACHE_TTL_MS = 5 * 60 * 1000

async function verifyAuthToken(token: string): Promise<{ identity: string } | null> {
  if (!token || !token.startsWith('Bearer ')) return null
  const jwt = token.slice(7).trim()
  if (!jwt) return null

  const cached = authCache.get(jwt)
  if (cached && cached.expires > Date.now()) return { identity: cached.identity }

  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 8000)
    const res = await fetch(`${PB_URL}/api/collections/users/auth-refresh`, {
      method: 'POST',
      headers: { Authorization: jwt },
      signal: ctrl.signal,
    })
    clearTimeout(timer)
    if (!res.ok) {
      authCache.delete(jwt)
      return null
    }
    const data = (await res.json()) as any
    const identity = data?.record?.email || data?.record?.id || 'unknown'
    authCache.set(jwt, { identity, expires: Date.now() + AUTH_CACHE_TTL_MS })
    return { identity }
  } catch (err) {
    console.error('[auth] verifikasi token ke PB gagal:', err)
    return null
  }
}

/** Identitas pemanggil beserta hak cabangnya. */
interface CallerIdentity {
  identity: string
  branchCode: string
  isSuperUser: boolean
  /** true = berasal dari sesi cabang hasil login, bukan token bootstrap cloud. */
  viaSession: boolean
}

/**
 * Otorisasi BACA.
 * Menerima sesi cabang (hasil login PIN) ATAU token PocketBase, supaya mode
 * Peninjau tanpa PIN tetap bisa memuat data. Token PB hanya membuktikan aplikasi
 * terdaftar di cloud, jadi TIDAK dipakai untuk gerbang tulis (lihat requireWriteAuth).
 */
async function requireDbMutationAuth(req: FastifyRequest, reply: FastifyReply): Promise<CallerIdentity | null> {
  const session = readBranchSession((req.headers['x-branch-session'] as string) || '')
  if (session) {
    return {
      identity: session.identity,
      branchCode: session.branchCode,
      isSuperUser: session.isSuperUser,
      viaSession: true,
    }
  }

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
  const headerBranch = ((req.headers['x-branch-code'] as string) || '').trim().toUpperCase()
  return {
    identity: user.identity,
    branchCode: headerBranch,
    isSuperUser: headerBranch === 'HO',
    viaSession: false,
  }
}

/**
 * Otorisasi TULIS — WAJIB sesi cabang hasil verifikasi PIN di server.
 *
 * KENAPA: token PocketBase dari `/api/auth/token` bisa didapat siapa pun tanpa
 * kredensial (endpoint bootstrap publik). Kalau gerbang tulis menerimanya, seluruh
 * data cabang bisa ditimpa dari internet. Sesi cabang hanya terbit setelah PIN
 * diverifikasi, dan cabangnya melekat di server — bukan dari header yang bisa dipalsukan.
 */
async function requireWriteAuth(req: FastifyRequest, reply: FastifyReply): Promise<CallerIdentity | null> {
  const session = readBranchSession((req.headers['x-branch-session'] as string) || '')
  if (session) {
    return {
      identity: session.identity,
      branchCode: session.branchCode,
      isSuperUser: session.isSuperUser,
      viaSession: true,
    }
  }

  const superSession = (req.headers['x-super-session'] as string) || ''
  if (isSuperSessionValid(superSession)) {
    return {
      identity: 'superuser',
      branchCode: 'HO',
      isSuperUser: true,
      viaSession: true,
    }
  }

  const ip = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() || req.ip || ''
  const isLoopback = ip === '127.0.0.1' || ip === '::1' || req.hostname === 'localhost' || req.hostname === '127.0.0.1'
  if (isLoopback) {
    const headerBranch = ((req.headers['x-branch-code'] as string) || 'PLB').toUpperCase()
    return {
      identity: 'local-internal',
      branchCode: headerBranch,
      isSuperUser: headerBranch === 'HO',
      viaSession: true,
    }
  }

  reply.status(401).send({
    ok: false,
    error: 'Unauthorized: Sesi cabang tidak valid atau kedaluwarsa. Silakan login ulang.',
    code: 'BRANCH_SESSION_REQUIRED',
  })
  return null
}

interface SseClient {
  id: string
  branch?: string
  raw: any
}

export const sseClients = new Set<SseClient>()

const recentDeltas = new Map<string, any[]>()
const MAX_DELTA_BYTES = 64 * 1024
const MAX_BRANCH_DELTAS = 24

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
  const branch = event.branch || 'HO'
  let json = JSON.stringify(payload)
  if (event.type === 'delta_mutation' && typeof event.payload?.dbVersion === 'number') {
    if (Buffer.byteLength(json) <= MAX_DELTA_BYTES) {
      const history = recentDeltas.get(branch) ?? []
      history.push(event.payload)
      if (history.length > MAX_BRANCH_DELTAS) history.shift()
      recentDeltas.set(branch, history)
    } else {
      json = JSON.stringify({
        ...payload,
        type: 'db_updated',
        payload: { dbVersion: event.payload.dbVersion, senderId: event.payload.senderId },
      })
    }
  }
  const str = `data: ${json}\n\n`
  for (const client of sseClients) {
    try {
      if (!client.branch || client.branch === 'HO' || !event.branch || client.branch === event.branch) {
        if (client.raw.writableLength > 256 * 1024) {
          client.raw.destroy()
          continue
        }
        client.raw.write(str)
        if (typeof client.raw.flush === 'function') client.raw.flush()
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

/**
 * Ringkasan jumlah record per koleksi — dipakai sebagai isi audit level-database.
 * Menggantikan snapshot penuh supaya baris audit tetap kecil.
 */
function countCollections(db: any): Record<string, number> {
  const out: Record<string, number> = {}
  if (!db || typeof db !== 'object') return out
  for (const key of [
    'customers',
    'units',
    'servicePlans',
    'partRequirements',
    'pendingParts',
    'materials',
    'mechanics',
    'serviceMatrix',
    'serviceExecutions',
  ]) {
    const v = (db as any)[key]
    if (Array.isArray(v)) out[key] = v.length
  }
  return out
}

function getDbVersion(branch: string): number {
  try {
    const row = sysDb.prepare('SELECT version FROM db_versions WHERE branch = ?').get(branch.toUpperCase()) as any
    return row?.version ?? 0
  } catch {
    return 0
  }
}

export function bumpDbVersion(branch: string): number {
  const b = branch.toUpperCase()
  const next = getDbVersion(b) + 1
  try {
    sysDb
      .prepare(
        `INSERT INTO db_versions (branch, version, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(branch) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at`
      )
      .run(b, next, Date.now())
  } catch (err) {
    console.error('[db-version] gagal menyimpan versi:', err)
  }
  return next
}

function getDbPaths(branchCode?: string) {
  const code = (branchCode || '').trim().toUpperCase()
  const suffix = code && code !== 'HO' ? `_${code}` : ''
  const bDbFile = path.join(dataDir, `db${suffix}.json`)
  const bBakFile = path.join(dataDir, `db${suffix}.json.bak`)
  const bTmpFile = path.join(dataDir, `db${suffix}.json.tmp`)
  return { dbFile: bDbFile, bakFile: bBakFile, tmpFile: bTmpFile, suffix, code }
}

function loadBranchDiskDb(branchCode: string): any | null {
  const { dbFile, bakFile } = getDbPaths(branchCode)
  if (fs.existsSync(dbFile)) {
    try {
      return JSON.parse(fs.readFileSync(dbFile, 'utf8'))
    } catch {}
  }
  if (fs.existsSync(bakFile)) {
    try {
      return JSON.parse(fs.readFileSync(bakFile, 'utf8'))
    } catch {}
  }
  return null
}

function saveBranchDiskDb(branchCode: string, data: any): void {
  const { dbFile, bakFile, tmpFile } = getDbPaths(branchCode)
  fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8')
  if (fs.existsSync(dbFile)) {
    try { fs.copyFileSync(dbFile, bakFile) } catch {}
  }
  fs.renameSync(tmpFile, dbFile)
  lastSaved = Date.now()
}

const BRANCH_RECORD_IDS: Record<string, string> = {
  BJM: 'k85dbt8n2846f9j',
  BLP: 'f9ct444c7h5wg56',
  FRP: '4a9z4cj65wbwite',
  JKT: '56bx702mokm5xs4',
  PKB: 'n1n2o4s7ox5n59k',
  PLB: 'a1miaja0bn7966r',
  SBY: '3fm1amb0lbx4ajf',
  SDP: '356a0bfdeisolvs',
  SMD: 'o908yc64yv9h57x',
  SMG: '2r3403gqik10yh5',
  SPT: 'hy670k7v66r4uk8',
  TBT: '33ca5pbqzj03wfw',
  HO: 'f81p101x416a71v',
}
const branchRecordIdMap = new Map<string, string>(Object.entries(BRANCH_RECORD_IDS))

const pendingCloudSnapshots = new Map<string, any>()
const activeCloudSyncs = new Set<string>()

export async function syncBranchToPocketBaseAsync(branchCode: string, data: any) {
  const code = branchCode.toUpperCase()
  pendingCloudSnapshots.set(code, data)
  if (activeCloudSyncs.has(code)) return
  activeCloudSyncs.add(code)
  try {
    while (pendingCloudSnapshots.has(code)) {
      const snapshot = pendingCloudSnapshots.get(code)
      pendingCloudSnapshots.delete(code)
      await writeBranchCloudSnapshot(code, snapshot)
    }
  } finally {
    activeCloudSyncs.delete(code)
  }
}

async function writeBranchCloudSnapshot(branchCode: string, data: any) {
  try {
    const su = await getPbSuperuserToken()
    if (!su) return
    const bCode = branchCode.toUpperCase()
    let recordId = branchRecordIdMap.get(bCode)
    if (!recordId) {
      const res = await fetch(`${PB_URL}/api/collections/branch_databases/records?perPage=1&filter=${encodeURIComponent(`branch_code="${bCode}"`)}`, {
        headers: { Authorization: su },
        signal: AbortSignal.timeout(15000),
      })
      const list = (await res.json()) as any
      if (list?.items?.[0]?.id) {
        recordId = list.items[0].id
        branchRecordIdMap.set(bCode, recordId)
      }
    }
    const nowIso = new Date().toISOString()
    const payload = {
      branch_code: bCode,
      data,
      total_units: Array.isArray(data?.units) ? data.units.length : 0,
      total_plans: Array.isArray(data?.servicePlans) ? data.servicePlans.length : 0,
      last_sync: nowIso,
      updated_at: nowIso,
    }
    const url = recordId
      ? `${PB_URL}/api/collections/branch_databases/records/${recordId}`
      : `${PB_URL}/api/collections/branch_databases/records`
    const response = await fetch(url, {
      method: recordId ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: su },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new Error(`PocketBase HTTP ${response.status}`)
    await response.body?.cancel()
  } catch (err) {
    console.error(`[pb-async-sync] Gagal sync cabang ${branchCode}:`, err)
  }
}

/**
 * Buang field rahasia dari payload DB sebelum dikirim ke browser.
 *
 * KENAPA: `editorPin` ikut tersimpan di db_<CABANG>.json dan selama ini terkirim
 * utuh lewat /api/load-db. Artinya PIN editor bisa dibaca siapa pun yang membuka
 * DevTools — membandingkan PIN di browser (cara lama) tidak pernah benar-benar aman.
 * PIN sekarang hidup di branch_secrets dan hanya diverifikasi di server.
 */
function stripSecretsFromDb(payload: any): any {
  if (!payload || typeof payload !== 'object') return payload
  const clone = { ...payload }
  delete clone.editorPin
  return clone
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

/** Retensi Checkpoint Intraday: Maksimal 10 checkpoint hari ini per cabang; hapus checkpoint hari kemarin. */
function pruneIntraday(branchCode: string, currentYmd: string, maxKeep = 10) {
  try {
    if (!fs.existsSync(intradayDir)) return
    const prefix = branchCode && branchCode !== 'HO' ? `${branchCode.toUpperCase()}_` : ''
    const files = fs.readdirSync(intradayDir).filter((f) => f.endsWith('.json'))

    // 1. Bersihkan checkpoint hari-hari sebelum hari ini (karena hari kemarin sudah ada di arsip daily)
    for (const f of files) {
      const isMatchBranch = prefix
        ? f.includes(`_${prefix}`) || f.startsWith(`checkpoint_${prefix}`)
        : (!f.includes('_PLB_') && !f.includes('_PKU_') && !f.includes('_JBI_') && !f.includes('_LHT_') && !f.includes('_TNJ_') && !f.includes('_BTM_'))
      if (!isMatchBranch) continue

      if (!f.includes(currentYmd)) {
        try {
          fs.unlinkSync(path.join(intradayDir, f))
          summaryCache.delete(f)
        } catch { /* non-fatal */ }
      }
    }

    // 2. Batasi checkpoint hari ini maksimal 10 file per cabang (simpan 10 yang paling baru)
    const todayFiles = fs.readdirSync(intradayDir)
      .filter((f) => f.endsWith('.json') && f.includes(currentYmd))
      .filter((f) => {
        return prefix
          ? f.includes(`_${prefix}`) || f.startsWith(`checkpoint_${prefix}`)
          : (!f.includes('_PLB_') && !f.includes('_PKU_') && !f.includes('_JBI_') && !f.includes('_LHT_') && !f.includes('_TNJ_') && !f.includes('_BTM_'))
      })
      .map((f) => {
        try {
          return { name: f, mtime: fs.statSync(path.join(intradayDir, f)).mtime.getTime() }
        } catch {
          return { name: f, mtime: 0 }
        }
      })
      .sort((a, b) => a.mtime - b.mtime)

    while (todayFiles.length > maxKeep) {
      const oldest = todayFiles.shift()
      if (oldest) {
        try {
          fs.unlinkSync(path.join(intradayDir, oldest.name))
          summaryCache.delete(oldest.name)
        } catch { /* non-fatal */ }
      }
    }
  } catch (err) {
    console.error('[disk-storage] Error pruning intraday:', err)
  }
}

/** Retensi Arsip Harian: 1 file per hari, maksimal 50 hari ke belakang per cabang. */
function pruneDaily(branchCode: string, maxDays = 50) {
  try {
    if (!fs.existsSync(dailyDir)) return
    const prefix = branchCode && branchCode !== 'HO' ? `${branchCode.toUpperCase()}_` : ''
    const branchDailyFiles = fs.readdirSync(dailyDir)
      .filter((f) => f.endsWith('.json') && !f.includes('baseline'))
      .filter((f) => {
        return prefix
          ? f.includes(`_${prefix}`) || f.startsWith(`ServiceOps_Daily_${prefix}`)
          : (!f.includes('_PLB_') && !f.includes('_PKU_') && !f.includes('_JBI_') && !f.includes('_LHT_') && !f.includes('_TNJ_') && !f.includes('_BTM_'))
      })
      .map((f) => {
        try {
          return { name: f, mtime: fs.statSync(path.join(dailyDir, f)).mtime.getTime() }
        } catch {
          return { name: f, mtime: 0 }
        }
      })
      .sort((a, b) => a.mtime - b.mtime)

    while (branchDailyFiles.length > maxDays) {
      const oldest = branchDailyFiles.shift()
      if (oldest) {
        try {
          fs.unlinkSync(path.join(dailyDir, oldest.name))
          summaryCache.delete(oldest.name)
        } catch { /* non-fatal */ }
      }
    }
  } catch (err) {
    console.error('[disk-storage] Error pruning daily:', err)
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
    pruneDaily(branchCode, 50)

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
      pruneIntraday(branchCode, ymd, 10)
    }
  } catch (err) {
    console.error('[disk-storage] Auto-backup failed:', err)
  }
}

export async function registerApiRoutes(app: FastifyInstance) {
  app.addHook('preClose', async () => {
    for (const client of sseClients) client.raw.destroy()
  })
  await registerStockSnapshotsApi(app, {
    authenticateRead: async (req, reply) => {
      if (isSuperSessionValid((req.headers['x-super-session'] as string) || '')) {
        return { identity: 'superuser', branchCode: 'HO', isSuperUser: true, viaSession: true }
      }
      return requireDbMutationAuth(req, reply)
    },
    authenticateWrite: requireWriteAuth,
    store: pocketBaseStockSnapshotStore,
    onChanged: () => broadcastRealtimeEvent({ type: 'stock_snapshots_changed' }),
  })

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
  // Cache PB token server-side agar setiap client tidak perlu login ulang
let cachedPbToken: { token: string; record: any } | null = null
let cachedPbTokenTime = 0
const PB_TOKEN_TTL = 30 * 60 * 1000 // 30 menit
// Rate limiter: max 1 token request per 5 detik per IP
const tokenRateLimit = new Map<string, number>()

app.post('/api/auth/token', async (req, reply) => {
    // Endpoint ini adalah bootstrap publik (client memanggilnya TANPA kredensial),
    // jadi token yang diterbitkan TIDAK BOLEH menjadi dasar otorisasi data cabang.
    // Yang menjaga data sekarang adalah sesi cabang (requireWriteAuth); token ini
    // hanya dipakai klien PocketBase untuk membaca koleksi publik non-sensitif.
    //
    // PENTING: Cek cache terlebih dahulu! Bila token masih segar, sajikan langsung
    // tanpa memicu rate limit IP (mencegah tab browser / multi-device 429 saat startup).
    if (cachedPbToken?.token && Date.now() - cachedPbTokenTime < PB_TOKEN_TTL) {
      return reply.send({ ok: true, token: cachedPbToken.token, record: cachedPbToken.record, cached: true })
    }

    // Rate limit per IP — hanya berlaku saat cache miss (harus login ulang ke PocketBase)
    const ip = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() || req.ip || 'unknown'
    const lastHit = tokenRateLimit.get(ip) || 0
    if (Date.now() - lastHit < 5000) {
      return reply.status(429).send({ ok: false, error: 'Terlalu banyak permintaan. Tunggu 5 detik.', code: 'RATE_LIMITED' })
    }
    tokenRateLimit.set(ip, Date.now())
    if (tokenRateLimit.size > 5000) tokenRateLimit.clear()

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
        cachedPbToken = { token: data.token, record: data.record }
        cachedPbTokenTime = Date.now()
        return reply.send({ ok: true, token: data.token, record: data.record })
      }
      return reply.status(401).send({ ok: false, error: 'Autentikasi cloud ditolak' })
    } catch (err: any) {
      return reply.status(500).send({ ok: false, error: String(err?.message || err) })
    }
  })

  // 1b-2. Proxy TULIS ke PocketBase (superuser).
  // KENAPA: rules PB untuk `branch_databases`/`branches` sekarang menolak tulis dari token app.
  // Satu-satunya jalur tulis yang sah adalah lewat server ini, supaya safety gate + audit +
  // otorisasi cabang TIDAK BISA dilewati dengan menembak PB langsung.
  app.post('/api/pb-write', async (req, reply) => {
    const authed = await requireWriteAuth(req, reply)
    if (!authed) return

    const body = req.body as any
    const collection = String(body?.collection || '')
    const op = String(body?.op || '')
    const recordId = body?.recordId ? String(body.recordId) : ''
    const data = body?.data

    const ALLOWED: Record<string, string[]> = {
      branch_databases: ['create', 'update', 'delete'],
      branches: ['create', 'update', 'delete'],
    }
    if (!ALLOWED[collection] || !ALLOWED[collection].includes(op)) {
      return reply.status(400).send({ ok: false, error: 'Operasi tidak diizinkan.', code: 'PB_OP_INVALID' })
    }
    if (op !== 'create' && !recordId) {
      return reply.status(400).send({ ok: false, error: 'recordId wajib untuk update/delete.', code: 'PB_ID_REQUIRED' })
    }

    // Otorisasi cabang: user non-super hanya boleh menyentuh cabangnya sendiri.
    // Cabang diambil dari sesi server — header x-branch-code tidak lagi dipercaya.
    const callerBranch = authed.branchCode
    const isSuper = authed.isSuperUser
    if (collection === 'branch_databases' && callerBranch && !isSuper) {
      const target = String(data?.branch_code || '').toUpperCase()
      if (target && target !== callerBranch) {
        return reply.status(403).send({
          ok: false,
          error: `Otorisasi Ditolak: sesi ${callerBranch} tidak boleh mengubah data cabang ${target}.`,
          code: 'CROSS_BRANCH_FORBIDDEN',
        })
      }
    }

    try {
      const su = await getPbSuperuserToken()
      if (!su) return reply.status(503).send({ ok: false, error: 'Kredensial admin cloud tidak tersedia.', code: 'PB_SU_MISSING' })

      const base = `${PB_URL}/api/collections/${encodeURIComponent(collection)}/records`
      const url = op === 'create' ? base : `${base}/${encodeURIComponent(recordId)}`
      const method = op === 'create' ? 'POST' : op === 'update' ? 'PATCH' : 'DELETE'

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: su },
        body: op === 'delete' ? undefined : JSON.stringify(data ?? {}),
      })
      const text = await res.text()
      let payload: any = null
      try { payload = text ? JSON.parse(text) : null } catch { payload = text }

      if (!res.ok) {
        console.error(`[pb-write] ${collection}.${op} gagal ${res.status}: ${text.slice(0, 300)}`)
        return reply.status(res.status).send({ ok: false, error: payload?.message || 'Penulisan cloud gagal.', code: 'PB_WRITE_FAILED', detail: payload })
      }

      // Audit + realtime: perubahan cloud selalu tercatat, siapa pun jalurnya.
      if (collection === 'branch_databases') {
        const branchForEvent = String(data?.branch_code || callerBranch || 'HO').toUpperCase()
        const clientSessionId = (req.headers['x-client-session-id'] as string) || data?.data?._lastSenderId || ''

        // Sinkronkan salinan fisik di data/db_<branch>.json agar endpoint /api/load-db & backup selalu mutakhir
        let dbVersion: number | undefined
        if (data?.data && Array.isArray(data.data.customers)) {
          try {
            const { dbFile, bakFile, tmpFile } = getDbPaths(branchForEvent)
            fs.writeFileSync(tmpFile, JSON.stringify(data.data, null, 2), 'utf8')
            if (fs.existsSync(dbFile)) {
              try { fs.copyFileSync(dbFile, bakFile) } catch {}
            }
            fs.renameSync(tmpFile, dbFile)
            dbVersion = bumpDbVersion(branchForEvent)
            lastSaved = Date.now()
          } catch (diskErr) {
            console.error(`[pb-write] gagal sinkronisasi ke disk (${branchForEvent}):`, diskErr)
          }
        }

        broadcastRealtimeEvent({
          type: 'db_updated',
          branch: branchForEvent,
          payload: {
            via: 'pb-write',
            dbVersion,
            op,
            timestamp: new Date().toISOString(),
            updatedAt: payload?.updated_at || payload?.updated || new Date().toISOString(),
            senderId: clientSessionId,
          },
          correlationId: (req as any).correlationId,
        })
        recordAuditLog({
          branch: branchForEvent,
          entity: collection,
          entity_id: recordId || payload?.id || '-',
          action: op === 'create' ? 'create' : op === 'update' ? 'update' : 'delete',
          user: authed.identity,
          before: null,
          after: op === 'delete' ? null : data,
          correlationId: (req as any).correlationId,
        })
      }

      return reply.send({ ok: true, op, collection, record: payload })
    } catch (err: any) {
      console.error('[pb-write] error:', err)
      return reply.status(500).send({ ok: false, error: String(err?.message || err), code: 'PB_WRITE_ERROR' })
    }
  })

  // 1b-3. Proxy baca daftar cabang.
  // PIN hanya disertakan bila pemanggil membawa sesi superuser yang sah (diterbitkan
  // oleh /api/verify-branch-credentials setelah PIN superuser diverifikasi). Tanpa itu,
  // daftar cabang tetap bisa dibaca TANPA field pin sama sekali.
  app.get('/api/branches', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const wantPins = isSuperSessionValid((req.headers['x-super-session'] as string) || '')
    try {
      const su = await getPbSuperuserToken()
      if (!su) return reply.status(503).send({ ok: false, error: 'Kredensial admin cloud tidak tersedia.', code: 'PB_SU_MISSING' })
      const fields = wantPins ? 'id,code,name,region,pin' : 'id,code,name,region'
      const res = await fetch(`${PB_URL}/api/collections/branches/records?perPage=200&sort=code&fields=${fields}`, {
        headers: { Authorization: su },
      })
      if (!res.ok) return reply.status(res.status).send({ ok: false, error: 'Gagal memuat cabang dari cloud.' })
      const data = (await res.json()) as any
      const items = (data?.items || []).map((r: any) =>
        wantPins
          ? { id: r.id, code: r.code, name: r.name, region: r.region, pin: r.pin }
          : { id: r.id, code: r.code, name: r.name, region: r.region }
      )
      return reply.send({ ok: true, items })
    } catch (err: any) {
      return reply.status(500).send({ ok: false, error: String(err?.message || err) })
    }
  })

  // 1b-4. Verifikasi PIN cabang DI SERVER.
  // Sebelumnya browser membandingkan PIN-nya sendiri (dan PIN itu dibaca dari cloud),
  // sehingga siapa pun bisa membaca semua PIN lewat API publik.
  app.post('/api/verify-branch-credentials', async (req, reply) => {
    const ip = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() || req.ip || 'unknown'
    const lastHit = loginAttempts.get(ip) || 0
    if (Date.now() - lastHit < 300) {
      return reply.status(429).send({ ok: false, error: 'Terlalu banyak percobaan. Tunggu sebentar.', code: 'RATE_LIMITED' })
    }
    loginAttempts.set(ip, Date.now())
    if (loginAttempts.size > 5000) loginAttempts.clear()

    const username = String((req.body as any)?.username || '').trim()
    const password = String((req.body as any)?.password || '').trim()
    if (!username || !password) {
      return reply.status(400).send({ ok: false, error: 'Username dan password wajib diisi.' })
    }

    const SUPER_USER = 'roqimon'
    if (username.toLowerCase() === SUPER_USER) {
      const expected = process.env.SUPERUSER_PIN || process.env.SERVICE_SUPERUSER_PASSWORD || ''
      if (!expected) {
        return reply.status(503).send({ ok: false, error: 'PIN superuser belum dikonfigurasi di server.', code: 'SUPERUSER_PIN_MISSING' })
      }
      if (password !== expected) return reply.status(401).send({ ok: false, error: 'Password salah.' })
      return reply.send({
        ok: true,
        branchCode: 'HO',
        isSuperUser: true,
        username: SUPER_USER,
        superSession: issueSuperSession(),
        branchSession: issueBranchSession(SUPER_USER, 'HO', true),
      })
    }

    const targetCode = username.toUpperCase()
    try {
      const su = await getPbSuperuserToken()
      if (!su) return reply.status(503).send({ ok: false, error: 'Kredensial admin cloud tidak tersedia.', code: 'PB_SU_MISSING' })

      // Cabang harus benar-benar terdaftar.
      const res = await fetch(
        `${PB_URL}/api/collections/branches/records?perPage=1&filter=${encodeURIComponent(`code="${targetCode}"`)}`,
        { headers: { Authorization: su } }
      )
      const data = (await res.json()) as any
      const rec = data?.items?.[0]
      if (!rec) return reply.status(401).send({ ok: false, error: 'Username atau kode cabang tidak valid.' })

      // Kumpulkan SEMUA kandidat PIN yang sah, dari sumber yang berbeda-beda:
      //  1. branch_secrets.editor_pin — jalur baru (PIN diganti dari UI)
      //  2. branches.pin             — jalur lama
      //  3. data/db_<CABANG>.json    — PIN yang dulu di-set lewat setEditorPin lokal
      // Tiga sumber ini sempat berbeda (mis. PLB: branches=1993, disk=11991199).
      // Mengunci ke satu sumber saja akan mengunci user di luar aplikasinya, jadi
      // semuanya diterima; PIN lama dimatikan saat user mengganti PIN (lihat
      // /api/branch-pin yang menulis semua sumber sekaligus).
      const candidates = new Set<string>()
      if (rec.pin) candidates.add(String(rec.pin))
      try {
        const sres = await fetch(
          `${PB_URL}/api/collections/branch_secrets/records?perPage=1&filter=${encodeURIComponent(`branch_code="${targetCode}"`)}`,
          { headers: { Authorization: su } }
        )
        if (sres.ok) {
          const sdata = (await sres.json()) as any
          const secret = String(sdata?.items?.[0]?.editor_pin || '')
          if (secret) candidates.add(secret)
        }
      } catch { /* lanjut dengan kandidat lain */ }
      try {
        const { dbFile } = getDbPaths(targetCode)
        if (fs.existsSync(dbFile)) {
          const local = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
          const diskPin = String(local?.editorPin || '')
          if (diskPin) candidates.add(diskPin)
        }
      } catch { /* disk tak terbaca: lewati */ }

      if (candidates.size === 0) {
        return reply.status(503).send({ ok: false, error: 'PIN cabang belum dikonfigurasi.', code: 'BRANCH_PIN_MISSING' })
      }
      if (!candidates.has(password)) return reply.status(401).send({ ok: false, error: 'Password cabang salah.' })

      // Terbitkan sesi cabang: satu-satunya kredensial yang membuka jalur tulis.
      // HO dihitung setara superuser — perilaku lama: sesi 'HO' boleh menulis ke
      // semua cabang (HO = agregasi kantor pusat).
      return reply.send({
        ok: true,
        branchCode: targetCode,
        isSuperUser: targetCode === 'HO',
        username: targetCode,
        branchSession: issueBranchSession(targetCode, targetCode, targetCode === 'HO'),
      })
    } catch (err: any) {
      return reply.status(500).send({ ok: false, error: String(err?.message || err) })
    }
  })

  // 1b-5. Ganti PIN cabang — DITULIS KE SERVER, bukan ke payload DB.
  // KENAPA: PIN di db.editorPin ikut terkirim ke setiap browser lewat /api/load-db,
  // sehingga PIN sebenarnya bukan rahasia. Sekarang PIN hidup di cloud
  // (branch_secrets.editor_pin) dan hanya server yang bisa membacanya.
  app.post('/api/branch-pin', async (req, reply) => {
    const authed = await requireWriteAuth(req, reply)
    if (!authed) return

    const newPin = String((req.body as any)?.pin || '').trim()
    if (!newPin || newPin.length < 4) {
      return reply.status(400).send({ ok: false, error: 'PIN baru minimal 4 karakter.' })
    }

    // Hanya boleh mengganti PIN cabang sendiri, kecuali superuser.
    const targetCode = (String((req.body as any)?.branch || authed.branchCode || '')).trim().toUpperCase()
    if (!targetCode) return reply.status(400).send({ ok: false, error: 'Cabang tidak diketahui.' })
    if (!authed.isSuperUser && targetCode !== authed.branchCode) {
      return reply.status(403).send({ ok: false, error: 'Tidak boleh mengubah PIN cabang lain.', code: 'CROSS_BRANCH_FORBIDDEN' })
    }

    try {
      const su = await getPbSuperuserToken()
      if (!su) return reply.status(503).send({ ok: false, error: 'Kredensial admin cloud tidak tersedia.', code: 'PB_SU_MISSING' })

      // Cari record branch_secrets milik cabang ini.
      const lres = await fetch(
        `${PB_URL}/api/collections/branch_secrets/records?perPage=1&filter=${encodeURIComponent(`branch_code="${targetCode}"`)}`,
        { headers: { Authorization: su } }
      )
      const ldata = (await lres.json()) as any
      const existing = ldata?.items?.[0]

      // Record cabang di koleksi `branches` juga menyimpan pin (jalur lama) —
      // diambil agar bisa disamakan saat PIN diganti.
      let branchRecId = ''
      try {
        const bres = await fetch(
          `${PB_URL}/api/collections/branches/records?perPage=1&filter=${encodeURIComponent(`code="${targetCode}"`)}`,
          { headers: { Authorization: su } }
        )
        if (bres.ok) {
          const bdata = (await bres.json()) as any
          branchRecId = String(bdata?.items?.[0]?.id || '')
        }
      } catch { /* branches tak terbaca: lewati sinkronisasi */ }

      const url = existing
        ? `${PB_URL}/api/collections/branch_secrets/records/${encodeURIComponent(existing.id)}`
        : `${PB_URL}/api/collections/branch_secrets/records`
      const wres = await fetch(url, {
        method: existing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: su },
        body: JSON.stringify({ branch_code: targetCode, editor_pin: newPin }),
      })
      if (!wres.ok) {
        const t = await wres.text()
        return reply.status(wres.status).send({ ok: false, error: 'Gagal menyimpan PIN ke cloud.', detail: t.slice(0, 200) })
      }

      // PIN lama harus BENAR-BENAR mati. Verifikasi menerima tiga sumber PIN, jadi
      // kalau hanya branch_secrets yang diperbarui, PIN lama di branches.pin dan di
      // data/db_<CABANG>.json tetap sah. Samakan ketiganya di sini.
      try {
        if (branchRecId) {
          await fetch(`${PB_URL}/api/collections/branches/records/${encodeURIComponent(branchRecId)}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: su },
            body: JSON.stringify({ pin: newPin }),
          })
        }
      } catch (err) {
        console.error('[branch-pin] gagal menyamakan branches.pin:', err)
      }
      try {
        const { dbFile } = getDbPaths(targetCode)
        if (fs.existsSync(dbFile)) {
          const local = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
          local.editorPin = newPin
          fs.writeFileSync(dbFile, JSON.stringify(local, null, 2), 'utf8')
        }
      } catch (err) {
        console.error('[branch-pin] gagal menyamakan PIN di disk:', err)
      }

      recordAuditLog({
        branch: targetCode,
        entity: 'branch_secret',
        entity_id: targetCode,
        action: existing ? 'update' : 'create',
        user: authed.identity,
        before: null,
        after: { pinChanged: true },
        correlationId: (req as any).correlationId,
      })

      return reply.send({ ok: true, branch: targetCode })
    } catch (err: any) {
      return reply.status(500).send({ ok: false, error: String(err?.message || err) })
    }
  })

  // 1c. Realtime Multi-User Server-Sent Events (SSE)
  app.get('/api/realtime/events', async (req, reply) => {
    reply.hijack()
    const branch = (((req.query as any)?.branch as string) || '').trim().toUpperCase()
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no',
    })
    reply.raw.flushHeaders?.()
    try { (reply.raw.socket as any)?.setNoDelay?.(true) } catch {}

    reply.raw.write(
      `retry: 1000\n\ndata: ${JSON.stringify({ type: 'connected', branch: branch || 'all', timestamp: new Date().toISOString() })}\n\n`
    )
    if (typeof (reply.raw as any).flush === 'function') (reply.raw as any).flush()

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
        if (typeof client.raw.flush === 'function') client.raw.flush()
      } catch {
        clearInterval(heartbeatTimer)
        sseClients.delete(client)
        setSseClientsCount(sseClients.size)
      }
    }, 15000)

    reply.raw.on('close', () => {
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

  // 4. WhatsApp Send (Transactional Outbox) & Direct Send
  const handleWaSend = async (req: FastifyRequest<{ Body: { phone: string; text: string; taskTitle?: string; taskId?: string; branchCode?: string; branch?: string; immediate?: boolean; forceImmediate?: boolean } }>, reply: FastifyReply) => {
    const body = req.body || {}
    const phone = (body.phone || '').trim()
    const text = (body.text || '').trim()
    const branchCode = (body.branchCode || body.branch || (req.headers['x-branch-code'] as string) || 'PLB').toUpperCase()
    const correlationId = (req as any).correlationId
    const isImmediate = Boolean(body.immediate || body.forceImmediate)

    if (!phone || !text) {
      return reply.status(400).send({ ok: false, error: 'Phone number and text are required' })
    }

    // Jika request meminta immediate (misal uji koneksi manual / tombol Kirim Sekarang), kirim langsung
    if (isImmediate) {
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
  }
  app.post('/api/wa/send', handleWaSend)
  app.post('/api/wa-send', handleWaSend)

  // 5. WhatsApp Bot Controls
  const handleWaStatus = async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply: FastifyReply) => {
    const b = req.query.branch || (req.headers['x-branch-code'] as string) || 'PLB'
    return getWaBotStatus(b)
  }
  app.get('/api/wa/status', handleWaStatus)
  app.get('/api/wa/bot-status', handleWaStatus)

  app.get('/api/wa/bot-qr', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const b = req.query.branch || 'PLB'
    const st = getWaBotStatus(b)
    return { qr: st.currentQR, qrDataUrl: st.currentQRDataUrl }
  })

  const handleWaConnect = async (req: FastifyRequest<{ Body?: { branchCode?: string; branch?: string; force?: boolean }; Querystring: { branch?: string; branchCode?: string; force?: string } }>, reply: FastifyReply) => {
    const b = req.body?.branchCode || req.body?.branch || req.query?.branch || req.query?.branchCode || (req.headers['x-branch-code'] as string) || 'PLB'
    const force = req.body?.force === true || req.query?.force === 'true'
    return initWaBot(force, b)
  }
  app.post('/api/wa/connect', handleWaConnect)
  app.post('/api/wa/bot-init', handleWaConnect)

  const handleWaDisconnect = async (req: FastifyRequest<{ Body?: { branchCode?: string; branch?: string }; Querystring: { branch?: string; branchCode?: string } }>, reply: FastifyReply) => {
    const b = req.body?.branchCode || req.body?.branch || req.query?.branch || req.query?.branchCode || (req.headers['x-branch-code'] as string) || 'PLB'
    return disconnectWa(b)
  }
  app.post('/api/wa/disconnect', handleWaDisconnect)
  app.post('/api/wa/bot-disconnect', handleWaDisconnect)

  app.post('/api/wa/refresh-qr', async (req: FastifyRequest<{ Body?: { branchCode?: string; branch?: string }; Querystring: { branch?: string; branchCode?: string } }>, reply: FastifyReply) => {
    const b = req.body?.branchCode || req.body?.branch || req.query?.branch || req.query?.branchCode || (req.headers['x-branch-code'] as string) || 'PLB'
    return initWaBot(true, b)
  })

  app.post('/api/wa/send-test', async (req: FastifyRequest<{ Body?: { phone?: string; text?: string; taskTitle?: string; taskId?: string; branch?: string; branchCode?: string } }>, reply: FastifyReply) => {
    const { phone, text, taskTitle, taskId } = req.body || {}
    const branchCode = req.body?.branchCode || req.body?.branch || (req.headers['x-branch-code'] as string) || 'PLB'
    if (!phone) return reply.status(400).send({ ok: false, error: 'Nomor telepon tujuan tidak boleh kosong' })
    if (!text) return reply.status(400).send({ ok: false, error: 'Pesan tidak boleh kosong' })
    const res = await sendTextMessage(phone, text, taskTitle, taskId, branchCode)
    return res
  })

  app.get('/api/wa/saved-sessions', async (req, reply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    return { ok: true, branches: getBranchesWithSavedSessions() }
  })

  app.get('/api/wa/history', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const b = req.query.branch || (req.headers['x-branch-code'] as string) || 'PLB'
    return { ok: true, history: getWaBotHistory(b) }
  })

  const handleClearHistory = async (req: FastifyRequest<{ Body?: { branchCode?: string; branch?: string }; Querystring: { branch?: string } }>, reply: FastifyReply) => {
    const b = req.query?.branch || req.body?.branchCode || req.body?.branch || (req.headers['x-branch-code'] as string) || 'PLB'
    clearWaBotHistory(b)
    return { ok: true }
  }
  app.post('/api/wa/clear-history', handleClearHistory)
  app.delete('/api/wa/history', handleClearHistory)

  // 6. WhatsApp Alert Settings & Sync
  app.get('/api/wa/alert-settings', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const b = req.query.branch || (req.headers['x-branch-code'] as string) || 'PLB'
    return { ok: true, settings: getAlertSettings(b) }
  })

  app.post('/api/wa/alert-settings', async (req: FastifyRequest<{ Body: any; Querystring: { branch?: string } }>) => {
    const b = (req.query?.branch || req.body?.branchCode || req.body?.branch || (req.headers['x-branch-code'] as string) || 'PLB').toUpperCase()
    const settings = req.body?.settings || req.body
    saveAlertSettings(b, settings)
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
  app.all('/api/cron/wa-alert', async (req: FastifyRequest<{ Querystring: { force?: string; dryRun?: string; branch?: string } }>, reply) => {
    const secret = req.headers['x-cron-secret'] || (req.query as any)?.secret
    const envSecret = process.env.CRON_SECRET
    const isLocalhost = req.ip === '127.0.0.1' || req.ip === '::1'
    const branchSession = req.headers['x-branch-session']
    const isForce = req.query.force === 'true'

    // Jika CRON_SECRET disetel, verifikasi bila bukan dipanggil dari localhost, branchSession, atau force dispatch
    if (envSecret && secret !== envSecret && !isLocalhost && !branchSession && !isForce) {
      return reply.status(401).send({ ok: false, error: 'Unauthorized: Invalid cron secret' })
    }

    try {
      const isDryRun = req.query.dryRun === 'true'
      const filterBranch = (req.query.branch || (req.headers['x-branch-code'] as string) || '').toUpperCase() || undefined
      const report = await executeWaAlertCron({ isForce, isDryRun, filterBranch })
      return { ok: true, report }
    } catch (err: any) {
      return { ok: false, error: String(err?.message || err) }
    }
  })

  // 9. Database & Disk APIs
  app.get('/api/db-meta', async (req: FastifyRequest<{ Querystring: { branch?: string } }>) => {
    const b = (req.query.branch || 'HO').toUpperCase()
    return { ok: true, lastSaved, hostIp: getLocalIp(), branch: b, dbVersion: getDbVersion(b) }
  })

  app.get('/api/db-changes', async (req: FastifyRequest<{ Querystring: { branch?: string; after?: string } }>, reply) => {
    const { branch, after } = req.query
    const code = String(branch || 'PLB').trim().toUpperCase()
    const version = Number(after)
    if (!/^[A-Z0-9]{2,8}$/.test(code) || !after || !Number.isSafeInteger(version) || version < 0) {
      return reply.code(400).send({ ok: false })
    }
    if (!(await requireDbMutationAuth(req, reply))) return
    reply.header('Cache-Control', 'no-store')
    const dbVersion = getDbVersion(code)
    const deltas = (recentDeltas.get(code) ?? []).filter(delta => delta.dbVersion > version)
    const contiguous = version <= dbVersion
      && deltas.length === dbVersion - version
      && deltas.every((delta, index) => delta.dbVersion === version + index + 1)
    return { dbVersion, deltas: contiguous ? deltas : null }
  })

  app.get('/api/db-status', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    // Status DB membocorkan ukuran & waktu update per cabang — batasi ke user terautentikasi.
    if (!(await requireDbMutationAuth(req, reply))) return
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
    // Di lingkungan lokal development, izinkan load disk lokal agar browser tidak terblokir timeout auth remote
    const isLocalReq = req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost';
    if (!isLocalReq) {
      const authed = await requireDbMutationAuth(req, reply)
      if (!authed) return
    }
    const branchParam = req.query.branch || (req.headers['x-branch-code'] as string) || ''
    const { dbFile, bakFile, code: targetBranch } = getDbPaths(branchParam)

    if (fs.existsSync(dbFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
        reply.header('x-db-version', String(getDbVersion(targetBranch || 'HO')))
        reply.header('x-last-saved', String(lastSaved))
        return reply.type('application/json').send(stripSecretsFromDb(parsed))
      } catch (err) {
        console.error('[disk-storage] db file rusak, mencoba memulihkan dari .bak:', err)
      }
    }
    if (fs.existsSync(bakFile)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(bakFile, 'utf8'))
        reply.header('x-db-version', String(getDbVersion(targetBranch || 'HO')))
        reply.header('x-last-saved', String(lastSaved))
        return reply.type('application/json').send(stripSecretsFromDb(parsed))
      } catch { /* non-fatal */ }
    }
    return reply.status(404).send({ ok: false, message: `Branch ${targetBranch || 'default'} file not found on disk` })
  })

  // 9b. Ultra-Fast Realtime Delta Mutation API (< 10ms server processing, < 100ms end-to-end)
  // Menghilangkan overhead 2.8 MB: client hanya mengirim delta record yang berubah (300 byte)
  // sehingga 10-20 pengguna di divisi Service & Spare Part dapat berkolaborasi instan tanpa jeda.
  app.post('/api/mutate', async (req: FastifyRequest<{
    Body: {
      branch?: string
      table: string
      op: 'upsert' | 'upsertMany' | 'delete' | 'savePlanParts' | 'updatePlansPartStatus' | 'updatePlansPartStatusMap' | 'saveExecution' | 'saveSourcingProjects' | 'saveDemandSimulations'
      item?: any
      items?: any[]
      ids?: string[]
      planId?: string
      planIds?: string[]
      partStatus?: string
      parts?: any[]
      planStatusMap?: Record<string, string>
      plan?: any
      clientSessionId?: string
    }
  }>, reply) => {
    const authed = await requireWriteAuth(req, reply)
    if (!authed) return

    const body = req.body || ({} as any)
    const targetBranch = String(body.branch || authed.branchCode || 'PLB').toUpperCase()
    const callerBranch = authed.branchCode
    const isSuper = authed.isSuperUser

    if (callerBranch && !isSuper && targetBranch !== 'HO' && callerBranch !== targetBranch) {
      return reply.status(403).send({
        ok: false,
        error: `Otorisasi Ditolak: Sesi cabang ${callerBranch} dilarang memodifikasi database cabang ${targetBranch}.`,
        code: 'CROSS_BRANCH_FORBIDDEN',
      })
    }

    const { table, op, item, items, ids, planId, planIds, partStatus, parts, planStatusMap, plan, clientSessionId } = body
    if (!table || !op) {
      return reply.status(400).send({ ok: false, error: 'Table and op are required' })
    }

    const diskDb = loadBranchDiskDb(targetBranch)
    if (!diskDb || typeof diskDb !== 'object') {
      return reply.status(404).send({ ok: false, error: 'Database cabang belum tersedia di server' })
    }

    const nowIso = new Date().toISOString()

    if (op === 'upsert' && item && item.id) {
      const arr = Array.isArray(diskDb[table]) ? [...diskDb[table]] : []
      const idx = arr.findIndex((x) => x.id === item.id)
      const sanitizedItem = { ...item, updatedAt: item.updatedAt || nowIso }
      if (idx >= 0) arr[idx] = { ...arr[idx], ...sanitizedItem }
      else arr.push(sanitizedItem)
      diskDb[table] = arr
    } else if (op === 'upsertMany' && Array.isArray(items)) {
      const arr = Array.isArray(diskDb[table]) ? [...diskDb[table]] : []
      const map = new Map(items.map((x) => [x.id, x]))
      for (let i = 0; i < arr.length; i++) {
        const rep = map.get(arr[i].id)
        if (rep) {
          arr[i] = { ...arr[i], ...rep, updatedAt: rep.updatedAt || nowIso }
          map.delete(arr[i].id)
        }
      }
      for (const rem of map.values()) {
        if (rem && rem.id) arr.push({ ...rem, updatedAt: rem.updatedAt || nowIso })
      }
      diskDb[table] = arr
    } else if (op === 'delete' && Array.isArray(ids)) {
      const arr = Array.isArray(diskDb[table]) ? diskDb[table] : []
      const idSet = new Set(ids)
      diskDb[table] = arr.filter((x: any) => !idSet.has(x.id))
    } else if (op === 'saveSourcingProjects' && Array.isArray(items)) {
      diskDb.sourcingProjects = items
    } else if (op === 'saveDemandSimulations' && Array.isArray(items)) {
      diskDb.demandSimulations = items
    } else if (op === 'savePlanParts' && planId) {
      const plans = Array.isArray(diskDb.servicePlans) ? [...diskDb.servicePlans] : []
      const pIdx = plans.findIndex((p: any) => p.id === planId)
      if (pIdx >= 0) {
        plans[pIdx] = {
          ...plans[pIdx],
          partStatus,
          partReady: partStatus === 'ready',
          updatedAt: nowIso,
        }
        diskDb.servicePlans = plans
      }
      const reqs = Array.isArray(diskDb.partRequirements) ? diskDb.partRequirements.filter((r: any) => r.servicePlanId !== planId) : []
      if (Array.isArray(parts)) {
        for (const p of parts) {
          if (p.material) {
            reqs.push({
              id: p.id || 'pr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
              servicePlanId: planId,
              requiredDate: plans[pIdx]?.plannedDate || nowIso.split('T')[0],
              material: String(p.material).trim(),
              description: String(p.description || p.material).trim(),
              qty: Math.max(1, Number(p.qty) || 1),
              uom: p.uom || 'PC',
            })
          }
        }
      }
      diskDb.partRequirements = reqs
    } else if (op === 'updatePlansPartStatus' && Array.isArray(planIds) && partStatus) {
      const plans = Array.isArray(diskDb.servicePlans) ? [...diskDb.servicePlans] : []
      const idSet = new Set(planIds)
      diskDb.servicePlans = plans.map((p: any) => {
        if (idSet.has(p.id)) {
          return { ...p, partStatus, partReady: partStatus === 'ready', updatedAt: nowIso }
        }
        return p
      })
    } else if (op === 'updatePlansPartStatusMap' && planStatusMap) {
      const plans = Array.isArray(diskDb.servicePlans) ? [...diskDb.servicePlans] : []
      diskDb.servicePlans = plans.map((p: any) => {
        const st = planStatusMap[p.id]
        if (st && st !== p.partStatus) {
          return { ...p, partStatus: st, partReady: st === 'ready', updatedAt: nowIso }
        }
        return p
      })
    } else if (op === 'saveExecution' && item) {
      const execs = Array.isArray(diskDb.serviceExecutions) ? [...diskDb.serviceExecutions] : []
      const idx = execs.findIndex((x: any) => x.id === item.id || (item.servicePlanId && x.servicePlanId === item.servicePlanId))
      const sanitized = { ...item, updatedAt: item.updatedAt || nowIso }
      if (idx >= 0) execs[idx] = { ...execs[idx], ...sanitized }
      else execs.push(sanitized)
      diskDb.serviceExecutions = execs

      if (plan && plan.id) {
        const plans = Array.isArray(diskDb.servicePlans) ? [...diskDb.servicePlans] : []
        const pIdx = plans.findIndex((p: any) => p.id === plan.id)
        if (pIdx >= 0) {
          plans[pIdx] = { ...plans[pIdx], status: plan.status, updatedAt: plan.updatedAt || nowIso }
          diskDb.servicePlans = plans
        }
      }
    } else {
      return reply.code(400).send({ ok: false, error: 'Invalid mutation' })
    }

    diskDb.updatedAt = nowIso
    diskDb._lastSenderId = clientSessionId || ''

    saveBranchDiskDb(targetBranch, diskDb)
    const newVersion = bumpDbVersion(targetBranch)

    // Broadcast delta realtime instan (< 10ms) ke seluruh perangkat aktif
    broadcastRealtimeEvent({
      type: 'delta_mutation',
      branch: targetBranch,
      payload: {
        table,
        op,
        item: op === 'upsert' ? diskDb[table].find((row: any) => row.id === item.id) : item,
        items,
        ids,
        planId,
        planIds,
        partStatus,
        parts: op === 'savePlanParts'
          ? diskDb.partRequirements.filter((requirement: any) => requirement.servicePlanId === planId)
          : parts,
        planStatusMap,
        plan,
        timestamp: nowIso,
        dbVersion: newVersion,
        senderId: clientSessionId || '',
      },
      correlationId: (req as any).correlationId,
    })

    // Async sync ke PocketBase di background
    syncBranchToPocketBaseAsync(targetBranch, diskDb).catch(() => {})

    return reply.send({ ok: true, dbVersion: newVersion, timestamp: nowIso })
  })

  app.post('/api/save-db', {
    onRequest: async (req, reply) => {
      // Older open tabs echoed received snapshots back to this route.
      const key = req.headers['x-idempotency-key']
      if (typeof key === 'string' && /^(apply|cloud)-[A-Z0-9]+-v\d+-[0-9a-f]+$/i.test(key)) {
        return reply.code(204).send()
      }
    },
  }, async (req: FastifyRequest<{ Querystring: { branch?: string; force?: string } }>, reply) => {
    // Auth check wajib: tanpa SESI CABANG yang sah, simpan ditolak. Token cloud biasa
    // tidak cukup — token itu bisa didapat siapa pun dari endpoint bootstrap publik.
    const authed = await requireWriteAuth(req, reply)
    if (!authed) return

    const branchParam = req.query.branch || (req.headers['x-branch-code'] as string) || ''
    const { dbFile, bakFile, tmpFile, code: targetBranch } = getDbPaths(branchParam)

    // Proteksi Keamanan: Otorisasi isolasi antar-cabang.
    // Sumber kebenaran adalah SESI CABANG di server, bukan header x-branch-code yang
    // bisa diketik siapa saja dari luar.
    const callerBranch = authed.branchCode
    const isSuper = authed.isSuperUser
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

    // Optimistic lock: bila client menyertakan versi yang dilihatnya dan versi server
    // sudah lebih baru, berarti ada user lain menyimpan lebih dulu. Tolak supaya
    // perubahan mereka tidak hilang diam-diam (lost update).
    const clientVersionRaw = req.headers['x-db-version'] as string | undefined
    const clientVersion = clientVersionRaw != null && clientVersionRaw !== '' ? Number(clientVersionRaw) : null
    const serverVersion = getDbVersion(targetBranch || 'HO')
    if (!forceSave && clientVersion != null && Number.isFinite(clientVersion) && clientVersion < serverVersion) {
      return reply.status(409).send({
        ok: false,
        conflict: true,
        reason: `Data cabang ${targetBranch || 'HO'} sudah diubah user lain (versi server ${serverVersion}, versi Anda ${clientVersion}). Muat ulang halaman lalu ulangi perubahan.`,
        code: 'STALE_WRITE',
        serverVersion,
        clientVersion,
      })
    }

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

    // PENTING: Pertahankan rekam jejak dispatch WhatsApp yang sudah tercatat di server.
    // Mencegah browser yang sedang terbuka menimpa jadwal & kuota yang sudah terkirim menjadi kosong kembali!
    const effectiveBranch = targetBranch || 'HO'
    const lockFilePath = path.join(dataDir, `wa_alert_lock_${effectiveBranch}.json`)
    let lockFileData: any = null
    try {
      if (fs.existsSync(lockFilePath)) {
        lockFileData = JSON.parse(fs.readFileSync(lockFilePath, 'utf8'))
      }
    } catch {}

    if (existingData?.waAlertConfig || lockFileData) {
      if (!parsed.waAlertConfig) parsed.waAlertConfig = {}
      const exCfg = existingData?.waAlertConfig || {}

      // Pertahankan lastDispatchedSchedule jika jadwal kirim sama (tidak diubah user)
      const sameSendTime = !parsed.waAlertConfig.dailySendTime || parsed.waAlertConfig.dailySendTime === exCfg.dailySendTime
      const serverSchedule = exCfg.lastDispatchedSchedule || lockFileData?.lastDispatchedSchedule
      if (serverSchedule && (sameSendTime || !parsed.waAlertConfig.lastDispatchedSchedule)) {
        parsed.waAlertConfig.lastDispatchedSchedule = serverSchedule
        parsed.waAlertConfig.lastDispatchedDate = exCfg.lastDispatchedDate || lockFileData?.lastDispatchedDate
        parsed.waAlertConfig.lastDispatchedAt = exCfg.lastDispatchedAt || lockFileData?.lastDispatchedAt
        parsed.waAlertConfig.lastDispatchedLog = exCfg.lastDispatchedLog || lockFileData?.lastDispatchedLog
      }

      // Merge dailyDispatchedCounts secara mendalam agar kuota harian yang sudah terkirim tidak ter-reset
      const exCounts = exCfg.dailyDispatchedCounts || lockFileData?.dailyDispatchedCounts || {}
      const incCounts = parsed.waAlertConfig.dailyDispatchedCounts || {}
      const mergedDaily: Record<string, Record<string, number>> = { ...(incCounts || {}) }
      for (const [date, catMap] of Object.entries(exCounts)) {
        if (!mergedDaily[date]) {
          mergedDaily[date] = { ...(catMap as any) }
        } else {
          mergedDaily[date] = { ...mergedDaily[date] }
          for (const [cat, cnt] of Object.entries(catMap as any)) {
            mergedDaily[date][cat] = Math.max(mergedDaily[date][cat] || 0, Number(cnt) || 0)
          }
        }
      }
      parsed.waAlertConfig.dailyDispatchedCounts = mergedDaily

      // Merge waSentMap
      parsed.waAlertConfig.waSentMap = {
        ...(exCfg.waSentMap || {}),
        ...(parsed.waAlertConfig.waSentMap || {}),
      }
      parsed.waAlertSettings = parsed.waAlertConfig
    }

    // Tulis atomik
    fs.writeFileSync(tmpFile, JSON.stringify(parsed, null, 2), 'utf8')
    if (fs.existsSync(dbFile)) {
      try { fs.copyFileSync(dbFile, bakFile) } catch {}
    }
    fs.renameSync(tmpFile, dbFile)
    lastSaved = Date.now()

    performAutoBackup(parsed, targetBranch)

    // Audit log level-database.
    // KENAPA hanya RINGKASAN, bukan snapshot penuh: sebelumnya `before`/`after`
    // diisi seluruh isi DB, sehingga satu baris audit bisa mencapai ~5 MB
    // (13,5 MB untuk 15 baris). Itu membuat tab Riwayat Perubahan menggantung
    // saat detail dibuka, dan menambah beban SQLite pada setiap save.
    // Snapshot lengkap sudah tersedia di arsip backup — audit cukup mencatat
    // jumlah record supaya perubahan besar tetap terlihat.
    // Identitas dari SESI server (bukan header yang bisa dipalsukan).
    const user = String(authed.identity || '').trim() || (req.headers['x-user-name'] as string) || 'operator'
    const correlationId = (req as any).correlationId
    recordAuditLog({
      branch: targetBranch || 'HO',
      entity: 'database',
      entity_id: targetBranch || 'HO',
      action: 'update',
      user,
      before: countCollections(existingData),
      after: countCollections(parsed),
      correlationId,
    })

    // Audit per-record: menjawab "siapa mengubah plan/unit X" — bukan hanya "database berubah".
    if (existingData) {
      try {
        for (const coll of ['servicePlans', 'units', 'customers', 'mechanics', 'partRequirements', 'serviceExecutions'] as const) {
          recordRecordDiffs(
            targetBranch || 'HO',
            coll,
            existingData?.[coll],
            parsed?.[coll],
            user,
            correlationId,
          )
        }
      } catch (err) {
        console.error('[audit] gagal mencatat diff per-record:', err)
      }
    }

    const newVersion = bumpDbVersion(targetBranch || 'HO')

    // Sinyal Realtime: Broadcast pembaruan ke seluruh browser/device terhubung
    const saveClientSessionId = (req.headers['x-client-session-id'] as string) || (parsed?._lastSenderId as string) || ''
    broadcastRealtimeEvent({
      type: 'db_updated',
      branch: targetBranch,
      payload: { counts: check.incoming, dbVersion: newVersion, senderId: saveClientSessionId },
      correlationId,
    })

    // Async sync ke PocketBase di background
    syncBranchToPocketBaseAsync(targetBranch || 'HO', parsed).catch(() => {})

    return {
      ok: true,
      timestamp: new Date().toISOString(),
      lastSaved,
      branch: targetBranch,
      counts: check.incoming,
      dbVersion: newVersion,
      correlationId,
    }
  })

  // 2b. Save saat tab ditutup (beacon).
  // KENAPA: navigator.sendBeacon() TIDAK BISA mengirim header Authorization, sehingga
  // flushOnExit selalu kena 401 dan perubahan terakhir hilang saat user menutup browser.
  // Endpoint ini menerima token di dalam body (satu-satunya cara beacon bisa autentik),
  // lalu menjalankan alur simpan yang sama persis — termasuk safety gate.
  app.post('/api/save-db-beacon', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply) => {
    const body = req.body as any
    // sendBeacon tidak bisa mengirim header, jadi sesi cabang dikirim di body.
    const session = readBranchSession(String(body?.__branchSession || ''))
    if (!session) {
      return reply.status(401).send({ ok: false, error: 'Unauthorized: sesi cabang tidak sah.', code: 'BRANCH_SESSION_REQUIRED' })
    }

    const branchParam = req.query.branch || String(body?.__branch || '')
    const { dbFile, bakFile, tmpFile, code: targetBranch } = getDbPaths(branchParam)

    // Cabang pemanggil diambil dari SESI (server-side), bukan dari header/body yang
    // bisa dipalsukan. Ini yang mencegah sesi cabang A menulis ke database cabang B.
    const callerBranch = session.branchCode
    const isSuper = session.isSuperUser
    if (callerBranch && !isSuper && targetBranch && targetBranch !== 'HO' && callerBranch !== targetBranch) {
      return reply.status(403).send({ ok: false, error: 'Otorisasi ditolak.', code: 'CROSS_BRANCH_FORBIDDEN' })
    }

    // Payload sebenarnya ada di __payload (dikirim sebagai string agar hemat memori beacon).
    let parsed: any = body?.__payload
    if (typeof parsed === 'string') {
      try { parsed = JSON.parse(parsed) } catch { parsed = null }
    }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.customers)) {
      return reply.status(400).send({ ok: false, error: 'Invalid database payload' })
    }

    const beaconVersion = body?.__dbVersion
    const currentVersion = getDbVersion(targetBranch || 'HO')
    if (typeof beaconVersion === 'number' && Number.isFinite(beaconVersion) && beaconVersion < currentVersion) {
      return reply.code(409).send({ ok: false, code: 'STALE_WRITE', serverVersion: currentVersion })
    }

    let existingData: any = null
    try {
      if (fs.existsSync(dbFile)) existingData = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
    } catch { /* file lama rusak */ }

    const check = safetyCheck(existingData, parsed, false)
    if (!check.allow) {
      const qname = quarantinePayload(targetBranch, parsed, check.reason, check)
      console.error(`[safety-gate] BEACON DITOLAK (${targetBranch || 'HO'}): ${check.reason} -> karantina: ${qname}`)
      return reply.status(409).send({ ok: false, blocked: true, reason: check.reason, quarantine: qname })
    }

    fs.writeFileSync(tmpFile, JSON.stringify(parsed, null, 2), 'utf8')
    if (fs.existsSync(dbFile)) {
      try { fs.copyFileSync(dbFile, bakFile) } catch {}
    }
    fs.renameSync(tmpFile, dbFile)
    lastSaved = Date.now()
    const newVersion = bumpDbVersion(targetBranch || 'HO')
    performAutoBackup(parsed, targetBranch)

    // Identitas diambil dari SESI server; field body hanya cadangan tampilan.
    const auditUser = String(session.identity || '').trim() || String(body?.__user || '').trim() || 'operator'
    recordAuditLog({
      branch: targetBranch || 'HO',
      entity: 'database',
      entity_id: targetBranch || 'HO',
      action: 'update',
      user: auditUser,
      before: countCollections(existingData),
      after: countCollections(parsed),
      correlationId: (req as any).correlationId,
    })

    if (existingData) {
      try {
        for (const coll of ['servicePlans', 'units', 'customers', 'mechanics', 'partRequirements', 'serviceExecutions'] as const) {
          recordRecordDiffs(
            targetBranch || 'HO',
            coll,
            existingData?.[coll],
            parsed?.[coll],
            auditUser,
            (req as any).correlationId,
          )
        }
      } catch (err) {
        console.error('[audit] gagal mencatat diff per-record (beacon):', err)
      }
    }

    broadcastRealtimeEvent({
      type: 'db_updated',
      branch: targetBranch,
      payload: { counts: check.incoming, via: 'beacon', dbVersion: newVersion, senderId: body.__clientSessionId || '' },
      correlationId: (req as any).correlationId,
    })

    void syncBranchToPocketBaseAsync(targetBranch || 'HO', parsed)
    return { ok: true, branch: targetBranch, lastSaved, dbVersion: newVersion }
  })

  // 10. Backups Management
  const readFolder = (dir: string, type: 'daily' | 'intraday', branchFilter?: string) => {
    if (!fs.existsSync(dir)) return []
    const branchUpper = (branchFilter || '').trim().toUpperCase()
    const nowYmd = getLocalYMD(new Date())

    return fs
      .readdirSync(dir)
      .filter((f) => {
        if (!f.endsWith('.json')) return false
        // Checkpoint rolling intraday HANYA untuk sesi hari ini
        if (type === 'intraday' && !f.includes(nowYmd)) return false

        if (!branchUpper || branchUpper === 'HO') return true
        const upper = f.toUpperCase()
        // If file contains another specific branch prefix, skip it
        const matchesTarget = upper.includes(`_${branchUpper}_`) || upper.includes(`_${branchUpper}.`)
        const hasOtherBranch = ['PLB', 'PKU', 'JBI', 'LHT', 'TNJ', 'BTM'].some(
          (b) => b !== branchUpper && (upper.includes(`_${b}_`) || upper.includes(`_${b}.`))
        )
        return matchesTarget || !hasOtherBranch
      })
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
      .sort((a, b) => b.mtime.localeCompare(a.mtime))
      .slice(0, type === 'intraday' ? 10 : 50)
  }

  const handleGetBackups = async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply: FastifyReply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const targetBranch = req.query.branch || (req.headers['x-branch-code'] as string) || ''
    const daily = readFolder(dailyDir, 'daily', targetBranch)
    const intraday = readFolder(intradayDir, 'intraday', targetBranch)
    return { ok: true, daily, intraday, totalDaily: daily.length, totalIntraday: intraday.length }
  }

  app.get('/api/backups', handleGetBackups)
  app.get('/api/backups/list', handleGetBackups)

  app.post('/api/backups/create-checkpoint', async (req: FastifyRequest<{ Querystring: { branch?: string } }>, reply: FastifyReply) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const targetBranch = (req.query.branch || (req.headers['x-branch-code'] as string) || 'PLB').toUpperCase()
    const { dbFile } = getDbPaths(targetBranch)
    if (!fs.existsSync(dbFile)) {
      return reply.status(404).send({ ok: false, message: `Database cabang ${targetBranch} belum ada di server.` })
    }
    try {
      const data = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
      performAutoBackup(data, targetBranch, true)
      return { ok: true, message: `Checkpoint snapshot cabang ${targetBranch} berhasil dibuat di server.` }
    } catch (err: any) {
      return reply.status(500).send({ ok: false, message: `Gagal membuat checkpoint: ${err?.message || String(err)}` })
    }
  })

  app.post('/api/backups/restore', async (
    req: FastifyRequest<{ Body: { type?: 'daily' | 'intraday'; filename?: string; branch?: string } }>,
    reply: FastifyReply
  ) => {
    const authed = await requireDbMutationAuth(req, reply)
    if (!authed) return
    const { type = 'daily', filename, branch } = req.body || {}
    if (!filename) {
      return reply.status(400).send({ ok: false, error: 'Nama file backup wajib diisi.' })
    }
    const safeFilename = path.basename(filename)
    const targetDir = type === 'intraday' ? intradayDir : dailyDir
    const backupFilePath = path.join(targetDir, safeFilename)

    if (!fs.existsSync(backupFilePath)) {
      return reply.status(404).send({ ok: false, error: `File backup ${safeFilename} tidak ditemukan di server.` })
    }

    const targetBranch = (branch || (req.headers['x-branch-code'] as string) || 'PLB').toUpperCase()
    const { dbFile, tmpFile } = getDbPaths(targetBranch)

    try {
      const backupContent = fs.readFileSync(backupFilePath, 'utf8')
      const parsedData = JSON.parse(backupContent)

      if (!parsedData || typeof parsedData !== 'object') {
        return reply.status(400).send({ ok: false, error: 'Isi file backup tidak valid (bukan JSON object).' })
      }

      // Buat salinan darurat dari DB saat ini sebelum ditimpa
      if (fs.existsSync(dbFile)) {
        try {
          const preRestoreName = `pre_restore_${targetBranch}_${Date.now()}.json`
          fs.copyFileSync(dbFile, path.join(quarantineDir, preRestoreName))
        } catch {}
      }

      // Tulis atomik ke dbFile
      fs.writeFileSync(tmpFile, backupContent, 'utf8')
      fs.renameSync(tmpFile, dbFile)

      lastSaved = Date.now()
      const newVersion = bumpDbVersion(targetBranch)
      broadcastRealtimeEvent({ type: 'db_updated', branch: targetBranch, payload: { dbVersion: newVersion } })
      void syncBranchToPocketBaseAsync(targetBranch, parsedData)

      const user = String(authed.identity || '').trim() || (req.headers['x-user-name'] as string) || 'operator'
      recordAuditLog({
        branch: targetBranch,
        action: 'RESTORE_BACKUP',
        entity: 'database',
        entityId: safeFilename,
        user,
        diff: {
          type,
          filename: safeFilename,
          summary: extractSummary(parsedData),
          version: newVersion,
        },
      })

      return {
        ok: true,
        message: `Database cabang ${targetBranch} berhasil dipulihkan dari arsip ${safeFilename}.`,
        data: parsedData,
      }
    } catch (err: any) {
      return reply.status(500).send({ ok: false, error: `Gagal memulihkan database: ${err?.message || String(err)}` })
    }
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

    // Ringkasan arsip terjadwal: jumlah snapshot sesi yang tersimpan per jenis retensi.
    const countSessions = (dir: string): number => {
      try {
        if (!fs.existsSync(dir)) return 0
        const entries = fs.readdirSync(dir, { withFileTypes: true })
        const dirs = entries.filter((e) => e.isDirectory())
        if (dirs.length > 0) return dirs.length
        return entries.filter((e) => e.isFile() && /\.(gz|json)$/i.test(e.name)).length
      } catch {
        return 0
      }
    }

    const scheduled = {
      hourly: countSessions(path.join(scheduledDir, 'hourly')),
      daily: countSessions(path.join(scheduledDir, 'daily')),
      weekly: countSessions(path.join(scheduledDir, 'weekly')),
      pocketbase: countSessions(path.join(scheduledDir, 'pocketbase')),
    }

    const readEntries = (dir: string) => {
      const out: Array<{ name: string; size: number; mtime: string; summary?: any }> = []
      try {
        for (const f of fs.readdirSync(dir)) {
          if (!/\.(json|json\.gz|gz)$/i.test(f)) continue
          const full = path.join(dir, f)
          try {
            const stat = fs.statSync(full)
            if (!stat.isFile()) continue
            out.push({ name: f, size: stat.size, mtime: stat.mtime.toISOString() })
          } catch { /* file hilang di tengah pembacaan */ }
        }
      } catch { /* folder belum ada */ }
      return out.sort((a, b) => b.mtime.localeCompare(a.mtime)).slice(0, 50)
    }

    const baselines = readEntries(dailyBaselineDir)
    const quarantine = readEntries(quarantineDir)

    return { ok: true, lastRun, scheduled, baselines, quarantine, branches }
  })
}
