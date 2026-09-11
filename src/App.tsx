import { lazy, Suspense, useEffect } from 'react'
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

// Lazy-load setiap halaman → hanya di-download saat menu dibuka (code-splitting)
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Plans = lazy(() => import('./pages/Plans'))
const Units = lazy(() => import('./pages/Units'))
const Parts = lazy(() => import('./pages/Parts'))
const Mom = lazy(() => import('./pages/Mom'))
const Master = lazy(() => import('./pages/Master'))
const Settings = lazy(() => import('./pages/Settings'))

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