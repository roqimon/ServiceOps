import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { sysDb, withBusyRetry } from './db.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const ST_DB_PATH = process.env.ST_DB_PATH || path.resolve(projectRoot, '../ST/data.sqlite')

export const BITRIX_BASE_URL = 'https://apps.binapertiwi.co.id'
export const DEFAULT_BITRIX_ACCOUNT = 'CANDRA KUSUMA'
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'

export interface BitrixSessionStatus {
  active: boolean
  accountKey: string
  username: string
  hasStCredentials: boolean
  updatedAt: number
  lastVerifiedAt: number
  lastError: string
}

export function isBitrixLoginHtml(html: string): boolean {
  return html.includes('USER_LOGIN') && html.includes('USER_PASSWORD') && html.includes('form_auth')
}

export function extractSetCookies(headers: Headers): string {
  const anyHdrs = headers as Headers & { getSetCookie?: () => string[] }
  let rawList: string[] = []
  if (typeof anyHdrs.getSetCookie === 'function') {
    rawList = anyHdrs.getSetCookie()
  } else {
    const combined = headers.get('set-cookie')
    if (combined) rawList = combined.split(/,(?=[^;]+=[^;]+)/g)
  }
  return rawList
    .map((line) => line.split(';')[0].trim())
    .filter((kv) => kv.includes('='))
    .join('; ')
}

