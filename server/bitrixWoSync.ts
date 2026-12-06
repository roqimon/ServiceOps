import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { sysDb, withBusyRetry } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const ST_DB_PATH = process.env.ST_DB_PATH || path.resolve(projectRoot, '../ST/data.sqlite')
const BASE_URL = 'https://apps.binapertiwi.co.id'
const TARGET_USER_NAME = 'CANDRA KUSUMA'

export interface ParsedBitrixListRow {
  wo_number: string
  task_id: string
  detail_path: string
  customer_id: string
  customer: string
  job_description: string
  responsible_name: string
  workflow_status: string
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
}

function stripHtml(str: string): string {
  return decodeHtml(str).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

function cleanCustomer(raw: string): string {
  let val = stripHtml(raw)
  if (!val || val === '-' || val === '—' || /^\d+$/.test(val)) return ''
  val = val.replace(/^\d+\s*-\s*/, '').trim()
  return val
}

function getCandraCookieFromSt(): { cookie: string; updatedAt: string | null } {
  const db = new DatabaseSync(ST_DB_PATH, { readOnly: true })
  try {
    const row = db
      .prepare('SELECT bp_cookies, bp_cookies_updated_at FROM users WHERE UPPER(fullname) = ? LIMIT 1')
      .get(TARGET_USER_NAME) as { bp_cookies: string | null; bp_cookies_updated_at: string | null } | undefined
    return {
      cookie: row?.bp_cookies || '',
      updatedAt: row?.bp_cookies_updated_at || null,
    }
  } finally {
    db.close()
  }
}

function getStWoSeedMap(): Map<
  string,
  { unit_model: string; serial_number: string; bp_created_at: string; customer: string }
> {
  const map = new Map<string, { unit_model: string; serial_number: string; bp_created_at: string; customer: string }>()
  try {
    const db = new DatabaseSync(ST_DB_PATH, { readOnly: true })
    try {
      const user = db
        .prepare('SELECT id FROM users WHERE UPPER(fullname) = ? LIMIT 1')
        .get(TARGET_USER_NAME) as { id: number } | undefined
      if (!user) return map
      const rows = db
        .prepare(
          'SELECT wo_number, unit_model, serial_number, bp_created_at, customer FROM work_orders WHERE user_id = ?',
        )
        .all(user.id) as Array<{
        wo_number: string
        unit_model: string | null
        serial_number: string | null
        bp_created_at: string | null
        customer: string | null
      }>
      for (const r of rows) {
        map.set(r.wo_number, {
          unit_model: r.unit_model || '',
          serial_number: r.serial_number || '',
          bp_created_at: r.bp_created_at || '',
          customer: r.customer || '',
        })
      }
    } finally {
      db.close()
    }
  } catch {}
  return map
}

export function parseBitrixListsHtml(html: string): ParsedBitrixListRow[] {
  if (html.includes('USER_LOGIN') && html.includes('USER_PASSWORD') && html.includes('form_auth')) {
    throw new Error('AUTH_EXPIRED')
  }

  const headers = [...html.matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((m) => {
    const nameMatch = m[0].match(/data-name="([^"]*)"/i)
    const dataName = (nameMatch ? nameMatch[1] : '').toUpperCase().trim()
    const text = stripHtml(m[1]).toUpperCase()
    return { dataName, text }
  })

  const findIdx = (names: string[], fallback: number) => {
    const idx = headers.findIndex((h) => names.includes(h.dataName))
    return idx >= 0 ? idx : fallback
  }

  const titleIdx = findIdx(['TITLE'], 1)
  const custIdIdx = findIdx(['UF_ASIDCUSTOMER'], 2)
  const custNameIdx = findIdx(['UF_ASCUSTOMERNAME'], 3)
  const respIdx = findIdx(['RESPONSIBLE_NAME'], 6)
  const statusIdx = findIdx(['STATUS'], 7)

  const rowMatches = html.match(/<tr[^>]*class="[^"]*main-grid-row[^"]*"[\s\S]*?<\/tr>/gi) || []
  const items: ParsedBitrixListRow[] = []

  for (const row of rowMatches) {
    if (row.includes('template_0') || row.includes('hidden="true"')) continue

    const titleMatch =
      row.match(/<a[^>]*href="([^"]*)"[^>]*class="[^"]*task-title[^"]*"[^>]*>([\s\S]*?)<\/a>/i) ||
      row.match(/<a[^>]*class="[^"]*task-title[^"]*"[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i)
    if (!titleMatch) continue

    const detail_path = (titleMatch[1] || '').trim()
    const taskIdMatch = detail_path.match(/[?&]id=(\d+)/i)
    const task_id = taskIdMatch ? taskIdMatch[1] : ''

    const rawTitle = stripHtml(titleMatch[2])
    const dashParts = rawTitle.split(/\s*-\s*/)
    const wo_number = (dashParts[0] || '').trim()
    if (!wo_number || wo_number.length < 5) continue
    const job_description = dashParts.slice(1).join(' - ').trim() || 'Servis / Inspeksi Unit'

    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => stripHtml(m[1]))
    const customer_id = (cells[custIdIdx] || '').trim()
    const customer = cleanCustomer(cells[custNameIdx] || '')
    const responsible_name = (cells[respIdx] || '').trim().toUpperCase()
    const workflow_status = (cells[statusIdx] || '').trim()

    // Fallback check title cell if customer missing
    if (!cells[titleIdx]) continue

    items.push({
      wo_number,
      task_id,
      detail_path,
      customer_id,
      customer,
      job_description,
      responsible_name,
      workflow_status,
    })
  }

  return items
}

