import { useState, useRef, useEffect } from 'react'
import { downloadXlsx, downloadXlsxMerged } from '../export'
import { fmt } from '../dates'
import { cleanModel } from '../rules'
import { aggregatePartsByMaterial, readinessLabel, type PlanWithParts } from './PartsCopyDropdown'
import { IconDownload, IconChevronDown } from './Icons'

export interface PartsDownloadDropdownProps {
  plans: PlanWithParts[]
  today: string
  disabled?: boolean
  label?: string
  getFilename?: (type: 'By_Customer' | 'By_PartNumber') => string
  buttonClassName?: string
  buttonStyle?: React.CSSProperties
  align?: 'left' | 'right'
}

export function PartsDownloadDropdown({
  plans,
  today,
  disabled = false,
  label = 'Download',
  getFilename,
  buttonClassName = 'btn primary',
  buttonStyle,
  align = 'right',
}: PartsDownloadDropdownProps) {
  const [open, setOpen] = useState(false)
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null)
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

  // 1. BY CUSTOMER (DEFAULT)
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
      const rStatus = readinessLabel(it.plan.partStatus)
      if (it.parts.length === 0) {
        return [[c, u, s, j, d, '—', 'Belum ada spare part terpetakan', 0, 'PC', '—', '—', rStatus]]
      }
      return it.parts.map((p) => [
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
        rStatus,
      ])
    })

    const filename = getFilename
      ? getFilename('By_Customer')
      : `Kebutuhan_Part_By_Customer_${today}.xlsx`

    downloadXlsxMerged(
      filename,
      'By Customer',
      headers,
      rows,
      [0, 1, 2, 3, 4, 11],
    )
  }

  // 2. BY PART NUMBER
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

    const aggregated = aggregatePartsByMaterial(plans)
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

    downloadXlsx(
      filename,
      'By Part Number',
      headers,
      rows,
    )
  }

  const handleAction = (key: string, fn: () => void) => {
    setDownloadingKey(key)
    fn()
    setTimeout(() => {
      setDownloadingKey(null)
      setOpen(false)
    }, 450)
  }

  const isDisabled = disabled || plans.length === 0
  const isPrimary = buttonClassName.includes('primary')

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
        {/* Tombol Utama: Eksekusi Tipe 1 - By Customer (Default) */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={(e) => {
            e.stopPropagation()
            handleAction('by_cust', downloadByCustomer)
          }}
          title={`Klik untuk download Excel: By Customer (default)${getFilename ? ` (${getFilename('By_Customer')})` : ''}`}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'inherit',
            cursor: isDisabled ? 'not-allowed' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '7px 13px',
            fontSize: 'inherit',
            fontWeight: 'inherit',
            userSelect: 'none',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center' }}>
            <IconDownload size={14} />
          </span>
          <span>{label}</span>
        </button>

        {/* Tombol Toggle Chevron Dropdown */}
        <button
          type="button"
          disabled={isDisabled}
          onClick={(e) => {
            e.stopPropagation()
            setOpen(!open)
          }}
          title="Pilih tipe download Excel (By Customer / By Part Number)"
          style={{
            background: 'transparent',
            border: 'none',
            borderLeft: isPrimary ? '1px solid rgba(255, 255, 255, 0.28)' : '1px solid var(--border-strong)',
            color: 'inherit',
            cursor: isDisabled ? 'not-allowed' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '7px 9px',
            userSelect: 'none',
            opacity: 0.9,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }}>
            <IconChevronDown size={12} />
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
              <span>⬇</span> Pilihan Tipe Download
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

          {/* OPSI 1: BY CUSTOMER (DEFAULT) */}
          <div
            onClick={() => handleAction('by_cust', downloadByCustomer)}
            style={{
              padding: '7px 9px',
              borderRadius: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              background: downloadingKey === 'by_cust' ? 'var(--good-soft)' : 'transparent',
              transition: 'all 0.15s ease',
              userSelect: 'none',
            }}
            onMouseEnter={(e) => {
              if (downloadingKey !== 'by_cust') e.currentTarget.style.background = 'var(--panel-2)'
            }}
            onMouseLeave={(e) => {
              if (downloadingKey !== 'by_cust') e.currentTarget.style.background = 'transparent'
            }}
          >
            <span style={{ fontSize: '14px', lineHeight: 1.2, flexShrink: 0 }}>🏢</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                <span style={{ fontWeight: 700, color: downloadingKey === 'by_cust' ? 'var(--good)' : 'var(--text)', fontSize: '11.5px' }}>
                  1. By Customer (default)
                </span>
                <span
                  style={{
                    fontSize: '9px',
                    fontWeight: 800,
                    padding: '1px 4px',
                    borderRadius: '3px',
                    background: 'var(--good-soft)',
                    color: 'var(--good)',
                    border: '1px solid var(--good-border)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  ★ DEFAULT
                </span>
              </div>
              <div style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '2px', lineHeight: 1.3 }}>
                Format detail 12 kolom lengkap per customer & unit
              </div>
            </div>
          </div>

          {/* OPSI 2: BY PART NUMBER */}
          <div
            onClick={() => handleAction('by_pn', downloadByPartNumber)}
            style={{
              padding: '7px 9px',
              borderRadius: '6px',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              background: downloadingKey === 'by_pn' ? 'var(--good-soft)' : 'transparent',
              transition: 'all 0.15s ease',
              userSelect: 'none',
            }}
            onMouseEnter={(e) => {
              if (downloadingKey !== 'by_pn') e.currentTarget.style.background = 'var(--panel-2)'
            }}
            onMouseLeave={(e) => {
              if (downloadingKey !== 'by_pn') e.currentTarget.style.background = 'transparent'
            }}
          >
            <span style={{ fontSize: '14px', lineHeight: 1.2, flexShrink: 0 }}>📦</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '4px' }}>
                <span style={{ fontWeight: 700, color: downloadingKey === 'by_pn' ? 'var(--good)' : 'var(--text)', fontSize: '11.5px' }}>
                  2. By Part Number
                </span>
              </div>
              <div style={{ fontSize: '10px', color: 'var(--muted)', marginTop: '2px', lineHeight: 1.3 }}>
                Format rekap per part number & alokasi unit (7 kolom)
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
