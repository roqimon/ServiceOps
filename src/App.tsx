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

// Lazy-load setiap halaman dengan auto-retry saat deployment baru / network skew
const Dashboard = lazyWithRetry(() => import('./pages/DashboardWrapper'), 'Dashboard')
const Plans = lazyWithRetry(() => import('./pages/Plans'), 'Plans')
const Units = lazyWithRetry(() => import('./pages/Units'), 'Units')
const Parts = lazyWithRetry(() => import('./pages/Parts'), 'Parts')
const Sourcing = lazyWithRetry(() => import('./pages/Sourcing'), 'Sourcing')
const Mom = lazyWithRetry(() => import('./pages/Mom'), 'Mom')
const Master = lazyWithRetry(() => import('./pages/Master'), 'Master')
const Settings = lazyWithRetry(() => import('./pages/Settings'), 'Settings')

function DemoReseed() {
  useDemoReseed()
  return null
}

function PageLoader() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px 0', color: 'var(--muted)', fontSize: 13 }}>
      Memuat…
    </div>
  )
}

export default function App() {
  useEffect(() => {
    // Inisialisasi sinkronisasi disk fisik (data/db.json)
    initDiskSync()

    // Jalankan auto-sync lintas perangkat (WiFi LAN HP/Laptop)
    const stopNetworkSync = startNetworkSync()

    // Jalankan sinkronisasi stok antara Spare Part (PPLB) dan Part Sourcing Nasional
    initializeStockSync().catch((err) => {
      console.warn('[App] Inisialisasi sinkronisasi stok:', err)
    })

    // Jika URL mengandung ?lock, langsung kunci aplikasi seketika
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
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route element={<Layout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="plans" element={<Plans />} />
                  <Route path="units" element={<Units />} />
                  <Route path="pending-parts" element={<Navigate to="/units" replace />} />
                  <Route path="data-unit" element={<Navigate to="/units" replace />} />
                  <Route path="parts" element={<Parts />} />
                  <Route path="sourcing" element={<Sourcing />} />
                  <Route path="mom" element={<Mom />} />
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