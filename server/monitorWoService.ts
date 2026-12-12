import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { sysDb, withBusyRetry } from './db.js'
import { sendTextMessage } from './waBotService.js'
import { getStoredBitrixSessionMeta } from './bitrixSessionService.js'
import { getBitrixCacheStats, syncBitrixListsWorkOrders } from './bitrixWoSync.js'
import {
  DEFAULT_WO_PREFIX_MAP,
  DEFAULT_WO_TYPE_CATALOG,
  PILOT_MECHANICS,
  calcAgeDays,
  evaluateWoSla,
  formatMechanicDisplay,
  getWoResolutionRule,
  normalizeMechanicName,
  type WoResolutionRule,
  type WoSlaStatus,
  type WoTypeCatalogEntry,
} from '../src/utils/woResolution.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

const ST_DB_PATH = process.env.ST_DB_PATH || path.resolve(projectRoot, '../ST/data.sqlite')
const TARGET_USER_NAME = 'CANDRA KUSUMA'
const PILOT_SET = new Set(PILOT_MECHANICS.map((p) => p.canonical))

export interface EnrichedMonitorWo {
  id: number
  wo_number: string
  customer: string
  unit_model: string
  serial_number: string
  job_description: string
  status: string
  st_status: string
  manual_status: string
  workflow_status: string
  order_type: string
  created_at: string
  wo_date: string
  mechanic: string
  mechanic_display: string
  mechanic_source: 'MANUAL' | 'BITRIX' | 'ST_PLAN' | ''
  override_type_wo: string
  notes: string
  rule: WoResolutionRule
  age_days: number
  sla_status: WoSlaStatus
  diff_days: number
}

export interface WoWaDigestConfig {
  id: string
  enabled: boolean
  sendTime: string
  targetPhone: string
  targetName: string
  scope: 'PILOT_3' | 'ALL'
  slaFilter: 'OVERDUE_WARNING' | 'ACTIVE_ALL'
  workdaysOnly: boolean
  lastSentDate: string
  lastSentAt: number
  lastStatus: string
}

function openStDbReadOnly(): DatabaseSync {
  return new DatabaseSync(ST_DB_PATH, { readOnly: true })
}

export function ensureMonitorWoSeeded(): void {
  const now = Date.now()
  withBusyRetry(() => {
    const typeCountRow = sysDb.prepare('SELECT COUNT(*) AS cnt FROM wo_resolution_types').get() as { cnt: number }
    if (!typeCountRow || typeCountRow.cnt === 0) {
      const stmt = sysDb.prepare(`
        INSERT OR IGNORE INTO wo_resolution_types (type_wo, desc, jenis_wo, max_days, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `)
      for (const item of DEFAULT_WO_TYPE_CATALOG) {
        stmt.run(item.typeWo, item.desc, item.jenisWo, item.maxDays, now)
      }
    }

    const prefixCountRow = sysDb.prepare('SELECT COUNT(*) AS cnt FROM wo_prefix_mappings').get() as { cnt: number }
    if (!prefixCountRow || prefixCountRow.cnt === 0) {
      const stmt = sysDb.prepare(`
        INSERT OR IGNORE INTO wo_prefix_mappings (prefix, type_wo, updated_at)
        VALUES (?, ?, ?)
      `)
      for (const [prefix, typeWo] of Object.entries(DEFAULT_WO_PREFIX_MAP)) {
        stmt.run(prefix, typeWo, now)
      }
    }

    const cfgRow = sysDb.prepare("SELECT id FROM wo_wa_digest_config WHERE id = 'default'").get()
    if (!cfgRow) {
      sysDb
        .prepare(
          `INSERT INTO wo_wa_digest_config (
            id, enabled, send_time, target_phone, target_name, scope, sla_filter, workdays_only,
            last_sent_date, last_sent_at, last_status, updated_at
          ) VALUES ('default', 0, '08:00', '082189682825', 'Rohim', 'PILOT_3', 'ACTIVE_ALL', 1, '', 0, '', ?)`,
        )
        .run(now)
    }
  })
}

