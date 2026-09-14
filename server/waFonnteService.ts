import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')
const configFile = path.resolve(dataDir, 'wa_fonnte_config.json')

export interface FonnteConfig {
  enabled: boolean
  token: string
}

export interface FonnteDeviceStatus {
  status: boolean
  device_status?: 'connect' | 'disconnect' | string
  device?: string
  name?: string
  package?: string
  quota?: string | number
  messages?: number
  expired?: string
  reason?: string
}

const DEFAULT_FONNTE_CONFIG: FonnteConfig = {
  enabled: true,
  token: 'njaQKQZrMSkQ6P2YxgUN',
}

export function getFonnteConfig(): FonnteConfig {
  try {
    if (fs.existsSync(configFile)) {
      const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8'))
      return { ...DEFAULT_FONNTE_CONFIG, ...parsed }
    }
  } catch {}
  return { ...DEFAULT_FONNTE_CONFIG }
}

export function saveFonnteConfig(cfg: Partial<FonnteConfig>): FonnteConfig {
  try {
    const current = getFonnteConfig()
    const updated = { ...current, ...cfg }
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(configFile, JSON.stringify(updated, null, 2), 'utf8')
    return updated
  } catch (err) {
    console.error('[FONNTE] Gagal simpan config:', err)
    return getFonnteConfig()
  }
}

export async function checkFonnteDevice(tokenInput?: string): Promise<FonnteDeviceStatus> {
  const token = tokenInput || getFonnteConfig().token
  if (!token) {
    return { status: false, reason: 'Token Fonnte belum dikonfigurasi' }
  }

  try {
    const res = await fetch('https://api.fonnte.com/device', {
      method: 'POST',
      headers: { Authorization: token },
    })
    const data = (await res.json()) as FonnteDeviceStatus
    return data
  } catch (err: any) {
    return { status: false, reason: err?.message || 'Gagal menghubungi server Fonnte' }
  }
}

export async function getFonnteQR(tokenInput?: string): Promise<{ ok: boolean; qrDataUrl?: string; message?: string }> {
  const token = tokenInput || getFonnteConfig().token
  if (!token) return { ok: false, message: 'Token Fonnte belum dikonfigurasi' }

  try {
    const res = await fetch('https://api.fonnte.com/qr', {
      method: 'POST',
      headers: { Authorization: token },
    })
    const data = await res.json()
    if (data.status && data.url) {
      const prefix = data.url.startsWith('data:') ? '' : 'data:image/png;base64,'
      return { ok: true, qrDataUrl: `${prefix}${data.url}` }
    }
    return { ok: false, message: data.reason || data.message || 'QR belum siap atau perangkat sudah terhubung' }
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Gagal memanggil QR Fonnte' }
  }
}

export async function sendFonnteMessage(
  phone: string,
  message: string,
  tokenInput?: string,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const token = tokenInput || getFonnteConfig().token
  if (!token) return { ok: false, error: 'Token Fonnte belum dikonfigurasi' }

  let clean = (phone || '').replace(/\D/g, '')
  if (!clean) return { ok: false, error: 'Nomor telepon tujuan kosong/tidak valid' }

  try {
    const params = new URLSearchParams()
    params.append('target', clean)
    params.append('message', message)
    params.append('countryCode', '62')

    const res = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: { Authorization: token },
      body: params,
    })

    const data = await res.json()
    if (data.status) {
      const msgId = Array.isArray(data.id) ? data.id[0] : (data.id || String(data.requestid || Date.now()))
      return { ok: true, messageId: String(msgId) }
    } else {
      return { ok: false, error: data.reason || 'Gagal mengirim pesan melalui Fonnte' }
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menghubungi Fonnte API' }
  }
}
