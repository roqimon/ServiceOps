import { useState, useMemo, useEffect } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useApp } from '../useApp'
import { effDate, getSapDeadline, cleanModel, evaluatePlanOnTime } from '../rules'
import { fmt, todayISO, MONTH_NAMES_ID } from '../dates'
import { customerName, mechanicNames, getPlanMechanicIds } from '../selectors'
import { Badge } from '../ui/Badge'
import { IconWrench, IconCheckCircle, IconAlertCircle, IconClock } from '../ui/Icons'
import { ExpandableSearchFilter } from '../ui/ExpandableSearchFilter'
import {
  parseFilterTokens,
  parseQueryString,
  matchesFilterTokens,
  buildSearchableText,
  type FilterableItem,
} from '../utils/multiTagFilter'
import { getCustomerCode, KNOWN_CUSTOMER_ALIASES } from '../customerColors'

export default function Performance() {
  const { db } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const nav = useNavigate()
  const today = todayISO()

  const monthParam = searchParams.get('month') // e.g. 2026-08
  const yearParam = searchParams.get('year')   // e.g. 2026
  const quarterParam = searchParams.get('quarter') // e.g. Q3
  const statusParam = searchParams.get('status') // ontime | late | all

  const [statusFilter, setStatusFilter] = useState<'all' | 'ontime' | 'late' | 'done_late' | 'overdue'>(
    statusParam === 'ontime' ? 'ontime' : statusParam === 'late' ? 'late' : 'all'
  )
  // Multi-Tag Search Filter (seperti Units & Parts)
  const [searchChips, setSearchChips] = useState<string[]>(() => {
    const q = searchParams.get('q') || searchParams.get('search')
    if (q) return parseQueryString(q).map((t) => t.raw)
    return []
  })
  const [searchPending, setSearchPending] = useState<string>('')
  const filterTokens = useMemo(() => parseFilterTokens(searchChips, searchPending), [searchChips, searchPending])

  // Sinkronisasi kata kunci pencarian ke URL query param ?q=
  useEffect(() => {
    const currentQ = searchParams.get('q') || ''
    const newQ = searchChips.join(', ')
    if (newQ !== currentQ) {
      const nextParams = new URLSearchParams(searchParams)
      if (newQ) {
        nextParams.set('q', newQ)
      } else {
        nextParams.delete('q')
        nextParams.delete('search')
      }
      setSearchParams(nextParams, { replace: true })
    }
  }, [searchChips, searchParams, setSearchParams])

  // State untuk Sorting tabel
  type SortField = 'sapDate' | 'actualEnd' | 'customer' | 'job' | 'model' | 'mechanic' | 'status'
  const [sortField, setSortField] = useState<SortField>('sapDate')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDir('asc')
    }
  }

  // Filter plans by period (month, year, quarter)
  const periodPlans = useMemo(() => {
    return (db.servicePlans || []).filter((p) => {
      const d = effDate(db, p, today)
      if (monthParam) return d.startsWith(monthParam)
      if (quarterParam && yearParam) {
        if (!d.startsWith(yearParam)) return false
        const m = parseInt(d.slice(5, 7), 10) - 1
        if (quarterParam === 'Q1') return m >= 0 && m <= 2
        if (quarterParam === 'Q2') return m >= 3 && m <= 5
        if (quarterParam === 'Q3') return m >= 6 && m <= 8
        if (quarterParam === 'Q4') return m >= 9 && m <= 11
      }
      if (yearParam) return d.startsWith(yearParam)
      return true
    })
  }, [db, monthParam, yearParam, quarterParam, today])

  // Summary Metrics
  const summary = useMemo(() => {
    let onTime = 0
    let late = 0
    let doneLate = 0
    let overdue = 0
    let scheduled = 0
    let totalDelayDays = 0

    periodPlans.forEach((p) => {
      const evalRes = evaluatePlanOnTime(p, db, today)
      if (evalRes.category === 'ontime') {
        onTime += 1
      } else if (evalRes.category === 'done_late') {
        late += 1
        doneLate += 1
        totalDelayDays += evalRes.diffDays
      } else if (evalRes.category === 'overdue') {
        late += 1
        overdue += 1
        totalDelayDays += evalRes.diffDays
      } else {
        scheduled += 1
      }
    })

    const total = periodPlans.length
    // SLA Due Date Fulfillment: Hanya mengevaluasi plan yang sudah jatuh tempo / dikerjakan
    const evaluated = onTime + late
    const onTimeRate = evaluated > 0 ? Math.round((onTime / evaluated) * 100) : 0
    const lateRate = evaluated > 0 ? Math.round((late / evaluated) * 100) : 0
    const avgDelay = late > 0 ? (totalDelayDays / late).toFixed(1) : '0'

    return { total, evaluated, onTime, late, doneLate, overdue, scheduled, onTimeRate, lateRate, avgDelay }
  }, [periodPlans, db, today])

  // Filter by status & search
  const filteredPlans = useMemo(() => {
    return periodPlans.filter((p) => {
      const evalRes = evaluatePlanOnTime(p, db, today)
      const isLate = evalRes.category === 'done_late' || evalRes.category === 'overdue'
      const isOnTime = evalRes.category === 'ontime'

      if (statusFilter === 'ontime' && !isOnTime) return false
      if (statusFilter === 'late' && !isLate) return false
      if (statusFilter === 'done_late' && evalRes.category !== 'done_late') return false
      if (statusFilter === 'overdue' && evalRes.category !== 'overdue') return false

      if (filterTokens.length > 0) {
        const u = db.units.find((x) => x.id === p.unitId)
        const cName = u?.customerId ? customerName(db, u.customerId) : p.customerName || ''
        const custObj = u?.customerId ? db.customers?.find((c) => c.id === u.customerId) : undefined
        const cCode = custObj ? getCustomerCode(custObj.name, custObj.code) : ''
        const cAliases = custObj ? (KNOWN_CUSTOMER_ALIASES[custObj.name] || []) : []
        const mech = mechanicNames(db, getPlanMechanicIds(p)) || ''
        const sn = u?.serial || p.serial || ''
        const rawModel = u?.model || p.unitModel || ''
        const cleanedModel = cleanModel(rawModel)
        const job = p.job || p.serviceType || ''
        const sapDate = evalRes.baselinePlanDate || getSapDeadline(p, u) || (p.plannedDate || p.baseDate || '').slice(0, 10)
        const actEnd = p.status === 'done' ? (p.completionDate || p.plannedDate || '').slice(0, 10) : ''
        const otsLabel = isOnTime ? 'Tepat Waktu ontime' : isLate ? 'Terlambat late overdue' : ''

        const searchable = buildSearchableText(
          cName,
          cCode,
          cAliases,
          mech,
          sn,
          rawModel,
          cleanedModel,
          job,
          sapDate,
          actEnd,
          otsLabel,
          p.status,
          p.notes
        )

        const itemTarget: FilterableItem = {
          id: p.id,
          date: sapDate,
          year: sapDate ? sapDate.slice(0, 4) : null,
          month: sapDate ? parseInt(sapDate.slice(5, 7), 10) : null,
          status: p.status,
          customerId: u?.customerId,
          customerCodes: cCode ? [cCode] : [],
          customerName: cName,
          model: rawModel,
          cleanModel: cleanedModel,
          serial: sn,
          fullText: searchable,
        }

        if (!matchesFilterTokens(itemTarget, filterTokens)) return false
      }

      return true
    })
  }, [periodPlans, statusFilter, filterTokens, db, today])

  // Sort plans based on selected header
  const sortedPlans = useMemo(() => {
    return [...filteredPlans].sort((a, b) => {
      const uA = db.units.find((x) => x.id === a.unitId)
      const uB = db.units.find((x) => x.id === b.unitId)

      let cmp = 0
      switch (sortField) {
        case 'sapDate': {
          const dateA = getSapDeadline(a, uA) || (a.plannedDate || a.baseDate || '').slice(0, 10)
          const dateB = getSapDeadline(b, uB) || (b.plannedDate || b.baseDate || '').slice(0, 10)
          cmp = dateA.localeCompare(dateB)
          break
        }
        case 'actualEnd': {
          const endA = a.status === 'done' ? (a.completionDate || a.plannedDate || '').slice(0, 10) : ''
          const endB = b.status === 'done' ? (b.completionDate || b.plannedDate || '').slice(0, 10) : ''
          if (!endA && !endB) cmp = 0
          else if (!endA) cmp = 1 // let empty actuals be at the end
          else if (!endB) cmp = -1
          else cmp = endA.localeCompare(endB)
          break
        }
        case 'customer': {
          const nameA = (uA?.customerId ? customerName(db, uA.customerId) : a.customerName || '').toLowerCase()
          const nameB = (uB?.customerId ? customerName(db, uB.customerId) : b.customerName || '').toLowerCase()
          cmp = nameA.localeCompare(nameB)
          break
        }
        case 'job': {
          const jobA = (a.job || a.serviceType || 'PS1').toLowerCase()
          const jobB = (b.job || b.serviceType || 'PS1').toLowerCase()
          cmp = jobA.localeCompare(jobB)
          break
        }
        case 'model': {
          const modelA = cleanModel(uA?.model || a.unitModel || '').toLowerCase()
          const modelB = cleanModel(uB?.model || b.unitModel || '').toLowerCase()
          cmp = modelA.localeCompare(modelB)
          if (cmp === 0) {
            const snA = (uA?.serial || a.serial || '').toLowerCase()
            const snB = (uB?.serial || b.serial || '').toLowerCase()
            cmp = snA.localeCompare(snB)
          }
          break
        }
        case 'mechanic': {
          const mechaA = (mechanicNames(db, getPlanMechanicIds(a)) || '').toLowerCase()
          const mechaB = (mechanicNames(db, getPlanMechanicIds(b)) || '').toLowerCase()
          cmp = mechaA.localeCompare(mechaB)
          break
        }
        case 'status': {
          const statusOrder: Record<string, number> = { done: 1, 'in-progress': 2, open: 3, draft: 4 }
          const orderA = statusOrder[a.status] || 5
          const orderB = statusOrder[b.status] || 5
          cmp = orderA - orderB
          break
        }
      }

      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [filteredPlans, sortField, sortDir, db])

  // Helper render sortable table header
  const renderSortTh = (
    field: SortField,
    label: string,
    width?: string,
    minWidth?: string,
    align: 'left' | 'center' | 'right' = 'left',
  ) => {
    const isSorted = sortField === field
    return (
      <th
        onClick={() => handleSort(field)}
        style={{
          padding: '10px 14px',
          width,
          minWidth,
          cursor: 'pointer',
          userSelect: 'none',
          textAlign: align,
          transition: 'background 0.15s ease',
          background: isSorted ? 'var(--panel-2)' : undefined,
        }}
        title={`Urutkan berdasarkan ${label} (${isSorted && sortDir === 'asc' ? 'Z-A / Descending' : 'A-Z / Ascending'})`}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
          <span style={{ fontWeight: isSorted ? 700 : 600, color: isSorted ? 'var(--accent)' : 'inherit' }}>
            {label}
          </span>
          <span
            style={{
              fontSize: '11px',
              color: isSorted ? 'var(--accent)' : 'var(--muted)',
              opacity: isSorted ? 1 : 0.45,
              fontWeight: 700,
            }}
          >
            {isSorted ? (sortDir === 'asc' ? '▲' : '▼') : '⇅'}
          </span>
        </div>
      </th>
    )
  }

  // Judul Periode
  const periodTitle = useMemo(() => {
    if (monthParam) {
      const [yr, mo] = monthParam.split('-')
      const mIdx = parseInt(mo, 10) - 1
      return `Bulan ${MONTH_NAMES_ID[mIdx] || mo} ${yr}`
    }
    if (quarterParam && yearParam) return `Kuartal ${quarterParam} Tahun ${yearParam}`
    if (yearParam) return `Tahun ${yearParam}`
    return 'Seluruh Periode'
  }, [monthParam, yearParam, quarterParam])

  return (
    <div style={{ padding: '20px', maxWidth: '1400px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* HEADER SECTION */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => nav(-1)}
              style={{ fontSize: '12px', padding: '4px 10px' }}
            >
              ← Kembali ke Dashboard
            </button>
            <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800 }}>
              ⏱️ Laporan Kinerja & Kepatuhan SLA SAP
            </h1>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--muted)' }}>
            Evaluasi perbandingan target rencana resmi SAP terhadap aktual pengerjaan lapangan · {periodTitle}
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            type="button"
            className="btn small"
            onClick={() => nav(`/plans?month=${monthParam || ''}`)}
            title="Buka data operasional di halaman Plan Service"
          >
            Buka di Plan Service Operasional →
          </button>
        </div>
      </div>

      {/* KPI METRIC CARDS */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
        <div
          onClick={() => setStatusFilter('all')}
          style={{
            background: statusFilter === 'all' ? 'var(--panel-2)' : 'var(--panel)',
            border: `2px solid ${statusFilter === 'all' ? 'var(--accent)' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: '14px 16px',
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase' }}>Total Plan SAP</span>
            <IconWrench size={18} />
          </div>
          <div style={{ fontSize: '26px', fontWeight: 900, marginTop: '4px' }}>{summary.total}</div>
          <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Target pekerjaan resmi</div>
        </div>

        <div
          onClick={() => setStatusFilter('ontime')}
          style={{
            background: statusFilter === 'ontime' ? 'rgba(34, 197, 94, 0.08)' : 'var(--panel)',
            border: `2px solid ${statusFilter === 'ontime' ? 'var(--good)' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: '14px 16px',
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--good)', textTransform: 'uppercase' }}>Tepat Waktu</span>
            <IconCheckCircle size={18} />
          </div>
          <div style={{ fontSize: '26px', fontWeight: 900, color: 'var(--good)', marginTop: '4px' }}>
            {summary.onTime} <span style={{ fontSize: '14px', fontWeight: 700 }}>({summary.onTimeRate}%)</span>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Sesuai batas toleransi SLA</div>
        </div>

        <div
          onClick={() => setStatusFilter('late')}
          style={{
            background: statusFilter === 'late' || statusFilter === 'done_late' || statusFilter === 'overdue' ? 'rgba(239, 68, 68, 0.08)' : 'var(--panel)',
            border: `2px solid ${statusFilter === 'late' || statusFilter === 'done_late' || statusFilter === 'overdue' ? 'var(--danger)' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: '14px 16px',
            cursor: 'pointer',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--danger)', textTransform: 'uppercase' }}>Deviasi Terlambat</span>
            <IconAlertCircle size={18} />
          </div>
          <div style={{ fontSize: '26px', fontWeight: 900, color: 'var(--danger)', marginTop: '4px' }}>
            {summary.late} <span style={{ fontSize: '14px', fontWeight: 700 }}>({summary.lateRate}%)</span>
          </div>
          <div style={{ fontSize: '11px', color: 'var(--muted)' }}>
            {summary.doneLate} Selesai Telat · {summary.overdue} Overdue
          </div>
        </div>

        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: '14px 16px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--warn)', textTransform: 'uppercase' }}>Rata Keterlambatan</span>
            <IconClock size={18} />
          </div>
          <div style={{ fontSize: '26px', fontWeight: 900, color: summary.late > 0 ? 'var(--warn)' : 'var(--good)', marginTop: '4px' }}>
            {summary.late > 0 ? `+${summary.avgDelay} Hari` : '0 Hari'}
          </div>
          <div style={{ fontSize: '11px', color: 'var(--muted)' }}>Deviasi rata-rata unit telat</div>
        </div>
      </div>

      {/* FILTER & SEARCH BAR */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn small ${statusFilter === 'all' ? 'primary' : 'ghost'}`}
            onClick={() => setStatusFilter('all')}
          >
            Semua ({summary.total})
          </button>
          <button
            type="button"
            className={`btn small ${statusFilter === 'ontime' ? 'primary' : 'ghost'}`}
            onClick={() => setStatusFilter('ontime')}
            style={{ color: statusFilter === 'ontime' ? '#fff' : 'var(--good)' }}
          >
            🟢 Tepat Waktu ({summary.onTime})
          </button>
          <button
            type="button"
            className={`btn small ${statusFilter === 'late' ? 'primary' : 'ghost'}`}
            onClick={() => setStatusFilter('late')}
            style={{ color: statusFilter === 'late' ? '#fff' : 'var(--danger)' }}
          >
            🔴 Terlambat Total ({summary.late})
          </button>
          <button
            type="button"
            className={`btn small ${statusFilter === 'done_late' ? 'primary' : 'ghost'}`}
            onClick={() => setStatusFilter('done_late')}
            style={{ color: statusFilter === 'done_late' ? '#fff' : 'var(--danger)', fontSize: '11px' }}
          >
            ✓ Selesai Telat ({summary.doneLate})
          </button>
          <button
            type="button"
            className={`btn small ${statusFilter === 'overdue' ? 'primary' : 'ghost'}`}
            onClick={() => setStatusFilter('overdue')}
            style={{ color: statusFilter === 'overdue' ? '#fff' : '#f97316', fontSize: '11px' }}
          >
            ⏳ Overdue Lapangan ({summary.overdue})
          </button>
        </div>

        <div style={{ flex: 1, minWidth: '280px', maxWidth: '560px' }}>
          <ExpandableSearchFilter
            chips={searchChips}
            onChipsChange={setSearchChips}
            pendingText={searchPending}
            onPendingTextChange={setSearchPending}
            placeholder="Cari customer, model, serial, mekanik, PS1/PS2/PS3..."
            customers={db.customers}
            db={db}
          />
        </div>
      </div>

      {/* DEDICATED KPI DATA TABLE */}
      <div style={{ background: 'var(--panel)', borderRadius: '10px', border: '1px solid var(--border)', overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto', width: '100%' }}>
          <table className="data compact" style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead>
              <tr style={{ background: 'var(--panel-2)', borderBottom: '1px solid var(--border)' }}>
                {renderSortTh('sapDate', 'Plan SAP', '130px')}
                {renderSortTh('actualEnd', 'Aktual Selesai', '140px')}
                {renderSortTh('customer', 'Customer', undefined, '180px')}
                {renderSortTh('job', 'Pekerjaan', '90px')}
                {renderSortTh('model', 'Model & SN', undefined, '170px')}
                {renderSortTh('mechanic', 'Mekanik', '140px')}
                {renderSortTh('status', 'Status', '100px')}
              </tr>
            </thead>
            <tbody>
              {sortedPlans.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '36px', textAlign: 'center', color: 'var(--muted)' }}>
                    Tidak ada data pengerjaan yang cocok dengan filter.
                  </td>
                </tr>
              ) : (
                sortedPlans.map((p) => {
                  const u = db.units.find((x) => x.id === p.unitId)
                  const evalRes = evaluatePlanOnTime(p, db, today)
                  const sapDeadline = evalRes.baselinePlanDate || getSapDeadline(p, u) || (p.plannedDate || p.baseDate || '').slice(0, 10)
                  const actualEnd = p.status === 'done' ? (p.completionDate || p.plannedDate || '').slice(0, 10) : ''
                  const isLate = evalRes.category === 'done_late' || evalRes.category === 'overdue'
                  const cName = u?.customerId ? customerName(db, u.customerId) : p.customerName || '—'
                  const mech = mechanicNames(db, getPlanMechanicIds(p)) || '—'

                  return (
                    <tr
                      key={p.id}
                      style={{
                        borderBottom: '1px solid var(--border)',
                        background: isLate ? 'rgba(239, 68, 68, 0.03)' : undefined,
                      }}
                    >
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap', fontWeight: 600 }}>
                        {sapDeadline ? fmt(sapDeadline) : '—'}
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        {actualEnd ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <span style={{ fontWeight: isLate ? 800 : 500, color: isLate ? 'var(--danger)' : 'var(--text)' }}>
                              {fmt(actualEnd)}
                            </span>
                            {isLate && (
                              <span style={{ fontSize: '10px', fontWeight: 800, color: 'var(--danger)', background: 'rgba(239, 68, 68, 0.12)', padding: '1px 5px', borderRadius: '3px' }}>
                                +{evalRes.diffDays}h
                              </span>
                            )}
                          </div>
                        ) : (
                          <span style={{ fontSize: '11px', color: isLate ? 'var(--danger)' : 'var(--muted)', fontWeight: isLate ? 700 : 400 }}>
                            {isLate ? `Belum Selesai (+${evalRes.diffDays}h)` : 'Belum selesai'}
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 600, color: 'var(--text)', textTransform: 'uppercase' }}>
                        {cName}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'var(--panel-2)', border: '1px solid var(--border)', fontSize: '11px', fontWeight: 800 }}>
                          {p.job || p.serviceType || 'PS1'}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}>
                        <span style={{ fontWeight: 600 }}>{cleanModel(u?.model || p.unitModel) || '—'}</span>
                        <span style={{ color: 'var(--muted)', margin: '0 5px' }}>|</span>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: '11px' }}>{u?.serial || p.serial || '—'}</span>
                      </td>
                      <td style={{ padding: '10px 14px', color: 'var(--muted)', fontSize: '12px' }}>
                        {mech}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {p.status === 'done' ? (
                          <Badge tone="green" dot>Done</Badge>
                        ) : effDate(db, p, today) < today ? (
                          <Badge tone="red" dot>Overdue</Badge>
                        ) : p.status === 'in-progress' ? (
                          <Badge tone="amber" dot>Progress</Badge>
                        ) : (
                          <Badge tone="blue" dot>Terjadwal</Badge>
                        )}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