export function getMonitorWoCatalog(): {
  catalog: WoTypeCatalogEntry[]
  prefixMap: Record<string, string>
} {
  ensureMonitorWoSeeded()
  const typeRows = sysDb
    .prepare('SELECT type_wo, desc, jenis_wo, max_days FROM wo_resolution_types ORDER BY type_wo ASC')
    .all() as Array<{ type_wo: string; desc: string; jenis_wo: string; max_days: number }>

  const catalog: WoTypeCatalogEntry[] = typeRows.map((r) => ({
    typeWo: r.type_wo,
    desc: r.desc,
    jenisWo: r.jenis_wo,
    maxDays: Number(r.max_days) || 7,
  }))

  const prefixRows = sysDb
    .prepare('SELECT prefix, type_wo FROM wo_prefix_mappings ORDER BY prefix ASC')
    .all() as Array<{ prefix: string; type_wo: string }>

  const prefixMap: Record<string, string> = {}
  for (const p of prefixRows) {
    prefixMap[p.prefix] = p.type_wo
  }

  return { catalog, prefixMap }
}

export function upsertWoResolutionTypes(items: WoTypeCatalogEntry[]): number {
  ensureMonitorWoSeeded()
  const now = Date.now()
  let count = 0
  withBusyRetry(() => {
    const stmt = sysDb.prepare(`
      INSERT INTO wo_resolution_types (type_wo, desc, jenis_wo, max_days, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(type_wo) DO UPDATE SET
        desc = excluded.desc,
        jenis_wo = excluded.jenis_wo,
        max_days = excluded.max_days,
        updated_at = excluded.updated_at
    `)
    for (const item of items) {
      const code = (item.typeWo || '').trim().toUpperCase()
      const maxDays = Math.max(1, Math.min(365, Math.round(Number(item.maxDays) || 7)))
      if (!code) continue
      stmt.run(code, (item.desc || code).trim(), (item.jenisWo || 'Other').trim(), maxDays, now)
      count++
    }
  })
  return count
}

export function upsertWoPrefixMappings(items: Array<{ prefix: string; typeWo: string }>): number {
  ensureMonitorWoSeeded()
  const now = Date.now()
  let count = 0
  withBusyRetry(() => {
    const stmt = sysDb.prepare(`
      INSERT INTO wo_prefix_mappings (prefix, type_wo, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(prefix) DO UPDATE SET
        type_wo = excluded.type_wo,
        updated_at = excluded.updated_at
    `)
    for (const item of items) {
      const prefix = (item.prefix || '').trim().slice(0, 2)
      const typeWo = (item.typeWo || '').trim().toUpperCase()
      if (!prefix || !typeWo) continue
      stmt.run(prefix, typeWo, now)
      count++
    }
  })
  return count
}

export function upsertWoOverrides(
  items: Array<{
    woNumber: string
    mechanic?: string
    typeWo?: string
    notes?: string
    manualStatus?: string
  }>,
  updatedBy = 'admin',
): number {
  ensureMonitorWoSeeded()
  const now = Date.now()
  let count = 0
  withBusyRetry(() => {
    const getExisting = sysDb.prepare(
      'SELECT mechanic, type_wo, notes, manual_status FROM wo_overrides WHERE wo_number = ?',
    )
    const upsertStmt = sysDb.prepare(`
      INSERT INTO wo_overrides (wo_number, mechanic, type_wo, notes, manual_status, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(wo_number) DO UPDATE SET
        mechanic = excluded.mechanic,
        type_wo = excluded.type_wo,
        notes = excluded.notes,
        manual_status = excluded.manual_status,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `)

    for (const item of items) {
      const woNumber = (item.woNumber || '').trim()
      if (!woNumber) continue
      const prev = getExisting.get(woNumber) as
        | { mechanic: string; type_wo: string; notes: string; manual_status: string }
        | undefined

      const mechanic =
        item.mechanic !== undefined ? normalizeMechanicName(item.mechanic) : prev?.mechanic || ''
      const typeWo =
        item.typeWo !== undefined ? item.typeWo.trim().toUpperCase() : prev?.type_wo || ''
      const notes = item.notes !== undefined ? item.notes.trim() : prev?.notes || ''
      const manualStatus =
        item.manualStatus !== undefined ? item.manualStatus.trim().toUpperCase() : prev?.manual_status || ''

      upsertStmt.run(woNumber, mechanic, typeWo, notes, manualStatus, updatedBy, now)
      count++
    }
  })
  return count
}

