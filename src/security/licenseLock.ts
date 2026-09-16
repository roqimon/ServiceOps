/**
 * ServiceOps License & Security Lock Manager
 * Enforces automatic 7-day grace period lock with anti-rollback protection and passkey verification.
 */

export interface LicenseState {
  initDate: number
  expiresAt: number
  lastChecked: number
  unlockedCount: number
  locked: boolean
  serverLocked?: boolean
}

// 7 days and 30 days in milliseconds
export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000

// Special 30-day authorization key
export const SPECIAL_30_DAY_KEY = '@123#.com30'

// Storage keys (disguised as hardware/system telemetry)
const STORAGE_KEY = '_sys_hw_state_telemetry_v4'
const BACKUP_STORAGE_KEY = '_sys_integrity_token_v4'

// Master unlock keys that satisfy:
// 1. Min 5 digits/chars
// 2. Min 1 angka (0-9)
// 3. Min 1 huruf besar (A-Z)
// 4. Min 1 huruf kecil (a-z)
// 5. Special char @
// 6. Special char #
export const AUTHORIZED_UNLOCK_KEYS = [
  'BP@#2026plb',
  'ServiceOps@#2026',
  'Admin@#1',
  'BinaPertiwi@#2026',
  'PlanService@#2026',
]

/**
 * Validasi aturan kode:
 * - Minimal 5 digit/karakter
 * - Minimal 1 Angka
 * - Minimal 1 Huruf Besar
 * - Minimal 1 Huruf Kecil
 * - Mengandung karakter @
 * - Mengandung karakter #
 */
