const routeLoaders: Record<string, () => Promise<unknown>> = {
  '/': () => import('../pages/DashboardWrapper'),
  '/plans': () => import('../pages/Plans'),
  '/units': () => import('../pages/Units'),
  '/parts': () => import('../pages/Parts'),
  '/sourcing': () => import('../pages/Sourcing'),
  '/master': () => import('../pages/Master'),
  '/referensi': () => import('../pages/ReferensiBpNet'),
  '/monitor-wo': () => import('../pages/MonitorWo'),
  '/auto-ticket': () => import('../pages/AutoTicket'),
  '/settings': () => import('../pages/Settings'),
}

/** Start loading a lazy route before the user opens it. */
export function preloadRoute(path: string): void {
  const route = (path || '/').split('?')[0].toLowerCase()
  const load = routeLoaders[route]
  if (load) void load().catch(() => {})
}