export function getAvailableMechanics(): Array<{ canonical: string; label: string; isPilot: boolean }> {
  const seen = new Map<string, { canonical: string; label: string; isPilot: boolean }>()

  for (const p of PILOT_MECHANICS) {
    seen.set(p.canonical, { canonical: p.canonical, label: p.label, isPilot: true })
  }

  // Ambil daftar mekanik dari db_PLB.json
  try {
    const dbPlbPath = path.join(dataDir, 'db_PLB.json')
    if (fs.existsSync(dbPlbPath)) {
      const parsed = JSON.parse(fs.readFileSync(dbPlbPath, 'utf8'))
      const list = Array.isArray(parsed?.mechanics) ? parsed.mechanics : []
      for (const m of list) {
        if (!m?.name) continue
        const norm = normalizeMechanicName(m.name)
        if (!norm || seen.has(norm)) continue
        seen.set(norm, { canonical: norm, label: formatMechanicDisplay(norm), isPilot: false })
      }
    }
  } catch {}

  // Ambil daftar mekanik dari bitrix_wo_cache (RESPONSIBLE_NAME aktual dari Bitrix)
  try {
    const bitrixRows = sysDb
      .prepare("SELECT DISTINCT responsible_name FROM bitrix_wo_cache WHERE responsible_name != ''")
      .all() as Array<{ responsible_name: string }>
    for (const r of bitrixRows) {
      const norm = normalizeMechanicName(r.responsible_name)
      if (!norm || seen.has(norm)) continue
      seen.set(norm, { canonical: norm, label: formatMechanicDisplay(norm), isPilot: false })
    }
  } catch {}

  // Ambil daftar mekanik dari overrides SQLite
  try {
    const rows = sysDb
      .prepare("SELECT DISTINCT mechanic FROM wo_overrides WHERE mechanic != ''")
      .all() as Array<{ mechanic: string }>
    for (const r of rows) {
      const norm = normalizeMechanicName(r.mechanic)
      if (!norm || seen.has(norm)) continue
      seen.set(norm, { canonical: norm, label: formatMechanicDisplay(norm), isPilot: false })
    }
  } catch {}

  return Array.from(seen.values())
}

export function getCandraUserFromSt(db: DatabaseSync) {
  return db
    .prepare(
      `SELECT id, username, fullname, nrp, dept, bp_cookies_updated_at
       FROM users
       WHERE UPPER(fullname) = ?
       LIMIT 1`,
    )
    .get(TARGET_USER_NAME) as
    | {
        id: number
        username: string
        fullname: string
        nrp: string | null
        dept: string | null
        bp_cookies_updated_at: string | null
      }
    | undefined
}

function buildStMechanicHintMap(db: DatabaseSync, candraUserId: number): Map<string, string> {
  const map = new Map<string, string>()
  try {
    const rows = db
      .prepare(
        `SELECT wo_number, fullname, MAX(sort_dt) AS latest_dt
         FROM (
           SELECT dp.wo_number AS wo_number, u.fullname AS fullname, dp.date AS sort_dt
           FROM daily_plans dp
           JOIN surat_tugas st ON st.id = dp.st_id
           JOIN users u ON u.id = st.user_id
           WHERE st.user_id != ? AND dp.wo_number IS NOT NULL AND dp.wo_number != ''
           UNION ALL
           SELECT e.wo_number AS wo_number, u.fullname AS fullname, e.date AS sort_dt
           FROM expenses e
           JOIN surat_tugas st ON st.id = e.st_id
           JOIN users u ON u.id = st.user_id
           WHERE st.user_id != ? AND e.wo_number IS NOT NULL AND e.wo_number != ''
         )
         GROUP BY wo_number, fullname
         ORDER BY latest_dt DESC`,
      )
      .all(candraUserId, candraUserId) as Array<{ wo_number: string; fullname: string }>

    for (const r of rows) {
      if (!r.wo_number || map.has(r.wo_number)) continue
      map.set(r.wo_number, normalizeMechanicName(r.fullname))
    }
  } catch {}
  return map
}

export type MonitorWoSource = 'BITRIX_LISTS' | 'ST_ARCHIVE'