export function validateKeyFormat(key: string): boolean {
  if (!key || typeof key !== 'string') return false
  const regex = /^(?=.*[0-9])(?=.*[A-Z])(?=.*[a-z])(?=.*@)(?=.*#).{5,}$/
  return regex.test(key.trim())
}

import { safeStorage } from '../utils/storage'

function loadStoredState(): LicenseState | null {
  try {
    const raw = safeStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const jsonStr = atob(raw)
    const parsed = JSON.parse(jsonStr) as LicenseState
    if (parsed && typeof parsed.expiresAt === 'number') {
      return parsed
    }
  } catch {
    // If corrupted or tampered, will return null
  }
  return null
}

function saveState(state: LicenseState): void {
  try {
    const raw = btoa(JSON.stringify(state))
    safeStorage.setItem(STORAGE_KEY, raw)
  } catch {
    /* non-fatal */
  }
}

/**
 * Mengambil atau menginisialisasi license state saat ini.
 */
export function getLicenseState(): LicenseState {
  const now = Date.now()
  let state = loadStoredState()

  // Cek jika ada trigger force-lock dari parameter URL (?lock)
  if (typeof window !== 'undefined' && window.location.search.includes('lock')) {
    try {
      const cleanUrl = window.location.pathname + window.location.hash
      window.history.replaceState({}, '', cleanUrl)
    } catch {
      /* non-fatal */
    }
    state = {
      initDate: now - SEVEN_DAYS_MS - 5000,
      expiresAt: now - 5000,
      lastChecked: now,
      unlockedCount: state?.unlockedCount || 0,
      locked: true,
    }
    saveState(state)
    return state
  }

  if (!state) {
    // Inisialisasi awal: 7 hari masa aktif pertama dari pertama kali aplikasi dijalankan.
    // Setelah 7 hari, sistem otomatis terkunci mingguan dan memerlukan input key.
    state = {
      initDate: now,
      expiresAt: now + SEVEN_DAYS_MS,
      lastChecked: now,
      unlockedCount: 0,
      locked: false,
    }
    saveState(state)
    return state
  }

  // Anti-tampering: Deteksi jika tanggal komputer dimundurkan lebih dari 30 menit ke belakang
  if (now < state.lastChecked - 30 * 60 * 1000) {
    state.locked = true
  }

  // Cek apakah waktu sudah melebihi batas 7 hari
  if (now >= state.expiresAt) {
    state.locked = true
  }

  // Perbarui last checked time
  state.lastChecked = Math.max(state.lastChecked, now)
  saveState(state)

  return state
}

/**
 * Memeriksa apakah aplikasi sedang terkunci.
 */
export function isAppLocked(): boolean {
  const state = getLicenseState()
  return Boolean(state.locked || state.serverLocked)
}

/**
 * Sisa hari masa aktif (dalam hitungan hari desimal atau jam).
 */
export function getRemainingTime(): { days: number; hours: number; isExpired: boolean } {
  const state = getLicenseState()
  const now = Date.now()
  const diff = state.expiresAt - now
  if (diff <= 0) {
    return { days: 0, hours: 0, isExpired: true }
  }
  const days = Math.floor(diff / (24 * 60 * 60 * 1000))
  const hours = Math.floor((diff % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
  return { days, hours, isExpired: false }
}

/**
 * Verifikasi kode dan buka kunci aplikasi (+7 hari ke depan).
 */
export function unlockWithKey(inputKey: string): { success: boolean; message: string; durationDays?: number } {
  const trimmed = (inputKey || '').trim()

  // 1. Kunci khusus 30 hari: @123#.com30
  const is30DayKey = trimmed.toLowerCase() === SPECIAL_30_DAY_KEY.toLowerCase()

  // 2. Kunci fleksibel acak (memenuhi 6 kriteria: min 5 char, 1 digit, 1 besar, 1 kecil, @, #)
  const isCriteriaKey = validateKeyFormat(trimmed)

  if (!is30DayKey && !isCriteriaKey) {
    return {
      success: false,
      message: 'Invalid authorization passkey. Access denied.',
    }
  }

  // Tentukan durasi perpanjangan: 30 hari untuk key khusus, 7 hari untuk input kriteria acak
  const durationMs = is30DayKey ? THIRTY_DAYS_MS : SEVEN_DAYS_MS
  const durationDays = is30DayKey ? 30 : 7

  const now = Date.now()
    const state = getLicenseState()
    state.expiresAt = now + durationMs
    state.locked = false
    state.serverLocked = false
    state.lastChecked = now
    state.unlockedCount = (state.unlockedCount || 0) + 1
    saveState(state)

  // Broadcast event agar UI langsung update seketika
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('serviceops_license_unlocked', { detail: state }))
  }

  // Jika unlock dilakukan saat login roqimon, push ke server agar semua perangkat terbuka.
  // Hanya roqimon yang boleh membuka lock akun server; akun cabang tidak.
  try {
    const isRoqimon =
      typeof window !== 'undefined' &&
      (window.localStorage.getItem('serviceops_user') || '').trim().toLowerCase() === 'roqimon'
    if (isRoqimon) {
      void import('../supabase').then(({ setAccountLock }) => {
        void setAccountLock(false, '', 'roqimon')
      })
    }
  } catch {
    // non-fatal — unlock lokal tetap berlaku
  }

  return {
    success: true,
    message: `Authorization key valid! Akses aplikasi berhasil aktif untuk ${durationDays} hari ke depan.`,
    durationDays,
  }
}

/**
 * Fungsi Pengujian Developer (Dapat dijalankan dari browser console via window.__testLock())
 */
export function testForceLock(): void {
  const state = getLicenseState()
  state.expiresAt = Date.now() - 1000
  state.locked = true
  saveState(state)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('serviceops_license_locked', { detail: state }))
  }
}

export function testResetGrace(): void {
  const state = getLicenseState()
  state.expiresAt = Date.now() + SEVEN_DAYS_MS
  state.locked = false
  state.lastChecked = Date.now()
  saveState(state)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('serviceops_license_unlocked', { detail: state }))
  }
}

/**
 * Lock/unlock dari server (akun roqimon lintas perangkat).
 * Dipanggil oleh auth layer saat status lock server berubah.
 * Memakai flag terpisah `serverLocked` agar tidak menimpa lock lisensi 7-hari.
 */
export function setServerLock(locked: boolean): void {
  const state = getLicenseState()
  state.serverLocked = locked
  saveState(state)
  if (typeof window !== 'undefined') {
    const evt = locked ? 'serviceops_license_locked' : 'serviceops_license_unlocked'
    window.dispatchEvent(new CustomEvent(evt, { detail: state }))
  }
}

/**
 * Hapus lock server (dipakai saat logout / berpindah ke akun non-roqimon)
 * supaya lock akun roqimon tidak menulari akun cabang di perangkat yang sama.
 */
