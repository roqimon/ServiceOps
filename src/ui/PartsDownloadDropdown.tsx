import { useState } from 'react'
import { downloadXlsx, downloadXlsxMerged } from '../export'
import { fmt } from '../dates'
import { cleanModel } from '../rules'
import { aggregatePartsByMaterial, readinessLabel, type PlanWithParts } from './PartsCopyDropdown'
import { IconDownload } from './Icons'

export interface PartsDownloadDropdownProps {
  plans: PlanWithParts[]
  sortedAggPn?: any[] | null
  sortedCustomerPlans?: PlanWithParts[] | null
  today: string
  disabled?: boolean
  label?: string
  getFilename?: (type: 'By_Customer' | 'By_PartNumber') => string
  buttonClassName?: string
  buttonStyle?: React.CSSProperties
  align?: 'left' | 'right'
  /** 'customer' = By Customer, 'pn' = By Part Number */
  formatMode: 'customer' | 'pn'
}

export function PartsDownloadDropdown({
  plans,
  sortedAggPn,
  sortedCustomerPlans,
  today,
  disabled = false,
  label = 'Download',
  getFilename,
  buttonClassName = 'btn primary',
  buttonStyle,
  formatMode,
}: PartsDownloadDropdownProps) {
  const [downloading, setDownloading] = useState(false)

  const downloadByCustomer = () => {
    if (plans.length === 0) return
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
      const rStatus = readinessLabel(it.plan.partStatus)
      if (it.parts.length === 0) {
        return [[c, u, s, j, d, '—', 'Belum ada spare part terpetakan', 0, 'PC', '—', '—', rStatus]]
      }
      return it.parts.map((p) => {
        const isPartCust = (p.support || '').toLowerCase().includes('customer') && !(p.support || '').toLowerCase().includes('bina pertiwi')
        const rowReadiness = isPartCust ? 'By Customer' : rStatus
        return [
          c,
          u,
          s,
          j,
          d,
          p.material,
          p.description,
          p.qty,
          p.uom || 'PC',
          p.support || '—',
          p.remarks || '—',
          rowReadiness,
        ]
      })
    })

    const filename = getFilename
      ? getFilename('By_Customer')
      : `Kebutuhan_Part_By_Customer_${today}.xlsx`

    downloadXlsxMerged(filename, 'By Customer', headers, rows, [0, 1, 2, 3, 4, 11])
  }

  const downloadByPartNumber = () => {
    if (plans.length === 0) return
    const headers = [
      'No',
      'Part Number',
      'Material Description',
      'Total Qty',
      'Satuan',
      'Support',
      'Remarks',
      'Alokasi Unit / Customer',
    ]

    const aggregated = (sortedAggPn && sortedAggPn.length > 0) ? sortedAggPn : aggregatePartsByMaterial(plans)
    const rows = aggregated.map((item, idx) => [
      idx + 1,
      item.material,
      item.description,
      item.totalQty,
      item.uom || 'PC',
      item.support || '—',
      item.remarks || '—',
      item.units.map((u) => `${u.customer} (${u.model} SN:${u.serial} - ${u.qty} ${u.uom || 'PC'})`).join('; '),
    ])

    const filename = getFilename
      ? getFilename('By_PartNumber')
      : `Kebutuhan_Part_By_PartNumber_${today}.xlsx`

    downloadXlsx(filename, 'By Part Number', headers, rows)
  }

  const isDisabled = disabled || plans.length === 0

  const handleClick = () => {
    if (isDisabled) return
    setDownloading(true)
    const fn = formatMode === 'pn' ? downloadByPartNumber : downloadByCustomer
    fn()
    setTimeout(() => setDownloading(false), 1500)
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
      title={`Download Excel: ${formatMode === 'pn' ? 'List per PN' : 'List per Customer'}`}
    >
      <span style={{ display: 'inline-flex', alignItems: 'center' }}>
        <IconDownload size={14} />
      </span>
      <span>{downloading ? 'Tersimpan!' : label}</span>
    </button>
  )
}