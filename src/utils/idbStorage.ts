/**
 * ServiceOps IndexedDB Storage Utility
 * Menyediakan penyimpanan lokal asynchronous berkapasitas ratusan MB hingga Gigabytes.
 * Kebal terhadap QuotaExceededError saat pengguna mengunggah file Excel berisi ribuan baris data.
 */

const DB_NAME = 'ServiceOps_IDB'
const STORE_NAME = 'keyval'
const DB_VERSION = 1

let dbPromise: Promise<IDBDatabase> | null = null

export function isIdbAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && 'indexedDB' in window && indexedDB !== null
  } catch {
    return false
  }
}

function getDB(): Promise<IDBDatabase> {
  if (!isIdbAvailable()) {
    return Promise.reject(new Error('IndexedDB is not available in this environment'))
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const db = req.result
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME)
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => {
          dbPromise = null
          reject(req.error)
        }
      } catch (err) {
        dbPromise = null
        reject(err)
      }
    })
  }
  return dbPromise
}

export async function idbGet<T = any>(key: string): Promise<T | null> {
  if (!isIdbAvailable()) return null
  try {
    const db = await getDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly')
        const store = tx.objectStore(STORE_NAME)
        const req = store.get(key)
        req.onsuccess = () => resolve(req.result !== undefined ? req.result : null)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  } catch {
    return null
  }
}

export async function idbSet(key: string, value: any): Promise<boolean> {
  if (!isIdbAvailable()) return false
  try {
    const db = await getDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        const store = tx.objectStore(STORE_NAME)
        store.put(value, key)
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
        tx.onabort = () => resolve(false)
      } catch {
        resolve(false)
      }
    })
  } catch {
    return false
  }
}

export async function idbDel(key: string): Promise<boolean> {
  if (!isIdbAvailable()) return false
  try {
    const db = await getDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        const store = tx.objectStore(STORE_NAME)
        store.delete(key)
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      } catch {
        resolve(false)
      }
    })
  } catch {
    return false
  }
}

export async function idbClear(): Promise<boolean> {
  if (!isIdbAvailable()) return false
  try {
    const db = await getDB()
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        const store = tx.objectStore(STORE_NAME)
        store.clear()
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
      } catch {
        resolve(false)
      }
    })
  } catch {
    return false
  }
}
