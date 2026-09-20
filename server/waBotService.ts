import makeWASocket, {
  DisconnectReason,
  useMultiFileAuthState as baileysUseMultiFileAuthState,
  fetchLatestBaileysVersion,
  type WASocket,
} from '@whiskeysockets/baileys'
import pino from 'pino'
import QRCode from 'qrcode'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Boom } from '@hapi/boom'
import { getFonnteConfig, sendFonnteMessage } from './waFonnteService.ts'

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
): Promise<{ ok: boolean; status: WaStatus; message?: string; branchCode?: string }> {
  const sess = getBranchSession(branchCodeInput)
  const code = sess.branchCode

  if (sess.isConnecting && !force) {
    return { ok: true, status: sess.connectionStatus, message: `Sedang menghubungkan bot WhatsApp ${code}...`, branchCode: code }
  }
  if (sess.connectionStatus === 'connected' && sess.sock && !force) {
    return { ok: true, status: sess.connectionStatus, message: `Bot WhatsApp ${code} sudah terhubung`, branchCode: code }
  }

  sess.isConnecting = true
  sess.connectionStatus = 'connecting'

  if (fs.existsSync(sess.sessionDir)) {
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

  try {
    if (sess.sock) {
      try {
        sess.sock.ev.removeAllListeners('connection.update')
        sess.sock.ev.removeAllListeners('creds.update')
        sess.sock.end(undefined)
      } catch {}
      sess.sock = null
    }

    const { state, saveCreds } = await baileysUseMultiFileAuthState(sess.sessionDir)
    const { version } = await fetchLatestBaileysVersion()

    sess.sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: ['ServiceOps', `Cabang-${code}`, '1.0.0'],
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    })

    sess.sock.ev.on('creds.update', saveCreds)

    sess.sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update

      if (qr) {
        sess.currentQR = qr
        try {
          sess.currentQRDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 })
        } catch (err) {
          console.error(`[WA-BOT-${code}] Gagal menghasilkan data URL QR:`, err)
        }
        sess.connectionStatus = 'qr'
      }

      if (connection === 'open') {
        sess.connectionStatus = 'connected'
        sess.isConnecting = false
        sess.currentQR = null
        sess.currentQRDataUrl = null
        const userJid = sess.sock?.user?.id || ''
        const num = userJid.split(':')[0] || userJid.split('@')[0]
        sess.connectedPhone = num ? (num.startsWith('+') ? num : '+' + num) : 'Connected'
        console.log(`[WA-BOT-${code}] ✅ WhatsApp Terhubung! Nomor: ${sess.connectedPhone}`)
      }

      if (connection === 'close') {
        sess.isConnecting = false
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut

        console.log(`[WA-BOT-${code}] Koneksi ditutup (code: ${statusCode}). Reconnect: ${shouldReconnect}`)

        if (!shouldReconnect) {
          sess.connectionStatus = 'disconnected'
          sess.connectedPhone = null
          sess.currentQR = null
          sess.currentQRDataUrl = null
          try {
            fs.rmSync(sess.sessionDir, { recursive: true, force: true })
          } catch {}
        } else {
          sess.connectionStatus = 'connecting'
          if (sess.reconnectTimer) clearTimeout(sess.reconnectTimer)
          sess.reconnectTimer = setTimeout(() => {
            initWaBot(false, code).catch(() => {})
          }, 6000)
        }
      }
    })

    startAlertScheduler()
    return { ok: true, status: sess.connectionStatus, branchCode: code }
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

/** Evaluasi berkala untuk pengiriman alert MOM + Service otomatis per cabang */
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

  // 2. MOM alerts
  if (!dbData || !Array.isArray(dbData.momActions)) return

  const openMoms = dbData.momActions.filter((a: any) => !a.hidden && a.status === 'open')
  const mechanics = Array.isArray(dbData.mechanics) ? dbData.mechanics : []

  for (const act of openMoms) {
    const alertDate = act.alertDate || todayYMD
    const alertTime = act.alertTime || '08:00'

    if (alertDate <= todayYMD && currentHM >= alertTime) {
      const alreadySentToday = sess.history.some(
        (h) => h.taskId === act.id && h.timestamp.startsWith(todayYMD) && h.status === 'sent',
      )
      if (alreadySentToday) continue

      let targetName = 'PIC'
      let targetPhone = ''

      if (Array.isArray(act.pic) && act.pic.length > 0) {
        const picName = act.pic[0]
        const m = mechanics.find(
          (mech: any) =>
            mech.name?.toLowerCase().trim() === picName.toLowerCase().trim() ||
            mech.name?.toLowerCase().includes(picName.toLowerCase()),
        )
        if (m?.phone) {
          targetName = m.name
          targetPhone = m.phone
        } else {
          targetName = picName
        }
      }

      if (!targetPhone) {
        targetPhone = '0821-8968-2825'
        targetName = 'Rohim'
      }

      const taskDesc = act.description || 'Task Follow-up MOM'
      const targetDue = act.dueDate ? fmtDMY(act.dueDate) : '-'

      const messageText =
        `Halo Mas ${targetName}\n\n` +
        `[Cabang ${sess.branchCode}] Mau follow up task:\n` +
        `${taskDesc}\n` +
        `Target: ${targetDue}\n\n` +
        `Gimana progresnya, aman? Info ya Mas, makasih!`

      await sendTextMessage(targetPhone, messageText, taskDesc, act.id, sess.branchCode)
    }
  }
}

function startAlertScheduler() {
  if (schedulerTimer) return
  schedulerTimer = setInterval(() => {
    for (const [code, sess] of sessions.entries()) {
      if (sess.connectionStatus === 'connected' && sess.sock) {
        checkAndDispatchAlerts(code).catch((err) => {
          console.error(`[WA-BOT-${code}] Error checking MOM alerts:`, err)
        })
      }
    }
  }, 30 * 1000)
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
