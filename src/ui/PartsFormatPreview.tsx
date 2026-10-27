import { useState, useMemo, useEffect, useRef } from 'react'
import type { PlanWithParts } from './PartsCopyDropdown'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { removeMany, upsert, updatePlansPartStatus, updatePlansStatus } from '../db'
import { copyTsv, copyText, notify } from '../export'
import { IconCopy, IconCheckCircle } from './Icons'
import type { PartStatus } from '../types'
import { cleanModel, isBpOrPrincipalSupport, isCustomerSupport } from '../rules'
import { buildStockAliasMap, stockQtyFor } from '../utils/stockAlias'
import { normalizePartNumber } from '../utils/stockNormalizer'
import { fmt } from '../dates'
import { PaginationBar } from './PaginationBar'

export interface AggregatedPartItem {
  material: string
  description: string
  totalQty: number
  uom?: string
  stockPplb: number | null
  supports: string[]
  support: string
  remarks: string
}

const NON_PS_PLAN_TYPES = new Set(['NON-PS', 'NON PS', 'SVC', 'REQ SERVICE', 'REPAIR', 'PROJECT', 'OVERHAUL'])

function isNonPsPlan(plan: PlanWithParts['plan'], customerDisplayName?: string): boolean {
  if (plan.id.startsWith('plan-rpl-')) return true
  return [plan.serviceType, plan.job].some((value) => {
    const normalized = (value || '').trim().toUpperCase().replace(/\s+/g, ' ')
    return NON_PS_PLAN_TYPES.has(normalized) || /^REQ SERVICE/.test(normalized)
  }) || (customerDisplayName || '').toUpperCase().includes('REQ SERVICE')
}

function aggregatePartsByMaterial(
  plans: PlanWithParts[],
  matrixGlobalMap: Map<string, { support?: string; remarks?: string }>,
  stockPplbMap?: Record<string, any>
): AggregatedPartItem[] {
  const map = new Map<string, {
    material: string
    description: string
    totalQty: number
    uom?: string
    supports: Set<string>
    remarks: Set<string>
  }>()

  for (const item of plans) {
    for (const pt of item.parts) {
      const key = (pt.material || '').trim().toUpperCase()
      if (!key) continue

      const fallback = matrixGlobalMap.get(key)
      const sup = pt.support || fallback?.support || ''
      const rem = pt.remarks || fallback?.remarks || ''

      const existing = map.get(key)
      if (existing) {
        existing.totalQty += pt.qty
        if (!existing.description && pt.description) {
          existing.description = pt.description
        }
        if (sup) existing.supports.add(sup)
        if (rem) existing.remarks.add(rem)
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
        })
      }
    }
  }

  const stockAliasMap = stockPplbMap ? buildStockAliasMap(stockPplbMap) : new Map<string, string>()
  return Array.from(map.values())
    .map((item) => {
      const key = item.material.trim().toUpperCase()
      const qty = stockQtyFor(stockPplbMap, stockAliasMap, key)
      const stockPplb = qty > 0 ? qty : stockPplbMap && key in stockPplbMap ? 0 : null
      return {
        material: item.material,
        description: item.description,
        totalQty: item.totalQty,
        uom: item.uom || 'PC',
        stockPplb,
        supports: Array.from(item.supports),
        support: Array.from(item.supports).join(', ') || '—',
        remarks: Array.from(item.remarks).join('; ') || '—',
      }
    })
    .sort((a, b) => {
      const aBp = isBpOrPrincipalSupport(a.support)
      const bBp = isBpOrPrincipalSupport(b.support)
      if (aBp && !bBp) return -1
      if (!aBp && bBp) return 1
      return b.totalQty - a.totalQty || a.material.localeCompare(b.material)
    })
}

function getReadinessBadge(status?: string): { label: string; bg: string; color: string; border: string } {
  switch (status) {
    case 'ready':
      return { label: 'Ready', bg: '#DCFCE7', color: '#15803D', border: '#86EFAC' }
    case 'partial':
      return { label: 'Partial', bg: '#FEF3C7', color: '#B45309', border: '#FDE68A' }
    case 'by-customer':
      return { label: 'By Customer', bg: '#E0E7FF', color: '#4338CA', border: '#C7D2FE' }
    case 'not-ready':
    default:
      return { label: 'Not Ready', bg: '#FEE2E2', color: '#B91C1C', border: '#FCA5A5' }
  }
}

// ==========================================
// 1. GAYA TABEL BY PART NUMBER (FORMAT SEBELUMNYA - WEB SERVICE OPS)
// ==========================================
const pnThStyle: React.CSSProperties = {
  textAlign: 'left',
  padding: '6px 10px',
  fontSize: '11px',
  fontWeight: 800,
  color: 'var(--muted)',
  background: 'var(--bg-soft)',
  whiteSpace: 'nowrap',
  borderBottom: '1px solid var(--border)',
}

const pnTdStyle: React.CSSProperties = {
  padding: '6px 10px',
  fontSize: '11.5px',
  borderBottom: '1px solid var(--border)',
  verticalAlign: 'middle',
  whiteSpace: 'nowrap',
}

// ==========================================
// 2. GAYA TABEL BY CUSTOMER (FORMAT EXCEL SPREADSHEET DENGAN MERGED CELLS)
// ==========================================
const excelHeaderStyle: React.CSSProperties = {
  background: '#D9E1F2',
  color: '#1F4E79',
  fontWeight: 700,
  fontSize: '11px',
  fontFamily: 'Calibri, "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
  border: '1px solid #8EA9DB',
  textAlign: 'center',
  verticalAlign: 'middle',
  padding: '6px 7px',
  whiteSpace: 'nowrap',
  position: 'sticky',
  top: 0,
  zIndex: 4,
}

const excelCellStyle: React.CSSProperties = {
  border: '1px solid #BFBFBF',
  verticalAlign: 'middle',
  padding: '4px 7px',
  fontSize: '11px',
  lineHeight: '1.25',
  fontFamily: 'Calibri, "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
  color: '#1F2937',
  whiteSpace: 'nowrap',
}