export function parseBitrixWoDetailHtml(html: string): {
  unit_model: string
  serial_number: string
  customer: string
  order_type: string
  bp_created_at: string
} {
  if (html.includes('USER_LOGIN') && html.includes('USER_PASSWORD') && html.includes('form_auth')) {
    throw new Error('AUTH_EXPIRED')
  }

  const out = {
    unit_model: '',
    serial_number: '',
    customer: '',
    order_type: '',
    bp_created_at: '',
  }

  const rowMatches = [
    ...html.matchAll(
      /<tr[^>]*>[\s\S]*?<td[^>]*class="[^"]*task-detail-property-name[^"]*"[^>]*>([\s\S]*?)<\/td>[\s\S]*?<td[^>]*class="[^"]*task-detail-property-value[^"]*"[^>]*>([\s\S]*?)<\/td>[\s\S]*?<\/tr>/gi,
    ),
  ]

  for (const m of rowMatches) {
    const label = stripHtml(m[1]).toLowerCase()
    const val = stripHtml(m[2])
    if (!val || val === '-') continue

    if (label === 'material') {
      out.unit_model = val.split('/')[0].trim()
    } else if (label === 'serial number') {
      out.serial_number = val
    } else if (label === 'customer name' || label === 'customer' || label === 'nama customer') {
      out.customer = cleanCustomer(val)
    } else if (label === 'order type' || label === 'type wo') {
      out.order_type = val.toUpperCase().trim()
    }
  }

  const tcMatch =
    html.match(/(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})[\s\S]{0,200}?Task\s+created/i) ||
    html.match(/Task\s+created[\s\S]{0,120}?(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})/i) ||
    html.match(/Created\s*(?:on)?:?[\s\S]{0,120}?(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}:\d{2}:\d{2})/i)

  if (tcMatch) {
    const [, dd, mm, yyyy, hhmmss] = tcMatch
    out.bp_created_at = `${yyyy}-${mm}-${dd} ${hhmmss}`
  }

  return out
}

async function fetchBitrixPage(url: string, cookie: string, timeoutMs = 15000): Promise<string> {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
      Cookie: cookie,
      Referer: `${BASE_URL}/workorder/lists.php`,
    },
    signal: AbortSignal.timeout(timeoutMs),
  })
  return res.text()
}

let syncPromise: Promise<{
  ok: boolean
  inProgressCount: number
  completedCount: number
  detailsFetched: number
  authExpired?: boolean
  error?: string
  syncedAt: number
}> | null = null

