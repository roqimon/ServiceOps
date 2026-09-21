import { useState, useRef } from 'react'
import { copyTsv, copyText } from '../export'
import { fmt } from '../dates'
import { cleanModel } from '../rules'
import type { PartStatus } from '../types'
import type { PlanWithParts } from '../partsCalc'
export type { PlanWithParts }
import { IconCopy } from './Icons'
import type { AggregatedPartItem as AggregatedScreenPartItem } from './PartsFormatPreview'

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
      const aStr = (a.support || '').toLowerCase()
      const bStr = (b.support || '').toLowerCase()
      const aHasBp = aStr.includes('bina pertiwi')
      const bHasBp = bStr.includes('bina pertiwi')
      const aHasCust = aStr.includes('customer')
      const bHasCust = bStr.includes('customer')
      const rankA = aHasBp ? 0 : aHasCust ? 1 : 2
      const rankB = bHasBp ? 0 : bHasCust ? 1 : 2
      let cmp = rankA - rankB
      if (cmp !== 0) return cmp
      const supCmp = (a.support || '').localeCompare(b.support || '')
      if (supCmp !== 0) return supCmp
      return a.material.localeCompare(b.material)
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
  sortedAggPn?: AggregatedScreenPartItem[] | null
  sortedCustomerPlans?: PlanWithParts[] | null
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
  /** 'customer' = By Customer, 'pn' = By Part Number */
  formatMode: 'customer' | 'pn'
  /** Tampilkan dropdown PN Only (toolbar), atau jadi button langsung (per-row) */
  enableDropdown?: boolean
}

