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

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')
const sessionDir = path.resolve(dataDir, 'wa_session')
const historyFile = path.resolve(dataDir, 'wa_history.json')
const dbFile = path.resolve(dataDir, 'db.json')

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
}

export type WaStatus = 'disconnected' | 'connecting' | 'qr' | 'connected'

let sock: WASocket | null = null
let connectionStatus: WaStatus = 'disconnected'
let currentQR: string | null = null
let currentQRDataUrl: string | null = null
let connectedPhone: string | null = null
let history: WaHistoryItem[] = []
let schedulerTimer: NodeJS.Timeout | null = null
let isConnecting = false

// Pastikan direktori data & folder sesi tersedia
for (const dir of [dataDir, sessionDir]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
}

// Load riwayat pengiriman sebelumnya
function loadHistory() {
  try {
    if (fs.existsSync(historyFile)) {
      const content = fs.readFileSync(historyFile, 'utf8')
      const parsed = JSON.parse(content)
      if (Array.isArray(parsed)) {
        history = parsed
      }
    }
  } catch (err) {
    console.error('[WA-BOT] Gagal membaca wa_history.json:', err)
  }
}

function saveHistory() {
  try {
    fs.writeFileSync(historyFile, JSON.stringify(history.slice(0, 150), null, 2), 'utf8')
  } catch (err) {
    console.error('[WA-BOT] Gagal menyimpan wa_history.json:', err)
  }
}

loadHistory()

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

export function getWaBotStatus() {
  return {
    status: connectionStatus,
    qrDataUrl: currentQRDataUrl,
    connectedPhone,
    historyCount: history.length,
    lastActivity: history[0]?.timestamp || null,
  }
}

export function getWaBotHistory() {
  return history
}

export async function initWaBot(force = false): Promise<{ ok: boolean; status: WaStatus; message?: string }> {
  if (isConnecting && !force) {
    return { ok: true, status: connectionStatus, message: 'Sedang menghubungkan...' }
  }
  if (connectionStatus === 'connected' && sock && !force) {
    return { ok: true, status: connectionStatus, message: 'Sudah terhubung' }
  }

  isConnecting = true
  connectionStatus = 'connecting'

  try {
    const { state, saveCreds } = await baileysUseMultiFileAuthState(sessionDir)
    const { version } = await fetchLatestBaileysVersion()

    sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }),
      browser: ['ServiceOps', 'Desktop', '1.0.0'],
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    })

    sock.ev.on('creds.update', saveCreds)

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update

      if (qr) {
        currentQR = qr
        try {
          currentQRDataUrl = await QRCode.toDataURL(qr, { margin: 2, scale: 6 })
        } catch (err) {
          console.error('[WA-BOT] Gagal menghasilkan data URL QR:', err)
        }
        connectionStatus = 'qr'
      }

      if (connection === 'open') {
        connectionStatus = 'connected'
        isConnecting = false
        currentQR = null
        currentQRDataUrl = null
        const userJid = sock?.user?.id || ''
        const num = userJid.split(':')[0] || userJid.split('@')[0]
        connectedPhone = num ? (num.startsWith('+') ? num : '+' + num) : 'Connected'
        console.log(`[WA-BOT] ✅ WhatsApp Terhubung! Nomor: ${connectedPhone}`)
      }

      if (connection === 'close') {
        isConnecting = false
        const statusCode = (lastDisconnect?.error as Boom)?.output?.statusCode
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut

        console.log(`[WA-BOT] Koneksi ditutup (code: ${statusCode}). Reconnect: ${shouldReconnect}`)

        if (!shouldReconnect) {
          connectionStatus = 'disconnected'
          connectedPhone = null
          currentQR = null
          currentQRDataUrl = null
          try {
            fs.rmSync(sessionDir, { recursive: true, force: true })
          } catch {}
        } else {
          connectionStatus = 'connecting'
          setTimeout(() => {
            initWaBot()
          }, 6000)
        }
      }
    })

    startAlertScheduler()
    return { ok: true, status: connectionStatus }
  } catch (err: any) {
    isConnecting = false
    connectionStatus = 'disconnected'
    console.error('[WA-BOT] Gagal inisialisasi Baileys:', err)
    return { ok: false, status: 'disconnected', message: String(err?.message || err) }
  }
}

export async function disconnectWa(): Promise<{ ok: boolean }> {
  try {
    if (sock) {
      try {
        await sock.logout()
      } catch {}
      try {
        sock.end(undefined)
      } catch {}
    }
  } catch {}

  sock = null
  connectionStatus = 'disconnected'
  connectedPhone = null
  currentQR = null
  currentQRDataUrl = null
  isConnecting = false

  try {
    fs.rmSync(sessionDir, { recursive: true, force: true })
  } catch {}

  console.log('[WA-BOT] WhatsApp disconnected & session cleared.')
  return { ok: true }
}

