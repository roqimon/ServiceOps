import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState as baileysUseMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  type WASocket,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import QRCode from 'qrcode'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Boom } from '@hapi/boom'
import { getFonnteConfig, sendFonnteMessage } from './waFonnteService.ts'
import { handleIncomingWaMessage } from './waIncomingHandler.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

export interface WaHistoryItem {
  id: string
  timestamp: string
  recipientPhone: string
  recipientName?: string
  text: string
  status: 'sent' | 'failed'
  error?: string
  taskTitle?: string
  taskId?: string
  branchCode?: string
}

export type WaStatus = 'disconnected' | 'connecting' | 'qr' | 'connected'

export interface BranchSession {
  branchCode: string
  sessionDir: string
  historyFile: string
  dbFile: string
  sock: WASocket | null
  connectionStatus: WaStatus
  currentQR: string | null
  currentQRDataUrl: string | null
  qrTimestamp: number | null
  connectedPhone: string | null
  history: WaHistoryItem[]
  isConnecting: boolean
  reconnectTimer: NodeJS.Timeout | null
}

const sessions = new Map<string, BranchSession>()
let schedulerTimer: NodeJS.Timeout | null = null

// Pastikan direktori data utama tersedia
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true })
}

export function normalizeBranch(code?: string): string {
  const c = (code || '').trim().toUpperCase()
  return c || 'PLB'
}

export function getBranchSession(branchCodeInput?: string): BranchSession {
  const code = normalizeBranch(branchCodeInput)
  let sess = sessions.get(code)
  if (sess) return sess

  const sessionDir = path.resolve(dataDir, `wa_session_${code}`)
  const historyFile = path.resolve(dataDir, `wa_history_${code}.json`)
  const dbFile = path.resolve(dataDir, code === 'HO' ? 'db.json' : `db_${code}.json`)

  // Migrasi aman dari direktori lama (data/wa_session) khusus PLB jika ada
  if (code === 'PLB' && !fs.existsSync(sessionDir)) {
    const legacyDir = path.resolve(dataDir, 'wa_session')
    if (fs.existsSync(legacyDir)) {
      try {
        fs.cpSync(legacyDir, sessionDir, { recursive: true })
      } catch { /* ignore */ }
    }
  }

  // Migrasi riwayat lama untuk PLB jika file per-cabang belum ada
  let initialHistory: WaHistoryItem[] = []
  if (!fs.existsSync(historyFile) && code === 'PLB') {
    const legacyHistory = path.resolve(dataDir, 'wa_history.json')
    if (fs.existsSync(legacyHistory)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(legacyHistory, 'utf8'))
        if (Array.isArray(parsed)) initialHistory = parsed
      } catch { /* ignore */ }
    }
  } else if (fs.existsSync(historyFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(historyFile, 'utf8'))
      if (Array.isArray(parsed)) initialHistory = parsed
    } catch { /* ignore */ }
  }

  sess = {
    branchCode: code,
    sessionDir,
    historyFile,
    dbFile,
    sock: null,
    connectionStatus: 'disconnected',
    currentQR: null,
    currentQRDataUrl: null,
    qrTimestamp: null,
    connectedPhone: null,
    history: initialHistory,
    isConnecting: false,
    reconnectTimer: null,
  }

  sessions.set(code, sess)
  return sess
}

function saveBranchHistory(sess: BranchSession) {
  try {
    fs.writeFileSync(sess.historyFile, JSON.stringify(sess.history.slice(0, 150), null, 2), 'utf8')
  } catch (err) {
    console.error(`[WA-BOT-${sess.branchCode}] Gagal menyimpan history:`, err)
  }
}

export function cleanPhone(phone: string): string {
  let clean = (phone || '').replace(/\D/g, '')
  if (!clean) return ''
  if (clean.startsWith('00')) {
    clean = clean.slice(2)
  }
  if (clean.startsWith('620')) {
    clean = '62' + clean.slice(3)
  } else if (clean.startsWith('0')) {
    clean = '62' + clean.slice(1)
  } else if (clean.startsWith('8')) {
    clean = '62' + clean
  }
  return clean
}

function fmtDMY(isoStr?: string): string {
  if (!isoStr) return '-'
  const parts = isoStr.split('-')
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return isoStr
}

