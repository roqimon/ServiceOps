import { safeGetItem } from './storage'

function getBranchSession(): string {
  try {
    return (
      (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('serviceops:branch_session')) ||
      (typeof localStorage !== 'undefined' && localStorage.getItem('serviceops:branch_session')) ||
      ''
    )
  } catch {
    return ''
  }
}

/**
 * Single source of truth for mutation authorization checks.
 *
 * Di localhost (isHost): izinkan langsung untuk keperluan development / offline LAN.
 * Di cloud / VPS (bpservice.biz.id): WAJIB memiliki sesi cabang (branch_session)
 * hasil verifikasi PIN cabang di server. Tanpa sesi ini, server /api/pb-write PASTI
 * menolak 401 (BRANCH_SESSION_REQUIRED).
 */
export function isEditAllowed(): boolean {
  if (typeof window === 'undefined') return true
  const isHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  if (isHost) return true

  const token = safeGetItem('serviceops:auth_token', '')
  if (token === 'viewer') return false

  const bs = getBranchSession()
  if (token === 'editor' && bs) return true

  return false
}

/**
 * True bila ada token sesi cabang yang tersimpan (login PIN masih aktif).
 */
export function hasPocketBaseSession(): boolean {
  const isHost = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  if (isHost) return true
  return Boolean(getBranchSession())
}
