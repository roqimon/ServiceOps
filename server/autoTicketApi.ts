import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { getBranchSessionDb } from './db.js'
import { checkBitrixSessionStatus, reloginBitrix } from './bitrixSessionService.js'
import {
  BITRIX_BRANCH_OPTIONS,
  BITRIX_JOB_CATEGORIES,
  captureBitrixFormScreenshot,
  dryRunAutoTicketItems,
  fetchGoogleSheetPreview,
  getAutoTicketConfig,
  getAutoTicketHistory,
  saveAutoTicketConfig,
  submitAutoTicketItems,
  testAppsScriptConnection,
  writeTicketToGoogleSheet,
  type AutoTicketConfig,
  type AutoTicketSubmitInput,
} from './autoTicketService.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const APPS_SCRIPT_FILE = path.resolve(__dirname, '../docs/google_apps_script_ticket_sync.gs')

function authorizeWrite(req: FastifyRequest, reply: FastifyReply): { identity: string } | null {
  const token = (req.headers['x-branch-session'] as string) || ''
  if (token) {
    const sess = getBranchSessionDb(token)
    if (sess && sess.expires > Date.now()) {
      return { identity: sess.identity }
    }
  }
  const ip = ((req.headers['x-forwarded-for'] as string) || '').split(',')[0].trim() || req.ip || ''
  const isLoopback =
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === '::ffff:127.0.0.1' ||
    req.hostname === 'localhost' ||
    req.hostname === '127.0.0.1'
  if (isLoopback) {
    return { identity: (req.headers['x-user-name'] as string) || 'local-internal' }
  }
  reply.code(401).send({
    ok: false,
    error: 'Login PIN cabang diperlukan untuk menjalankan aksi ini.',
    code: 'BRANCH_SESSION_REQUIRED',
  })
  return null
}

export async function registerAutoTicketRoutes(app: FastifyInstance) {
  app.get('/api/auto-ticket/session', async (_req, reply) => {
    try {
      const status = await checkBitrixSessionStatus()
      return { ok: true, session: status }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal memeriksa sesi Bitrix' })
    }
  })

  app.post('/api/auto-ticket/relogin', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as { username?: string; password?: string }
    try {
      const result = await reloginBitrix({
        username: body.username,
        password: body.password,
      })
      if (!result.ok) {
        return reply.code(400).send({ ok: false, error: result.error || 'Login Bitrix gagal' })
      }
      const status = await checkBitrixSessionStatus()
      return { ok: true, session: status }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal login ulang Bitrix' })
    }
  })

  app.get('/api/auto-ticket/config', async (_req, reply) => {
    try {
      const config = getAutoTicketConfig()
      let appsScriptTemplate = ''
      try {
        appsScriptTemplate = fs.readFileSync(APPS_SCRIPT_FILE, 'utf8')
      } catch {}
      return {
        ok: true,
        config,
        appsScriptTemplate,
        branches: BITRIX_BRANCH_OPTIONS,
        jobCategories: BITRIX_JOB_CATEGORIES,
      }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal memuat konfigurasi' })
    }
  })

  app.post('/api/auto-ticket/apps-script/test', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as { appsScriptUrl?: string; appsScriptSecret?: string; sheetGid?: string }
    try {
      const res = await testAppsScriptConnection(body.appsScriptUrl, body.appsScriptSecret, body.sheetGid)
      return res
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menguji Apps Script' })
    }
  })

  app.post('/api/auto-ticket/apps-script/write', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as {
      rowKey?: string
      sheetGid?: string
      sheetRowNo?: number
      tanggal: string
      codeUnit: string
      materialGroup?: string
      ticketNumber?: string
      woNumber?: string
      overwrite?: boolean
    }
    if (!body.tanggal || !body.codeUnit || (!body.ticketNumber && !body.woNumber)) {
      return reply.code(400).send({ ok: false, error: 'tanggal, codeUnit, dan minimal ticketNumber/woNumber wajib diisi.' })
    }
    try {
      const res = await writeTicketToGoogleSheet(body)
      return res
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menulis ke Google Sheets' })
    }
  })

  app.put('/api/auto-ticket/config', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as Partial<AutoTicketConfig>
    try {
      const config = saveAutoTicketConfig(body)
      return { ok: true, config }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menyimpan konfigurasi' })
    }
  })

  app.get('/api/auto-ticket/preview', async (req, reply) => {
    const query = (req.query || {}) as { date?: string; sheetUrl?: string; gid?: string }
    try {
      const data = await fetchGoogleSheetPreview({
        date: query.date,
        sheetUrl: query.sheetUrl,
        sheetGid: query.gid,
      })
      return {
        ok: true,
        ...data,
        branches: BITRIX_BRANCH_OPTIONS,
        jobCategories: BITRIX_JOB_CATEGORIES,
      }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menarik data Google Sheets' })
    }
  })

  app.post('/api/auto-ticket/dry-run', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as { items?: AutoTicketSubmitInput[] }
    const items = Array.isArray(body.items) ? body.items : []
    if (items.length === 0) {
      return reply.code(400).send({ ok: false, error: 'Pilih minimal 1 baris untuk simulasi.' })
    }
    try {
      const result = await dryRunAutoTicketItems(items)
      return result
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal melakukan simulasi dry-run' })
    }
  })

  app.post('/api/auto-ticket/screenshot', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as { item?: AutoTicketSubmitInput }
    if (!body.item) {
      return reply.code(400).send({ ok: false, error: 'Pilih 1 baris untuk preview screenshot form.' })
    }
    try {
      const result = await captureBitrixFormScreenshot(body.item)
      return result
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal membuat screenshot preview form Bitrix' })
    }
  })

  app.post('/api/auto-ticket/submit', async (req, reply) => {
    const caller = authorizeWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as { items?: AutoTicketSubmitInput[] }
    const items = Array.isArray(body.items) ? body.items : []
    if (items.length === 0) {
      return reply.code(400).send({ ok: false, error: 'Pilih minimal 1 baris untuk disubmit.' })
    }
    try {
      const result = await submitAutoTicketItems(items, caller.identity)
      return result
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal mengirim tiket ke Bitrix' })
    }
  })

  app.get('/api/auto-ticket/history', async (req, reply) => {
    const query = (req.query || {}) as { limit?: string }
    try {
      const rows = getAutoTicketHistory(Number(query.limit) || 50)
      return { ok: true, rows }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal memuat riwayat submit' })
    }
  })
}