export function getWaBotStatus(branchCodeInput?: string) {
  const sess = getBranchSession(branchCodeInput)
  return {
    branchCode: sess.branchCode,
    status: sess.connectionStatus,
    qrDataUrl: sess.currentQRDataUrl,
    connectedPhone: sess.connectedPhone,
    historyCount: sess.history.length,
    lastActivity: sess.history[0]?.timestamp || null,
    qrTimestamp: sess.qrTimestamp || null,
  }
}

export function getWaBotHistory(branchCodeInput?: string) {
  const sess = getBranchSession(branchCodeInput)
  return sess.history
}

export function clearWaBotHistory(branchCodeInput?: string): boolean {
  const sess = getBranchSession(branchCodeInput)
  sess.history = []
  saveBranchHistory(sess)
  console.log(`[WA-BOT-${sess.branchCode}] 🗑️ Riwayat pesan berhasil dibersihkan.`)
  return true
}

export async function initWaBot(
  force = false,
  branchCodeInput?: string,
): Promise<{
  ok: boolean
  status: WaStatus
  message?: string
  branchCode?: string
  qrDataUrl?: string | null
  connectedPhone?: string | null
  qrTimestamp?: number | null
}> {
  const sess = getBranchSession(branchCodeInput)
  const code = sess.branchCode

  if (sess.isConnecting && !force) {
    return {
      ok: true,
      status: sess.connectionStatus,
      qrDataUrl: sess.currentQRDataUrl,
      connectedPhone: sess.connectedPhone,
      qrTimestamp: sess.qrTimestamp,
      message: `Sedang menghubungkan bot WhatsApp ${code}...`,
      branchCode: code,
    }
  }
  if (sess.connectionStatus === 'connected' && sess.sock && !force) {
    return {
      ok: true,
      status: sess.connectionStatus,
      qrDataUrl: null,
      connectedPhone: sess.connectedPhone,
      message: `Bot WhatsApp ${code} sudah terhubung`,
      branchCode: code,
    }
  }

  // Jika force === true, hentikan reconnect timer dan matikan socket lama
  if (sess.reconnectTimer) {
    clearTimeout(sess.reconnectTimer)
    sess.reconnectTimer = null
  }

  if (sess.sock) {
    try {
      sess.sock.ev.removeAllListeners('connection.update')
      sess.sock.ev.removeAllListeners('creds.update')
      sess.sock.ev.removeAllListeners('messages.upsert')
      sess.sock.end(undefined)
    } catch {}
    sess.sock = null
  }

  // Jika force refresh dan status belum terhubung, bersihkan sesi parsial/korup
  // agar Baileys menghasilkan pasangan key baru dan QR Code segar seketika
  if (force && sess.connectionStatus !== 'connected') {
    try {
      fs.rmSync(sess.sessionDir, { recursive: true, force: true })
      console.log(`[WA-BOT-${code}] 🔄 Force refresh: direktori sesi dibersihkan untuk pasangan key QR baru.`)
    } catch {}
  } else if (fs.existsSync(sess.sessionDir)) {
    const credsFile = path.join(sess.sessionDir, 'creds.json')
    if (fs.existsSync(credsFile)) {
      try {
        const stat = fs.statSync(credsFile)
        if (stat.size < 10) {
          console.warn(`[WA-BOT-${code}] File creds.json korup (${stat.size} bytes), mereset session untuk QR baru...`)
          fs.rmSync(sess.sessionDir, { recursive: true, force: true })
        }
      } catch {}
    }
  }

  if (!fs.existsSync(sess.sessionDir)) {
    fs.mkdirSync(sess.sessionDir, { recursive: true })
  }

  sess.isConnecting = true
  sess.connectionStatus = 'connecting'
  sess.currentQR = null
  sess.currentQRDataUrl = null
  sess.qrTimestamp = null

  try {
    const { state, saveCreds } = await baileysUseMultiFileAuthState(sess.sessionDir)
    const { version } = await fetchLatestBaileysVersion()
    const silentLogger = pino({ level: 'silent' })

    sess.sock = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, silentLogger),
      },
      logger: silentLogger,
      browser: ['Ubuntu', 'Chrome', '22.04.4'],
      connectTimeoutMs: 60_000,
      defaultQueryTimeoutMs: 60_000,
      keepAliveIntervalMs: 25_000,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      printQRInTerminal: false,
      markOnlineOnConnect: true,
    })

    sess.sock.ev.on('creds.update', async () => {
      try {
        await saveCreds()
      } catch (err) {
        console.error(`[WA-BOT-${code}] Gagal menyimpan creds:`, err)
      }
    })

    sess.sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update

      if (qr) {
        sess.currentQR = qr
        sess.qrTimestamp = Date.now()
        try {
          sess.currentQRDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 })
        } catch (err) {
          console.error(`[WA-BOT-${code}] Gagal menghasilkan data URL QR:`, err)
        }
        sess.connectionStatus = 'qr'
        sess.isConnecting = false
        console.log(`[WA-BOT-${code}] 📱 QR Code baru siap di-scan (ts: ${sess.qrTimestamp}).`)
      }

      if (connection === 'open') {
        sess.connectionStatus = 'connected'
        sess.isConnecting = false
        sess.currentQR = null
        sess.currentQRDataUrl = null
        sess.qrTimestamp = null
        if (sess.reconnectTimer) {
          clearTimeout(sess.reconnectTimer)
          sess.reconnectTimer = null
        }
        const userJid = sess.sock?.user?.id || ''
        const num = userJid.split(':')[0] || userJid.split('@')[0]
        sess.connectedPhone = num ? (num.startsWith('+') ? num : '+' + num) : 'Connected'
        console.log(`[WA-BOT-${code}] ✅ WhatsApp Terhubung! Nomor: ${sess.connectedPhone}`)
      }

      if (connection === 'close') {
        sess.isConnecting = false
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode
        const isLoggedOut = statusCode === DisconnectReason.loggedOut
        const isRestart = statusCode === DisconnectReason.restartRequired || statusCode === 515

        console.log(`[WA-BOT-${code}] Koneksi ditutup (code: ${statusCode}). Reconnect: ${!isLoggedOut}`)

        if (isLoggedOut) {
          sess.connectionStatus = 'disconnected'
          sess.connectedPhone = null
          sess.currentQR = null
          sess.currentQRDataUrl = null
          sess.qrTimestamp = null
          try {
            fs.rmSync(sess.sessionDir, { recursive: true, force: true })
          } catch {}
        } else {
          // RestartRequired (515) terjadi setelah QR code berhasil di-scan dan dipairing!
          // Wajib reconnect instan dalam 1 detik agar sesi aktif permanen.
          const delay = isRestart ? 1000 : 3500
          if (sess.connectionStatus !== 'connected') {
            sess.connectionStatus = 'connecting'
          }
          if (sess.reconnectTimer) clearTimeout(sess.reconnectTimer)
          sess.reconnectTimer = setTimeout(() => {
            initWaBot(false, code).catch(() => {})
          }, delay)
        }
      }
    })

    // Registrasi listener pesan masuk (Two-Way Interactive WhatsApp Bot)
    sess.sock.ev.on('messages.upsert', async (m) => {
      if (m.type !== 'notify') return
      for (const msg of m.messages) {
        try {
          if (sess.sock) {
            await handleIncomingWaMessage(sess.sock, msg, code)
          }
        } catch (err) {
          console.error(`[WA-BOT-${code}] Error memproses pesan masuk:`, err)
        }
      }
    })

    startAlertScheduler()

    // Tunggu hingga maksimal 3 detik agar respon pertama langsung membawa QR Code (jika belum connected)
    let waited = 0
    while (!sess.currentQR && sess.connectionStatus !== 'connected' && waited < 3000) {
      await new Promise((r) => setTimeout(r, 200))
      waited += 200
    }

    return {
      ok: true,
      status: sess.connectionStatus,
      qrDataUrl: sess.currentQRDataUrl,
      connectedPhone: sess.connectedPhone,
      qrTimestamp: sess.qrTimestamp,
      branchCode: code,
    }
  } catch (err: any) {
    sess.isConnecting = false
    sess.connectionStatus = 'disconnected'
    console.error(`[WA-BOT-${code}] Gagal inisialisasi Baileys:`, err)
    return { ok: false, status: 'disconnected', message: String(err?.message || err), branchCode: code }
  }
}

