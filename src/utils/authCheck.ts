import { safeGetItem } from './storage'

/**
 * Single source of truth for mutation authorization checks.
 *
 * KENAPA ada jalur PocketBase: penanda 'editor' adalah localStorage flag yang
 * bisa hilang (clear site data, ganti perangkat, sesi dibersihkan) sementara
 * sesi PB user masih sah. Akibatnya user yang SUDAH login tetap terkunci
 * read-only — app salah menilai hak akses. Bila sesi PB masih valid, izinkan;
 * server tetap memverifikasi token ini secara otoritatif pada setiap mutasi,
 * jadi ini bukan penembusan otorisasi, hanya pemulihan status UI yang benar.
 * Token 'viewer' tetap menang (mode peninjau eksplisit).
 */
export function isEditAllowed(): boolean {
  if (typeof window === 'undefined') return true
  const token = safeGetItem('serviceops:auth_token', '')
  if (token === 'viewer') return false
  if (token === 'editor') return true
  // Sesi PocketBase masih ada -> user benar-benar sudah login.
  if (hasPocketBaseSession()) return true
  const isHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  if (isHost) return true
  return false
}

/**
 * True bila ada token sesi PocketBase yang tersimpan (login cloud masih aktif).
 * Aman dipakai di luar React; tidak melakukan request jaringan.
 */
export function hasPocketBaseSession(): boolean {
  try {
    const raw = safeGetItem('pocketbase_auth', '')
    if (!raw) return false
    const parsed = JSON.parse(raw)
    const token = typeof parsed?.token === 'string' ? parsed.token : ''
    if (!token) return false
    // Token JWT: periksa masa berlaku supaya sesi basi tidak membuka akses.
    const parts = token.split('.')
    if (parts.length === 3) {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (typeof payload?.exp === 'number' && payload.exp * 1000 < Date.now()) return false
    }
    return true
  } catch {
    return false
  }
}
