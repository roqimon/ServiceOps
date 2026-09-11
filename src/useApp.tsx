import { createContext, useContext, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { getDB, subscribeDB } from './db'
import type { DB } from './types'

interface AppContextType {
  db: DB
}

const AppContext = createContext<AppContextType | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const db = useSyncExternalStore(subscribeDB, getDB, getDB)
  const value = useMemo(() => ({ db }), [db])
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

/** Reactive DB access — re-render on any store mutation. */
export function useApp(): { db: DB } {
  const ctx = useContext(AppContext)
  const storeDb = useSyncExternalStore(subscribeDB, getDB, getDB)
  return ctx ?? { db: storeDb }
}