export async function disconnectWa(branchCodeInput?: string): Promise<{ ok: boolean; branchCode?: string }> {
  const sess = getBranchSession(branchCodeInput)
  const code = sess.branchCode

  if (sess.reconnectTimer) {
    clearTimeout(sess.reconnectTimer)
    sess.reconnectTimer = null
  }

  try {
    if (sess.sock) {
      try {
        await sess.sock.logout()
      } catch {}
      try {
        sess.sock.end(undefined)
      } catch {}
    }
  } catch {}

  sess.sock = null
  sess.connectionStatus = 'disconnected'
  sess.connectedPhone = null
  sess.currentQR = null
  sess.currentQRDataUrl = null
  sess.qrTimestamp = null
  sess.isConnecting = false

  try {
    fs.rmSync(sess.sessionDir, { recursive: true, force: true })
  } catch {}

  console.log(`[WA-BOT-${code}] WhatsApp disconnected & session directory cleared.`)
  return { ok: true, branchCode: code }
}

export async function sendTextMessage(
  phone: string,
  text: string,
  taskTitle?: string,
  taskId?: string,
  branchCodeInput?: string,
): Promise<{ ok: boolean; messageId?: string; error?: string; branchCode?: string }> {
  const sess = getBranchSession(branchCodeInput)
  const code = sess.branchCode
  const cPhone = cleanPhone(phone)
  if (!cPhone) {
    return { ok: false, error: 'Nomor telepon tujuan tidak valid', branchCode: code }
  }

  // 1. PRIORITAS UTAMA: Baileys WhatsApp Bot Mandiri di VPS (100% GRATIS & UNLIMITED)
  if (sess.connectionStatus === 'connected' && sess.sock) {
    const jid = `${cPhone}@s.whatsapp.net`
    try {
      const result = await sess.sock.sendMessage(jid, { text })
      const logEntry: WaHistoryItem = {
        id: result?.key?.id || `msg_${Date.now()}`,
        timestamp: new Date().toISOString(),
        recipientPhone: cPhone,
        text,
        status: 'sent',
        taskTitle: taskTitle ? `${taskTitle} (via WhatsApp Bot VPS Gratis)` : 'WA Bot VPS Gratis',
        taskId,
        branchCode: code,
      }
      sess.history.unshift(logEntry)
      if (sess.history.length > 150) sess.history.pop()
      saveBranchHistory(sess)
      console.log(`[WA-BOT-${code}] 📨 Pesan terkirim (100% GRATIS via Baileys) ke ${cPhone}: "${taskTitle || text.slice(0, 35)}..."`)
      return { ok: true, messageId: result?.key?.id, branchCode: code }
    } catch (err: any) {
      console.error(`[WA-BOT-${code}] ❌ Baileys error, mencoba alternatif jika ada:`, err)
    }
  }

  // 2. Opsi Cadangan: Fonnte Cloud API (jika Baileys belum terhubung & token ada)
  const fonnteCfg = getFonnteConfig()
  if (fonnteCfg.enabled && fonnteCfg.token) {
    try {
      const fonnteRes = await sendFonnteMessage(cPhone, text, fonnteCfg.token)
      if (fonnteRes.ok) {
        const logEntry: WaHistoryItem = {
          id: fonnteRes.messageId || `fonnte_${Date.now()}`,
          timestamp: new Date().toISOString(),
          recipientPhone: cPhone,
          text,
          status: 'sent',
          taskTitle: taskTitle ? `${taskTitle} (via Fonnte)` : 'Fonnte Cloud',
          taskId,
          branchCode: code,
        }
        sess.history.unshift(logEntry)
        if (sess.history.length > 150) sess.history.pop()
        saveBranchHistory(sess)
        console.log(`[WA-ALERT-${code}] 📨 Pesan terkirim via Fonnte Cloud ke ${cPhone}: "${taskTitle || text.slice(0, 35)}..."`)
        return { ok: true, messageId: fonnteRes.messageId, branchCode: code }
      }
    } catch (fonnteErr: any) {
      console.warn(`[WA-ALERT-${code}] Fonnte exception:`, fonnteErr?.message)
    }
  }

  const failLog: WaHistoryItem = {
    id: `err_${Date.now()}`,
    timestamp: new Date().toISOString(),
    recipientPhone: cPhone,
    text,
    status: 'failed',
    error: `Koneksi WhatsApp Cabang ${code} belum terhubung. Silakan buka menu Settings > WhatsApp dan scan QR Code WhatsApp (Gratis).`,
    taskTitle,
    taskId,
    branchCode: code,
  }
  sess.history.unshift(failLog)
  saveBranchHistory(sess)
  return {
    ok: false,
    error: `WhatsApp Bot Cabang ${code} belum terhubung. Silakan scan QR Code WhatsApp di menu Pengaturan (100% Gratis).`,
    branchCode: code,
  }
}

