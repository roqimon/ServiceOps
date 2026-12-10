import { broadcastRealtimeEvent } from './api.js'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { DatabaseSync } from 'node:sqlite'
import path from 'node:path'
import { getBranchSessionDb } from './db.js'
import {
  buildWoWaDigestMessage,
  dispatchWoWaDigest,
  getCandraUserFromSt,
  getMonitorWoCatalog,
  getMonitorWoDataset,
  getWoWaDigestConfig,
  saveWoWaDigestConfig,
  upsertWoOverrides,
  upsertWoPrefixMappings,
  upsertWoResolutionTypes,
  type MonitorWoSource,
} from './monitorWoService.js'
import { syncBitrixListsWorkOrders } from './bitrixWoSync.js'

const ST_DB_PATH = process.env.ST_DB_PATH || path.resolve(process.cwd(), '../ST/data.sqlite')
const TARGET_USER_NAME = 'CANDRA KUSUMA'

function openStDbReadOnly(): DatabaseSync {
  return new DatabaseSync(ST_DB_PATH, { readOnly: true })
}

function authorizeMonitorWrite(req: FastifyRequest, reply: FastifyReply): { identity: string } | null {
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
    error: 'Login PIN cabang diperlukan untuk menyimpan perubahan Monitor WO.',
    code: 'BRANCH_SESSION_REQUIRED',
  })
  return null
}

export async function registerStIntegrationRoutes(app: FastifyInstance) {
  app.get('/api/st/profile', async (_req, reply) => {
    try {
      const db = openStDbReadOnly()
      try {
        const user = getCandraUserFromSt(db)
        if (!user) {
          return reply.code(404).send({ ok: false, error: `User ${TARGET_USER_NAME} tidak ditemukan di ST` })
        }
        return { ok: true, user }
      } finally {
        db.close()
      }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal membaca database ST' })
    }
  })

  app.get('/api/st/work-orders', async (req, reply) => {
    const query = (req.query || {}) as { q?: string; status?: string; limit?: string; source?: string }
    const q = (query.q || '').trim()
    const status = (query.status || 'ALL').trim()
    const source: MonitorWoSource = query.source === 'ST_ARCHIVE' ? 'ST_ARCHIVE' : 'BITRIX_LISTS'
    const limit = Math.min(Math.max(Number(query.limit) || 5000, 1), 10000)

    try {
      const dataset = await getMonitorWoDataset({ source, status, q, limit })
      return {
        ok: true,
        owner: dataset.owner,
        source: dataset.source,
        lastSyncedAt: dataset.lastSyncedAt,
        bpCookiesUpdatedAt: dataset.bpCookiesUpdatedAt,
        syncWarning: dataset.syncWarning,
        mechanics: dataset.mechanics,
        catalog: dataset.catalog,
        prefixMap: dataset.prefixMap,
        count: dataset.workOrders.length,
        workOrders: dataset.workOrders,
      }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal membaca work_orders' })
    }
  })

  // Sync langsung dari https://apps.binapertiwi.co.id/workorder/lists.php (filter In progress + Completed)
  app.post('/api/monitor-wo/sync-bitrix', async (req, reply) => {
    const caller = authorizeMonitorWrite(req, reply)
    if (!caller) return

    try {
      const result = await syncBitrixListsWorkOrders({ maxDetailFetch: 200, includeCompletedPages: 2 })
      if (result.ok) broadcastRealtimeEvent({ type: 'monitor_wo_changed' })
      return result
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal sinkronisasi dari Bitrix lists.php' })
    }
  })

  app.get('/api/st/surat-tugas', async (_req, reply) => {
    try {
      const db = openStDbReadOnly()
      try {
        const user = getCandraUserFromSt(db)
        if (!user) {
          return reply.code(404).send({ ok: false, error: `User ${TARGET_USER_NAME} tidak ditemukan di ST` })
        }

        const rows = db
          .prepare(
            `SELECT id, st_number, title, advance_money, start_date, end_date, status, ess_form_id, created_at
             FROM surat_tugas
             WHERE user_id = ?
             ORDER BY start_date DESC, id DESC`,
          )
          .all(user.id)

        return { ok: true, owner: user.fullname, count: rows.length, suratTugas: rows }
      } finally {
        db.close()
      }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal membaca surat_tugas dari ST' })
    }
  })

  // Master Resolution & Prefix Mapping
  app.get('/api/monitor-wo/resolutions', async () => {
    const data = getMonitorWoCatalog()
    return { ok: true, ...data }
  })

  app.post('/api/monitor-wo/resolutions', async (req, reply) => {
    const caller = authorizeMonitorWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as {
      types?: Array<{ typeWo: string; desc: string; jenisWo: string; maxDays: number }>
      prefixes?: Array<{ prefix: string; typeWo: string }>
    }

    try {
      const updatedTypes = Array.isArray(body.types) ? upsertWoResolutionTypes(body.types) : 0
      const updatedPrefixes = Array.isArray(body.prefixes) ? upsertWoPrefixMappings(body.prefixes) : 0
      const data = getMonitorWoCatalog()
      if (updatedTypes || updatedPrefixes) broadcastRealtimeEvent({ type: 'monitor_wo_changed' })
      return { ok: true, updatedTypes, updatedPrefixes, ...data }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menyimpan aturan resolution' })
    }
  })

  // Assignment Mekanik / Override Type WO / Notes per WO
  app.post('/api/monitor-wo/overrides', async (req, reply) => {
    const caller = authorizeMonitorWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as {
      items?: Array<{
        woNumber: string
        mechanic?: string
        typeWo?: string
        notes?: string
        manualStatus?: string
      }>
    }

    if (!Array.isArray(body.items) || body.items.length === 0) {
      return reply.code(400).send({ ok: false, error: 'items wajib berupa array non-kosong' })
    }

    try {
      const updated = upsertWoOverrides(body.items, caller.identity)
      if (updated) broadcastRealtimeEvent({ type: 'monitor_wo_changed' })
      return { ok: true, updated }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menyimpan assignment WO' })
    }
  })

  // WA Digest Pagi 08:00 WIB
  app.get('/api/monitor-wo/wa-digest', async () => {
    const config = getWoWaDigestConfig()
    const preview = await buildWoWaDigestMessage()
    return { ok: true, config, preview }
  })

  app.post('/api/monitor-wo/wa-digest/config', async (req, reply) => {
    const caller = authorizeMonitorWrite(req, reply)
    if (!caller) return

    try {
      const config = saveWoWaDigestConfig((req.body || {}) as any)
      const preview = await buildWoWaDigestMessage()
      return { ok: true, config, preview }
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal menyimpan pengaturan WA Digest' })
    }
  })

  app.post('/api/monitor-wo/wa-digest/send', async (req, reply) => {
    const caller = authorizeMonitorWrite(req, reply)
    if (!caller) return

    const body = (req.body || {}) as { dryRun?: boolean; targetPhoneOverride?: string }
    try {
      const result = await dispatchWoWaDigest({
        force: true,
        dryRun: Boolean(body.dryRun),
        targetPhoneOverride: body.targetPhoneOverride,
      })
      return result
    } catch (err: any) {
      return reply.code(500).send({ ok: false, error: err?.message || 'Gagal mengirim WA Digest' })
    }
  })
}
