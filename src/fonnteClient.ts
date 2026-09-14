export const DEFAULT_FONNTE_TOKEN = 'njaQKQZrMSkQ6P2YxgUN'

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

export function getClientFonnteToken(): string {
  return localStorage.getItem('serviceops_fonnte_token') || DEFAULT_FONNTE_TOKEN
}

export function setClientFonnteToken(token: string): void {
  localStorage.setItem('serviceops_fonnte_token', token.trim())
}

export function isFonnteEnabled(): boolean {
  const val = localStorage.getItem('serviceops_fonnte_enabled')
  return val === null ? true : val === 'true'
}

export function setFonnteEnabled(enabled: boolean): void {
  localStorage.setItem('serviceops_fonnte_enabled', String(enabled))
}

/** Format timestamp strictly to 24-hour format HH:mm:ss */
export function formatTime24(isoString?: string | null): string {
  if (!isoString) return '-'
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return isoString
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

/** Check device status directly from Fonnte Cloud (CORS enabled) */
export async function getDirectFonnteStatus(tokenInput?: string): Promise<FonnteDeviceStatus> {
  const token = (tokenInput || getClientFonnteToken()).trim()
  if (!token) return { status: false, reason: 'Token Fonnte belum diisi' }
  try {
    const res = await fetch('https://api.fonnte.com/device', {
      method: 'POST',
      headers: { Authorization: token },
    })
    return await res.json()
  } catch (err: any) {
    return { status: false, reason: err?.message || 'Gagal menghubungi Fonnte API' }
  }
}

/** Fetch live QR code directly from Fonnte Cloud */
export async function getDirectFonnteQR(tokenInput?: string): Promise<{ ok: boolean; qrDataUrl?: string; message?: string }> {
  const token = (tokenInput || getClientFonnteToken()).trim()
  if (!token) return { ok: false, message: 'Token Fonnte belum diisi' }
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
    return { ok: false, message: data.reason || data.message || 'QR Code belum siap atau perangkat sudah terhubung' }
  } catch (err: any) {
    return { ok: false, message: err?.message || 'Gagal memanggil QR Fonnte' }
  }
}

/** Send message directly via Fonnte Cloud API */
export async function sendDirectFonnteMessage(
  phone: string,
  message: string,
  tokenInput?: string,
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const token = (tokenInput || getClientFonnteToken()).trim()
  if (!token) return { ok: false, error: 'Token Fonnte belum diisi' }

  const clean = (phone || '').replace(/\D/g, '')
  if (!clean) return { ok: false, error: 'Nomor telepon tujuan tidak valid' }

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
      return { ok: false, error: data.reason || 'Gagal mengirim pesan via Fonnte' }
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal mengirim ke Fonnte' }
  }
}