export async function getMonitorWoDataset(options?: {
  source?: MonitorWoSource
  status?: string
  q?: string
  limit?: number
  autoSyncIfEmpty?: boolean
}): Promise<{
  owner: string
  source: MonitorWoSource
  lastSyncedAt: string | null
  bpCookiesUpdatedAt: string | null
  syncWarning?: string
  mechanics: Array<{ canonical: string; label: string; isPilot: boolean }>
  catalog: WoTypeCatalogEntry[]
  prefixMap: Record<string, string>
  workOrders: EnrichedMonitorWo[]
}> {
  ensureMonitorWoSeeded()
  const source: MonitorWoSource = options?.source === 'ST_ARCHIVE' ? 'ST_ARCHIVE' : 'BITRIX_LISTS'
  const { catalog, prefixMap } = getMonitorWoCatalog()

  // Load overrides dari SQLite ServiceOps
  const overrideRows = sysDb
    .prepare('SELECT wo_number, mechanic, type_wo, notes, manual_status FROM wo_overrides')
    .all() as Array<{
    wo_number: string
    mechanic: string
    type_wo: string
    notes: string
    manual_status: string
  }>
  const overrideMap = new Map(overrideRows.map((o) => [o.wo_number, o]))

  const nowMs = Date.now()
  const statusFilter = (options?.status || 'ALL').trim().toUpperCase()
  const q = (options?.q || '').trim().toLowerCase()
  const limit = Math.min(Math.max(Number(options?.limit) || 5000, 1), 10000)

  if (source === 'BITRIX_LISTS') {
    let stats = getBitrixCacheStats()
    let syncWarning: string | undefined
    const sessionMeta = getStoredBitrixSessionMeta()
    if (stats.total === 0 && options?.autoSyncIfEmpty !== false) {
      const syncRes = await syncBitrixListsWorkOrders({ maxDetailFetch: 200, includeCompletedPages: 2 })
      if (!syncRes.ok && syncRes.error) syncWarning = syncRes.error
      stats = getBitrixCacheStats()
    } else if (options?.autoSyncIfEmpty !== false && isBitrixCacheStale(stats.lastSyncedAt)) {
      triggerBackgroundBitrixWoSync()
    }
    if (!syncWarning && sessionMeta.lastError && !sessionMeta.hasCookies) {
      syncWarning = sessionMeta.lastError
    }

    const dbRows = sysDb
      .prepare(
        `SELECT rowid AS id, wo_number, customer, unit_model, serial_number, job_description,
                responsible_name, bitrix_status, workflow_status, order_type, bp_created_at, synced_at
         FROM bitrix_wo_cache
         ORDER BY CASE WHEN bitrix_status = 'IN_PROGRESS' THEN 0 ELSE 1 END,
                  COALESCE(NULLIF(bp_created_at, ''), '') DESC,
                  rowid ASC
         LIMIT ?`,
      )
      .all(limit) as Array<{
      id: number
      wo_number: string
      customer: string
      unit_model: string
      serial_number: string
      job_description: string
      responsible_name: string
      bitrix_status: string
      workflow_status: string
      order_type: string
      bp_created_at: string
      synced_at: number
    }>

    const enriched: EnrichedMonitorWo[] = []
    for (const row of dbRows) {
      const ov = overrideMap.get(row.wo_number)
      const baseStatus = row.bitrix_status === 'IN_PROGRESS' ? 'ACTIVE' : 'CLOSED'
      const effectiveStatus = (ov?.manual_status || baseStatus).toUpperCase()
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) continue

      const manualMechanic = ov?.mechanic ? normalizeMechanicName(ov.mechanic) : ''
      const bitrixMechanic = row.responsible_name ? normalizeMechanicName(row.responsible_name) : ''
      const mechanic = manualMechanic || bitrixMechanic
      const mechanicSource: EnrichedMonitorWo['mechanic_source'] = manualMechanic
        ? 'MANUAL'
        : bitrixMechanic
          ? 'BITRIX'
          : ''

      const effectiveTypeOverride = ov?.type_wo || row.order_type || null
      const rule = getWoResolutionRule(row.wo_number, {
        overrideTypeWo: effectiveTypeOverride,
        catalog,
        prefixMap,
      })

      const createdFallback = new Date(row.synced_at || nowMs).toISOString().slice(0, 19).replace('T', ' ')
      const woDate = (row.bp_created_at || '').trim() || createdFallback
      const ageDays = calcAgeDays(woDate, nowMs)
      const { slaStatus, diffDays } = evaluateWoSla(ageDays, rule.maxDays, effectiveStatus)

      if (q) {
        const hay = [
          row.wo_number,
          row.customer,
          row.unit_model,
          row.serial_number,
          row.job_description,
          mechanic,
          row.workflow_status,
          rule.typeWo,
          rule.desc,
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) continue
      }

      enriched.push({
        id: row.id,
        wo_number: row.wo_number,
        customer: row.customer || '',
        unit_model: row.unit_model || '',
        serial_number: row.serial_number || '',
        job_description: row.job_description || '',
        status: effectiveStatus,
        st_status: baseStatus,
        manual_status: ov?.manual_status || '',
        workflow_status: row.workflow_status || '',
        order_type: row.order_type || '',
        created_at: createdFallback,
        wo_date: woDate,
        mechanic,
        mechanic_display: formatMechanicDisplay(mechanic),
        mechanic_source: mechanicSource,
        override_type_wo: ov?.type_wo || '',
        notes: ov?.notes || '',
        rule,
        age_days: ageDays,
        sla_status: slaStatus,
        diff_days: diffDays,
      })
    }

    let bpCookiesUpdatedAt: string | null =
      sessionMeta.updatedAt > 0 ? new Date(sessionMeta.updatedAt).toISOString() : null
    if (!bpCookiesUpdatedAt) {
      try {
        const stDb = openStDbReadOnly()
        try {
          bpCookiesUpdatedAt = getCandraUserFromSt(stDb)?.bp_cookies_updated_at || null
        } finally {
          stDb.close()
        }
      } catch {}
    }

    return {
      owner: TARGET_USER_NAME,
      source,
      lastSyncedAt: stats.lastSyncedAt,
      bpCookiesUpdatedAt,
      syncWarning,
      mechanics: getAvailableMechanics(),
      catalog,
      prefixMap,
      workOrders: enriched,
    }
  }

  // Fallback: Arsip Lengkap ST (../ST/data.sqlite)
  const mechanics = getAvailableMechanics()
  const db = openStDbReadOnly()
  try {
    const user = getCandraUserFromSt(db)
    if (!user) {
      throw new Error(`User ${TARGET_USER_NAME} tidak ditemukan di database ST`)
    }

    const syncRow = db
      .prepare('SELECT MAX(created_at) AS last_created, MAX(detail_checked_at) AS last_detail FROM work_orders WHERE user_id = ?')
      .get(user.id) as { last_created: string | null; last_detail: string | null } | undefined

    const lastSyncedAt =
      [syncRow?.last_created, syncRow?.last_detail].filter(Boolean).sort().pop() || null

    const stHintMap = buildStMechanicHintMap(db, user.id)

    const rows = db
      .prepare(
        `SELECT id, wo_number, customer, unit_model, serial_number, job_description, status, created_at, bp_created_at
         FROM work_orders
         WHERE user_id = ? AND wo_number != 'Worktime'
         ORDER BY COALESCE(NULLIF(bp_created_at, ''), created_at) DESC, id DESC
         LIMIT ?`,
      )
      .all(user.id, limit) as Array<{
      id: number
      wo_number: string
      customer: string | null
      unit_model: string | null
      serial_number: string | null
      job_description: string | null
      status: string
      created_at: string
      bp_created_at: string | null
    }>

    const enriched: EnrichedMonitorWo[] = []
    for (const row of rows) {
      const ov = overrideMap.get(row.wo_number)
      const effectiveStatus = (ov?.manual_status || row.status || 'ACTIVE').toUpperCase()
      if (statusFilter !== 'ALL' && effectiveStatus !== statusFilter) continue

      const manualMechanic = ov?.mechanic ? normalizeMechanicName(ov.mechanic) : ''
      const hintMechanic = stHintMap.get(row.wo_number) || ''
      const mechanic = manualMechanic || hintMechanic
      const mechanicSource: EnrichedMonitorWo['mechanic_source'] = manualMechanic
        ? 'MANUAL'
        : hintMechanic
          ? 'ST_PLAN'
          : ''

      const rule = getWoResolutionRule(row.wo_number, {
        overrideTypeWo: ov?.type_wo || null,
        catalog,
        prefixMap,
      })

      const woDate = (row.bp_created_at || '').trim() || row.created_at
      const ageDays = calcAgeDays(woDate, nowMs)
      const { slaStatus, diffDays } = evaluateWoSla(ageDays, rule.maxDays, effectiveStatus)

      if (q) {
        const hay = [
          row.wo_number,
          row.customer || '',
          row.unit_model || '',
          row.serial_number || '',
          row.job_description || '',
          mechanic,
          rule.typeWo,
          rule.desc,
        ]
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) continue
      }

      enriched.push({
        id: row.id,
        wo_number: row.wo_number,
        customer: row.customer || '',
        unit_model: row.unit_model || '',
        serial_number: row.serial_number || '',
        job_description: row.job_description || '',
        status: effectiveStatus,
        st_status: (row.status || 'ACTIVE').toUpperCase(),
        manual_status: ov?.manual_status || '',
        workflow_status: '',
        order_type: '',
        created_at: row.created_at,
        wo_date: woDate,
        mechanic,
        mechanic_display: formatMechanicDisplay(mechanic),
        mechanic_source: mechanicSource,
        override_type_wo: ov?.type_wo || '',
        notes: ov?.notes || '',
        rule,
        age_days: ageDays,
        sla_status: slaStatus,
        diff_days: diffDays,
      })
    }

    return {
      owner: user.fullname,
      source,
      lastSyncedAt,
      bpCookiesUpdatedAt: user.bp_cookies_updated_at || null,
      mechanics,
      catalog,
      prefixMap,
      workOrders: enriched,
    }
  } finally {
    db.close()
  }
}

