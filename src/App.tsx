import { Suspense, useEffect } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { ThemeProvider } from './theme'
import { AppProvider } from './useApp'
import { AuthProvider } from './auth'
import { Layout } from './Layout'
import { Toasts } from './ui/Toasts'
import { useDemoReseed, initDiskSync, startNetworkSync } from './db'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { lazyWithRetry } from './utils/lazyWithRetry'
import { ensurePocketBaseAuth } from './pocketbase'

import { PageContentLoader } from './ui/PageContentLoader'

const Dashboard = lazyWithRetry(() => import('./pages/DashboardWrapper'))
const Plans = lazyWithRetry(() => import('./pages/Plans'))
const Units = lazyWithRetry(() => import('./pages/Units'))
const Parts = lazyWithRetry(() => import('./pages/Parts'))
const Sourcing = lazyWithRetry(() => import('./pages/Sourcing'))
const Master = lazyWithRetry(() => import('./pages/Master'))
const Settings = lazyWithRetry(() => import('./pages/Settings'))
const Performance = lazyWithRetry(() => import('./pages/Performance'))
const DemandFinder = lazyWithRetry(() => import('./pages/DemandFinder'))
const MonitorWo = lazyWithRetry(() => import('./pages/MonitorWo'))
const AutoTicket = lazyWithRetry(() => import('./pages/AutoTicket'))
const ReferensiBpNet = lazyWithRetry(() => import('./pages/ReferensiBpNet'))
const DashboardOperational = lazyWithRetry(() => import('./pages/DashboardOperational'))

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

    return () => {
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
                <Route path="v2" element={<DashboardOperational />} />
                <Route element={<Layout />}>
                  <Route index element={<Dashboard />} />
                  <Route path="plans" element={<Plans />} />
                  <Route path="performance" element={<Performance />} />
                  <Route path="units" element={<Units />} />
                  <Route path="demand-finder" element={<DemandFinder />} />
                  <Route path="pending-parts" element={<Navigate to="/units" replace />} />
                  <Route path="data-unit" element={<Navigate to="/units" replace />} />
                  <Route path="parts" element={<Parts />} />
                  <Route path="sourcing" element={<Sourcing />} />
                  <Route path="monitor-wo" element={<MonitorWo />} />
                  <Route path="auto-ticket" element={<AutoTicket />} />
                  <Route path="master" element={<Master />} />
                  <Route path="referensi" element={<ReferensiBpNet />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="*" element={<Dashboard />} />
                </Route>
              </Routes>
            </Suspense>
            <Toasts />
          </AuthProvider>
        </AppProvider>
      </ThemeProvider>
    </ErrorBoundary>
  )
}
