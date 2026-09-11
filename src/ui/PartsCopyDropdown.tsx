import { useState, useRef, useEffect } from 'react'
import { copyTsv } from '../export'
import { fmt } from '../dates'
import { cleanModel } from '../rules'
import type { ServicePlan, Unit, Customer, PartStatus } from '../types'
import { IconCopy, IconChevronDown } from './Icons'

export interface PlanWithParts {
  plan: ServicePlan
  unit?: Unit
  customer?: Customer
  customerDisplayName: string
  zone: string
  parts: { material: string; description: string; qty: number; uom?: string; id?: string; support?: string; remarks?: string }[]
  totalQty: number
  uniqueSkuCount: number
  effectiveDate?: string
}

export interface AggregatedPartItem {
  material: string
  description: string
  totalQty: number
  uom?: string
  support?: string
  remarks?: string
  units: { model: string; serial: string; customer: string; qty: number; uom?: string; date: string; job: string }[]
}

export function aggregatePartsByMaterial(plans: PlanWithParts[]): AggregatedPartItem[] {
  const map = new Map<string, {
    material: string
    description: string
    totalQty: number
    uom?: string
    supports: Set<string>
    remarks: Set<string>
    units: { model: string; serial: string; customer: string; qty: number; uom?: string; date: string; job: string }[]
  }>()

  for (const p of plans) {
    const cust = p.customerDisplayName
    const model = cleanModel(p.unit?.model || p.plan.unitModel) || 'Unit'
    const serial = p.unit?.serial || p.plan.serial || 'SN'
    const date = p.effectiveDate || p.plan.plannedDate
    const job = p.plan.serviceType || p.plan.job || 'Servis'

    for (const pt of p.parts) {
      const key = pt.material.trim().toUpperCase()
      const sup = pt.support?.trim()
      const rem = pt.remarks?.trim()
      const existing = map.get(key)
      if (existing) {
        existing.totalQty += pt.qty
        if (!existing.uom && pt.uom) existing.uom = pt.uom
        if (sup) existing.supports.add(sup)
        if (rem) existing.remarks.add(rem)
        existing.units.push({ model, serial, customer: cust, qty: pt.qty, uom: pt.uom, date, job })
      } else {
        const supports = new Set<string>()
        if (sup) supports.add(sup)
        const remarks = new Set<string>()
        if (rem) remarks.add(rem)
        map.set(key, {
          material: pt.material,
          description: pt.description,
          totalQty: pt.qty,
          uom: pt.uom || 'PC',
          supports,
          remarks,
          units: [{ model, serial, customer: cust, qty: pt.qty, uom: pt.uom, date, job }],
        })
      }
    }
  }

  return Array.from(map.values())
    .map((item) => ({
      material: item.material,
      description: item.description,
      totalQty: item.totalQty,
      uom: item.uom || 'PC',
      support: Array.from(item.supports).join(', ') || '—',
      remarks: Array.from(item.remarks).join('; ') || '—',
      units: item.units,
    }))
    .sort((a, b) => {
      const aBp = (a.support || '').toLowerCase().includes('bina pertiwi')
      const bBp = (b.support || '').toLowerCase().includes('bina pertiwi')
      if (aBp && !bBp) return -1
      if (!aBp && bBp) return 1
      return b.totalQty - a.totalQty || a.material.localeCompare(b.material)
    })
}

export function readinessLabel(status?: PartStatus | string): string {
  switch (status) {
    case 'ready':
      return 'Ready'
    case 'partial':
      return 'Partial'
    case 'by-customer':
      return 'By Customer'
    case 'not-ready':
    default:
      return 'Not Ready'
  }
}

export interface PartsCopyDropdownProps {
  plans: PlanWithParts[]
  title?: string
  label?: string
  buttonClassName?: string
  buttonStyle?: React.CSSProperties
  align?: 'left' | 'right'
  mode?: 'full' | 'subgroup' | 'unit'
  unitInfo?: {
    model: string
    serial: string
    job: string
    date: string
    customer: string
  }
}