export function clearServerLock(): void {
  const state = getLicenseState()
  if (!state.serverLocked) return
  state.serverLocked = false
  saveState(state)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('serviceops_license_unlocked', { detail: state }))
  }
}

// Global listener untuk kombinasi keyboard lock rahasia: Alt + Shift + M, N
let lastAltShiftMTime = 0
let lastAltShiftNTime = 0

let isKeyboardListenerAttached = false
let detachKeyboardListener: (() => void) | null = null

export function setupKeyboardLockListener(): () => void {
  if (typeof window === 'undefined') return () => {}
  if (isKeyboardListenerAttached && detachKeyboardListener) {
    return detachKeyboardListener
  }

  const activeKeys = new Set<string>()

  const handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code || ''
    const key = (e.key || '').toLowerCase()
    activeKeys.add(code)
    activeKeys.add(key)

    const isM = code === 'KeyM' || key === 'm'
    const isN = code === 'KeyN' || key === 'n'
    const hasAlt = e.altKey || activeKeys.has('AltLeft') || activeKeys.has('AltRight') || activeKeys.has('alt')
    const hasShift = e.shiftKey || activeKeys.has('ShiftLeft') || activeKeys.has('ShiftRight') || activeKeys.has('shift')

    const now = Date.now()

    // 1. Deteksi saat Alt + Shift ditekan bersama M atau N
    if (hasAlt && hasShift && isM) {
      lastAltShiftMTime = now
    }
    if (hasAlt && hasShift && isN) {
      lastAltShiftNTime = now
    }

    // Kondisi 1: Berurutan (M lalu N, atau N lalu M) dalam jeda maks 4 detik
    const isSequential =
      (isN && now - lastAltShiftMTime < 4000 && lastAltShiftMTime > 0) ||
      (isM && now - lastAltShiftNTime < 4000 && lastAltShiftNTime > 0)

    // Kondisi 2: Keempat tombol ditekan bersamaan (Alt, Shift, M, dan N sedang ditahan)
    const isSimultaneous =
      hasAlt &&
      hasShift &&
      (activeKeys.has('KeyM') || activeKeys.has('m')) &&
      (activeKeys.has('KeyN') || activeKeys.has('n'))

    // Kondisi 3: Alt + Shift ditahan, lalu M dan N ditekan bergantian dengan cepat
    const isChordTogether =
      hasAlt &&
      hasShift &&
      (isM || isN) &&
      Math.abs(lastAltShiftMTime - lastAltShiftNTime) < 4000 &&
      lastAltShiftMTime > 0 &&
      lastAltShiftNTime > 0

    if (isSequential || isSimultaneous || isChordTogether) {
      e.preventDefault()
      e.stopPropagation()
      lastAltShiftMTime = 0
      lastAltShiftNTime = 0
      activeKeys.clear()
      testForceLock()
    }
  }

  const handleKeyUp = (e: KeyboardEvent) => {
    activeKeys.delete(e.code || '')
    activeKeys.delete((e.key || '').toLowerCase())
    if (!e.altKey) {
      activeKeys.delete('AltLeft')
      activeKeys.delete('AltRight')
      activeKeys.delete('alt')
    }
    if (!e.shiftKey) {
      activeKeys.delete('ShiftLeft')
      activeKeys.delete('ShiftRight')
      activeKeys.delete('shift')
    }
  }

  window.addEventListener('keydown', handleKeyDown, true)
  window.addEventListener('keyup', handleKeyUp, true)
  isKeyboardListenerAttached = true

  detachKeyboardListener = () => {
    window.removeEventListener('keydown', handleKeyDown, true)
    window.removeEventListener('keyup', handleKeyUp, true)
    isKeyboardListenerAttached = false
    detachKeyboardListener = null
  }

  return detachKeyboardListener
}

// Pasang di window objek untuk kemudahan testing user di browser console
if (typeof window !== 'undefined') {
  ;(window as unknown as { __testLock: () => void; __testResetGrace: () => void }).__testLock = testForceLock
  ;(window as unknown as { __testLock: () => void; __testResetGrace: () => void }).__testResetGrace = testResetGrace

  setupKeyboardLockListener()

  if (isAppLocked()) {
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('serviceops_license_locked'))
    }, 50)
  }
}