export function mergeCookies(oldCookies: string, newCookies: string): string {
  const map = new Map<string, string>()
  const skipAttrs = new Set(['expires', 'max-age', 'path', 'domain', 'samesite', 'secure', 'httponly'])
  for (const source of [oldCookies, newCookies]) {
    if (!source) continue
    for (const part of source.split(';')) {
      const idx = part.indexOf('=')
      if (idx <= 0) continue
      const k = part.slice(0, idx).trim()
      const v = part.slice(idx + 1).trim()
      if (!k || !v || /\s/.test(k) || skipAttrs.has(k.toLowerCase()) || v.toLowerCase() === 'deleted') {
        continue
      }
      map.set(k, v)
    }
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ')
}

function readStAccountInfo(accountKey = DEFAULT_BITRIX_ACCOUNT): {
  bpLogin: string
  bpPassword: string
  bpCookies: string
  updatedAtMs: number
} | null {
  try {
    const db = new DatabaseSync(ST_DB_PATH, { readOnly: true })
    try {
      const row = db
        .prepare(
          'SELECT bp_login, bp_password, bp_cookies, bp_cookies_updated_at FROM users WHERE UPPER(fullname) = ? LIMIT 1',
        )
        .get(accountKey.toUpperCase()) as
        | {
            bp_login: string | null
            bp_password: string | null
            bp_cookies: string | null
            bp_cookies_updated_at: string | null
          }
        | undefined
      if (!row) return null
      const parsedTime = row.bp_cookies_updated_at ? Date.parse(row.bp_cookies_updated_at.replace(' ', 'T') + 'Z') : 0
      return {
        bpLogin: (row.bp_login || '').trim(),
        bpPassword: row.bp_password || '',
        bpCookies: (row.bp_cookies || '').trim(),
        updatedAtMs: Number.isFinite(parsedTime) ? parsedTime : 0,
      }
    } finally {
      db.close()
    }
  } catch {
    return null
  }
}

function getStoredSession(accountKey = DEFAULT_BITRIX_ACCOUNT): {
  username: string
  cookies: string
  updatedAt: number
  lastVerifiedAt: number
  lastError: string
} | null {
  const row = sysDb
    .prepare(
      'SELECT username, cookies, updated_at, last_verified_at, last_error FROM bitrix_sessions WHERE account_key = ? LIMIT 1',
    )
    .get(accountKey) as
    | {
        username: string
        cookies: string
        updated_at: number
        last_verified_at: number
        last_error: string
      }
    | undefined
  if (!row) return null
  return {
    username: row.username || '',
    cookies: row.cookies || '',
    updatedAt: row.updated_at || 0,
    lastVerifiedAt: row.last_verified_at || 0,
    lastError: row.last_error || '',
  }
}

function saveStoredSession(
  accountKey: string,
  patch: { username?: string; cookies?: string; updatedAt?: number; lastVerifiedAt?: number; lastError?: string },
): void {
  const existing = getStoredSession(accountKey)
  const now = Date.now()
  withBusyRetry(() => {
    sysDb
      .prepare(
        `INSERT INTO bitrix_sessions (account_key, username, cookies, updated_at, last_verified_at, last_error)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(account_key) DO UPDATE SET
           username = excluded.username,
           cookies = excluded.cookies,
           updated_at = excluded.updated_at,
           last_verified_at = excluded.last_verified_at,
           last_error = excluded.last_error`,
      )
      .run(
        accountKey,
        patch.username ?? existing?.username ?? '',
        patch.cookies ?? existing?.cookies ?? '',
        patch.updatedAt ?? existing?.updatedAt ?? now,
        patch.lastVerifiedAt ?? existing?.lastVerifiedAt ?? 0,
        patch.lastError ?? existing?.lastError ?? '',
      )
  })
}

export function getStoredBitrixSessionMeta(accountKey = DEFAULT_BITRIX_ACCOUNT): {
  username: string
  hasCookies: boolean
  updatedAt: number
  lastVerifiedAt: number
  lastError: string
} {
  const stored = getStoredSession(accountKey)
  const st = readStAccountInfo(accountKey)
  const updatedAt = Math.max(stored?.updatedAt || 0, st?.updatedAtMs || 0)
  return {
    username: stored?.username || st?.bpLogin || '',
    hasCookies: Boolean(stored?.cookies || st?.bpCookies),
    updatedAt,
    lastVerifiedAt: stored?.lastVerifiedAt || 0,
    lastError: stored?.lastError || '',
  }
}

export function getActiveBitrixCookie(accountKey = DEFAULT_BITRIX_ACCOUNT): string {
  const stored = getStoredSession(accountKey)
  const st = readStAccountInfo(accountKey)

  if (stored?.cookies && st?.bpCookies && st.updatedAtMs > stored.updatedAt) {
    const merged = mergeCookies(stored.cookies, st.bpCookies)
    saveStoredSession(accountKey, {
      username: stored.username || st.bpLogin,
      cookies: merged,
      updatedAt: st.updatedAtMs,
    })
    return merged
  }

  if (stored?.cookies) return stored.cookies

  if (st?.bpCookies) {
    saveStoredSession(accountKey, {
      username: st.bpLogin,
      cookies: st.bpCookies,
      updatedAt: st.updatedAtMs || Date.now(),
    })
    return st.bpCookies
  }

  return ''
}

let reloginPromise: Promise<string> | null = null

/**
 * Login ke portal Bitrix Bina Pertiwi dengan USER_REMEMBER=Y agar cookie tahan lama.
 */
export async function reloginBitrix(options?: {
  accountKey?: string
  username?: string
  password?: string
}): Promise<{ ok: boolean; cookies: string; username: string; error?: string }> {
  const accountKey = options?.accountKey || DEFAULT_BITRIX_ACCOUNT
  if (reloginPromise) {
    const cookies = await reloginPromise
    return { ok: Boolean(cookies), cookies, username: options?.username || '' }
  }

  const st = readStAccountInfo(accountKey)
  const username = (options?.username || st?.bpLogin || '').trim()
  const password = options?.password || st?.bpPassword || ''

  if (!username || !password) {
    const msg = 'Kredensial Bitrix tidak tersedia. Masukkan Username & Password untuk login ulang.'
    saveStoredSession(accountKey, { lastError: msg })
    return { ok: false, cookies: '', username, error: msg }
  }

  reloginPromise = (async () => {
    const targetUrl = `${BITRIX_BASE_URL}/customer_care/customer_form.php?id=0&method=insert`
    const initRes = await fetch(targetUrl, {
      headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' },
      signal: AbortSignal.timeout(15000),
    })
    let cookies = extractSetCookies(initRes.headers)
    const initHtml = await initRes.text()
    const sessidMatch = initHtml.match(/'bitrix_sessid'\s*:\s*'([a-f0-9]+)'/)

    const body = new URLSearchParams()
    body.append('AUTH_FORM', 'Y')
    body.append('TYPE', 'AUTH')
    body.append('backurl', '/customer_care/customer_form.php?id=0&method=insert')
    body.append('USER_LOGIN', username)
    body.append('USER_PASSWORD', password)
    body.append('USER_REMEMBER', 'Y')
    if (sessidMatch?.[1]) body.append('sessid', sessidMatch[1])

    const loginRes = await fetch(`${BITRIX_BASE_URL}/customer_care/customer_form.php?login=yes&id=0&method=insert`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookies,
        Referer: targetUrl,
      },
      body: body.toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    })

    cookies = mergeCookies(cookies, extractSetCookies(loginRes.headers))

    const verifyRes = await fetch(targetUrl, {
      headers: { 'User-Agent': UA, Cookie: cookies },
      signal: AbortSignal.timeout(15000),
    })
    cookies = mergeCookies(cookies, extractSetCookies(verifyRes.headers))
    const verifyHtml = await verifyRes.text()

    if (isBitrixLoginHtml(verifyHtml)) {
      const errMsg = 'Login Bitrix ditolak (username/password salah atau perlu verifikasi).'
      saveStoredSession(accountKey, { username, lastError: errMsg })
      throw new Error(errMsg)
    }

    const now = Date.now()
    saveStoredSession(accountKey, {
      username,
      cookies,
      updatedAt: now,
      lastVerifiedAt: now,
      lastError: '',
    })
    return cookies
  })()

  try {
    const cookies = await reloginPromise
    return { ok: true, cookies, username }
  } catch (err: any) {
    return { ok: false, cookies: '', username, error: err?.message || 'Gagal login Bitrix' }
  } finally {
    reloginPromise = null
  }
}