/** Evaluasi pengiriman alert Service per cabang.
 *  Catatan: TIDAK lagi dipanggil oleh timer internal (lihat startAlertScheduler).
 *  Hanya dipakai untuk pemanggilan manual/uji. */
export async function checkAndDispatchAlerts(branchCodeInput?: string) {
  const sess = getBranchSession(branchCodeInput)
  if (sess.connectionStatus !== 'connected' || !sess.sock) return

  const now = new Date()
  // Waktu operasional disinkronkan ke WIB (UTC+7)
  const wibTime = new Date(now.getTime() + 7 * 60 * 60 * 1000)
  const day = wibTime.getUTCDay()
  const hours = wibTime.getUTCHours()
  const mins = wibTime.getUTCMinutes()

  const year = wibTime.getUTCFullYear()
  const month = String(wibTime.getUTCMonth() + 1).padStart(2, '0')
  const date = String(wibTime.getUTCDate()).padStart(2, '0')
  const todayYMD = `${year}-${month}-${date}`
  const currentHM = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`

  const targetDbFile = fs.existsSync(sess.dbFile)
    ? sess.dbFile
    : (sess.branchCode === 'PLB' || sess.branchCode === 'HO' ? path.resolve(dataDir, 'db.json') : null)

  if (!targetDbFile || !fs.existsSync(targetDbFile)) return

  let dbData: any = null
  try {
    const raw = fs.readFileSync(targetDbFile, 'utf8')
    dbData = JSON.parse(raw)
  } catch {
    return
  }

  if (!dbData) return

  // Cek preferensi hari kerja (workdays) vs setiap hari (daily) dari konfigurasi
  const cfgScheduleDays = dbData?.waAlertConfig?.scheduleDays || dbData?.waAlertSettings?.scheduleDays || 'workdays'
  if (cfgScheduleDays === 'workdays' && (day === 0 || day === 6)) {
    return
  }

  // 1. Service alerts (overdue, h7, h30, warranty30)
  try {
    const { checkAndDispatchServiceAlerts } = await import('./waAlertService.js')
    const result = await checkAndDispatchServiceAlerts(sess.branchCode, sess, dbData, now, currentHM)
    if (result.sent > 0) {
      console.log(`[WA-BOT-${sess.branchCode}] Service alerts: ${result.sent} sent, ${result.skipped} skipped`)
    }
  } catch (err) {
    console.error(`[WA-BOT-${sess.branchCode}] Error checking service alerts:`, err)
  }

}

/**
 * Scheduler alert internal — SENGAJA DIMATIKAN.
 *
 * Dulu timer ini mengirim alert Service tiap 30 detik. Masalahnya: ia berjalan
 * berdampingan dengan cron server (/api/cron/wa-alert, tiap menit) dan keduanya
 * tidak saling tahu, sehingga satu unit bisa menerima 2-3 pesan identik
 * (terbukti 20 Sep 2026: 40 pesan untuk 29 unit, 9 unit dobel/triple).
 *
 * Cron server sekarang jadi SATU-SATUNYA pengirim karena sudah punya:
 *   - kuota harian per kategori (categoryLimits / dailyDispatchedCounts)
 *   - penanda sudah-terkirim (waSentMap) + idempotensi per jadwal
 *   - batas per unit (SN) per hari
 *   - toleransi jadwal 30 menit
 *
 * JANGAN dihidupkan kembali tanpa memindahkan kuota & penanda kirim ke sini.
 */
function startAlertScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer)
    schedulerTimer = null
  }
  console.log('[WA-BOT] Scheduler alert internal DIMATIKAN — pengiriman alert sepenuhnya via cron server (/api/cron/wa-alert)')
}

/** Menemukan semua folder cabang yang memiliki file creds.json untuk auto-connect */
export function getBranchesWithSavedSessions(): string[] {
  const branches: string[] = []
  try {
    if (!fs.existsSync(dataDir)) return branches
    const entries = fs.readdirSync(dataDir, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory()) {
        const match = entry.name.match(/^wa_session(?:_([A-Z0-9]+))?$/i)
        if (match) {
          const creds = path.join(dataDir, entry.name, 'creds.json')
          if (fs.existsSync(creds)) {
            const b = match[1] ? match[1].toUpperCase() : 'PLB'
            if (!branches.includes(b)) branches.push(b)
          }
        }
      }
    }
  } catch (err) {
    console.error('[WA-BOT] Error scanning saved sessions:', err)
  }
  return branches
}
