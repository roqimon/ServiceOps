import { useState, useMemo, useEffect } from 'react'
import type { PlanWithParts } from './PartsCopyDropdown'
import { useApp } from '../useApp'
import { cleanModel } from '../rules'
import { fmt } from '../dates'
import { PaginationBar } from './PaginationBar'

interface AggregatedPartItem {
  material: string
  description: string
  totalQty: number
  uom?: string
  supports: string[]
  support: string
  remarks: string
}

function aggregatePartsByMaterial(
  plans: PlanWithParts[],
  matrixGlobalMap: Map<string, { support?: string; remarks?: string }>
): AggregatedPartItem[] {
  const map = new Map<string, {
    material: string
    description: string
    totalQty: number
    uom?: string
    supports: Set<string>
    remarks: Set<string>
  }>()

  for (const p of plans) {
    for (const pt of p.parts) {
      const key = pt.material.trim().toUpperCase()
      const fallback = matrixGlobalMap.get(key)
      const sup = (pt.support || fallback?.support || '').trim()
      const rem = (pt.remarks || fallback?.remarks || '').trim()

      const existing = map.get(key)
      if (existing) {
        existing.totalQty += pt.qty
        if (!existing.uom && pt.uom) existing.uom = pt.uom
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

  return Array.from(map.values())
    .map((item) => ({
      material: item.material,
      description: item.description,
      totalQty: item.totalQty,
      uom: item.uom || 'PC',
      supports: Array.from(item.supports),
      support: Array.from(item.supports).join(', ') || '—',
      remarks: Array.from(item.remarks).join('; ') || '—',
    }))
    .sort((a, b) => {
      const aBp = (a.support || '').toLowerCase().includes('bina pertiwi')
      const bBp = (b.support || '').toLowerCase().includes('bina pertiwi')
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
}

export function PartsFormatPreview({
  plans,
  formatView: controlledFormatView,
  onFormatViewChange,
}: {
  plans: PlanWithParts[]
  formatView?: 'pn' | 'customer'
  onFormatViewChange?: (view: 'pn' | 'customer') => void
}) {
  const { db } = useApp()
  const [internalFormatView, setInternalFormatView] = useState<'pn' | 'customer'>('pn')
  const formatView = controlledFormatView !== undefined ? controlledFormatView : internalFormatView
  const setFormatView = onFormatViewChange || setInternalFormatView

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

  // Data teragregasi By Part Number
  const aggPn = useMemo(() => {
    return aggregatePartsByMaterial(plans, matrixGlobalMap)
  }, [plans, matrixGlobalMap])

  type PnSortCol = 'no' | 'material' | 'description' | 'totalQty' | 'support' | 'remarks'
  type SortDir = 'asc' | 'desc'
  type SupportSortTarget = 'bp' | 'cust'

  const [pnSortCol, setPnSortCol] = useState<PnSortCol>('support')
  const [pnSortDir, setPnSortDir] = useState<SortDir>('asc')
  const [supportSortTarget, setSupportSortTarget] = useState<SupportSortTarget>('bp')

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
      setPnSortDir(col === 'totalQty' ? 'desc' : 'asc')
    }
  }

  const sortedAggPn = useMemo(() => {
    if (pnSortCol === 'no') {
      return pnSortDir === 'asc' ? aggPn : [...aggPn].reverse()
    }
    return [...aggPn].sort((a, b) => {
      let cmp = 0
      if (pnSortCol === 'material') {
        cmp = a.material.localeCompare(b.material)
      } else if (pnSortCol === 'description') {
        cmp = a.description.localeCompare(b.description)
      } else if (pnSortCol === 'totalQty') {
        cmp = a.totalQty - b.totalQty
      } else if (pnSortCol === 'support') {
        const aStr = ((a.support || '') + ' ' + (a.supports ? a.supports.join(' ') : '')).toLowerCase()
        const bStr = ((b.support || '') + ' ' + (b.supports ? b.supports.join(' ') : '')).toLowerCase()

        const aHasBp = aStr.includes('bina pertiwi')
        const bHasBp = bStr.includes('bina pertiwi')
        const aHasCust = aStr.includes('customer')
        const bHasCust = bStr.includes('customer')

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

  // Data terurut By Customer
  const sortedPlans = useMemo(() => {
    return [...plans].sort((a, b) =>
      a.customerDisplayName.localeCompare(b.customerDisplayName) ||
      (a.effectiveDate || '').localeCompare(b.effectiveDate || '') ||
      cleanModel(a.unit?.model || a.plan.unitModel).localeCompare(cleanModel(b.unit?.model || b.plan.unitModel))
    )
  }, [plans])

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
  }, [plans, pnSortCol, pnSortDir])

  useEffect(() => {
    setCustPage(1)
  }, [plans])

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
        <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: '6px' }}>
          <table className="data" style={{ width: '100%', fontSize: '11.5px', borderCollapse: 'collapse' }}>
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
                    <td style={{ ...pnTdStyle, fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--accent)' }}>{it.material}</td>
                    <td style={pnTdStyle}>{it.description}</td>
                    <td style={{ ...pnTdStyle, fontWeight: 800, textAlign: 'center' }}>{it.totalQty} {it.uom || 'PC'}</td>
                    <td style={pnTdStyle}>
                      {it.supports.length > 0 ? (
                        it.supports.map((s, idx) => {
                          const isBp = s.toLowerCase().includes('bina pertiwi')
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
      )}

      {/* ============================================================== */}
      {/* TAMPILAN 2: BY CUSTOMER DENGAN GAYA EXCEL SPREADSHEET          */}
      {/* (MERGED CELLS, TANPA ALIAS/SINGKATAN, TANPA ICON, AUTOFIT)      */}
      {/* ============================================================== */}
      {formatView === 'customer' && (
        <>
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
              borderCollapse: 'collapse',
              fontSize: '11px',
              background: '#FFFFFF',
              tableLayout: 'auto',
            }}
          >
            <thead>
              <tr>
                <th style={{ ...excelHeaderStyle, width: '36px' }}>No</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'left', paddingLeft: '8px', whiteSpace: 'nowrap' }}>Customer</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>Model Unit</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>Serial Number</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>Pekerjaan</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>Tanggal Plan</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>Part Number (PN)</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'left', paddingLeft: '8px' }}>Material Description</th>
                <th style={{ ...excelHeaderStyle, width: '55px', textAlign: 'center', whiteSpace: 'nowrap' }}>Qty</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'left', paddingLeft: '8px', whiteSpace: 'nowrap' }}>Support</th>
                <th style={{ ...excelHeaderStyle, textAlign: 'left', paddingLeft: '8px' }}>Remarks</th>
                <th style={{ ...excelHeaderStyle, width: '85px', textAlign: 'center', whiteSpace: 'nowrap' }}>Part Readiness</th>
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
                const unitBg = uIdx % 2 === 0 ? '#FFFFFF' : '#F9FAFB'
                const rBadge = getReadinessBadge(it.plan.partStatus)
                const model = cleanModel(it.unit?.model || it.plan.unitModel) || '—'
                const serial = it.unit?.serial || it.plan.serial || '—'
                const job = it.plan.serviceType || it.plan.job || '—'
                const date = fmt(it.effectiveDate || it.plan.plannedDate)
                const unitNo = custPageSize === 'all' ? uIdx + 1 : (custPage - 1) * custPageSize + uIdx + 1

                return parts.map((p, pIdx) => {
                  const fallback = matrixGlobalMap.get(p.material.trim().toUpperCase())
                  const sup = p.support || fallback?.support || '—'
                  const rem = p.remarks || fallback?.remarks || '—'
                  const isBp = sup.toLowerCase().includes('bina pertiwi')

                  return (
                    <tr
                      key={`${it.plan.id}-${p.material}-${pIdx}`}
                      style={{ background: unitBg }}
                    >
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

                      {/* 4. SERIAL NUMBER (MERGED PER UNIT) */}
                      {pIdx === 0 && (
                        <td
                          rowSpan={rowSpan}
                          style={{
                            ...excelCellStyle,
                            textAlign: 'center',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '11px',
                            whiteSpace: 'nowrap',
                            color: '#374151',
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
                        {p.material}
                      </td>

                      {/* 8. MATERIAL DESCRIPTION */}
                      <td
                        style={{
                          ...excelCellStyle,
                          textAlign: 'left',
                          paddingLeft: '8px',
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

                      {/* 10. SUPPORT */}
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
                          <span
                            style={{
                              fontSize: '9.5px',
                              fontWeight: 700,
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background: rBadge.bg,
                              color: rBadge.color,
                              border: `1px solid ${rBadge.border}`,
                              display: 'inline-block',
                            }}
                          >
                            ● {rBadge.label}
                          </span>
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
                  colSpan={8}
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
                  colSpan={3}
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
            pageSizeOptions={[15, 25, 50, 100, 'all']}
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