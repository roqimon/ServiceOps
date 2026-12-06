import React from 'react'

export interface DonutSlice {
  key: string
  label: string
  value: number
  color: string
}

const SPARK_PATHS: Record<string, string> = {
  blue: 'M2 22 L14 16 L24 19 L36 10 L48 14 L60 5',
  red: 'M2 14 L14 18 L24 11 L36 16 L48 8 L60 12',
  amber: 'M2 19 L14 15 L24 17 L36 12 L48 13 L60 7',
  green: 'M2 22 L14 18 L24 15 L36 13 L48 9 L60 4',
}

export type KpiTone = 'blue' | 'red' | 'amber' | 'green'

const KPI_PALETTE: Record<
  KpiTone,
  { bg: string; border: string; iconBg: string; iconColor: string; sparkColor: string }
> = {
  blue: {
    bg: 'linear-gradient(135deg, #F4F8FF 0%, #FFFFFF 75%)',
    border: '#DCEAFE',
    iconBg: '#2563EB',
    iconColor: '#FFFFFF',
    sparkColor: '#3B82F6',
  },
  red: {
    bg: 'linear-gradient(135deg, #FFF5F6 0%, #FFFFFF 75%)',
    border: '#FFE0E4',
    iconBg: '#F43F5E',
    iconColor: '#FFFFFF',
    sparkColor: '#F43F5E',
  },
  amber: {
    bg: 'linear-gradient(135deg, #FFFBF2 0%, #FFFFFF 75%)',
    border: '#FDE8C4',
    iconBg: '#F59E0B',
    iconColor: '#FFFFFF',
    sparkColor: '#F59E0B',
  },
  green: {
    bg: 'linear-gradient(135deg, #F2FCF7 0%, #FFFFFF 75%)',
    border: '#D1F5E3',
    iconBg: '#10B981',
    iconColor: '#FFFFFF',
    sparkColor: '#10B981',
  },
}