export function PartsCopyDropdown({
  plans,
  label = 'Salin',
  buttonClassName = 'btn',
  buttonStyle,
  align = 'right',
  mode = 'full',
  unitInfo,
}: PartsCopyDropdownProps) {
  const [open, setOpen] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const handleAction = (key: string, fn: () => void) => {
    fn()
    setCopiedKey(key)
    setTimeout(() => {
      setCopiedKey(null)
      setOpen(false)
    }, 450)
  }

  // 1. BY PART NUMBER (DEFAULT)
  const copyByPartNumber = () => {
    if (plans.length === 1 && plans[0].parts.length > 0) {
      const p = plans[0]
      const headers = ['Part Number', 'Material Description', 'Qty', 'Satuan', 'Support', 'Remarks']
      const rows = p.parts.map((pt) => [
        pt.material,
        pt.description,
        String(pt.qty),
        pt.uom || 'PC',
        pt.support || '—',
        pt.remarks || '—',
      ])
      copyTsv(headers, rows, `Disalin (By Part Number): ${rows.length} Part Number unit ini`)
      return
    }

    const headers = ['Part Number', 'Material Description', 'Total Qty', 'Satuan', 'Support', 'Remarks']
    const aggregated = aggregatePartsByMaterial(plans)
    const rows = aggregated.map((item) => [
      item.material,
      item.description,
      String(item.totalQty),
      item.uom || 'PC',
      item.support || '—',
      item.remarks || '—',
    ])
    const totalQty = aggregated.reduce((s, it) => s + it.totalQty, 0)
    copyTsv(headers, rows, `Disalin (By Part Number): ${aggregated.length} SKU Part Number (${totalQty} pcs)`)
  }

  // 2. BY CUSTOMER
  const copyByCustomer = () => {
    const headers = [
      'Customer',
      'Model Unit',
      'Serial Number',
      'Pekerjaan / Job',
      'Tanggal Plan',
      'Part Number',
      'Material Description',
      'Qty',
      'Satuan',
      'Support',
      'Remarks',
      'Part Readiness',
    ]
    const sortedPlans = [...plans].sort((a, b) =>
      a.customerDisplayName.localeCompare(b.customerDisplayName) ||
      (a.effectiveDate || '').localeCompare(b.effectiveDate || '') ||
      cleanModel(a.unit?.model || a.plan.unitModel).localeCompare(cleanModel(b.unit?.model || b.plan.unitModel))
    )
    const rows = sortedPlans.flatMap((it) => {
      const c = it.customerDisplayName
      const u = cleanModel(it.unit?.model || it.plan.unitModel) || '—'
      const s = it.unit?.serial || it.plan.serial || '—'
      const j = it.plan.serviceType || it.plan.job || '—'
      const d = fmt(it.effectiveDate || it.plan.plannedDate)
      const r = readinessLabel(it.plan.partStatus)
      if (it.parts.length === 0) {
        return [[c, u, s, j, d, '—', 'Belum ada spare part terpetakan', '0', 'PC', '—', '—', r]]
      }
      return it.parts.map((p) => [
        c,
        u,
        s,
        j,
        d,
        p.material,
        p.description,
        String(p.qty),
        p.uom || 'PC',
        p.support || '—',
        p.remarks || '—',
        r,
      ])
    })
    copyTsv(headers, rows, `Disalin (By Customer): ${rows.length} baris kebutuhan part`)
  }

  const isDisabled = plans.length === 0

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <div
        className={buttonClassName}
        style={{
          display: 'inline-flex',
          alignItems: 'stretch',
          padding: 0,
          overflow: 'hidden',
          ...buttonStyle,
        }}
      >
        {/* Tombol Utama: Eksekusi Tipe 1 - By Part Number (Default) */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={(e) => {
            e.stopPropagation()
            handleAction('by_pn', copyByPartNumber)
          }}
          title="Klik untuk langsung menyalin: By Part Number (default)"
          style={{
            background: 'transparent',
            border: 'none',
            color: copiedKey ? 'var(--good)' : 'inherit',
            cursor: isDisabled ? 'not-allowed' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: buttonClassName.includes('small') ? '3px 8px' : '7px 13px',
            fontSize: 'inherit',
            fontWeight: 'inherit',
            userSelect: 'none',
            transition: 'color 0.15s ease',
          }}
        >
          {copiedKey ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--good)' }}>
              <svg width={buttonClassName.includes('small') ? 11 : 14} height={buttonClassName.includes('small') ? 11 : 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', opacity: 0.9 }}>
              <IconCopy size={buttonClassName.includes('small') ? 12 : 14} />
            </span>
          )}
          <span>{copiedKey ? 'Tersalin!' : label}</span>
        </button>

        {/* Tombol Toggle Chevron Dropdown */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={(e) => {
            e.stopPropagation()
            setOpen(!open)
          }}
          title="Pilih tipe format salin (By Part Number / By Customer)"
          style={{
            background: 'transparent',
            border: 'none',
            borderLeft: '1px solid var(--border-strong)',
            opacity: 0.85,
            color: 'inherit',
            cursor: isDisabled ? 'not-allowed' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: buttonClassName.includes('small') ? '3px 6px' : '7px 9px',
            userSelect: 'none',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }}>
            <IconChevronDown size={buttonClassName.includes('small') ? 10 : 12} />
          </span>
        </button>
      </div>

      {open && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 'calc(100% + 5px)',
            [align === 'right' ? 'right' : 'left']: 0,
            zIndex: 99999,
            width: '320px',
            maxWidth: '92vw',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            boxShadow: 'var(--shadow-xl)',
            padding: '6px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
            fontSize: '11.5px',
            animation: 'fadeIn 0.12s ease-out',
          }}
        >
          {/* Header Dropdown */}
          <div
            style={{
              padding: '5px 8px',
              background: 'var(--bg-soft)',
              borderRadius: '5px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ fontWeight: 800, color: 'var(--text)', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span>📋</span> Pilihan Tipe Salin
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--muted)',
                cursor: 'pointer',
                fontSize: '11px',
                padding: '0 2px',
              }}
              title="Tutup"
            >
              ✕
            </button>
          </div>

          {/* OPSI 1: BY PART NUMBER (DEFAULT) */}
          <MenuItem
            icon="📦"
            title="1. By Part Number (default)"
            sub={
              mode === 'unit'
                ? 'Salin part number & qty unit ini'
                : 'Rekap gabungan: Part Number, Deskripsi, Total Qty'
            }
            badge="★ DEFAULT"
            badgeColor="var(--good)"
            active={copiedKey === 'by_pn'}
            onClick={() => handleAction('by_pn', copyByPartNumber)}
          />

          {/* OPSI 2: BY CUSTOMER */}
          <MenuItem
            icon="🏢"
            title="2. By Customer"
            sub={
              mode === 'unit'
                ? `Rincian unit untuk ${unitInfo?.customer || plans[0]?.customerDisplayName || 'Customer'}`
                : 'Format detail 12 kolom per customer & unit'
            }
            active={copiedKey === 'by_cust'}
            onClick={() => handleAction('by_cust', copyByCustomer)}
          />
        </div>
      )}
    </div>
  )
}