export async function sendTextMessage(
  phone: string,
  text: string,
  taskTitle?: string,
  taskId?: string,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const cPhone = cleanPhone(phone)
  if (!cPhone) {
    return { ok: false, error: 'Nomor telepon tujuan tidak valid' }
  }

  if (connectionStatus !== 'connected' || !sock) {
    return { ok: false, error: 'Bot WhatsApp belum terhubung. Silakan scan QR Code terlebih dahulu di menu WhatsApp Bot.' }
  }

  const jid = `${cPhone}@s.whatsapp.net`

  try {
    const result = await sock.sendMessage(jid, { text })
    const logEntry: WaHistoryItem = {
      id: result?.key?.id || `msg_${Date.now()}`,
      timestamp: new Date().toISOString(),
      recipientPhone: cPhone,
      text,
      status: 'sent',
      taskTitle,
      taskId,
    }
    history.unshift(logEntry)
    if (history.length > 150) history.pop()
    saveHistory()
    console.log(`[WA-BOT] 📨 Pesan berhasil terkirim ke ${cPhone}: "${taskTitle || text.slice(0, 35)}..."`)
    return { ok: true, messageId: result?.key?.id }
  } catch (err: any) {
    const logEntry: WaHistoryItem = {
      id: `err_${Date.now()}`,
      timestamp: new Date().toISOString(),
      recipientPhone: cPhone,
      text,
      status: 'failed',
      error: String(err?.message || err),
      taskTitle,
      taskId,
    }
    history.unshift(logEntry)
    saveHistory()
    console.error(`[WA-BOT] ❌ Gagal mengirim pesan ke ${cPhone}:`, err)
    return { ok: false, error: String(err?.message || err) }
  }
}

/** Evaluasi berkala untuk pengiriman alert MOM otomatis pada jam kerja (Senin-Jumat, 08:00-17:00) */
export async function checkAndDispatchMomAlerts() {
  if (connectionStatus !== 'connected' || !sock) return

  const now = new Date()
  const day = now.getDay() // 0 = Minggu, 6 = Sabtu
  // Syarat: hanya pada hari kerja Senin - Jumat
  if (day === 0 || day === 6) return

  // Syarat: hanya pada jam kerja 08:00 - 17:00
  const hours = now.getHours()
  const mins = now.getMinutes()
  if (hours < 8 || hours >= 17) return

  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const date = String(now.getDate()).padStart(2, '0')
  const todayYMD = `${year}-${month}-${date}`
  const currentHM = `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`

  if (!fs.existsSync(dbFile)) return

  let dbData: any = null
  try {
    const raw = fs.readFileSync(dbFile, 'utf8')
    dbData = JSON.parse(raw)
  } catch {
    return
  }

  if (!dbData || !Array.isArray(dbData.momActions)) return

  const openMoms = dbData.momActions.filter((a: any) => !a.hidden && a.status === 'open')
  const mechanics = Array.isArray(dbData.mechanics) ? dbData.mechanics : []

  for (const act of openMoms) {
    const alertDate = act.alertDate || todayYMD
    const alertTime = act.alertTime || '08:00'

    // Periksa apakah jadwal alert sudah tiba/lewat
    if (alertDate <= todayYMD && currentHM >= alertTime) {
      // Deduplikasi / Anti-Spam: Cek apakah task ini sudah berhasil dikirim hari ini
      const alreadySentToday = history.some(
        (h) => h.taskId === act.id && h.timestamp.startsWith(todayYMD) && h.status === 'sent',
      )
      if (alreadySentToday) continue

      // Tentukan PIC penerima
      let targetName = 'Rohim'
      let targetPhone = '0821-8968-2825'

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

      const taskDesc = act.description || 'Task Follow-up MOM'
      const targetDue = act.dueDate ? fmtDMY(act.dueDate) : '-'

      const messageText =
        `Halo Mas ${targetName}\n\n` +
        `Mau follow up task:\n` +
        `${taskDesc}\n` +
        `Target: ${targetDue}\n\n` +
        `Gimana progresnya, aman? Info ya Mas, makasih!`

      await sendTextMessage(targetPhone, messageText, taskDesc, act.id)
    }
  }
}

function startAlertScheduler() {
  if (schedulerTimer) return
  // Jalankan pengecekan setiap 30 detik
  schedulerTimer = setInterval(() => {
    checkAndDispatchMomAlerts().catch((err) => {
      console.error('[WA-BOT] Error checking MOM alerts:', err)
    })
  }, 30 * 1000)
}
