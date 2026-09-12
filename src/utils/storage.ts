/**
 * ServiceOps Safe Storage Utility
 * Fully resilient against Brave Shields, strict privacy mode, private browsing,
 * and storage quota denial. Falls back seamlessly to memory store if localStorage is blocked.
 */

class MemoryStorage {
  private store = new Map<string, string>()

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value))
  }

  removeItem(key: string): void {
    this.store.delete(key)
  }

  clear(): void {
    this.store.clear()
  }

  key(index: number): string | null {
    const keys = Array.from(this.store.keys())
    return keys[index] ?? null
  }

  get length(): number {
    return this.store.size
  }
}

const memoryFallback = new MemoryStorage()

function isStorageAvailable(): boolean {
  try {
    if (typeof window === 'undefined') return false
    const testKey = '__serviceops_test_storage__'
    window.localStorage.setItem(testKey, '1')
    window.localStorage.removeItem(testKey)
    return true
  } catch {
    return false
  }
}

let storageWorking = false
try {
  storageWorking = isStorageAvailable()
} catch {
  storageWorking = false
}

export const safeStorage = {
  getItem(key: string): string | null {
    try {
      if (storageWorking && typeof window !== 'undefined') {
        const val = window.localStorage.getItem(key)
        if (val !== null) return val
      }
    } catch {
      // Storage access blocked or denied
    }
    return memoryFallback.getItem(key)
  },

  setItem(key: string, value: string): boolean {
    const strVal = String(value)
    // Always mirror to memory fallback
    memoryFallback.setItem(key, strVal)

    try {
      if (storageWorking && typeof window !== 'undefined') {
        window.localStorage.setItem(key, strVal)
        return true
      }
    } catch (e: any) {
      const isQuotaExceeded =
        e instanceof DOMException &&
        (e.code === 22 ||
          e.code === 1014 ||
          e.name === 'QuotaExceededError' ||
          e.name === 'NS_ERROR_DOM_QUOTA_REACHED')

      if (isQuotaExceeded && typeof window !== 'undefined') {
        try {
          const toRemove: string[] = []
          for (let i = 0; i < window.localStorage.length; i++) {
            const k = window.localStorage.key(i)
            if (k && (k.startsWith('serviceops:db:') || k === 'serviceops:emergency_snapshot' || k.startsWith('serviceops:migrated_') || k.startsWith('serviceops:backup_'))) {
              if (k !== key) toRemove.push(k)
            }
          }
          toRemove.forEach((k) => {
            try { window.localStorage.removeItem(k) } catch { /* ignore */ }
          })
          window.localStorage.setItem(key, strVal)
          return true
        } catch {
          /* ignore */
        }
      }
    }
    return false
  },

  removeItem(key: string): void {
    memoryFallback.removeItem(key)
    try {
      if (storageWorking && typeof window !== 'undefined') {
        window.localStorage.removeItem(key)
      }
    } catch {
      // ignore
    }
  },

  clear(): void {
    memoryFallback.clear()
    try {
      if (storageWorking && typeof window !== 'undefined') {
        window.localStorage.clear()
      }
    } catch {
      // ignore
    }
  },

  key(index: number): string | null {
    try {
      if (storageWorking && typeof window !== 'undefined') {
        return window.localStorage.key(index)
      }
    } catch {
      // ignore
    }
    return memoryFallback.key(index)
  },

  get length(): number {
    try {
      if (storageWorking && typeof window !== 'undefined') {
        return window.localStorage.length
      }
    } catch {
      // ignore
    }
    return memoryFallback.length
  },

  getAllKeys(): string[] {
    const keys = new Set<string>()
    try {
      if (storageWorking && typeof window !== 'undefined') {
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i)
          if (k) keys.add(k)
        }
      }
    } catch {
      // ignore
    }
    for (let i = 0; i < memoryFallback.length; i++) {
      const k = memoryFallback.key(i)
      if (k) keys.add(k)
    }
    return Array.from(keys)
  }
}

export function safeGetItem(key: string, defaultValue = ''): string {
  try {
    const val = safeStorage.getItem(key)
    if (val === null || val === undefined || val === 'undefined') {
      return defaultValue
    }
    return val
  } catch {
    return defaultValue
  }
}

export function safeSetItem(key: string, value: string): boolean {
  try {
    return safeStorage.setItem(key, value)
  } catch {
    return false
  }
}

export function safeRemoveItem(key: string): void {
  try {
    safeStorage.removeItem(key)
  } catch {
    // ignore
  }
}
