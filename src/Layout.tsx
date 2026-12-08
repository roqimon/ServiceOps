import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom'
import { sysTodayISO } from './dates'
import { useApp } from './useApp'
import { getReminders } from './reminders'
import { ReminderModal } from './ui/ReminderModal'
import { FeedbackModal } from './ui/FeedbackModal'
import { WifiAccessModal } from './ui/WifiAccessModal'
import { LoginModal } from './ui/LoginModal'
import { SettingsModal } from './ui/SettingsModal'
import { BranchSwitchModal } from './ui/BranchSwitchModal'
import { MaintenanceScreen } from './ui/MaintenanceScreen'
import { MaintenanceModal } from './ui/MaintenanceModal'
import { useAuth } from './auth'
import { safeGetItem, safeSetItem } from './utils/storage'
import { preloadRoute } from './utils/routePreloader'
import { IconGrid, IconWrench, IconBox, IconZap, IconBook, IconPanelLeft, IconPanelRight, IconBell, IconSettings, IconClock, IconTruck, IconMessageSquare, IconTarget, IconNote } from './ui/Icons'

const NAV: { to: string; label: string; icon?: (p: { size?: number }) => React.JSX.Element }[] = [
  { to: '/', label: 'Dashboard', icon: IconGrid },
  { to: '/units', label: 'Data Unit', icon: IconTruck },
  { to: '/plans', label: 'Plan Service', icon: IconWrench },
  { to: '/parts', label: 'Spare Part', icon: IconBox },
  { to: '/sourcing', label: 'Project', icon: IconZap },
  { to: '/monitor-wo', label: 'Monitor WO', icon: IconClock },
  { to: '/auto-ticket', label: 'Auto Tiket', icon: IconNote },
  { to: '/master', label: 'Raw Data', icon: IconBook },
]

function Logo() {
  return (
    <span className="logo" aria-hidden>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
      </svg>
    </span>
  )
}