export function getWoWaDigestConfig(): WoWaDigestConfig {
  ensureMonitorWoSeeded()
  const row = sysDb.prepare("SELECT * FROM wo_wa_digest_config WHERE id = 'default'").get() as any
  return {
    id: 'default',
    enabled: Boolean(row?.enabled),
    sendTime: row?.send_time || '08:00',
    targetPhone: row?.target_phone || '082189682825',
    targetName: row?.target_name || 'Rohim',
    scope: row?.scope === 'ALL' ? 'ALL' : 'PILOT_3',
    slaFilter: row?.sla_filter === 'OVERDUE_WARNING' ? 'OVERDUE_WARNING' : 'ACTIVE_ALL',
    workdaysOnly: row?.workdays_only !== undefined ? Boolean(row.workdays_only) : true,
    lastSentDate: row?.last_sent_date || '',
    lastSentAt: Number(row?.last_sent_at || 0),
    lastStatus: row?.last_status || '',
  }
}

export function saveWoWaDigestConfig(patch: Partial<WoWaDigestConfig>): WoWaDigestConfig {
  const prev = getWoWaDigestConfig()
  const next: WoWaDigestConfig = {
    ...prev,
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : prev.enabled,
    sendTime: patch.sendTime && /^\d{2}:\d{2}$/.test(patch.sendTime) ? patch.sendTime : prev.sendTime,
    targetPhone: patch.targetPhone !== undefined ? patch.targetPhone.trim() : prev.targetPhone,
    targetName: patch.targetName !== undefined ? patch.targetName.trim() : prev.targetName,
    scope: patch.scope === 'ALL' ? 'ALL' : patch.scope === 'PILOT_3' ? 'PILOT_3' : prev.scope,
    slaFilter:
      patch.slaFilter === 'OVERDUE_WARNING'
        ? 'OVERDUE_WARNING'
        : patch.slaFilter === 'ACTIVE_ALL'
          ? 'ACTIVE_ALL'
          : prev.slaFilter,
    workdaysOnly: patch.workdaysOnly !== undefined ? Boolean(patch.workdaysOnly) : prev.workdaysOnly,
  }

  withBusyRetry(() => {
    sysDb
      .prepare(
        `UPDATE wo_wa_digest_config
         SET enabled = ?, send_time = ?, target_phone = ?, target_name = ?, scope = ?, sla_filter = ?, workdays_only = ?, updated_at = ?
         WHERE id = 'default'`,
      )
      .run(
        next.enabled ? 1 : 0,
        next.sendTime,
        next.targetPhone,
        next.targetName,
        next.scope,
        next.slaFilter,
        next.workdaysOnly ? 1 : 0,
        Date.now(),
      )
  })
  return getWoWaDigestConfig()
}