export function PartsCopyDropdown({
  plans,
  sortedAggPn,
  sortedCustomerPlans,
  label = 'Salin',
  buttonClassName = 'btn',
  buttonStyle,
  formatMode,
  enableDropdown = false,
}: PartsCopyDropdownProps) {
  const [copied, setCopied] = useState(false)
  const [copyMessage, setCopyMessage] = useState('')
  const [dropdownOpen, setDropdownOpen] = useState(false)

  const copyByPartNumber = () => {
    if (plans.length === 1 && plans[0].parts.length > 0) {
      const p = plans[0]
      const headers = ['Part Number', 'Material Description', 'Qty']
      const rows = p.parts.map((pt) => [
        pt.material,
        pt.description,
        String(pt.qty),
      ])
      copyTsv(headers, rows, `Disalin (By Part Number): ${rows.length} Part Number unit ini`)
      return
    }

    const headers = ['Part Number', 'Material Description', 'Total Qty']
    const aggregated = (sortedAggPn && sortedAggPn.length > 0) ? sortedAggPn : aggregatePartsByMaterial(plans)
    const rows = aggregated.map((item) => [
      item.material,
      item.description,
      String(item.totalQty),
    ])
    const totalQty = aggregated.reduce((s, it) => s + it.totalQty, 0)
    copyTsv(headers, rows, `Disalin (By Part Number): ${aggregated.length} SKU Part Number (${totalQty} pcs)`)
  }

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
    const sortedPlans = (sortedCustomerPlans && sortedCustomerPlans.length > 0)
      ? sortedCustomerPlans
      : [...plans].sort((a, b) => {
          const dateA = a.effectiveDate || a.plan.plannedDate || '9999-99-99'
          const dateB = b.effectiveDate || b.plan.plannedDate || '9999-99-99'
          const dateCmp = dateA.localeCompare(dateB)
          if (dateCmp !== 0) return dateCmp
          const custCmp = a.customerDisplayName.localeCompare(b.customerDisplayName)
          if (custCmp !== 0) return custCmp
          const modCmp = cleanModel(a.unit?.model || a.plan.unitModel).localeCompare(cleanModel(b.unit?.model || b.plan.unitModel))
          if (modCmp !== 0) return modCmp
          return (a.unit?.serial || a.plan.serial || '').localeCompare(b.unit?.serial || b.plan.serial || '')
        })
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
      return it.parts.map((p) => {
        const isPartCust = (p.support || '').toLowerCase().includes('customer') && !(p.support || '').toLowerCase().includes('bina pertiwi')
        const rowReadiness = isPartCust ? 'By Customer' : r
        return [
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
          rowReadiness,
        ]
      })
    })
    copyTsv(headers, rows, `Disalin (By Customer): ${rows.length} baris kebutuhan part`)
  }

  const copyPnOnly = () => {
    if (plans.length === 0) return

    if (formatMode === 'pn') {
      if (plans.length === 1 && plans[0].parts.length > 0) {
        const p = plans[0]
        const ordered = p.parts.map((pt) => pt.material.trim()).filter(Boolean)
        const result = ordered.join('\n')
        copyText(result, `Disalin (PN Only): ${ordered.length} Part Number`)
        return
      }

      const aggregated = (sortedAggPn && sortedAggPn.length > 0) ? sortedAggPn : aggregatePartsByMaterial(plans)
      const ordered = aggregated.map((item) => item.material.trim()).filter(Boolean)
      const result = ordered.join('\n')
      copyText(result, `Disalin (PN Only): ${ordered.length} Part Number`)
      return
    }

    // formatMode === 'customer'
    const sortedPlans = (sortedCustomerPlans && sortedCustomerPlans.length > 0)
      ? sortedCustomerPlans
      : [...plans].sort((a, b) => {
          const dateA = a.effectiveDate || a.plan.plannedDate || '9999-99-99'
          const dateB = b.effectiveDate || b.plan.plannedDate || '9999-99-99'
          const dateCmp = dateA.localeCompare(dateB)
          if (dateCmp !== 0) return dateCmp
          const custCmp = a.customerDisplayName.localeCompare(b.customerDisplayName)
          if (custCmp !== 0) return custCmp
          const modCmp = cleanModel(a.unit?.model || a.plan.unitModel).localeCompare(cleanModel(b.unit?.model || b.plan.unitModel))
          if (modCmp !== 0) return modCmp
          return (a.unit?.serial || a.plan.serial || '').localeCompare(b.unit?.serial || b.plan.serial || '')
        })
    const ordered = sortedPlans.flatMap((it) => {
      if (it.parts.length === 0) {
        return ['—']
      }
      return it.parts.map((p) => p.material.trim()).filter(Boolean)
    })
    const result = ordered.join('\n')
    copyText(result, `Disalin (PN Only): ${ordered.length} Part Number`)
  }

  const isDisabled = plans.length === 0

  const handleCopy = () => {
    if (isDisabled) return
    const fn = formatMode === 'pn' ? copyByPartNumber : copyByCustomer
    fn()
    setCopyMessage('Tersalin!')
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
    setDropdownOpen(false)
  }

  const handleCopyPnOnly = () => {
    copyPnOnly()
    setCopyMessage('PN Tersalin!')
    setCopied(true)
    setDropdownOpen(false)
    setTimeout(() => setCopied(false), 1500)
  }

  // Close dropdown on outside click
  const menuRef = useRef<HTMLDivElement | null>(null)
  const btnRef = useRef<HTMLButtonElement | null>(null)

  const sharedBtnStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    ...buttonStyle,
  }

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <div style={{ display: 'inline-flex', gap: 0 }}>
        {/* Main button — default copy on click */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={handleCopy}
          className={buttonClassName}
          style={{
            ...sharedBtnStyle,
            borderTopRightRadius: enableDropdown ? 0 : undefined,
            borderBottomRightRadius: enableDropdown ? 0 : undefined,
          }}
        >
          {copied ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--good)' }}>
              <svg width={buttonClassName.includes('small') ? 11 : 14} height={buttonClassName.includes('small') ? 11 : 14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </span>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', opacity: 0.9 }}>
              <IconCopy size={buttonClassName.includes('small') ? 13.5 : 15} />
            </span>
          )}
          <span>{copied ? copyMessage : label}</span>
        </button>

        {/* Caret button — only when dropdown enabled */}
        {enableDropdown && (
          <button
            type="button"
            disabled={isDisabled}
            ref={btnRef}
            onClick={() => setDropdownOpen(!dropdownOpen)}
            onBlur={(e) => {
              if (menuRef.current && menuRef.current.contains(e.relatedTarget as Node)) return
              setDropdownOpen(false)
            }}
            className={buttonClassName}
            style={{
              ...sharedBtnStyle,
              paddingLeft: 4,
              paddingRight: 6,
              borderTopLeftRadius: 0,
              borderBottomLeftRadius: 0,
              borderLeft: '1px solid rgba(255,255,255,0.2)',
              gap: 0,
            }}
          >
            <span style={{ fontSize: 10, opacity: 0.6 }}>▾</span>
          </button>
        )}
      </div>

      {enableDropdown && dropdownOpen && (
        <div
          ref={menuRef}
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: 4,
            minWidth: 80,
            whiteSpace: 'nowrap',
            background: 'var(--card)',
            border: '1px solid var(--border)',
            borderRadius: 6,
            boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
            zIndex: 1000,
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            className="btn ghost"
            style={{
              display: 'flex',
              width: '100%',
              justifyContent: 'flex-start',
              padding: '6px 12px',
              borderRadius: 0,
            }}
            onClick={handleCopyPnOnly}
          >
            PN Only
          </button>
        </div>
      )}
    </div>
  )
}