export function Layout() {
  useEffect(() => {
    const s = document.getElementById('app-splash')
    if (s) s.remove()
    ;(window as any).__hasAppLoaded = true
  }, [])
  const navigate = useNavigate()
  const location = useLocation()
  const isParts = location.pathname === '/parts'
  const { db } = useApp()
  const { canEdit, currentBranch, branchName, isSuperAdmin, maintenanceMode } = useAuth()
  const sysToday = sysTodayISO()

  const [collapsed, setCollapsed] = useState(() => safeGetItem('serviceops:sidebar', '0') === '1')
  const [showReminders, setShowReminders] = useState(false)
  const [showFeedback, setShowFeedback] = useState(false)
  const [showWifiModal, setShowWifiModal] = useState(false)
  const [showLoginModal, setShowLoginModal] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showBranchModal, setShowBranchModal] = useState(false)
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false)

  const reminders = useMemo(() => getReminders(db, sysToday), [db, sysToday])
  const openPlansCount = useMemo(() => (db.servicePlans || []).filter((p) => p && p.status !== 'done').length, [db.servicePlans])
  const pendingPartsCount = useMemo(() => (db.pendingParts || []).filter((p) => p && p.status === 'pending').length, [db.pendingParts])

  const navItems = useMemo(() => [
    { to: '/', label: 'Dashboard', icon: IconGrid },
    { to: '/units', label: 'Data Unit', icon: IconTruck },
    { to: '/plans', label: 'Plan Service', icon: IconWrench },
    { to: '/parts', label: 'Spare Part', icon: IconBox },
    { to: '/sourcing', label: 'Project', icon: IconZap },
    { to: '/monitor-wo', label: 'Monitor WO', icon: IconClock },
    { to: '/auto-ticket', label: 'Auto Tiket', icon: IconNote },
    { to: '/master', label: canEdit ? 'Raw Data' : 'Matrix Part', icon: IconBook },
  ], [canEdit])

  useEffect(() => {
    safeSetItem('serviceops:sidebar', collapsed ? '1' : '0')
  }, [collapsed])

  // Siapkan halaman navigasi utama setelah dashboard mulai stabil agar URL dan konten
  // tidak tertinggal satu sama lain pada kunjungan pertama, terutama di navigasi ponsel.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      preloadRoute('/plans')
      preloadRoute('/parts')
      preloadRoute('/sourcing')
      preloadRoute('/units')
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [])


  // If maintenance mode is active and user is not Super Admin (HO), display Maintenance Screen
  if (maintenanceMode && !isSuperAdmin) {
    return (
      <>
        <MaintenanceScreen onOpenAdminLogin={() => setShowBranchModal(true)} />
        <BranchSwitchModal
          open={showBranchModal}
          onClose={() => setShowBranchModal(false)}
        />
      </>
    )
  }

  return (
    <div className="app">
      {/* MOBILE TOP HEADER (< 768px) */}
      <header className="mobile-header">
        <div className="mobile-header-brand" onClick={() => setShowBranchModal(true)} style={{ cursor: 'pointer' }}>
          <Logo />
          {!isParts && (
            <div>
              <div className="mobile-header-title">Plan Service</div>
              <div className="mobile-header-subtitle" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {branchName} ▾
              </div>
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isSuperAdmin && (
            <button
              type="button"
              className="mobile-mode-chip"
              onClick={() => setShowMaintenanceModal(true)}
              style={{
                border: maintenanceMode ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(16, 185, 129, 0.4)',
                background: maintenanceMode ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                color: maintenanceMode ? '#ef4444' : '#10b981',
                cursor: 'pointer',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 6,
              }}
              title="Kontrol Mode Pemeliharaan"
            >
              {maintenanceMode ? '🚧 Kunci' : '🟢 Normal'}
            </button>
          )}
          <button
            type="button"
            className="mobile-mode-chip"
            onClick={() => setShowBranchModal(true)}
            style={{
              border: 'none',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              maxWidth: 115,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title="Klik untuk beralih cabang"
          >
            <span>🏢 {currentBranch === 'HO' ? 'Pusat' : currentBranch}</span>
            {isSuperAdmin ? <span style={{ fontSize: 9, opacity: 0.9 }}>👑</span> : (!canEdit && <span style={{ fontSize: 9, opacity: 0.8 }}>👁️</span>)}
            <span style={{ fontSize: 9 }}>▾</span>
          </button>
          {!canEdit && (
            <button
              type="button"
              className="mobile-bell-btn"
              onClick={() => setShowLoginModal(true)}
              aria-label="Login Editor"
              title="Mode Peninjau (Read-Only) — Klik untuk masukkan PIN Editor"
              style={{
                fontSize: 11,
                padding: '0 6px',
                background: 'rgba(234, 179, 8, 0.15)',
                color: 'var(--warn, #eab308)',
                fontWeight: 700,
                border: '1px solid rgba(234, 179, 8, 0.3)',
              }}
            >
              👁️ PIN
            </button>
          )}
          <button
            type="button"
            className={`mobile-bell-btn ${reminders.overdue.length > 0 ? 'has-overdue' : reminders.totalCount > 0 ? 'has-pending' : ''}`}
            onClick={() => setShowReminders(true)}
            aria-label="Reminder"
          >
            <IconBell size={18} />
            {reminders.totalCount > 0 && (
              <span className="mobile-bell-badge">{reminders.totalCount}</span>
            )}
          </button>
          <button
            type="button"
            className="mobile-bell-btn"
            onClick={() => setShowFeedback(true)}
            aria-label="Kotak Saran"
            title="Kotak Saran & Masukan Sistem"
          >
            <IconMessageSquare size={18} />
          </button>
        </div>
      </header>

      <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
        <div className="brand">
          <div
            className="brand-main"
            onClick={() => setShowBranchModal(true)}
            style={{ cursor: 'pointer' }}
            title="Klik untuk beralih cabang (Multi-Branch)"
          >
            <Logo />
            <div className="brand-info">
              <span className="brand-title">Plan Service</span>
              <span className="brand-subtitle" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                {branchName}{' '}
                {isSuperAdmin ? (
                  <span style={{ fontSize: 9.5, background: 'rgba(37, 99, 235, 0.2)', color: 'var(--accent)', padding: '0 4px', borderRadius: 3, fontWeight: 700 }}>
                    👑 Super User
                  </span>
                ) : !canEdit ? (
                  <span
                    onClick={(e) => {
                      e.stopPropagation()
                      setShowLoginModal(true)
                    }}
                    style={{ fontSize: 9.5, background: 'rgba(234, 179, 8, 0.2)', color: 'var(--warn)', padding: '0 4px', borderRadius: 3, fontWeight: 700, cursor: 'pointer' }}
                    title="Mode Peninjau (Read-Only) — Klik untuk masukkan PIN Editor"
                  >
                    👁️ Peninjau
                  </span>
                ) : null} ▾
              </span>
            </div>
          </div>
          <button
            className="toggle has-tip"
            data-tip={collapsed ? 'Buka sidebar' : 'Ciutkan sidebar'}
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Buka sidebar' : 'Ciutkan sidebar'}
          >
            {collapsed ? <IconPanelRight size={15} /> : <IconPanelLeft size={15} />}
          </button>
        </div>

        {isSuperAdmin && (
          <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)' }}>
            <button
              type="button"
              onClick={() => setShowMaintenanceModal(true)}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '6px 10px',
                borderRadius: 6,
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                border: maintenanceMode ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(16, 185, 129, 0.4)',
                background: maintenanceMode ? 'rgba(239, 68, 68, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                color: maintenanceMode ? '#ef4444' : '#10b981',
              }}
              title="Klik untuk mengontrol Mode Pemeliharaan Cabang"
            >
              <span>{maintenanceMode ? '🚧 Pemeliharaan: AKTIF' : '🟢 Akses Cabang: NORMAL'}</span>
              <span style={{ fontSize: 10, textDecoration: 'underline' }}>Atur</span>
            </button>
          </div>
        )}

        <nav className="nav">
          {navItems.map((i) => {
            const Ico = i.icon
            const badgeCount =
              i.to === '/plans' ? openPlansCount
              : undefined

            return (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.to === '/'}
                onMouseEnter={() => preloadRoute(i.to)}
                onFocus={() => preloadRoute(i.to)}
                onTouchStart={() => preloadRoute(i.to)}
                className={({ isActive }) => `nav-link has-tip${isActive ? ' active' : ''}`}
                data-tip={i.label}
              >
                {Ico ? (
                  <span className="ico"><Ico size={18} /></span>
                ) : (
                  <span className="ico" style={{ width: 0, margin: 0 }} />
                )}
                <span className="nav-label">{i.label}</span>
                {badgeCount !== undefined && badgeCount > 0 && (
                  <span className="nav-count-badge">{badgeCount}</span>
                )}
              </NavLink>
            )
          })}

          {/* Reminder Bell Navigation Item */}
          <button
            type="button"
            className={`reminder-nav-btn has-tip ${reminders.overdue.length > 0 ? 'has-overdue' : reminders.totalCount > 0 ? 'has-pending' : ''}${showReminders ? ' active' : ''}`}
            data-tip={`Pusat Alert & Pengingat: ${reminders.totalCount} pendingan (${reminders.overdue.length} Overdue, ${reminders.upcoming30d.length} H-30, ${reminders.upcoming7d.length} H-7${reminders.endWarrantyCount ? `, ${reminders.endWarrantyCount} End Warranty` : ''})`}
            onClick={() => setShowReminders(true)}
            aria-label="Buka Pengingat Garansi & Servis"
            style={{ marginTop: 4 }}
          >
            <span className="ico">
              <IconBell size={18} />
            </span>
            <span className="nav-label">Pengingat</span>
            {reminders.totalCount > 0 && (
              <span className={`reminder-badge ${reminders.overdue.length > 0 ? 'pulse' : ''}`}>
                {reminders.totalCount}
              </span>
            )}
          </button>
        </nav>

        <div className="sidebar-footer" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <button
            type="button"
            className="btn ghost small has-tip sidebar-feedback-btn"
            data-tip="Kotak Saran & Masukan Sistem"
            onClick={() => setShowFeedback(true)}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              justifyContent: 'flex-start',
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)',
              background: 'var(--panel-2)',
              cursor: 'pointer',
              color: 'var(--text)',
            }}
          >
            <span className="ico" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <IconMessageSquare size={18} />
            </span>
            <span className="footer-txt" style={{ fontWeight: 650, fontSize: 13 }}>
              Kotak Saran
            </span>
            <span
              className="feedback-pulse-dot"
              style={{
                marginLeft: 'auto',
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: 'var(--accent, #3b82f6)',
              }}
            />
          </button>

          <NavLink
            to="/settings"
            onMouseEnter={() => preloadRoute('/settings')}
            onFocus={() => preloadRoute('/settings')}
            onTouchStart={() => preloadRoute('/settings')}
            className={({ isActive }) => `btn ghost small has-tip sidebar-settings-btn${isActive ? ' active' : ''}`}
            data-tip={canEdit ? 'Pengaturan Aplikasi (Auto-Backup, WhatsApps, Keamanan PIN, Tema, Barcode HP)' : 'Pengaturan Aplikasi (Tema Tampilan, Barcode WiFi, Kotak Saran)'}
            style={{
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              justifyContent: 'flex-start',
              padding: '8px 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)',
              background: 'var(--panel-2)',
              cursor: 'pointer',
              color: 'var(--text)',
              textDecoration: 'none',
            }}
          >
            <span className="ico" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <IconSettings size={18} />
            </span>
            <span className="footer-txt" style={{ fontWeight: 650, fontSize: 13 }}>
              Setting
            </span>
            <span
              className="footer-txt"
              style={{
                marginLeft: 'auto',
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 4,
                background: 'rgba(34, 197, 94, 0.15)',
                color: 'var(--success, #10b981)',
                border: '1px solid rgba(34, 197, 94, 0.3)',
              }}
            >
              Online
            </span>
          </NavLink>
        </div>
      </aside>

      <main className="main">
        <Outlet />
      </main>

      {/* MOBILE BOTTOM NAVIGATION BAR (< 768px) */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        <NavLink
          to="/"
          end
          onTouchStart={() => preloadRoute('/')}
          onFocus={() => preloadRoute('/')}
          className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
        >
          <div className="mobile-nav-icon-wrap"><IconGrid size={17} /></div>
          <span>Dashboard</span>
        </NavLink>
        <NavLink
          to="/plans"
          onTouchStart={() => preloadRoute('/plans')}
          onFocus={() => preloadRoute('/plans')}
          className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
        >
          <div className="mobile-nav-icon-wrap">
            <IconWrench size={17} />
            {openPlansCount > 0 && <span className="mobile-nav-badge">{openPlansCount}</span>}
          </div>
          <span>Plan</span>
        </NavLink>
        <NavLink
          to="/parts"
          onTouchStart={() => preloadRoute('/parts')}
          onFocus={() => preloadRoute('/parts')}
          className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
        >
          <div className="mobile-nav-icon-wrap"><IconBox size={17} /></div>
          <span>Spare Part</span>
        </NavLink>
        <NavLink
          to="/sourcing"
          onTouchStart={() => preloadRoute('/sourcing')}
          onFocus={() => preloadRoute('/sourcing')}
          className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
        >
          <div className="mobile-nav-icon-wrap"><IconZap size={17} /></div>
          <span>Sourcing</span>
        </NavLink>
        <NavLink
          to="/master"
          onTouchStart={() => preloadRoute('/master')}
          onFocus={() => preloadRoute('/master')}
          className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
        >
          <div className="mobile-nav-icon-wrap"><IconBook size={17} /></div>
          <span>Raw Data</span>
        </NavLink>
        <NavLink
          to="/settings"
          onTouchStart={() => preloadRoute('/settings')}
          onFocus={() => preloadRoute('/settings')}
          className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}
        >
          <div className="mobile-nav-icon-wrap"><IconSettings size={17} /></div>
          <span>Setting</span>
        </NavLink>
      </nav>

      {/* Unified Settings Modal */}
      {showSettingsModal && (
        <SettingsModal
          onClose={() => setShowSettingsModal(false)}
          onOpenFeedback={() => setShowFeedback(true)}
          onOpenWifiModal={() => setShowWifiModal(true)}
        />
      )}

      {/* Reminder Modal */}
      {showReminders && (
        <ReminderModal
          onClose={() => setShowReminders(false)}
          onOpenWaBot={() => {
            setShowReminders(false)
            if (canEdit) {
              navigate('/settings?tab=whatsapp')
            } else {
              setShowLoginModal(true)
            }
          }}
        />
      )}

      {/* Kotak Saran, Req Fitur & Bug Modal */}
      {showFeedback && (
        <FeedbackModal onClose={() => setShowFeedback(false)} />
      )}

      {/* Akses HP Modal */}
      {showWifiModal && (
        <WifiAccessModal onClose={() => setShowWifiModal(false)} />
      )}

      {/* Login Editor PIN Modal */}
      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}

      {/* Multi-Branch Switcher Modal */}
      <BranchSwitchModal
        open={showBranchModal}
        onClose={() => setShowBranchModal(false)}
      />

      {/* Super Admin Maintenance Mode Modal */}
      <MaintenanceModal
        open={showMaintenanceModal}
        onClose={() => setShowMaintenanceModal(false)}
      />
    </div>
  )
}
