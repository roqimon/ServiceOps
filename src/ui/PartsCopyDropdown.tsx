import { useState } from 'react'
import { copyTsv } from '../export'
import { fmt } from '../dates'
import { cleanModel } from '../rules'
import type { ServicePlan, Unit, Customer, PartStatus } from '../types'
import { IconCopy } from './Icons'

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
  /** 'customer' = By Customer, 'pn' = By Part Number */
  formatMode: 'customer' | 'pn'
}

export function PartsCopyDropdown({
  plans,
  label = 'Salin',
  buttonClassName = 'btn',
  buttonStyle,
  formatMode,
}: PartsCopyDropdownProps) {
  const [copied, setCopied] = useState(false)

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

  const handleClick = () => {
    if (isDisabled) return
    const fn = formatMode === 'pn' ? copyByPartNumber : copyByCustomer
    fn()
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <button
      type="button"
      disabled={isDisabled}
      onClick={handleClick}
      className={buttonClassName}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        ...buttonStyle,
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
          <IconCopy size={buttonClassName.includes('small') ? 12 : 14} />
        </span>
      )}
      <span>{copied ? 'Tersalin!' : label}</span>
    </button>
  )
}