function getWibClock(now = new Date()): { ymd: string; hm: string; weekday: number; label: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(now)

  const get = (type: string) => parts.find((p) => p.type === type)?.value || ''
  const ymd = `${get('year')}-${get('month')}-${get('day')}`
  const hour = get('hour') === '24' ? '00' : get('hour')
  const hm = `${hour}:${get('minute')}`
  const wdStr = get('weekday').toLowerCase()
  const weekdayMap: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
  const weekday = weekdayMap[wdStr.slice(0, 3)] ?? 1
  const label = `${get('day')}/${get('month')}/${get('year')}`
  return { ymd, hm, weekday, label }
}

export async function buildWoWaDigestMessage(opts?: {
  scope?: 'PILOT_3' | 'ALL'
  slaFilter?: 'OVERDUE_WARNING' | 'ACTIVE_ALL'
}): Promise<{
  text: string
  totalActive: number
  overdueCount: number
  warningCount: number
  okCount: number
  includedCount: number
}> {
  const cfg = getWoWaDigestConfig()
  const scope = opts?.scope || cfg.scope
  const slaFilter = opts?.slaFilter || cfg.slaFilter

  const dataset = await getMonitorWoDataset({ source: 'BITRIX_LISTS', status: 'ACTIVE', limit: 5000 })
  const wib = getWibClock()

  let scoped = dataset.workOrders
  if (scope === 'PILOT_3') {
    scoped = scoped.filter((w) => PILOT_SET.has(w.mechanic))
  }

  let overdueCount = 0
  let warningCount = 0
  let okCount = 0
  for (const w of scoped) {
    if (w.sla_status === 'OVERDUE') overdueCount++
    else if (w.sla_status === 'WARNING') warningCount++
    else if (w.sla_status === 'OK') okCount++
  }

  let list = scoped
  if (slaFilter === 'OVERDUE_WARNING') {
    list = list.filter((w) => w.sla_status === 'OVERDUE' || w.sla_status === 'WARNING')
  }

  // Prioritaskan yang paling overdue/mendesak
  list = [...list].sort((a, b) => a.diff_days - b.diff_days)

  const lines: string[] = [
    `*WO In Progress — ${wib.label}*`,
  ]

  if (list.length === 0) {
    lines.push('')
    lines.push('Tidak ada WO aktif.')
  } else {
    const grouped = new Map<string, EnrichedMonitorWo[]>()
    for (const wo of list) {
      const key = wo.mechanic_display || 'Belum Di-assign'
      if (!grouped.has(key)) grouped.set(key, [])
      grouped.get(key)!.push(wo)
    }

    const MAX_CHARS = 3800
    let truncated = false

    for (const [mechName, items] of grouped.entries()) {
      lines.push('')
      lines.push(`*${mechName}* (${items.length})`)

      for (const wo of items) {
        const line = `- ${wo.wo_number}`
        if (lines.join('\n').length + line.length > MAX_CHARS) {
          truncated = true
          break
        }
        lines.push(line)
      }
      if (truncated) break
    }
    if (truncated) {
      lines.push('')
      lines.push('_(Daftar dipotong karena batas panjang pesan)_')
    }
  }

  return {
    text: lines.join('\n'),
    totalActive: scoped.length,
    overdueCount,
    warningCount,
    okCount,
    includedCount: list.length,
  }
}