export function PartsFormatPreview({
  plans,
  formatView: controlledFormatView,
  onFormatViewChange,
  onSortedAggPnChange,
  onSortedCustomerPlansChange,
}: {
  plans: PlanWithParts[]
  formatView?: 'pn' | 'customer'
  onFormatViewChange?: (view: 'pn' | 'customer') => void
  onSortedAggPnChange?: (items: AggregatedPartItem[]) => void
  onSortedCustomerPlansChange?: (plans: PlanWithParts[]) => void
}) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const [internalFormatView, setInternalFormatView] = useState<'pn' | 'customer'>('pn')
  const formatView = controlledFormatView !== undefined ? controlledFormatView : internalFormatView
  const setFormatView = onFormatViewChange || setInternalFormatView

  // Selection state untuk Multiple Choice / Bulk Edit pada Tampilan By Customer
  const [selectedPlanIds, setSelectedPlanIds] = useState<Set<string>>(new Set())
  const [deleteCustomer, setDeleteCustomer] = useState('')
  const selectAllRef = useRef<HTMLInputElement | null>(null)

  const nonPsPlans = useMemo(() => plans.filter((item) => isNonPsPlan(item.plan, item.customerDisplayName)), [plans])
  const nonPsCustomerOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of nonPsPlans) {
      const name = (item.customerDisplayName || item.plan.customerName || 'PART REQ').trim() || 'PART REQ'
      counts.set(name, (counts.get(name) || 0) + 1)
    }
    return Array.from(counts.entries()).sort(([a], [b]) => a.localeCompare(b))
  }, [nonPsPlans])
  const selectedNonPsIds = useMemo(() => {
    const availableIds = new Set(nonPsPlans.map((item) => item.plan.id))
    return [...selectedPlanIds].filter((id) => availableIds.has(id))
  }, [nonPsPlans, selectedPlanIds])

  const handleDeleteNonPs = (ids: string[], description: string) => {
    if (canEdit === false) {
      notify('Mode hanya baca: tidak memiliki izin untuk menghapus data.', 'err')
      return
    }
    const allowedIds = new Set(nonPsPlans.map((item) => item.plan.id))
    const safeIds = [...new Set(ids)].filter((id) => allowedIds.has(id))
    if (safeIds.length === 0) {
      notify('Tidak ada plan Non-PS yang dapat dihapus dari daftar saat ini.', 'err')
      return
    }
    if (!window.confirm(`Hapus ${safeIds.length} plan Non-PS ${description}? Kebutuhan part dan riwayat terkait plan ini juga akan dihapus. Data PS tetap aman.`)) return

    const removed = removeMany('servicePlans', safeIds)
    notify(`${removed} plan Non-PS berhasil dihapus beserta kebutuhan part terkait.`, 'ok')
    setSelectedPlanIds((previous) => {
      const next = new Set(previous)
      safeIds.forEach((id) => next.delete(id))
      return next
    })
    setDeleteCustomer('')
  }

  const handleDeleteSelectedNonPs = () => {
    handleDeleteNonPs(selectedNonPsIds, 'yang dipilih')
  }

  const handleDeleteCustomerNonPs = () => {
    if (!deleteCustomer) return
    const ids = nonPsPlans
      .filter((item) => (item.customerDisplayName || item.plan.customerName || 'PART REQ').trim() === deleteCustomer)
      .map((item) => item.plan.id)
    handleDeleteNonPs(ids, `untuk customer/RPL "${deleteCustomer}" pada daftar saat ini`)
  }

  // Fallback data Support & Remarks langsung dari Matrix Part (db.serviceMatrix)
  const matrixGlobalMap = useMemo(() => {
    const map = new Map<string, { support?: string; remarks?: string }>()
    for (const entry of db.serviceMatrix) {
      if (!entry.rows) continue
      for (const row of entry.rows) {
        const key = (row.material || '').trim().toUpperCase()
        if (!key) continue
        const existing = map.get(key)
        if (!existing) {
          map.set(key, { support: row.support, remarks: row.remarks })
        } else {
          if (!existing.support && row.support) existing.support = row.support
          if (!existing.remarks && row.remarks) existing.remarks = row.remarks
        }
      }
    }
    return map
  }, [db.serviceMatrix])

  // Peta alias PN pengganti (OLD/ITC) → pool stok asli, dipakai badge PPLB per baris
  const stockAliasMap = useMemo(() => buildStockAliasMap(db.stockPplb), [db.stockPplb])
  const transitByMaterial = useMemo(() => new Map(
    (db.inTransitSnapshot?.records || []).map((record) => [record.normalizedMaterial || normalizePartNumber(record.material), record])
  ), [db.inTransitSnapshot])

  // Data teragregasi By Part Number
  const aggPn = useMemo(() => {
    return aggregatePartsByMaterial(plans, matrixGlobalMap, db.stockPplb)
  }, [plans, matrixGlobalMap, db.stockPplb])

  type PnSortCol = 'no' | 'material' | 'description' | 'totalQty' | 'stockPplb' | 'support' | 'remarks'
  type SortDir = 'asc' | 'desc'
  type SupportSortTarget = 'bp' | 'cust'

  const [pnSortCol, setPnSortCol] = useState<PnSortCol>('support')
  const [pnSortDir, setPnSortDir] = useState<SortDir>('asc')
  const [supportSortTarget, setSupportSortTarget] = useState<SupportSortTarget>('bp')
  const [pnStockFilter, setPnStockFilter] = useState<'all' | 'deficit' | 'fulfilled'>('all')

  const filteredAggPn = useMemo(() => {
    if (pnStockFilter === 'deficit') {
      return aggPn.filter((it) => (it.stockPplb ?? 0) < it.totalQty)
    }
    if (pnStockFilter === 'fulfilled') {
      return aggPn.filter((it) => (it.stockPplb ?? 0) >= it.totalQty)
    }
    return aggPn
  }, [aggPn, pnStockFilter])

  const handlePnSort = (col: PnSortCol) => {
    if (col === 'support') {
      if (pnSortCol === 'support') {
        // Klik ulang pada kolom Support: toggle antara Bina Pertiwi dan Customer
        setSupportSortTarget((prev) => (prev === 'bp' ? 'cust' : 'bp'))
      } else {
        setPnSortCol('support')
        setSupportSortTarget('bp')
      }
      return
    }

    if (pnSortCol === col) {
      setPnSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setPnSortCol(col)
      // Qty default ke besar->kecil (desc), selain itu default A->Z / 1->N (asc)
      setPnSortDir(col === 'totalQty' || col === 'stockPplb' ? 'desc' : 'asc')
    }
  }

  const sortedAggPn = useMemo(() => {
    if (pnSortCol === 'no') {
      return pnSortDir === 'asc' ? filteredAggPn : [...filteredAggPn].reverse()
    }
    return [...filteredAggPn].sort((a, b) => {
      let cmp = 0
      if (pnSortCol === 'material') {
        cmp = a.material.localeCompare(b.material)
      } else if (pnSortCol === 'description') {
        cmp = a.description.localeCompare(b.description)
      } else if (pnSortCol === 'totalQty') {
        cmp = a.totalQty - b.totalQty
      } else if (pnSortCol === 'stockPplb') {
        const sa = a.stockPplb !== null ? a.stockPplb : -1
        const sb = b.stockPplb !== null ? b.stockPplb : -1
        cmp = sa - sb
      } else if (pnSortCol === 'support') {
        const aStr = ((a.support || '') + ' ' + (a.supports ? a.supports.join(' ') : '')).toLowerCase()
        const bStr = ((b.support || '') + ' ' + (b.supports ? b.supports.join(' ') : '')).toLowerCase()

        const aHasBp = isBpOrPrincipalSupport(aStr)
        const bHasBp = isBpOrPrincipalSupport(bStr)
        const aHasCust = isCustomerSupport(aStr)
        const bHasCust = isCustomerSupport(bStr)

        if (supportSortTarget === 'bp') {
          // Priority rank: 0 = Ada Bina Pertiwi, 1 = Ada Customer, 2 = Lainnya / kosong
          const rankA = aHasBp ? 0 : aHasCust ? 1 : 2
          const rankB = bHasBp ? 0 : bHasCust ? 1 : 2
          cmp = rankA - rankB
        } else {
          // Priority rank: 0 = Ada Customer, 1 = Ada Bina Pertiwi, 2 = Lainnya / kosong
          const rankA = aHasCust ? 0 : aHasBp ? 1 : 2
          const rankB = bHasCust ? 0 : bHasBp ? 1 : 2
          cmp = rankA - rankB
        }

        if (cmp !== 0) return cmp
        const supCmp = (a.support || '').localeCompare(b.support || '')
        if (supCmp !== 0) return supCmp
        return a.material.localeCompare(b.material)
      } else if (pnSortCol === 'remarks') {
        cmp = (a.remarks || '').localeCompare(b.remarks || '')
      }
      if (cmp !== 0) return pnSortDir === 'asc' ? cmp : -cmp
      return a.material.localeCompare(b.material)
    })
  }, [aggPn, pnSortCol, pnSortDir, supportSortTarget])

  useEffect(() => {
    onSortedAggPnChange?.(sortedAggPn)
  }, [sortedAggPn, onSortedAggPnChange])

  // Copy helper untuk cek stok SAP: PN No. 1 (Single) & PN No. 2 (Semua sisa tanpa PN 1)
  const [copiedPnTarget, setCopiedPnTarget] = useState<'row1' | 'remaining' | null>(null)

  const handleCopyPn1 = (material: string) => {
    const text = material.trim()
    if (!text) return
    copyText(text, `Disalin: PN ${text} (PN No. 1)`)
    setCopiedPnTarget('row1')
    setTimeout(() => setCopiedPnTarget(null), 1500)
  }

  const handleCopyRemainingPns = () => {
    if (!sortedAggPn || sortedAggPn.length <= 1) {
      notify('Tidak ada PN sisa untuk disalin', 'err')
      return
    }
    const remaining = sortedAggPn
      .slice(1)
      .map((item) => item.material.trim())
      .filter(Boolean)
    if (remaining.length === 0) {
      notify('Tidak ada PN sisa untuk disalin', 'err')
      return
    }
    const text = remaining.join('\n')
    copyText(text, `Disalin: ${remaining.length} PN sisanya (tanpa PN No. 1)`)
    setCopiedPnTarget('remaining')
    setTimeout(() => setCopiedPnTarget(null), 1500)
  }

  const renderSortIndicator = (col: PnSortCol, isText = true) => {
    if (pnSortCol !== col) {
      return (
        <span
          style={{
            marginLeft: '4px',
            opacity: 0.35,
            fontSize: '10px',
            transition: 'opacity 0.15s',
          }}
        >
          ↕
        </span>
      )
    }

    if (col === 'support') {
      const isBp = supportSortTarget === 'bp'
      return (
        <span
          style={{
            marginLeft: '5px',
            fontSize: '9.5px',
            fontWeight: 800,
            color: isBp ? '#1d4ed8' : '#c2410c',
            background: isBp ? 'rgba(37, 99, 235, 0.1)' : 'rgba(234, 88, 12, 0.12)',
            border: `1px solid ${isBp ? 'rgba(37, 99, 235, 0.3)' : 'rgba(234, 88, 12, 0.35)'}`,
            borderRadius: '4px',
            padding: '1px 6px',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            lineHeight: 1.2,
            letterSpacing: '0.02em',
          }}
        >
          {isBp ? '🔵 Bina Pertiwi' : '🟠 Customer'}
        </span>
      )
    }

    const label = isText
      ? pnSortDir === 'asc'
        ? '▲ A-Z'
        : '▼ Z-A'
      : col === 'no'
      ? pnSortDir === 'asc'
        ? '▲ 1-9'
        : '▼ 9-1'
      : pnSortDir === 'asc'
      ? '▲ Min'
      : '▼ Max'

    return (
      <span
        style={{
          marginLeft: '5px',
          fontSize: '9.5px',
          fontWeight: 800,
          color: 'var(--accent)',
          background: 'rgba(37, 99, 235, 0.08)',
          border: '1px solid rgba(37, 99, 235, 0.25)',
          borderRadius: '4px',
          padding: '1px 5px',
          display: 'inline-flex',
          alignItems: 'center',
          lineHeight: 1.2,
          letterSpacing: '0.02em',
        }}
      >
        {label}
      </span>
    )
  }

  const totalPnQty = useMemo(() => {
    return aggPn.reduce((s, it) => s + it.totalQty, 0)
  }, [aggPn])

  type CustSortCol =
    | 'no'
    | 'customer'
    | 'model'
    | 'serial'
    | 'job'
    | 'date'
    | 'pn'
    | 'description'
    | 'qty'
    | 'support'
    | 'remarks'
    | 'readiness'

  // Default: urutkan dari tanggal plan terdekat ('date', 'asc')
  const [custSortCol, setCustSortCol] = useState<CustSortCol>('date')
  const [custSortDir, setCustSortDir] = useState<SortDir>('asc')

  const handleCustSort = (col: CustSortCol) => {
    if (custSortCol === col) {
      setCustSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setCustSortCol(col)
      if (col === 'qty') {
        setCustSortDir('desc')
      } else {
        setCustSortDir('asc')
      }
    }
  }

  const renderCustSortIndicator = (col: CustSortCol, type: 'text' | 'date' | 'num' | 'readiness' = 'text') => {
    if (custSortCol !== col) {
      return (
        <span
          style={{
            marginLeft: '4px',
            opacity: 0.35,
            fontSize: '9.5px',
            fontWeight: 400,
          }}
        >
          ↕
        </span>
      )
    }

    let badge = ''
    if (type === 'date') {
      badge = custSortDir === 'asc' ? '▲ Terdekat' : '▼ Terjauh'
    } else if (type === 'num') {
      badge = custSortDir === 'asc' ? '▲ Min' : '▼ Max'
    } else if (type === 'readiness') {
      badge = custSortDir === 'asc' ? '▲ Ready' : '▼ Not Ready'
    } else {
      badge = custSortDir === 'asc' ? '▲ A-Z' : '▼ Z-A'
    }

    return (
      <span
        style={{
          marginLeft: '4px',
          fontSize: '9px',
          fontWeight: 800,
          color: '#1E3A8A',
          background: '#BFDBFE',
          border: '1px solid #93C5FD',
          borderRadius: '3px',
          padding: '1px 4px',
          display: 'inline-flex',
          alignItems: 'center',
          lineHeight: 1.1,
          verticalAlign: 'middle',
        }}
      >
        {badge}
      </span>
    )
  }

  // Data terurut By Customer (Default: urut dari tanggal plan terdekat)
  const sortedPlans = useMemo(() => {
    return [...plans].sort((a, b) => {
      let cmp = 0
      if (custSortCol === 'date') {
        const dateA = a.effectiveDate || a.plan.plannedDate || '9999-99-99'
        const dateB = b.effectiveDate || b.plan.plannedDate || '9999-99-99'
        cmp = dateA.localeCompare(dateB)
      } else if (custSortCol === 'customer') {
        cmp = a.customerDisplayName.localeCompare(b.customerDisplayName)
      } else if (custSortCol === 'model') {
        const modA = cleanModel(a.unit?.model || a.plan.unitModel) || ''
        const modB = cleanModel(b.unit?.model || b.plan.unitModel) || ''
        cmp = modA.localeCompare(modB)
      } else if (custSortCol === 'serial') {
        const snA = (a.unit?.serial || a.plan.serial || '').trim().toUpperCase()
        const snB = (b.unit?.serial || b.plan.serial || '').trim().toUpperCase()
        cmp = snA.localeCompare(snB)
      } else if (custSortCol === 'job') {
        const jobA = (a.plan.serviceType || a.plan.job || '').trim()
        const jobB = (b.plan.serviceType || b.plan.job || '').trim()
        cmp = jobA.localeCompare(jobB)
      } else if (custSortCol === 'pn') {
        const pnA = (a.parts[0]?.material || '').trim().toUpperCase()
        const pnB = (b.parts[0]?.material || '').trim().toUpperCase()
        cmp = pnA.localeCompare(pnB)
      } else if (custSortCol === 'description') {
        const descA = (a.parts[0]?.description || '').trim()
        const descB = (b.parts[0]?.description || '').trim()
        cmp = descA.localeCompare(descB)
      } else if (custSortCol === 'qty') {
        cmp = a.totalQty - b.totalQty
      } else if (custSortCol === 'support') {
        const getSup = (p: PlanWithParts) => {
          const m = p.parts[0]?.material.trim().toUpperCase() || ''
          return (p.parts[0]?.support || matrixGlobalMap.get(m)?.support || '').trim().toLowerCase()
        }
        cmp = getSup(a).localeCompare(getSup(b))
      } else if (custSortCol === 'remarks') {
        const getRem = (p: PlanWithParts) => {
          const m = p.parts[0]?.material.trim().toUpperCase() || ''
          return (p.parts[0]?.remarks || matrixGlobalMap.get(m)?.remarks || '').trim().toLowerCase()
        }
        cmp = getRem(a).localeCompare(getRem(b))
      } else if (custSortCol === 'readiness') {
        const rank = (status?: string) => {
          if (status === 'ready') return 1
          if (status === 'partial') return 2
          if (status === 'not-ready') return 3
          if (status === 'by-customer') return 4
          return 5
        }
        cmp = rank(a.plan.partStatus) - rank(b.plan.partStatus)
      }

      if (cmp !== 0) {
        return custSortDir === 'asc' ? cmp : -cmp
      }

      // Fallback tie-breaker: Tanggal Plan Terdekat -> Customer -> Model -> Serial
      const fDateA = a.effectiveDate || a.plan.plannedDate || '9999-99-99'
      const fDateB = b.effectiveDate || b.plan.plannedDate || '9999-99-99'
      const dateCmp = fDateA.localeCompare(fDateB)
      if (dateCmp !== 0) return dateCmp

      const custCmp = a.customerDisplayName.localeCompare(b.customerDisplayName)
      if (custCmp !== 0) return custCmp

      const modCmp = cleanModel(a.unit?.model || a.plan.unitModel).localeCompare(cleanModel(b.unit?.model || b.plan.unitModel))
      if (modCmp !== 0) return modCmp

      return (a.unit?.serial || a.plan.serial || '').localeCompare(b.unit?.serial || b.plan.serial || '')
    })
  }, [plans, custSortCol, custSortDir, matrixGlobalMap])

  useEffect(() => {
    onSortedCustomerPlansChange?.(sortedPlans)
  }, [sortedPlans, onSortedCustomerPlansChange])

  // Statistik baris & total kuantitas By Customer
  const { totalCustomerRows, totalCustomerQty } = useMemo(() => {
    let rowsCount = 0
    let qtyCount = 0
    for (const it of sortedPlans) {
      if (it.parts.length === 0) {
        rowsCount += 1
      } else {
        rowsCount += it.parts.length
        for (const p of it.parts) {
          qtyCount += p.qty
        }
      }
    }
    return { totalCustomerRows: rowsCount, totalCustomerQty: qtyCount }
  }, [sortedPlans])

  // Pagination State untuk Tampilan By PN
  const [pnPage, setPnPage] = useState<number>(1)
  const [pnPageSize, setPnPageSize] = useState<number | 'all'>(50)

  // Pagination State untuk Tampilan By Customer
  const [custPage, setCustPage] = useState<number>(1)
  const [custPageSize, setCustPageSize] = useState<number | 'all'>(25)

  // Reset pagination saat daftar plans atau sort berubah
  useEffect(() => {
    setPnPage(1)
  }, [plans, pnSortCol, pnSortDir, pnStockFilter])

  useEffect(() => {
    setCustPage(1)
  }, [plans, custSortCol, custSortDir])

  const paginatedAggPn = useMemo(() => {
    if (pnPageSize === 'all') return sortedAggPn
    const start = (pnPage - 1) * pnPageSize
    return sortedAggPn.slice(start, start + pnPageSize)
  }, [sortedAggPn, pnPage, pnPageSize])

  const paginatedPlans = useMemo(() => {
    if (custPageSize === 'all') return sortedPlans
    const start = (custPage - 1) * custPageSize
    return sortedPlans.slice(start, start + custPageSize)
  }, [sortedPlans, custPage, custPageSize])


  // Bersihkan ID yang sudah tidak ada dalam daftar plans (misal akibat filter berubah)
  useEffect(() => {
    setSelectedPlanIds((prev) => {
      if (prev.size === 0) return prev
      const validIds = new Set(plans.map((p) => p.plan.id))
      const next = new Set([...prev].filter((id) => validIds.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [plans])

  const isAllPlansSelected =
    sortedPlans.length > 0 && sortedPlans.every((it) => selectedPlanIds.has(it.plan.id))
  const isSomePlansSelected =
    sortedPlans.length > 0 && sortedPlans.some((it) => selectedPlanIds.has(it.plan.id))

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = !isAllPlansSelected && isSomePlansSelected
    }
  }, [isAllPlansSelected, isSomePlansSelected])

  const handleTogglePlanSelect = (planId: string) => {
    setSelectedPlanIds((prev) => {
      const next = new Set(prev)
      if (next.has(planId)) {
        next.delete(planId)
      } else {
        next.add(planId)
      }
      return next
    })
  }

  const handleToggleSelectAll = () => {
    if (isAllPlansSelected) {
      setSelectedPlanIds(new Set())
    } else {
      setSelectedPlanIds(new Set(sortedPlans.map((it) => it.plan.id)))
    }
  }

  const handleSelectAllFiltered = () => {
    setSelectedPlanIds(new Set(sortedPlans.map((it) => it.plan.id)))
  }

  const handleClearSelection = () => {
    setSelectedPlanIds(new Set())
  }

  const handleBulkDone = () => {
    if (selectedPlanIds.size === 0) return
    if (canEdit === false) {
      notify('Mode hanya baca: tidak memiliki izin untuk mengubah data.', 'err')
      return
    }
    if (!window.confirm(`Tandai ${selectedPlanIds.size} unit/RPL terpilih sebagai SELESAI (Done)? Item akan keluar dari daftar kebutuhan spare part aktif.`)) return
    const count = updatePlansStatus([...selectedPlanIds], 'done')
    notify(`🏁 ${count} unit/RPL berhasil diselesaikan (Done) dan diarsipkan!`, 'ok')
    setSelectedPlanIds(new Set())
  }

  const handleBulkReadiness = (targetStatus: PartStatus) => {
    if (selectedPlanIds.size === 0) return
    if (canEdit === false) {
      notify('Mode hanya baca: tidak memiliki izin untuk mengubah data.', 'err')
      return
    }

    const count = updatePlansPartStatus([...selectedPlanIds], targetStatus)

    const statusLabels: Record<PartStatus, string> = {
      ready: 'Ready',
      partial: 'Partial',
      'not-ready': 'Not Ready',
      'by-customer': 'By Customer',
    }
    notify(`Berhasil mengubah Part Readiness ${count} unit menjadi "${statusLabels[targetStatus]}"`, 'ok')
    setSelectedPlanIds(new Set())
  }

  const handleSingleReadinessChange = (planId: string, targetStatus: PartStatus) => {
    if (canEdit === false) {
      notify('Mode hanya baca: tidak memiliki izin untuk mengubah data.', 'err')
      return
    }

    // Jika plan ini termasuk dalam unit-unit yang sedang dicentang massal, terapkan ke seluruh unit terpilih
    if (selectedPlanIds.has(planId) && selectedPlanIds.size > 1) {
      handleBulkReadiness(targetStatus)
      return
    }

    const count = updatePlansPartStatus([planId], targetStatus)
    const statusLabels: Record<PartStatus, string> = {
      ready: 'Ready',
      partial: 'Partial',
      'not-ready': 'Not Ready',
      'by-customer': 'By Customer',
    }
    if (count > 0) {
      notify(`Part Readiness diubah ke "${statusLabels[targetStatus]}"`, 'ok')
    }
  }

  const handleCopySelectedRows = () => {
    if (selectedPlanIds.size === 0) return

    const headers = [
      'Customer',
      'Model Unit',
      'Serial Number',
      'Pekerjaan',
      'Tanggal Plan',
      'Part Number (PN)',
      'Material Description',
      'Qty',
      'Support',
      'Remarks',
      'Part Readiness',
    ]

    const statusLabels: Record<PartStatus, string> = {
      ready: 'Ready',
      partial: 'Partial',
      'not-ready': 'Not Ready',
      'by-customer': 'By Customer',
    }

    const rows: string[][] = []
    for (const it of sortedPlans) {
      if (!selectedPlanIds.has(it.plan.id)) continue

      const customer = it.customerDisplayName
      const model = cleanModel(it.unit?.model || it.plan.unitModel) || '—'
      const serial = it.unit?.serial || it.plan.serial || '—'
      const job = it.plan.serviceType || it.plan.job || '—'
      const date = fmt(it.effectiveDate || it.plan.plannedDate)
      const readiness = statusLabels[it.plan.partStatus as PartStatus] || statusLabels['not-ready']

      if (it.parts.length === 0) {
        rows.push([customer, model, serial, job, date, '—', 'Belum ada spare part terpetakan', '0', '—', '—', readiness])
        continue
      }

      for (const p of it.parts) {
        const fallback = matrixGlobalMap.get(p.material.trim().toUpperCase())
        const sup = p.support || fallback?.support || '—'
        const rem = p.remarks || fallback?.remarks || '—'
        const isPartCust = isCustomerSupport(sup)
        const rowReadiness = isPartCust ? 'By Customer' : readiness
        rows.push([
          customer,
          model,
          serial,
          job,
          date,
          p.material,
          p.description,
          `${p.qty} ${p.uom || 'PC'}`,
          sup,
          rem,
          rowReadiness,
        ])
      }
    }

    copyTsv(
      headers,
      rows,
      `Disalin ${rows.length} baris kebutuhan part dari ${selectedPlanIds.size} unit terpilih (By Customer)`
    )
  }

  if (plans.length === 0) {
    return (
      <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: '12.5px' }}>
        🔍 Tidak ada data kebutuhan spare part yang sesuai dengan filter.
      </div>
    )
  }

  return (
    <div>

      {/* ============================================================== */}
      {/* TAMPILAN 1: BY PART NUMBER (FORMAT SEBELUMNYA - WEB DESIGN) */}
      {/* ============================================================== */}
      {formatView === 'pn' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: 'var(--bg-soft, #F8FAFC)', padding: '3px 4px', borderRadius: '6px', border: '1px solid var(--border)' }}>
              <button
                type="button"
                onClick={() => setPnStockFilter('all')}
                style={{
                  fontSize: '11px',
                  fontWeight: pnStockFilter === 'all' ? 700 : 500,
                  padding: '3px 8px',
                  borderRadius: '4px',
                  border: 'none',
                  background: pnStockFilter === 'all' ? 'var(--panel, #FFFFFF)' : 'transparent',
                  color: pnStockFilter === 'all' ? 'var(--text)' : 'var(--muted)',
                  cursor: 'pointer',
                  boxShadow: pnStockFilter === 'all' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                Semua PN ({aggPn.length})
              </button>
              <button
                type="button"
                onClick={() => setPnStockFilter('deficit')}
                style={{
                  fontSize: '11px',
                  fontWeight: pnStockFilter === 'deficit' ? 700 : 500,
                  padding: '3px 8px',
                  borderRadius: '4px',
                  border: 'none',
                  background: pnStockFilter === 'deficit' ? '#FEE2E2' : 'transparent',
                  color: pnStockFilter === 'deficit' ? '#B91C1C' : '#EF4444',
                  cursor: 'pointer',
                  boxShadow: pnStockFilter === 'deficit' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
                title="Hanya tampilkan spare part yang stok PPLB-nya kurang dari total kebutuhan"
              >
                ⚠️ Hanya Defisit ({aggPn.filter((it) => (it.stockPplb ?? 0) < it.totalQty).length})
              </button>
              <button
                type="button"
                onClick={() => setPnStockFilter('fulfilled')}
                style={{
                  fontSize: '11px',
                  fontWeight: pnStockFilter === 'fulfilled' ? 700 : 500,
                  padding: '3px 8px',
                  borderRadius: '4px',
                  border: 'none',
                  background: pnStockFilter === 'fulfilled' ? '#DCFCE7' : 'transparent',
                  color: pnStockFilter === 'fulfilled' ? '#15803D' : '#10B981',
                  cursor: 'pointer',
                  boxShadow: pnStockFilter === 'fulfilled' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                }}
                title="Hanya tampilkan spare part yang stok PPLB-nya sudah mencukupi total kebutuhan"
              >
                🟢 Stok Cukup ({aggPn.filter((it) => (it.stockPplb ?? 0) >= it.totalQty).length})
              </button>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 600 }}>
              Menampilkan {sortedAggPn.length} dari {aggPn.length} part number
            </div>
          </div>
          <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '6px' }}>
          <table className="data" style={{ width: '100%', minWidth: 'max-content', fontSize: '11.5px', borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th
                  style={{
                    ...pnThStyle,
                    width: '60px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'no' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('no')}
                  title={pnSortCol === 'no' ? (pnSortDir === 'asc' ? 'Urut No: 1 ke N (Klik untuk N ke 1)' : 'Urut No: N ke 1 (Klik untuk 1 ke N)') : 'Klik untuk mengurutkan nomor baris'}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>No</span>
                    {renderSortIndicator('no', false)}
                  </div>
                </th>
                <th
                  style={{
                    ...pnThStyle,
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'material' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('material')}
                  title={pnSortCol === 'material' ? (pnSortDir === 'asc' ? 'Urut Part Number: A ke Z (Klik untuk Z ke A)' : 'Urut Part Number: Z ke A (Klik untuk A ke Z)') : 'Klik untuk mengurutkan Part Number (A-Z / Z-A)'}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Part Number (PN)</span>
                    {renderSortIndicator('material', true)}
                  </div>
                </th>
                <th
                  style={{
                    ...pnThStyle,
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'description' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('description')}
                  title={pnSortCol === 'description' ? (pnSortDir === 'asc' ? 'Urut Deskripsi: A ke Z (Klik untuk Z ke A)' : 'Urut Deskripsi: Z ke A (Klik untuk A ke Z)') : 'Klik untuk mengurutkan Material Description (A-Z / Z-A)'}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Material Description</span>
                    {renderSortIndicator('description', true)}
                  </div>
                </th>
                <th
                  style={{
                    ...pnThStyle,
                    width: '120px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'totalQty' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('totalQty')}
                  title={pnSortCol === 'totalQty' ? (pnSortDir === 'desc' ? 'Urut Qty: Terbanyak ke Tersedikit (Klik untuk sebaliknya)' : 'Urut Qty: Tersedikit ke Terbanyak (Klik untuk sebaliknya)') : 'Klik untuk mengurutkan Total Qty'}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Total Qty</span>
                    {renderSortIndicator('totalQty', false)}
                  </div>
                </th>
                <th
                  style={{
                    ...pnThStyle,
                    width: '125px',
                    textAlign: 'center',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'stockPplb' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('stockPplb')}
                  title="Klik untuk mengurutkan Stok Gudang PPLB"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Stok PPLB</span>
                    {renderSortIndicator('stockPplb', false)}
                  </div>
                </th>
                <th
                  style={{
                    ...pnThStyle,
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'support' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('support')}
                  title={
                    pnSortCol === 'support'
                      ? supportSortTarget === 'bp'
                        ? 'Urut Support: Bina Pertiwi pertama (Klik untuk Customer pertama)'
                        : 'Urut Support: Customer pertama (Klik untuk Bina Pertiwi pertama)'
                      : 'Klik untuk mengurutkan Support (Bina Pertiwi / Customer)'
                  }
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Support</span>
                    {renderSortIndicator('support', true)}
                  </div>
                </th>
                <th
                  style={{
                    ...pnThStyle,
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: pnSortCol === 'remarks' ? 'var(--panel-2, var(--bg-soft))' : pnThStyle.background,
                  }}
                  onClick={() => handlePnSort('remarks')}
                  title={pnSortCol === 'remarks' ? (pnSortDir === 'asc' ? 'Urut Remarks: A ke Z (Klik untuk Z ke A)' : 'Urut Remarks: Z ke A (Klik untuk A ke Z)') : 'Klik untuk mengurutkan Remarks (A-Z / Z-A)'}
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Remarks</span>
                    {renderSortIndicator('remarks', true)}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody>
              {paginatedAggPn.map((it, i) => {
                const rowNo = pnPageSize === 'all' ? i + 1 : (pnPage - 1) * pnPageSize + i + 1
                return (
                  <tr key={it.material}>
                    <td style={{ ...pnTdStyle, textAlign: 'center', color: 'var(--muted)', fontSize: '10.5px' }}>{rowNo}</td>
                    <td style={{ ...pnTdStyle, fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent)' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span>{it.material}</span>
                        {rowNo === 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleCopyPn1(it.material)
                            }}
                            className="icon-btn"
                            style={{
                              padding: '2px 7px',
                              fontSize: '10.5px',
                              lineHeight: 1,
                              borderRadius: '5px',
                              gap: '4px',
                              cursor: 'pointer',
                              color: copiedPnTarget === 'row1' ? '#10b981' : undefined,
                              borderColor: copiedPnTarget === 'row1' ? '#10b981' : undefined,
                              background: copiedPnTarget === 'row1' ? 'rgba(16, 185, 129, 0.12)' : undefined,
                              boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                            }}
                            title={`Salin PN No. 1 ini saja (${it.material}) untuk cek stok SAP`}
                          >
                            {copiedPnTarget === 'row1' ? <IconCheckCircle size={14} /> : <IconCopy size={14} />}
                            <span style={{ fontSize: '10.5px', fontWeight: 700 }}>
                              {copiedPnTarget === 'row1' ? 'Tersalin' : 'PN 1'}
                            </span>
                          </button>
                        )}
                        {rowNo === 2 && sortedAggPn.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleCopyRemainingPns()
                            }}
                            className="icon-btn"
                            style={{
                              padding: '2px 7px',
                              fontSize: '10.5px',
                              lineHeight: 1,
                              borderRadius: '5px',
                              gap: '4px',
                              cursor: 'pointer',
                              color: copiedPnTarget === 'remaining' ? '#10b981' : undefined,
                              borderColor: copiedPnTarget === 'remaining' ? '#10b981' : undefined,
                              background: copiedPnTarget === 'remaining' ? 'rgba(16, 185, 129, 0.12)' : undefined,
                              boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
                            }}
                            title={`Salin semua ${sortedAggPn.length - 1} PN sisanya (PN No. 2 dst, tanpa PN No. 1) untuk Multiple Selection SAP`}
                          >
                            {copiedPnTarget === 'remaining' ? <IconCheckCircle size={14} /> : <IconCopy size={14} />}
                            <span style={{ fontSize: '10.5px', fontWeight: 700 }}>
                              {copiedPnTarget === 'remaining' ? 'Tersalin' : `Sisa (${sortedAggPn.length - 1})`}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                    <td style={pnTdStyle}>{it.description}</td>
                    <td style={{ ...pnTdStyle, fontWeight: 800, textAlign: 'center' }}>{it.totalQty} {it.uom || 'PC'}</td>
                    <td style={{ ...pnTdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      {it.stockPplb !== null ? (
                        it.stockPplb >= it.totalQty ? (
                          <span
                            style={{
                              background: 'rgba(16, 185, 129, 0.12)',
                              color: '#10b981',
                              border: '1px solid rgba(16, 185, 129, 0.3)',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                            }}
                            title={`Stok PPLB (${it.stockPplb} ${it.uom || 'PC'}) mencukupi total kebutuhan (${it.totalQty} ${it.uom || 'PC'})`}
                          >
                            🟢 {it.stockPplb} {it.uom || 'PC'}
                          </span>
                        ) : it.stockPplb > 0 ? (
                          <span
                            style={{
                              background: 'rgba(245, 158, 11, 0.12)',
                              color: '#f59e0b',
                              border: '1px solid rgba(245, 158, 11, 0.3)',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                            }}
                            title={`Stok PPLB (${it.stockPplb} ${it.uom || 'PC'}) kurang ${it.totalQty - it.stockPplb} ${it.uom || 'PC'}`}
                          >
                            🟡 {it.stockPplb} {it.uom || 'PC'}
                          </span>
                        ) : (
                          <span
                            style={{
                              background: 'rgba(239, 68, 68, 0.12)',
                              color: '#ef4444',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              padding: '2px 7px',
                              borderRadius: '4px',
                              fontSize: '10.5px',
                              fontWeight: 700,
                            }}
                            title="Stok kosong di gudang PPLB"
                          >
                            🔴 0 {it.uom || 'PC'}
                          </span>
                        )
                      ) : (
                        <span style={{ color: 'var(--muted)', fontSize: '11px' }}>—</span>
                      )}
                    </td>
                    <td style={pnTdStyle}>
                      {it.supports.length > 0 ? (
                        it.supports.map((s, idx) => {
                          const isBp = isBpOrPrincipalSupport(s)
                          return (
                            <span key={idx}>
                              {idx > 0 && <span style={{ color: 'var(--muted)' }}>, </span>}
                              <span
                                style={{
                                  color: isBp ? 'var(--accent)' : 'var(--text)',
                                  fontWeight: isBp ? 700 : 500,
                                }}
                              >
                                {s}
                              </span>
                            </span>
                          )
                        })
                      ) : (
                        <span style={{ color: 'var(--muted)' }}>—</span>
                      )}
                    </td>
                    <td style={{ ...pnTdStyle, color: it.remarks !== '—' ? 'var(--text)' : 'var(--muted)' }}>{it.remarks}</td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={3} style={{ ...pnTdStyle, fontWeight: 800, textAlign: 'right', background: 'var(--bg-soft)' }}>Total Part</td>
                <td style={{ ...pnTdStyle, fontWeight: 800, textAlign: 'center', background: 'var(--bg-soft)', color: 'var(--accent)' }}>{totalPnQty.toLocaleString()} pcs</td>
                <td style={{ ...pnTdStyle, textAlign: 'center', background: 'var(--bg-soft)', color: '#10b981', fontWeight: 800 }}>
                  {sortedAggPn.reduce((s, it) => s + (it.stockPplb || 0), 0).toLocaleString()} pcs
                </td>
                <td style={{ ...pnTdStyle, background: 'var(--bg-soft)' }}></td>
                <td style={{ ...pnTdStyle, background: 'var(--bg-soft)' }}></td>
              </tr>
            </tfoot>
          </table>

          {/* Pagination Bar untuk Tampilan By PN */}
          <PaginationBar
            page={pnPage}
            pageSize={pnPageSize}
            totalCount={sortedAggPn.length}
            itemLabel="SKU Part Number"
            subLabel={`(${totalPnQty.toLocaleString()} pcs total)`}
            pageSizeOptions={[25, 50, 100, 200, 'all']}
            onPageChange={(p) => setPnPage(p)}
            onPageSizeChange={(s) => {
              setPnPageSize(s)
              setPnPage(1)
            }}
          />
        </div>
        </>
      )}

      {/* ============================================================== */}
      {/* TAMPILAN 2: BY CUSTOMER DENGAN GAYA EXCEL SPREADSHEET          */}
      {/* (MERGED CELLS, TANPA ALIAS/SINGKATAN, TANPA ICON, AUTOFIT)      */}
      {/* ============================================================== */}
      {formatView === 'customer' && (
        <>
          {/* BULK ACTION BAR UNTUK PILIHAN GANDA (MULTIPLE CHOICE) */}
          {selectedPlanIds.size > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
                padding: '8px 14px',
                marginBottom: '10px',
                background: '#1E293B',
                color: '#FFFFFF',
                borderRadius: '8px',
                boxShadow: '0 4px 14px rgba(0, 0, 0, 0.18)',
                border: '1px solid #334155',
              }}
            >
              {/* Sisi Kiri: Status Pilihan & Tombol Seleksi */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    fontWeight: 700,
                    fontSize: '12px',
                    color: '#60A5FA',
                    paddingRight: '8px',
                    borderRight: '1px solid #475569',
                  }}
                >
                  <span style={{ fontSize: '14px' }}>☑️</span>
                  <span><strong>{selectedPlanIds.size}</strong> unit terpilih</span>
                </span>

                {selectedPlanIds.size < sortedPlans.length && (
                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    style={{
                      background: 'rgba(255, 255, 255, 0.12)',
                      border: '1px solid rgba(255, 255, 255, 0.25)',
                      color: '#F8FAFC',
                      padding: '3px 9px',
                      borderRadius: '5px',
                      fontSize: '11px',
                      cursor: 'pointer',
                      fontWeight: 600,
                    }}
                  >
                    Pilih Semua ({sortedPlans.length} Unit)
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleClearSelection}
                  style={{
                    background: 'transparent',
                    border: '1px solid #64748B',
                    color: '#CBD5E1',
                    padding: '3px 8px',
                    borderRadius: '5px',
                    fontSize: '11px',
                    cursor: 'pointer',
                  }}
                  title="Batalkan semua pilihan"
                >
                  ✕ Batal Pilih
                </button>
              </div>

              {/* Sisi Kanan: Bulk Edit Part Readiness Buttons */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                {selectedNonPsIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteSelectedNonPs}
                    disabled={canEdit === false}
                    style={{ background: canEdit === false ? '#475569' : '#B91C1C', border: '1px solid #EF4444', color: '#FFFFFF', padding: '4px 10px', borderRadius: '5px', fontSize: '11px', cursor: canEdit === false ? 'not-allowed' : 'pointer', fontWeight: 700 }}
                    title="Hapus hanya plan Non-PS yang terpilih; plan PS yang ikut tercentang tidak akan dihapus"
                  >
                    🗑 Hapus Non-PS Terpilih ({selectedNonPsIds.length})
                  </button>
                )}
                <span style={{ fontSize: '11px', color: '#94A3B8', fontWeight: 600, marginRight: '2px' }}>
                  Ubah Massal Part Readiness:
                </span>

                <button
                  type="button"
                  onClick={handleBulkDone}
                  style={{
                    background: '#10B981',
                    border: 'none',
                    color: '#ffffff',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    fontSize: '11px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    marginRight: '6px',
                  }}
                  title="Tandai seluruh unit/plan terpilih sebagai Done (Selesai dipasang/dikeluarkan gudang)"
                >
                  🏁 Tandai Selesai (Done)
                </button>

                {/* Dropdown Pilihan Status Part Readiness */}
                <select
                  value=""
                  onChange={(e) => {
                    const v = e.target.value as PartStatus | ''
                    if (v) handleBulkReadiness(v)
                  }}
                  style={{
                    fontSize: '11px',
                    height: '27px',
                    padding: '2px 8px',
                    borderRadius: '5px',
                    background: '#0F172A',
                    color: '#F8FAFC',
                    border: '1px solid #64748B',
                    fontWeight: 700,
                    cursor: 'pointer',
                    outline: 'none',
                  }}
                  title="Pilih status Part Readiness untuk diterapkan sekaligus ke semua unit terpilih"
                >
                  <option value="" disabled>— Pilih Status —</option>
                  <option value="ready" style={{ background: '#1E293B', color: '#4ADE80' }}>🟢 Ready (Siap)</option>
                  <option value="partial" style={{ background: '#1E293B', color: '#FBBF24' }}>🟡 Partial (Sebagian)</option>
                  <option value="not-ready" style={{ background: '#1E293B', color: '#F87171' }}>🔴 Not Ready (Belum Siap)</option>
                  <option value="by-customer" style={{ background: '#1E293B', color: '#60A5FA' }}>🔵 By Customer</option>
                </select>

                {/* Tombol Ready */}
                <button
                  type="button"
                  onClick={() => handleBulkReadiness('ready')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: '#15803D',
                    color: '#FFFFFF',
                    border: '1px solid #22C55E',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                  title="Ubah semua unit terpilih menjadi Ready"
                >
                  <span>●</span> Ready
                </button>

                {/* Tombol Partial */}
                <button
                  type="button"
                  onClick={() => handleBulkReadiness('partial')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: '#D97706',
                    color: '#FFFFFF',
                    border: '1px solid #F59E0B',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                  title="Ubah semua unit terpilih menjadi Partial"
                >
                  <span>●</span> Partial
                </button>

                {/* Tombol Not Ready */}
                <button
                  type="button"
                  onClick={() => handleBulkReadiness('not-ready')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: '#DC2626',
                    color: '#FFFFFF',
                    border: '1px solid #EF4444',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                  title="Ubah semua unit terpilih menjadi Not Ready"
                >
                  <span>●</span> Not Ready
                </button>

                {/* Tombol By Customer */}
                <button
                  type="button"
                  onClick={() => handleBulkReadiness('by-customer')}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: '#2563EB',
                    color: '#FFFFFF',
                    border: '1px solid #3B82F6',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                  title="Ubah semua unit terpilih menjadi By Customer"
                >
                  <span>●</span> By Customer
                </button>

                {/* Tombol Copy Baris Terpilih */}
                <button
                  type="button"
                  onClick={handleCopySelectedRows}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    background: '#0F172A',
                    color: '#FFFFFF',
                    border: '1px solid #475569',
                    padding: '4px 10px',
                    borderRadius: '5px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
                  }}
                  title="Salin baris data unit yang terpilih ke clipboard (format By Customer)"
                >
                  <IconCopy size={13} />
                  <span>Copy</span>
                </button>
              </div>
            </div>
          )}

          {nonPsPlans.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px' }}>
              <span style={{ fontSize: '11px', color: 'var(--muted)' }}>
                Hapus hanya plan Non-PS dari daftar yang sedang tampil ({nonPsPlans.length} plan):
              </span>
              <select
                value={deleteCustomer}
                onChange={(event) => setDeleteCustomer(event.target.value)}
                aria-label="Pilih customer atau RPL Non-PS untuk dihapus"
                style={{ minHeight: '30px', padding: '4px 8px', border: '1px solid #CBD5E1', borderRadius: '6px', background: 'var(--panel, #fff)', color: 'var(--text, #111827)', fontSize: '11px' }}
              >
                <option value="">— Pilih Customer / RPL —</option>
                {nonPsCustomerOptions.map(([name, count]) => (
                  <option key={name} value={name}>{name} ({count} plan Non-PS)</option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleDeleteCustomerNonPs}
                disabled={!deleteCustomer || canEdit === false}
                style={{ minHeight: '30px', padding: '4px 10px', border: '1px solid #DC2626', borderRadius: '6px', background: !deleteCustomer || canEdit === false ? '#F1F5F9' : '#FEF2F2', color: !deleteCustomer || canEdit === false ? '#94A3B8' : '#B91C1C', fontSize: '11px', fontWeight: 700, cursor: !deleteCustomer || canEdit === false ? 'not-allowed' : 'pointer' }}
              >
                🗑 Hapus Customer / RPL
              </button>
            </div>
          )}

          <div
          className="excel-table-scroll"
          style={{
            maxHeight: 'calc(100vh - 240px)',
            minHeight: '300px',
            border: '1px solid #8EA9DB',
            borderRadius: '6px',
            background: '#FFFFFF',
            boxShadow: '0 2px 8px rgba(31, 78, 121, 0.08)',
          }}
        >
          <table
            style={{
              width: '100%',
              minWidth: 'max-content',
              borderCollapse: 'collapse',
              fontSize: '11px',
              background: '#FFFFFF',
              tableLayout: 'auto',
            }}
          >
            <thead>
              <tr>
                <th style={{ ...excelHeaderStyle, width: '36px', textAlign: 'center', padding: '4px 6px' }}>
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    checked={isAllPlansSelected}
                    onChange={handleToggleSelectAll}
                    title={isAllPlansSelected ? 'Batal pilih semua unit' : `Pilih semua ${sortedPlans.length} unit`}
                    style={{ cursor: 'pointer', transform: 'scale(1.15)', verticalAlign: 'middle' }}
                  />
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    width: '42px',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'no' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('no')}
                  title="Klik untuk mengurutkan nomor urut"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>No</span>
                    {renderCustSortIndicator('no', 'num')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'left',
                    paddingLeft: '8px',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'customer' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('customer')}
                  title="Klik untuk mengurutkan Customer (A-Z / Z-A)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Customer</span>
                    {renderCustSortIndicator('customer', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'model' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('model')}
                  title="Klik untuk mengurutkan Model Unit (A-Z / Z-A)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Model Unit</span>
                    {renderCustSortIndicator('model', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'serial' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('serial')}
                  title="Klik untuk mengurutkan Serial Number (SN)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Serial Number</span>
                    {renderCustSortIndicator('serial', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'job' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('job')}
                  title="Klik untuk mengurutkan Pekerjaan (A-Z / Z-A)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Pekerjaan</span>
                    {renderCustSortIndicator('job', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'date' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('date')}
                  title="Klik untuk mengurutkan Tanggal Plan (Terdekat / Terjauh)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Tanggal Plan</span>
                    {renderCustSortIndicator('date', 'date')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'pn' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('pn')}
                  title="Klik untuk mengurutkan Part Number (PN)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Part Number (PN)</span>
                    {renderCustSortIndicator('pn', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'left',
                    paddingLeft: '8px',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'description' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('description')}
                  title="Klik untuk mengurutkan Material Description (A-Z / Z-A)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Material Description</span>
                    {renderCustSortIndicator('description', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    width: '65px',
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'qty' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('qty')}
                  title="Klik untuk mengurutkan Total Qty Part (Terkecil / Terbesar)"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Qty</span>
                    {renderCustSortIndicator('qty', 'num')}
                  </div>
                </th>
                <th style={{ ...excelHeaderStyle, textAlign: 'left', paddingLeft: '8px', whiteSpace: 'nowrap' }}>
                  Delivery No
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'left',
                    paddingLeft: '8px',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'support' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('support')}
                  title="Klik untuk mengurutkan Support"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Support</span>
                    {renderCustSortIndicator('support', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    textAlign: 'left',
                    paddingLeft: '8px',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'remarks' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('remarks')}
                  title="Klik untuk mengurutkan Remarks"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center' }}>
                    <span>Remarks</span>
                    {renderCustSortIndicator('remarks', 'text')}
                  </div>
                </th>
                <th
                  style={{
                    ...excelHeaderStyle,
                    width: '105px',
                    textAlign: 'center',
                    whiteSpace: 'nowrap',
                    cursor: 'pointer',
                    userSelect: 'none',
                    background: custSortCol === 'readiness' ? '#BDD7EE' : excelHeaderStyle.background,
                  }}
                  onClick={() => handleCustSort('readiness')}
                  title="Klik untuk mengurutkan Part Readiness"
                >
                  <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <span>Part Readiness</span>
                    {renderCustSortIndicator('readiness', 'readiness')}
                  </div>
                </th>
                <th style={{ ...excelHeaderStyle, textAlign: 'center', width: '90px' }}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {paginatedPlans.map((it, uIdx) => {
                const parts =
                  it.parts.length > 0
                    ? it.parts
                    : [
                        {
                          material: '—',
                          description: 'Belum ada spare part terpetakan di matrix',
                          qty: 0,
                          support: '—',
                          remarks: '—',
                        },
                      ]
                const rowSpan = parts.length
                const serial = it.unit?.serial || it.plan.serial || '—'
                const isSelected = selectedPlanIds.has(it.plan.id)
                // Latar belakang selang-seling per baris unit (Tema Putih & Orange Muda)
                const unitBg = isSelected
                  ? '#E0EDFD'
                  : uIdx % 2 === 0
                  ? '#FFFFFF'
                  : '#FFF3E5'
                const rBadge = getReadinessBadge(it.plan.partStatus)
                const model = cleanModel(it.unit?.model || it.plan.unitModel) || '—'
                const job = it.plan.serviceType || it.plan.job || '—'
                const date = fmt(it.effectiveDate || it.plan.plannedDate)
                const unitNo = custPageSize === 'all' ? uIdx + 1 : (custPage - 1) * custPageSize + uIdx + 1

                return parts.map((p, pIdx) => {
                  const fallback = matrixGlobalMap.get(p.material.trim().toUpperCase())
                  const sup = p.support || fallback?.support || '—'
                  const rem = p.remarks || fallback?.remarks || '—'
                  const isBp = isBpOrPrincipalSupport(sup)

                  return (
                    <tr
                      key={`${it.plan.id}-${p.material}-${pIdx}`}
                      style={{
                        background: unitBg,
                      }}
                    >
                      {/* 0. CHECKBOX (MERGED PER UNIT) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            padding: '4px 6px',
                            whiteSpace: 'nowrap',
                            background: unitBg,
                            cursor: 'pointer',
                            width: '36px',
                            userSelect: 'none',
                          }}
                          onClick={(e) => {
                            if ((e.target as HTMLElement).tagName === 'INPUT') return
                            handleTogglePlanSelect(it.plan.id)
                          }}
                          title={isSelected ? 'Hapus centang unit ini' : 'Centang unit ini untuk bulk edit'}
                        >
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => e.stopPropagation()}
                            onChange={() => handleTogglePlanSelect(it.plan.id)}
                            style={{ cursor: 'pointer', transform: 'scale(1.15)', verticalAlign: 'middle' }}
                          />
                        </td>
                      )}

                      {/* 1. NO (MERGED PER UNIT) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            fontWeight: 600,
                            color: '#595959',
                            fontSize: '10.5px',
                            whiteSpace: 'nowrap',
                            background: unitBg,
                          }}
                        >
                          {unitNo}
                        </td>
                      )}

                      {/* 2. CUSTOMER (MERGED PER UNIT - TANPA SINGKATAN / ALIAS) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'left',
                            fontWeight: 700,
                            paddingLeft: '8px',
                            whiteSpace: 'nowrap',
                            color: '#111827',
                            background: unitBg,
                          }}
                        >
                          {it.customerDisplayName}
                        </td>
                      )}

                      {/* 3. MODEL UNIT (MERGED PER UNIT - TANPA IKON TRACTOR) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            fontWeight: 700,
                            color: '#1F4E79',
                            whiteSpace: 'nowrap',
                            background: unitBg,
                          }}
                        >
                          {model}
                        </td>
                      )}

                      {/* 4. SERIAL NUMBER (MERGED PER UNIT - TANPA MARGIN / BADGE) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '11px',
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            color: '#1F2937',
                            background: unitBg,
                          }}
                        >
                          {serial}
                        </td>
                      )}

                      {/* 5. PEKERJAAN (MERGED PER UNIT) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            background: unitBg,
                          }}
                        >
                          <span
                            style={{
                              padding: '1px 6px',
                              borderRadius: '4px',
                              fontSize: '10px',
                              fontWeight: 700,
                              background: '#EDF2F7',
                              color: '#2D3748',
                              border: '1px solid #CBD5E0',
                              display: 'inline-block',
                            }}
                          >
                            {job}
                          </span>
                        </td>
                      )}

                      {/* 6. TANGGAL PLAN (MERGED PER UNIT) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            fontSize: '11px',
                            background: unitBg,
                          }}
                        >
                          {date}
                        </td>
                      )}

                      {/* 7. PART NUMBER */}
                      <td
                        style={{
                          ...excelCellStyle,
                          textAlign: 'center',
                          fontFamily: 'var(--font-mono)',
                          fontWeight: 700,
                          color: p.material !== '—' ? '#1F4E79' : '#9CA3AF',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
                          <span>{p.material}</span>
                          {(() => {
                            const matKey = (p.material || '').trim().toUpperCase()
                            const stockItem = db.stockPplb?.[matKey]
                            const sq = stockQtyFor(db.stockPplb, stockAliasMap, p.material || '')
                            const needed = p.qty || 1
                            const isEnough = sq >= needed
                            return (
                              <span
                                style={{
                                  fontSize: '9.5px',
                                  padding: '1px 5px',
                                  borderRadius: '3px',
                                  background: isEnough ? 'rgba(16, 185, 129, 0.15)' : sq > 0 ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                                  color: isEnough ? '#15803D' : sq > 0 ? '#B45309' : '#B91C1C',
                                  border: `1px solid ${isEnough ? '#86EFAC' : sq > 0 ? '#FDE68A' : '#FCA5A5'}`,
                                  fontWeight: 800,
                                }}
                                title={`Stok fisik PPLB: ${sq} ${stockItem?.uom || 'PC'}`}
                              >
                                PPLB: {sq}
                              </span>
                            )
                          })()}
                        </div>
                      </td>

                      {/* 8. MATERIAL DESCRIPTION */}
                      <td
                        style={{
                          ...excelCellStyle,
                          textAlign: 'left',
                          paddingLeft: '8px',
                          whiteSpace: 'nowrap',
                          color: p.material !== '—' ? '#1F2937' : '#9CA3AF',
                        }}
                      >
                        {p.description}
                      </td>

                      {/* 9. QTY */}
                      <td
                        style={{
                          ...excelCellStyle,
                          fontWeight: 800,
                          textAlign: 'center',
                          whiteSpace: 'nowrap',
                          color: p.qty > 0 ? '#1F4E79' : '#9CA3AF',
                        }}
                      >
                        {p.qty > 0 ? `${p.qty} ${p.uom || 'PC'}` : '—'}
                      </td>

                      {/* 10. DELIVERY NO / IN TRANSIT */}
                      <td style={{ ...excelCellStyle, textAlign: 'left', paddingLeft: '8px', minWidth: '140px' }}>
                        {(() => {
                          const transit = transitByMaterial.get(normalizePartNumber(p.material || ''))
                          if (!transit?.deliveries.length) return <span style={{ color: '#9CA3AF' }}>—</span>
                          const uom = (p.uom || 'PC').trim().toUpperCase()
                          const matchingTransitQty = transit.deliveries
                            .filter((delivery) => (delivery.uom || 'PC').trim().toUpperCase() === uom)
                            .reduce((sum, delivery) => sum + delivery.qty, 0)
                          const required = p.qty || 1
                          const stockQty = stockQtyFor(db.stockPplb, stockAliasMap, p.material || '')
                          const enoughTogether = stockQty + matchingTransitQty >= required
                          const tone = enoughTogether
                            ? { bg: 'rgba(16, 185, 129, 0.15)', color: '#15803D', border: '#86EFAC' }
                            : { bg: 'rgba(245, 158, 11, 0.15)', color: '#B45309', border: '#FDE68A' }
                          return (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '3px' }}>
                              {transit.deliveries.map((delivery) => (
                                <span
                                  key={`${delivery.deliveryNo}-${delivery.uom}`}
                                  title={`${delivery.deliveryNo}${delivery.eta ? ` · ETA ${delivery.eta}` : ''}`}
                                  style={{
                                    display: 'inline-flex',
                                    gap: '4px',
                                    alignItems: 'center',
                                    padding: '1px 5px',
                                    borderRadius: '3px',
                                    background: tone.bg,
                                    color: tone.color,
                                    border: `1px solid ${tone.border}`,
                                    fontWeight: 700,
                                    fontSize: '10px',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  <span>{delivery.deliveryNo}</span>
                                  <span>{delivery.qty.toLocaleString('id-ID')} {delivery.uom}</span>
                                </span>
                              ))}
                            </div>
                          )
                        })()}
                      </td>

                      {/* 11. SUPPORT */}
                      <td style={{ ...excelCellStyle, textAlign: 'left', paddingLeft: '8px', fontSize: '11px', whiteSpace: 'nowrap' }}>
                        {sup !== '—' ? (
                          <span
                            style={{
                              color: isBp ? '#1D4ED8' : '#374151',
                              fontWeight: isBp ? 700 : 500,
                            }}
                          >
                            {sup}
                          </span>
                        ) : (
                          <span style={{ color: '#9CA3AF' }}>—</span>
                        )}
                      </td>

                      {/* 11. REMARKS */}
                      <td
                        style={{
                          ...excelCellStyle,
                          textAlign: 'left',
                          paddingLeft: '8px',
                          fontSize: '11px',
                          whiteSpace: 'nowrap',
                          color: rem !== '—' ? '#1F2937' : '#9CA3AF',
                        }}
                      >
                        {rem}
                      </td>

                      {/* 12. PART READINESS (MERGED PER UNIT) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            whiteSpace: 'nowrap',
                            background: unitBg,
                          }}
                        >
                          <select
                            value={it.plan.partStatus || 'not-ready'}
                            onChange={(e) => {
                              const newStatus = e.target.value as PartStatus
                              handleSingleReadinessChange(it.plan.id, newStatus)
                            }}
                            style={{
                              fontSize: '10px',
                              fontWeight: 700,
                              padding: '2px 5px',
                              borderRadius: '4px',
                              background: rBadge.bg,
                              color: rBadge.color,
                              border: `1px solid ${rBadge.border}`,
                              cursor: 'pointer',
                              outline: 'none',
                            }}
                            title="Ubah Part Readiness unit ini (klik untuk memilih)"
                          >
                            <option value="ready" style={{ background: 'var(--panel, #FFFFFF)', color: '#15803D' }}>● Ready</option>
                            <option value="partial" style={{ background: 'var(--panel, #FFFFFF)', color: '#B45309' }}>● Partial</option>
                            <option value="not-ready" style={{ background: 'var(--panel, #FFFFFF)', color: '#B91C1C' }}>● Not Ready</option>
                            <option value="by-customer" style={{ background: 'var(--panel, #FFFFFF)', color: '#4338CA' }}>● By Customer</option>
                          </select>
                        </td>
                      )}

                      {pIdx === 0 && (
                        <td rowSpan={rowSpan} style={{ ...excelCellStyle, textAlign: 'center', background: unitBg }}>
                          {isNonPsPlan(it.plan, it.customerDisplayName) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteNonPs([it.plan.id], `"${it.customerDisplayName}"`)}
                              disabled={canEdit === false}
                              title="Hapus plan Non-PS ini beserta kebutuhan part terkait"
                              style={{ padding: '4px 8px', border: '1px solid #FCA5A5', borderRadius: '5px', background: canEdit === false ? '#F1F5F9' : '#FEF2F2', color: canEdit === false ? '#94A3B8' : '#B91C1C', fontSize: '11px', fontWeight: 700, cursor: canEdit === false ? 'not-allowed' : 'pointer' }}
                            >
                              🗑 Hapus
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })
              })}
            </tbody>
            <tfoot>
              <tr style={{ background: '#E9EEF4' }}>
                <td
                  colSpan={9}
                  style={{
                    ...excelCellStyle,
                    fontWeight: 800,
                    textAlign: 'right',
                    background: '#E9EEF4',
                    color: '#1F4E79',
                    borderTop: '2px solid #8EA9DB',
                    borderBottom: '2px solid #8EA9DB',
                    padding: '6px 10px',
                  }}
                >
                  Total Part ({sortedPlans.length} Unit · {totalCustomerRows} Baris Kebutuhan)
                </td>
                <td
                  style={{
                    ...excelCellStyle,
                    fontWeight: 800,
                    textAlign: 'center',
                    background: '#E9EEF4',
                    color: '#1F4E79',
                    borderTop: '2px solid #8EA9DB',
                    borderBottom: '2px solid #8EA9DB',
                    fontSize: '11.5px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {totalCustomerQty.toLocaleString()} pcs
                </td>
                <td
                  colSpan={4}
                  style={{
                    ...excelCellStyle,
                    background: '#E9EEF4',
                    borderTop: '2px solid #8EA9DB',
                    borderBottom: '2px solid #8EA9DB',
                  }}
                />
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Pagination Bar untuk Tampilan By Customer */}
        <div style={{ marginTop: '8px' }}>
          <PaginationBar
            page={custPage}
            pageSize={custPageSize}
            totalCount={sortedPlans.length}
            itemLabel="Unit Terencana"
            subLabel={`(${totalCustomerRows.toLocaleString()} baris kebutuhan part, ${totalCustomerQty.toLocaleString()} pcs)`}
            pageSizeOptions={[25, 50, 100, 'all']}
            onPageChange={(p) => setCustPage(p)}
            onPageSizeChange={(s) => {
              setCustPageSize(s)
              setCustPage(1)
            }}
          />
        </div>
        </>
      )}
    </div>
  )
}
