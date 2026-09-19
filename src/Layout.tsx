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
import { IconGrid, IconWrench, IconBox, IconZap, IconNote, IconBook, IconPanelLeft, IconPanelRight, IconBell, IconSettings, IconClock, IconTruck, IconMessageSquare } from './ui/Icons'

const NAV: { to: string; label: string; icon?: (p: { size?: number }) => React.JSX.Element }[] = [
  { to: '/', label: 'Dashboard', icon: IconGrid },
  { to: '/units', label: 'Data Unit', icon: IconTruck },
  { to: '/plans', label: 'Plan Service', icon: IconWrench },
  { to: '/parts', label: 'Spare Part', icon: IconBox },
  { to: '/sourcing', label: 'Sourcing', icon: IconZap },
  { to: '/mom', label: 'MOM', icon: IconNote },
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
  const openMomCount = useMemo(() => (db.momActions || []).filter((a) => a && !a.hidden && a.status === 'open').length, [db.momActions])
  const pendingPartsCount = useMemo(() => (db.pendingParts || []).filter((p) => p && p.status === 'pending').length, [db.pendingParts])

  const navItems = useMemo(() => [
    { to: '/', label: 'Dashboard', icon: IconGrid },
    { to: '/units', label: 'Data Unit', icon: IconTruck },
    { to: '/plans', label: 'Plan Service', icon: IconWrench },
    { to: '/parts', label: 'Spare Part', icon: IconBox },
    { to: '/sourcing', label: 'Sourcing', icon: IconZap },
    { to: '/mom', label: 'MOM', icon: IconNote },
    { to: '/master', label: canEdit ? 'Raw Data' : 'Matrix Part', icon: IconBook },
  ], [canEdit])

  useEffect(() => {
    safeSetItem('serviceops:sidebar', collapsed ? '1' : '0')
  }, [collapsed])

  // Global WhatsApp Auto-Alert Watcher:
  // Berjalan di semua halaman selama web ServiceOps dibuka di browser.
  // Jika mencapai jam jadwal (toleransi 0-2 menit), sistem otomatis mengeksekusi cron WhatsApp backend.
  useEffect(() => {
    if (!currentBranch) return

    const checkSchedule = async () => {
      try {
        const now = new Date()
        const dayOfWeek = now.getDay()
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6

        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`

        const cfg = (db as any)?.waAlertConfig || (db as any)?.waAlertSettings || {}
        const isLocked = cfg.isLocked !== undefined ? cfg.isLocked : (safeGetItem(`serviceops_alert_locked_${currentBranch}`, 'false') === 'true')
        if (!isLocked) return

        const scheduleDays = cfg.scheduleDays || safeGetItem(`serviceops_schedule_days_${currentBranch}`, 'workdays')
        if (scheduleDays === 'workdays' && isWeekend) return

        const dailySendTime = cfg.dailySendTime || safeGetItem(`serviceops_daily_send_time_${currentBranch}`, '06:00')
        if (!dailySendTime) return

        // Hitung selisih menit saat ini terhadap jadwal (toleransi 0 s/d 2 menit agar aman dari throttling browser)
        const [targetH, targetM] = dailySendTime.split(':').map(Number)
        const targetTotalMinutes = (isNaN(targetH) ? 6 : targetH) * 60 + (isNaN(targetM) ? 0 : targetM)
        const currentTotalMinutes = now.getHours() * 60 + now.getMinutes()
        const diffMinutes = currentTotalMinutes - targetTotalMinutes

        if (diffMinutes < 0 || diffMinutes > 2) return

        const scheduleKey = `${todayStr}_${dailySendTime}`
        const lastDispatchedSchedule = cfg.lastDispatchedSchedule || safeGetItem(`serviceops_last_auto_dispatched_${currentBranch}`, '')
        if (lastDispatchedSchedule === scheduleKey) return

        safeSetItem(`serviceops_last_auto_dispatched_${currentBranch}`, scheduleKey)

        console.log(`[ServiceOps Global Watcher] Jadwal ${dailySendTime} WIB tercapai! Menjalankan cron WhatsApp...`)
        const res = await fetch(`/api/cron/wa-alert?branch=${encodeURIComponent(currentBranch)}`)
        const json = await res.json()
        console.log('[ServiceOps Global Watcher] Selesai diproses:', json)
      } catch (err) {
        console.warn('[ServiceOps Global Watcher] Error:', err)
      }
    }

    const timer = setInterval(checkSchedule, 15000)
    checkSchedule()
    return () => clearInterval(timer)
  }, [currentBranch, db])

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
          <button
            type="button"
            className="mobile-bell-btn"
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
                  <span style={{ fontSize: 9.5, background: 'rgba(234, 179, 8, 0.2)', color: 'var(--warn)', padding: '0 4px', borderRadius: 3, fontWeight: 700 }}>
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
              : i.to === '/mom' ? openMomCount
              : undefined

            return (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.to === '/'}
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
            className={`reminder-nav-btn has-tip ${reminders.overdue.length || reminders.momCount ? 'has-overdue' : ''}`}
            data-tip={`Pusat Reminder: ${reminders.totalCount} pendingan (${reminders.momCount} Follow up MOM, ${reminders.overdue.length} Service Overdue, ${reminders.upcoming7d.length} Service H-7, ${reminders.upcoming30d.length} Service -30${reminders.endWarrantyCount ? `, ${reminders.endWarrantyCount} End Warranty` : ''})`}
            onClick={() => setShowReminders(true)}
            style={{ marginTop: 6 }}
          >
            <span className="ico"><IconBell size={18} /></span>
            <span className="nav-label">Reminder</span>
            {reminders.totalCount > 0 && (
              <span className={`reminder-badge ${reminders.overdue.length > 0 || reminders.momCount > 0 ? 'pulse' : ''}`}>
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
        <NavLink to="/" end className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap"><IconGrid size={17} /></div>
          <span>Dashboard</span>
        </NavLink>
        <NavLink to="/plans" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap">
            <IconWrench size={17} />
            {openPlansCount > 0 && <span className="mobile-nav-badge">{openPlansCount}</span>}
          </div>
          <span>Plan</span>
        </NavLink>
        <NavLink to="/parts" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap"><IconBox size={17} /></div>
          <span>Spare Part</span>
        </NavLink>
        <NavLink to="/sourcing" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap"><IconZap size={17} /></div>
          <span>Sourcing</span>
        </NavLink>
        <NavLink to="/units" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap">
            <IconTruck size={17} />
          </div>
          <span>Data Unit</span>
        </NavLink>
        <NavLink to="/mom" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap">
            <IconNote size={17} />
            {openMomCount > 0 && <span className="mobile-nav-badge">{openMomCount}</span>}
          </div>
          <span>MOM</span>
        </NavLink>
        <NavLink to="/master" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
          <div className="mobile-nav-icon-wrap"><IconBook size={17} /></div>
          <span>Raw Data</span>
        </NavLink>
        <NavLink to="/settings" className={({ isActive }) => `mobile-nav-item${isActive ? ' active' : ''}`}>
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