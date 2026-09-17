import { safeGetItem } from './storage'

/**
 * Single source of truth for mutation authorization checks.
 * - 'editor' token -> allowed
 * - 'viewer' token -> denied
 * - localhost / 127.0.0.1 (host development) without explicit 'viewer' token -> allowed
 * - otherwise (e.g. Vercel deployment without login) -> denied (read-only)
 */
export function isEditAllowed(): boolean {
  if (typeof window === 'undefined') return true
  const token = safeGetItem('serviceops:auth_token', '')
  if (token === 'editor') return true
  if (token === 'viewer') return false
  const isHost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
  if (isHost) return true
  return false
}
