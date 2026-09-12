// Global reference settings — basis perhitungan waktu service (Waktu / HM).
// Satu sumber kebenaran untuk semua output (Plan Service, Spare Part, Calendar, Dashboard, Reports).
// Default: Waktu (pakai plannedDate). HM hanya jika diaktifkan user.
import { useSyncExternalStore } from 'react'
import { safeStorage } from './utils/storage'

export interface RefSettings {
  basis: 'time' | 'hm' | 'manual'
  hoursPerDay: number
  daysPerWeek: number
}

const KEY = 'serviceops:refSettings'
const DEFAULT: RefSettings = { basis: 'time', hoursPerDay: 7, daysPerWeek: 6 }

let cached: RefSettings = load()

function load(): RefSettings {
  try {
    const raw = safeStorage.getItem(KEY)
    if (!raw) return { ...DEFAULT }
    const parsed = JSON.parse(raw)
    return {
      basis: parsed.basis === 'hm' ? 'hm' : parsed.basis === 'manual' ? 'manual' : 'time',
      hoursPerDay: Number(parsed.hoursPerDay) > 0 ? Number(parsed.hoursPerDay) : 7,
      daysPerWeek: Number(parsed.daysPerWeek) > 0 ? Number(parsed.daysPerWeek) : 6,
    }
  } catch {
    return { ...DEFAULT }
  }
}

const listeners = new Set<() => void>()

export function subscribeRefSettings(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

export function getRefSettings(): RefSettings {
  return cached
}

export function setRefSettings(patch: Partial<RefSettings>): void {
  cached = { ...cached, ...patch }
  try {
    safeStorage.setItem(KEY, JSON.stringify(cached))
  } catch { /* non-fatal */ }
  listeners.forEach((cb) => cb())
}

export function resetRefSettings(): void {
  cached = { ...DEFAULT }
  try {
    safeStorage.removeItem(KEY)
  } catch { /* non-fatal */ }
  listeners.forEach((cb) => cb())
}

/** Reactive hook — re-render saat pengaturan berubah. */
export function useRefSettings(): RefSettings {
  return useSyncExternalStore(subscribeRefSettings, getRefSettings)
}