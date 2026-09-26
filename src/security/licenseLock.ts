/**
 * ServiceOps License & Security Lock Manager (DISABLED)
 * Sistem penguncian & peringatan masa aktif mingguan telah dimatikan sesuai permintaan pengguna.
 */

export interface LicenseState {
  initDate: number
  expiresAt: number
  lastChecked: number
  unlockedCount: number
  locked: boolean
  serverLocked?: boolean
}

export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
export const SPECIAL_30_DAY_KEY = '@123#.com30'
export const AUTHORIZED_UNLOCK_KEYS: string[] = []

const STORAGE_KEY = '_sys_hw_state_telemetry_v4'
const BACKUP_STORAGE_KEY = '_sys_integrity_token_v4'

import { safeStorage } from '../utils/storage'

// Bersihkan data kunci lama dari storage jika pernah tersimpan
try {
  if (typeof window !== 'undefined') {
    safeStorage.removeItem(STORAGE_KEY)
    safeStorage.removeItem(BACKUP_STORAGE_KEY)
  }
} catch {
  /* non-fatal */
}

export function validateKeyFormat(_key: string): boolean {
  return true
}

export function getLicenseState(): LicenseState {
  const now = Date.now()
  return {
    initDate: now,
    expiresAt: now + 3650 * 24 * 60 * 60 * 1000,
    lastChecked: now,
    unlockedCount: 0,
    locked: false,
    serverLocked: false,
  }
}

/**
 * Selalu false: masa aktif mingguan dimatikan permanen.
 */
export function isAppLocked(): boolean {
  return false
}

export function getRemainingTime(): { days: number; hours: number; isExpired: boolean } {
  return { days: 9999, hours: 0, isExpired: false }
}

export function unlockWithKey(_inputKey: string): { success: boolean; message: string; durationDays?: number } {
  return { success: true, message: 'Masa aktif aktif tanpa batas.', durationDays: 9999 }
}

export function testForceLock(): void {
  /* No-op: Lock dinonaktifkan */
}

export function testResetGrace(): void {
  /* No-op: Lock dinonaktifkan */
}

export function setServerLock(_locked: boolean): void {
  /* No-op: Lock dinonaktifkan */
}

export function clearServerLock(): void {
  /* No-op: Lock dinonaktifkan */
}

export function setupKeyboardLockListener(): () => void {
  return () => {}
}
