// Demo date override — dihapus. Semua logika memakai tanggal sistem.
import { useSyncExternalStore } from 'react'
import { toISO, todayISO as sysToday } from './dates'

import { safeRemoveItem } from './utils/storage'

const KEY = 'serviceops:demoDate'
let cached: string | null = null

// Bersihkan nilai demo date lama dari localStorage (fitur dihapus)
safeRemoveItem(KEY)

const listeners = new Set<() => void>()

export function subscribeDemoChange(cb: () => void): () => void {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/** Effective "today" for the whole app — selalu tanggal sistem. */
export function demoToday(): string {
  return sysToday()
}

export function setDemoDate(_d: string | null): void {
  // No-op — demo date dihapus
}

export function resetDemoDate(): void {
  // No-op — demo date dihapus
}

export function useDemo(): { demo: string | null; today: string; set: (d: string | null) => void } {
  useSyncExternalStore((cb) => {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
  }, () => cached)
  return { demo: null, today: demoToday(), set: setDemoDate }
}

/** Shift a YYYY-MM-DD date by n days without mutating the reference date. */
export function shiftBy(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + n)
  return toISO(dt)
}