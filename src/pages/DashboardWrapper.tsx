import { useState, useEffect } from 'react'
import Dashboard from './Dashboard'
import DashboardV2 from './DashboardV2'
import { safeGetItem, safeSetItem } from '../utils/storage'

export default function DashboardWrapper() {
  const [mode, setMode] = useState<'v2' | 'classic'>(() => {
    const saved = safeGetItem('serviceops:dashboard_mode', 'v2')
    return saved === 'classic' ? 'classic' : 'v2'
  })

  useEffect(() => {
    safeSetItem('serviceops:dashboard_mode', mode)
  }, [mode])

  if (mode === 'classic') {
    return (
      <div style={{ position: 'relative' }}>
        {/* Switch back banner */}
        <div
          style={{
            background: 'var(--accent-soft)',
            borderBottom: '1px solid var(--accent-border)',
            padding: '8px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 12,
            color: 'var(--accent)',
            fontWeight: 650,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>📋</span>
            <span>Anda sedang melihat <strong>Dashboard Tampilan Klasik</strong>.</span>
          </div>
          <button
            type="button"
            className="btn primary small"
            onClick={() => setMode('v2')}
            style={{ fontSize: 11, padding: '3px 10px', fontWeight: 800 }}
          >
            🚀 Beralih ke Dashboard V2 (Interaktif)
          </button>
        </div>
        <Dashboard />
      </div>
    )
  }

  return <DashboardV2 onSwitchToClassic={() => setMode('classic')} />
}