function MenuItem({
  icon,
  title,
  sub,
  active,
  badge,
  badgeColor,
  onClick,
}: {
  icon: string
  title: string
  sub?: string
  active?: boolean
  badge?: string
  badgeColor?: string
  onClick: () => void
}) {
  return (
    <div
      onClick={onClick}
      style={{
        padding: '7px 9px',
        borderRadius: '6px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'flex-start',
        gap: '8px',
        background: active ? 'var(--good-soft)' : 'transparent',
        transition: 'all 0.15s ease',
        userSelect: 'none',
      }}
      onMouseEnter={(e) => {
        if (!active) e.currentTarget.style.background = 'var(--panel-2)'
      }}
      onMouseLeave={(e) => {
        if (!active) e.currentTarget.style.background = 'transparent'
      }}
    >
      <span style={{ fontSize: '14px', lineHeight: 1.2, flexShrink: 0 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
          <span style={{ fontWeight: 700, color: active ? 'var(--good)' : 'var(--text)', fontSize: '11.5px' }}>
            {title}
          </span>
          {badge && (
            <span
              style={{
                fontSize: '9px',
                fontWeight: 800,
                padding: '1px 4px',
                borderRadius: '3px',
                background: badge === '★ DEFAULT' ? 'var(--good-soft)' : 'var(--accent-soft)',
                color: badgeColor || (badge === '★ DEFAULT' ? 'var(--good)' : 'var(--accent)'),
                border: badge === '★ DEFAULT' ? '1px solid var(--good-border)' : 'none',
                whiteSpace: 'nowrap',
              }}
            >
              {badge}
            </span>
          )}
          {active && <span style={{ fontSize: '11px', color: 'var(--good)', fontWeight: 900 }}>✓ Tersalin!</span>}
        </div>
        {sub && (
          <div style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '2px', lineHeight: 1.3 }}>
            {sub}
          </div>
        )}
      </div>
    </div>
  )
}
