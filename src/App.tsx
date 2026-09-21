import { Suspense, useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { ThemeProvider } from './theme'
import { AppProvider } from './useApp'
import { AuthProvider } from './auth'
import { Layout } from './Layout'
import { Toasts } from './ui/Toasts'
import { useDemoReseed, initDiskSync, startNetworkSync } from './db'
import { FatalErrorLockScreen } from './security/FatalErrorLockScreen'
import { setupKeyboardLockListener, testForceLock } from './security/licenseLock'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { lazyWithRetry } from './utils/lazyWithRetry'
import { initializeStockSync } from './services/stockSyncService'
import { ensurePocketBaseAuth } from './pocketbase'

import { PageContentLoader } from './ui/PageContentLoader'

import Dashboard from './pages/DashboardWrapper'
import Plans from './pages/Plans'
import Units from './pages/Units'
import Parts from './pages/Parts'
import Sourcing from './pages/Sourcing'
import Master from './pages/Master'
import Settings from './pages/Settings'

export function preloadRoute(_path: string): void {
  // No-op: rute inti sudah siap di memori untuk navigasi 0 ms
}

function DemoReseed() {
  useDemoReseed()
  return null
}

export default function App() {
  useEffect(() => {
    initDiskSync()

    // Login ke PocketBase sebelum sync: tanpa ini semua penyimpanan ke cloud ditolak 403
    // sehingga data input user hanya hidup di cache device dan hilang saat refresh.
    ensurePocketBaseAuth().catch((err) => {
      console.warn('[App] Autentikasi cloud gagal (data akan disimpan lokal dulu):', err)
    })

    // Jalankan auto-sync realtime antar-perangkat (PocketBase SSE & WiFi LAN)
    const stopNetworkSync = startNetworkSync()

    initializeStockSync().catch((err) => {
      console.warn('[App] Inisialisasi sinkronisasi stok:', err)
    })

    if (window.location.search.includes('lock')) {
      testForceLock()
      try {
        const cleanUrl = window.location.pathname + window.location.hash
        window.history.replaceState({}, '', cleanUrl)
      } catch {
        /* non-fatal */
      }
    }

    const cleanup = setupKeyboardLockListener()
    return () => {
      cleanup()
      stopNetworkSync()
    }
    }, [])

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <AppProvider>
          <AuthProvider>
            <DemoReseed />
            <Suspense fallback={<PageContentLoader />}>
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="plans" element={<Plans />} />
                  <Route path="units" element={<Units />} />
                  <Route path="pending-parts" element={<Navigate to="/units" replace />} />
                  <Route path="data-unit" element={<Navigate to="/units" replace />} />
                  <Route path="parts" element={<Parts />} />
                  <Route path="sourcing" element={<Sourcing />} />
                  <Route path="master" element={<Master />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<Dashboard />} />
                </Route>
              </Routes>
            </Suspense>
            <Toasts />
            <FatalErrorLockScreen />
          </AuthProvider>
        </AppProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}