/**
 * Fetch endpoint Bitrix dengan auto-merge Set-Cookie dan 1x auto-relogin saat sesi expired.
 */
export async function fetchBitrixWithAuth(
  urlPathOrFull: string,
  init: RequestInit = {},
  accountKey = DEFAULT_BITRIX_ACCOUNT,
): Promise<{ res: Response; text: string; cookies: string; reloggedIn: boolean }> {
  const fullUrl = urlPathOrFull.startsWith('http') ? urlPathOrFull : `${BITRIX_BASE_URL}${urlPathOrFull}`
  let cookies = getActiveBitrixCookie(accountKey)
  let reloggedIn = false

  if (!cookies) {
    const relog = await reloginBitrix({ accountKey })
    if (!relog.ok) {
      throw new Error(relog.error || 'Sesi Bitrix tidak tersedia')
    }
    cookies = relog.cookies
    reloggedIn = true
  }

  const doRequest = async (ck: string) => {
    const hdrs = new Headers(init.headers || {})
    if (!hdrs.has('User-Agent')) hdrs.set('User-Agent', UA)
    hdrs.set('Cookie', ck)
    const res = await fetch(fullUrl, {
      ...init,
      headers: hdrs,
      signal: init.signal || AbortSignal.timeout(20000),
    })
    const fresh = extractSetCookies(res.headers)
    const nextCookies = fresh ? mergeCookies(ck, fresh) : ck
    if (fresh) {
      saveStoredSession(accountKey, { cookies: nextCookies, updatedAt: Date.now() })
    }
    const text = await res.text()
    return { res, text, cookies: nextCookies }
  }

  let first = await doRequest(cookies)
  if (isBitrixLoginHtml(first.text)) {
    const relog = await reloginBitrix({ accountKey })
    if (!relog.ok) {
      throw new Error(relog.error || 'AUTH_EXPIRED')
    }
    reloggedIn = true
    first = await doRequest(relog.cookies)
    if (isBitrixLoginHtml(first.text)) {
      throw new Error('AUTH_EXPIRED: Gagal memperbarui sesi Bitrix')
    }
  }

  saveStoredSession(accountKey, { lastVerifiedAt: Date.now(), lastError: '' })
  return { ...first, reloggedIn }
}

export async function checkBitrixSessionStatus(accountKey = DEFAULT_BITRIX_ACCOUNT): Promise<BitrixSessionStatus> {
  const st = readStAccountInfo(accountKey)
  const storedBefore = getStoredSession(accountKey)
  const cookie = getActiveBitrixCookie(accountKey)

  if (!cookie && !st?.bpLogin) {
    return {
      active: false,
      accountKey,
      username: storedBefore?.username || '',
      hasStCredentials: false,
      updatedAt: storedBefore?.updatedAt || 0,
      lastVerifiedAt: storedBefore?.lastVerifiedAt || 0,
      lastError: 'Cookie belum tersedia',
    }
  }

  try {
    await fetchBitrixWithAuth('/customer_care/customer_form.php?id=0&method=insert', { method: 'GET' }, accountKey)
    const after = getStoredSession(accountKey)
    return {
      active: true,
      accountKey,
      username: after?.username || st?.bpLogin || '',
      hasStCredentials: Boolean(st?.bpLogin && st?.bpPassword),
      updatedAt: after?.updatedAt || 0,
      lastVerifiedAt: after?.lastVerifiedAt || Date.now(),
      lastError: '',
    }
  } catch (err: any) {
    const after = getStoredSession(accountKey)
    return {
      active: false,
      accountKey,
      username: after?.username || st?.bpLogin || '',
      hasStCredentials: Boolean(st?.bpLogin && st?.bpPassword),
      updatedAt: after?.updatedAt || 0,
      lastVerifiedAt: after?.lastVerifiedAt || 0,
      lastError: err?.message || 'Sesi Bitrix tidak aktif',
    }
  }
}

let keepAliveTimer: NodeJS.Timeout | null = null

export function startBitrixKeepAlive(intervalMs = 45 * 60 * 1000): void {
  if (keepAliveTimer) return
  keepAliveTimer = setInterval(() => {
    checkBitrixSessionStatus().catch(() => {})
  }, intervalMs)
  keepAliveTimer.unref?.()
}

export function stopBitrixKeepAlive(): void {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer)
    keepAliveTimer = null
  }
}