let digestInFlight = false

export async function dispatchWoWaDigest(options?: {
  force?: boolean
  dryRun?: boolean
  targetPhoneOverride?: string
}): Promise<{
  ok: boolean
  skipped?: boolean
  reason?: string
  dryRun?: boolean
  preview?: string
  totalActive?: number
  includedCount?: number
  messageId?: string
  error?: string
}> {
  if (digestInFlight) {
    return { ok: false, skipped: true, reason: 'Digest sedang diproses' }
  }
  digestInFlight = true
  try {
    const cfg = getWoWaDigestConfig()
    const wib = getWibClock()

    if (!options?.force && !options?.dryRun) {
      if (!cfg.enabled) {
        return { ok: true, skipped: true, reason: 'Digest WA Monitor WO nonaktif' }
      }
      if (cfg.workdaysOnly && (wib.weekday === 0 || wib.weekday === 6)) {
        return { ok: true, skipped: true, reason: 'Hari libur (Sabtu/Minggu)' }
      }
      if (cfg.lastSentDate === wib.ymd) {
        return { ok: true, skipped: true, reason: `Sudah terkirim hari ini (${wib.ymd})` }
      }
      if (wib.hm < cfg.sendTime) {
        return { ok: true, skipped: true, reason: `Belum memasuki jam kirim (${wib.hm} < ${cfg.sendTime} WIB)` }
      }
    }

    if (!options?.dryRun) {
      // Refresh daftar In Progress langsung dari Bitrix sebelum mengirim digest pagi
      await syncBitrixListsWorkOrders({ maxDetailFetch: 100, includeCompletedPages: 1 }).catch(() => {})
    }

    const built = await buildWoWaDigestMessage()
    if (options?.dryRun) {
      return {
        ok: true,
        dryRun: true,
        preview: built.text,
        totalActive: built.totalActive,
        includedCount: built.includedCount,
      }
    }

    const targetPhone = (options?.targetPhoneOverride || cfg.targetPhone || '').trim()
    if (!targetPhone) {
      return { ok: false, error: 'Nomor WA tujuan belum diisi' }
    }

    const res = await sendTextMessage(
      targetPhone,
      built.text,
      `Monitor WO Digest (${wib.label})`,
      `wo_digest_${wib.ymd}`,
      'PLB',
    )

    if (!options?.targetPhoneOverride) {
      withBusyRetry(() => {
        sysDb
          .prepare(
            `UPDATE wo_wa_digest_config
             SET last_sent_date = CASE WHEN ? = 1 THEN ? ELSE last_sent_date END,
                 last_sent_at = CASE WHEN ? = 1 THEN ? ELSE last_sent_at END,
                 last_status = ?,
                 updated_at = ?
             WHERE id = 'default'`,
          )
          .run(
            res.ok ? 1 : 0,
            wib.ymd,
            res.ok ? 1 : 0,
            Date.now(),
            res.ok ? `Terkirim (${built.includedCount} WO) ${wib.hm} WIB` : `Gagal: ${res.error || 'unknown'}`,
            Date.now(),
          )
      })
    }

    return {
      ok: res.ok,
      messageId: res.messageId,
      error: res.error,
      totalActive: built.totalActive,
      includedCount: built.includedCount,
      preview: built.text,
    }
  } finally {
    digestInFlight = false
  }
}