export function ModernKpiCard({
  tone,
  label,
  value,
  sub,
  icon,
  active,
  onClick,
}: {
  tone: KpiTone
  label: string
  value: number | string
  sub: string
  icon: React.ReactNode
  active?: boolean
  onClick?: () => void
}) {
  const pal = KPI_PALETTE[tone]
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: pal.bg,
        border: active ? `1.5px solid ${pal.iconBg}` : `1px solid ${pal.border}`,
        borderRadius: 16,
        padding: '15px 18px',
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.03)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        textAlign: 'left',
        cursor: onClick ? 'pointer' : 'default',
        position: 'relative',
        overflow: 'hidden',
        transition: 'transform 140ms ease, box-shadow 140ms ease',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 14,
            background: pal.iconBg,
            color: pal.iconColor,
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
            boxShadow: `0 6px 14px -4px ${pal.iconBg}66`,
          }}
        >
          {icon}
        </div>
        <div style={{ minWidth: 0 }}>
          <div
            style={{
              fontSize: '0.69rem',
              fontWeight: 700,
              color: '#64748B',
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
            }}
          >
            {label}
          </div>
          <div
            style={{
              fontSize: '1.65rem',
              fontWeight: 800,
              color: '#0F172A',
              lineHeight: 1.15,
              margin: '2px 0',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {value}
          </div>
          <div
            style={{
              fontSize: '0.72rem',
              color: '#64748B',
              fontWeight: 500,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {sub}
          </div>
        </div>
      </div>

      {/* Subtle decorative sparkline matching mockup */}
      <svg
        width="62"
        height="26"
        viewBox="0 0 62 26"
        fill="none"
        style={{ flexShrink: 0, alignSelf: 'flex-end', opacity: 0.78 }}
        aria-hidden
      >
        <path
          d={SPARK_PATHS[tone]}
          stroke={pal.sparkColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  )
}

/**
 * Donut Chart ber-ring tebal proporsional dengan 1-kolom daftar vertikal agar teks selalu terbaca utuh.
 */
export function ThickDonutSection({
  centerValue,
  centerCaption,
  slices,
  activeKey,
  onSelect,
}: {
  centerValue: number | string
  centerCaption: string
  slices: DonutSlice[]
  activeKey?: string | null
  onSelect?: (key: string) => void
}) {
  const size = 152
  const strokeWidth = 22
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const positiveSlices = slices.filter((s) => s.value > 0)
  const total = positiveSlices.reduce((acc, s) => acc + s.value, 0)
  const gapLen = positiveSlices.length > 1 ? 3.5 : 0

  const arcs = positiveSlices.reduce<Array<DonutSlice & { drawLen: number; offset: number; nextAcc: number }>>(
    (acc, slice) => {
      const prevAcc = acc.length > 0 ? acc[acc.length - 1].nextAcc : 0
      const rawLen = total > 0 ? (slice.value / total) * circumference : 0
      const drawLen = Math.max(2, rawLen - gapLen)
      acc.push({
        ...slice,
        drawLen,
        offset: -prevAcc,
        nextAcc: prevAcc + rawLen,
      })
      return acc
    },
    [],
  )

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap' }}>
      <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(-90deg)' }}>
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#F1F5F9" strokeWidth={strokeWidth} />
          {arcs.map((arc) => {
            const isDimmed = Boolean(activeKey && activeKey !== 'ALL' && activeKey !== arc.key)
            return (
              <circle
                key={arc.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={arc.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${arc.drawLen} ${circumference}`}
                strokeDashoffset={arc.offset}
                opacity={isDimmed ? 0.32 : 1}
                style={{ cursor: onSelect ? 'pointer' : 'default', transition: 'opacity 150ms ease' }}
                onClick={() => onSelect?.(arc.key)}
              />
            )
          })}
        </svg>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <span style={{ fontSize: '1.65rem', fontWeight: 800, color: '#0F172A', lineHeight: 1.05, fontVariantNumeric: 'tabular-nums' }}>
            {centerValue}
          </span>
          <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#64748B', letterSpacing: '0.05em', textTransform: 'uppercase', marginTop: 3 }}>
            {centerCaption}
          </span>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 190, display: 'grid', gap: 8 }}>
        {slices.map((s) => {
          const isSelected = activeKey === s.key
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => onSelect?.(s.key)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '6px 10px',
                borderRadius: 10,
                background: isSelected ? '#F1F5F9' : 'transparent',
                border: 'none',
                cursor: onSelect ? 'pointer' : 'default',
                textAlign: 'left',
                width: '100%',
              }}
            >
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: s.color, flexShrink: 0 }} />
              <span style={{ fontSize: '0.82rem', fontWeight: isSelected ? 700 : 500, color: '#334155', flex: 1 }}>
                {s.label}
              </span>
              <span style={{ fontSize: '0.9rem', fontWeight: 800, color: '#0F172A', fontVariantNumeric: 'tabular-nums' }}>
                {s.value}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const AVATAR_PALETTES = [
  { bg: '#E0EAFF', color: '#1D4ED8' },
  { bg: '#FEF3C7', color: '#B45309' },
  { bg: '#DCFCE7', color: '#15803D' },
  { bg: '#EDE9FE', color: '#6D28D9' },
  { bg: '#FCE7F3', color: '#BE185D' },
  { bg: '#E0F2FE', color: '#0369A1' },
]

export function MechanicAvatar({ name }: { name: string }) {
  const clean = (name || '').trim()
  const parts = clean.split(/\s+/).filter(Boolean)
  const initials =
    parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}`.toUpperCase() : clean ? clean.slice(0, 2).toUpperCase() : '?'
  let hash = 0
  for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) | 0
  const pal =
    clean && clean !== 'Belum Di-assign'
      ? AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length]
      : { bg: '#FEF3C7', color: '#B45309' }

  return (
    <span
      style={{
        width: 26,
        height: 26,
        borderRadius: '50%',
        background: pal.bg,
        color: pal.color,
        fontSize: '0.68rem',
        fontWeight: 750,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {initials}
    </span>
  )
}

export function WorkflowStageBadge({ stage, fallbackStatus }: { stage?: string; fallbackStatus: string }) {
  const label = stage || (fallbackStatus === 'ACTIVE' ? 'In Progress' : 'Close')
  let bg = '#EFF6FF'
  let color = '#1D4ED8'
  if (label === 'Accept') {
    bg = '#FEF3C7'
    color = '#B45309'
  } else if (label === 'WO Report Submitted' || label === 'Inspection Approved') {
    bg = '#ECFDF5'
    color = '#047857'
  } else if (label === 'Completed') {
    bg = '#F1F5F9'
    color = '#475569'
  } else if (label === 'Reject') {
    bg = '#FEF2F2'
    color = '#B91C1C'
  } else if (label === 'SPB Cust Uploaded') {
    bg = '#F5F3FF'
    color = '#6D28D9'
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: '0.73rem',
        fontWeight: 650,
        background: bg,
        color,
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color }} />
      {label}
    </span>
  )
}

export function SlaBadge({
  slaStatus,
  diffDays,
}: {
  slaStatus: 'OVERDUE' | 'WARNING' | 'OK' | 'CLOSED'
  diffDays: number
}) {
  const cfg =
    slaStatus === 'OVERDUE'
      ? { bg: '#FEF2F2', color: '#DC2626', label: `Overdue -${Math.abs(diffDays)}h` }
      : slaStatus === 'WARNING'
        ? { bg: '#FFFBEB', color: '#D97706', label: `Warning +${diffDays}h` }
        : slaStatus === 'OK'
          ? { bg: '#ECFDF5', color: '#059669', label: `Aman +${diffDays}h` }
          : { bg: '#F1F5F9', color: '#475569', label: 'Close' }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 10px',
        borderRadius: 999,
        fontSize: '0.73rem',
        fontWeight: 700,
        background: cfg.bg,
        color: cfg.color,
        whiteSpace: 'nowrap',
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: cfg.color }} />
      {cfg.label}
    </span>
  )
}