export async function syncBitrixListsWorkOrders(options?: {
  maxDetailFetch?: number
  includeCompletedPages?: number
}): Promise<{
  ok: boolean
  inProgressCount: number
  completedCount: number
  detailsFetched: number
  authExpired?: boolean
  error?: string
  syncedAt: number
}> {
  if (syncPromise) return syncPromise

  syncPromise = (async () => {
    const now = Date.now()
    const { cookie } = getCandraCookieFromSt()
    if (!cookie) {
      return {
        ok: false,
        inProgressCount: 0,
        completedCount: 0,
        detailsFetched: 0,
        authExpired: true,
        error: 'Cookie Bitrix Candra Kusuma belum tersedia di database ST. Lakukan Sync di aplikasi ST terlebih dahulu.',
        syncedAt: now,
      }
    }

    try {
      // 1. Fetch semua halaman filter In Progress (STATUS[]=3)
      const inProgressMap = new Map<string, ParsedBitrixListRow>()
      let inProgressComplete = true
      for (let p = 1; p <= 10; p++) {
        const html = await fetchBitrixPage(
          `${BASE_URL}/workorder/lists.php?apply_filter=Y&STATUS%5B%5D=3&PAGEN_1=${p}`,
          cookie,
        )
        const parsed = parseBitrixListsHtml(html)
        for (const item of parsed) {
          if (!inProgressMap.has(item.wo_number)) {
            inProgressMap.set(item.wo_number, item)
          }
        }
        if (parsed.length < 100) break
        if (p === 10) inProgressComplete = false
      }

      // 2. Fetch halaman Completed terbaru (STATUS[]=5) untuk tab WO Close
      const completedMap = new Map<string, ParsedBitrixListRow>()
      const maxCompPages = Math.max(1, Math.min(3, options?.includeCompletedPages ?? 2))
      for (let p = 1; p <= maxCompPages; p++) {
        const html = await fetchBitrixPage(
          `${BASE_URL}/workorder/lists.php?apply_filter=Y&STATUS%5B%5D=5&PAGEN_1=${p}`,
          cookie,
        )
        const parsed = parseBitrixListsHtml(html)
        for (const item of parsed) {
          if (!inProgressMap.has(item.wo_number) && !completedMap.has(item.wo_number)) {
            completedMap.set(item.wo_number, item)
          }
        }
        if (parsed.length < 100) break
      }

      // 3. Upsert ke bitrix_wo_cache (gabungkan seed dari ST DB jika sudah ada)
      const stSeedMap = getStWoSeedMap()
      withBusyRetry(() => {
        const upsertStmt = sysDb.prepare(`
          INSERT INTO bitrix_wo_cache (
            wo_number, task_id, detail_path, customer, customer_id, unit_model, serial_number,
            job_description, responsible_name, bitrix_status, workflow_status, order_type, bp_created_at,
            detail_fetched_at, synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
          ON CONFLICT(wo_number) DO UPDATE SET
            task_id = CASE WHEN excluded.task_id != '' THEN excluded.task_id ELSE bitrix_wo_cache.task_id END,
            detail_path = CASE WHEN excluded.detail_path != '' THEN excluded.detail_path ELSE bitrix_wo_cache.detail_path END,
            customer = CASE WHEN excluded.customer != '' THEN excluded.customer ELSE bitrix_wo_cache.customer END,
            customer_id = CASE WHEN excluded.customer_id != '' THEN excluded.customer_id ELSE bitrix_wo_cache.customer_id END,
            unit_model = CASE WHEN bitrix_wo_cache.unit_model = '' AND excluded.unit_model != '' THEN excluded.unit_model ELSE bitrix_wo_cache.unit_model END,
            serial_number = CASE WHEN bitrix_wo_cache.serial_number = '' AND excluded.serial_number != '' THEN excluded.serial_number ELSE bitrix_wo_cache.serial_number END,
            job_description = CASE WHEN excluded.job_description != '' THEN excluded.job_description ELSE bitrix_wo_cache.job_description END,
            responsible_name = CASE WHEN excluded.responsible_name != '' THEN excluded.responsible_name ELSE bitrix_wo_cache.responsible_name END,
            bitrix_status = excluded.bitrix_status,
            workflow_status = excluded.workflow_status,
            bp_created_at = CASE WHEN bitrix_wo_cache.bp_created_at = '' AND excluded.bp_created_at != '' THEN excluded.bp_created_at ELSE bitrix_wo_cache.bp_created_at END,
            synced_at = excluded.synced_at
        `)

        for (const item of inProgressMap.values()) {
          const seed = stSeedMap.get(item.wo_number)
          upsertStmt.run(
            item.wo_number,
            item.task_id,
            item.detail_path,
            item.customer || seed?.customer || '',
            item.customer_id,
            seed?.unit_model || '',
            seed?.serial_number || '',
            item.job_description,
            item.responsible_name,
            'IN_PROGRESS',
            item.workflow_status,
            '',
            seed?.bp_created_at || '',
            now,
          )
        }

        for (const item of completedMap.values()) {
          const seed = stSeedMap.get(item.wo_number)
          upsertStmt.run(
            item.wo_number,
            item.task_id,
            item.detail_path,
            item.customer || seed?.customer || '',
            item.customer_id,
            seed?.unit_model || '',
            seed?.serial_number || '',
            item.job_description,
            item.responsible_name,
            'COMPLETED',
            item.workflow_status,
            '',
            seed?.bp_created_at || '',
            now,
          )
        }

        // Jika WO sebelumnya IN_PROGRESS tapi sekarang hilang dari hasil penuh STATUS=3, tandai COMPLETED
        if (inProgressComplete && inProgressMap.size > 0) {
          const activeRows = sysDb
            .prepare("SELECT wo_number FROM bitrix_wo_cache WHERE bitrix_status = 'IN_PROGRESS'")
            .all() as Array<{ wo_number: string }>
          const markDone = sysDb.prepare(
            "UPDATE bitrix_wo_cache SET bitrix_status = 'COMPLETED', synced_at = ? WHERE wo_number = ?",
          )
          for (const r of activeRows) {
            if (!inProgressMap.has(r.wo_number)) {
              markDone.run(now, r.wo_number)
            }
          }
        }
      })

      // 4. Enrich detail (Order Type, Material, Serial Number, bp_created_at) untuk WO yang belum punya detail
      const maxDetails = Math.max(0, Math.min(250, options?.maxDetailFetch ?? 200))
      let detailsFetched = 0
      if (maxDetails > 0) {
        const pendingDetails = sysDb
          .prepare(
            `SELECT wo_number, detail_path
             FROM bitrix_wo_cache
             WHERE detail_path != ''
               AND (detail_fetched_at = 0 OR order_type = '' OR bp_created_at = '')
             ORDER BY CASE WHEN bitrix_status = 'IN_PROGRESS' THEN 0 ELSE 1 END, synced_at DESC
             LIMIT ?`,
          )
          .all(maxDetails) as Array<{ wo_number: string; detail_path: string }>

        if (pendingDetails.length > 0) {
          const workers = 8
          const results: Array<{
            wo_number: string
            unit_model: string
            serial_number: string
            customer: string
            order_type: string
            bp_created_at: string
          }> = []

          await Promise.all(
            Array.from({ length: Math.min(workers, pendingDetails.length) }, async (_, workerIdx) => {
              for (let i = workerIdx; i < pendingDetails.length; i += workers) {
                const target = pendingDetails[i]
                try {
                  const url = target.detail_path.startsWith('http')
                    ? target.detail_path
                    : `${BASE_URL}${target.detail_path}`
                  const dHtml = await fetchBitrixPage(url, cookie, 12000)
                  const parsed = parseBitrixWoDetailHtml(dHtml)
                  results.push({ wo_number: target.wo_number, ...parsed })
                } catch {
                  // Abaikan timeout per-item agar sync tetap lanjut
                }
              }
            }),
          )

          if (results.length > 0) {
            withBusyRetry(() => {
              const updStmt = sysDb.prepare(`
                UPDATE bitrix_wo_cache
                SET unit_model = CASE WHEN ? != '' THEN ? ELSE unit_model END,
                    serial_number = CASE WHEN ? != '' THEN ? ELSE serial_number END,
                    customer = CASE WHEN ? != '' THEN ? ELSE customer END,
                    order_type = CASE WHEN ? != '' THEN ? ELSE order_type END,
                    bp_created_at = CASE WHEN ? != '' THEN ? ELSE bp_created_at END,
                    detail_fetched_at = ?
                WHERE wo_number = ?
              `)
              const fetchedTs = Date.now()
              for (const r of results) {
                updStmt.run(
                  r.unit_model,
                  r.unit_model,
                  r.serial_number,
                  r.serial_number,
                  r.customer,
                  r.customer,
                  r.order_type,
                  r.order_type,
                  r.bp_created_at,
                  r.bp_created_at,
                  fetchedTs,
                  r.wo_number,
                )
              }
            })
            detailsFetched = results.length
          }
        }
      }

      return {
        ok: true,
        inProgressCount: inProgressMap.size,
        completedCount: completedMap.size,
        detailsFetched,
        syncedAt: now,
      }
    } catch (err: any) {
      const msg = String(err?.message || err)
      const isAuth = msg.includes('AUTH_EXPIRED')
      return {
        ok: false,
        inProgressCount: 0,
        completedCount: 0,
        detailsFetched: 0,
        authExpired: isAuth,
        error: isAuth
          ? 'Sesi login Bitrix di ST sudah kedaluwarsa. Buka aplikasi ST & klik Sync agar cookie diperbarui.'
          : msg,
        syncedAt: now,
      }
    } finally {
      syncPromise = null
    }
  })()

  return syncPromise
}

export function getBitrixCacheStats(): {
  total: number
  inProgress: number
  completed: number
  lastSyncedAt: string | null
} {
  try {
    const row = sysDb
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN bitrix_status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_prog,
                SUM(CASE WHEN bitrix_status = 'COMPLETED' THEN 1 ELSE 0 END) AS comp,
                MAX(synced_at) AS max_sync
         FROM bitrix_wo_cache`,
      )
      .get() as { total: number; in_prog: number; comp: number; max_sync: number | null } | undefined

    return {
      total: Number(row?.total || 0),
      inProgress: Number(row?.in_prog || 0),
      completed: Number(row?.comp || 0),
      lastSyncedAt: row?.max_sync ? new Date(row.max_sync).toISOString() : null,
    }
  } catch {
    return { total: 0, inProgress: 0, completed: 0, lastSyncedAt: null }
  }
}