let woDigestSchedulerTimer: ReturnType<typeof setInterval> | null = null

export function startWoDigestScheduler(): void {
  ensureMonitorWoSeeded()
  if (woDigestSchedulerTimer) return
  woDigestSchedulerTimer = setInterval(() => {
    dispatchWoWaDigest({ force: false, dryRun: false }).catch((err) => {
      console.warn('[WO-WA-DIGEST] Scheduler error:', err?.message || err)
    })
  }, 60 * 1000)
  woDigestSchedulerTimer.unref?.()
  console.info('[WO-WA-DIGEST] Scheduler pagi (WIB) aktif')
}

export function stopWoDigestScheduler(): void {
  if (woDigestSchedulerTimer) {
    clearInterval(woDigestSchedulerTimer)
    woDigestSchedulerTimer = null
  }
}

const BITRIX_WO_SYNC_INTERVAL_MS = 5 * 60 * 1000
let bitrixWoSyncTimer: ReturnType<typeof setInterval> | null = null
let bitrixWoStartupTimer: ReturnType<typeof setTimeout> | null = null
let bitrixWoSyncCallback: (() => void) | null = null
let lastBgSyncAttemptAt = 0

function isBitrixCacheStale(lastSyncedAt: string | null, maxAgeMs = BITRIX_WO_SYNC_INTERVAL_MS): boolean {
  if (!lastSyncedAt) return true
  const ts = Date.parse(lastSyncedAt)
  return !Number.isFinite(ts) || Date.now() - ts >= maxAgeMs
}

function triggerBackgroundBitrixWoSync(): void {
  const now = Date.now()
  if (now - lastBgSyncAttemptAt < 60 * 1000) return
  lastBgSyncAttemptAt = now
  syncBitrixListsWorkOrders({ maxDetailFetch: 120, includeCompletedPages: 2 })
    .then((res) => {
      if (res.ok) {
        bitrixWoSyncCallback?.()
      } else if (res.error) {
        console.warn('[MONITOR-WO-SYNC] Sync Bitrix gagal:', res.error)
      }
    })
    .catch((err) => {
      console.warn('[MONITOR-WO-SYNC] Sync Bitrix error:', err?.message || err)
    })
}

export function startBitrixWoSyncScheduler(
  intervalMs = BITRIX_WO_SYNC_INTERVAL_MS,
  onSynced?: () => void,
): void {
  if (onSynced) bitrixWoSyncCallback = onSynced
  if (bitrixWoSyncTimer) return

  bitrixWoStartupTimer = setTimeout(() => {
    const stats = getBitrixCacheStats()
    if (stats.total === 0 || isBitrixCacheStale(stats.lastSyncedAt, intervalMs)) {
      triggerBackgroundBitrixWoSync()
    }
  }, 10_000)
  bitrixWoStartupTimer.unref?.()

  bitrixWoSyncTimer = setInterval(() => {
    lastBgSyncAttemptAt = 0
    triggerBackgroundBitrixWoSync()
  }, intervalMs)
  bitrixWoSyncTimer.unref?.()
  console.info(`[MONITOR-WO-SYNC] Scheduler Bitrix aktif (interval: ${Math.round(intervalMs / 60000)} menit)`)
}

export function stopBitrixWoSyncScheduler(): void {
  if (bitrixWoStartupTimer) {
    clearTimeout(bitrixWoStartupTimer)
    bitrixWoStartupTimer = null
  }
  if (bitrixWoSyncTimer) {
    clearInterval(bitrixWoSyncTimer)
    bitrixWoSyncTimer = null
  }
}
