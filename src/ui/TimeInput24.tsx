import React from 'react'

interface TimeInput24Props {
  value: string // 'HH:mm'
  onChange: (val: string) => void
  label?: string
}

export function TimeInput24({ value, onChange, label }: TimeInput24Props) {
  const parts = (value || '12:00').split(':')
  const hRaw = parseInt(parts[0], 10)
  const mRaw = parseInt(parts[1], 10)

  const currentH = String(isNaN(hRaw) ? 12 : Math.min(23, Math.max(0, hRaw))).padStart(2, '0')
  const currentM = String(isNaN(mRaw) ? 0 : Math.min(59, Math.max(0, mRaw))).padStart(2, '0')

  const handleHourChange = (newH: string) => {
    onChange(`${newH}:${currentM}`)
  }

  const handleMinuteChange = (newM: string) => {
    onChange(`${currentH}:${newM}`)
  }

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
  const minutes = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      {label && (
        <label className="label" style={{ fontWeight: 700, fontSize: 12 }}>
          {label}
        </label>
      )}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 6,
          padding: '2px 8px',
          height: 36,
          boxShadow: 'var(--shadow-sm, none)',
        }}
      >
        <span style={{ fontSize: 13, color: 'var(--muted)' }}>🕒</span>
        
        {/* Dropdown Jam 00 - 23 (24 Jam Penuh) */}
        <select
          value={currentH}
          onChange={(e) => handleHourChange(e.target.value)}
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--text)',
            fontSize: 13.5,
            fontWeight: 750,
            cursor: 'pointer',
            padding: '2px 2px',
            outline: 'none',
            fontFamily: 'var(--mono, monospace)',
          }}
          title="Pilih Jam (00 - 23)"
        >
          {hours.map((h) => (
            <option key={h} value={h} style={{ background: 'var(--panel)', color: 'var(--text)' }}>
              {h} : 00
            </option>
          ))}
        </select>

        <span style={{ fontWeight: 800, color: 'var(--text)', fontSize: 14 }}>:</span>

        {/* Dropdown Menit 00 - 59 */}
        <select
          value={currentM}
          onChange={(e) => handleMinuteChange(e.target.value)}
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--text)',
            fontSize: 13.5,
            fontWeight: 750,
            cursor: 'pointer',
            padding: '2px 2px',
            outline: 'none',
            fontFamily: 'var(--mono, monospace)',
          }}
          title="Pilih Menit (00 - 59)"
        >
          {minutes.map((m) => (
            <option key={m} value={m} style={{ background: 'var(--panel)', color: 'var(--text)' }}>
              {m}
            </option>
          ))}
        </select>

        <span
          style={{
            marginLeft: 'auto',
            fontSize: 10,
            fontWeight: 800,
            color: 'var(--accent, #2563eb)',
            background: 'var(--accent-soft, rgba(37, 99, 235, 0.12))',
            padding: '2px 6px',
            borderRadius: 4,
            letterSpacing: '0.04em',
            textTransform: 'uppercase',
          }}
        >
          24 Jam
        </span>
      </div>
    </div>
  )
}
