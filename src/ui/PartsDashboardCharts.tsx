import React, { useMemo, useState } from 'react'
import type { PlanWithParts } from '../partsCalc'
import { matchPeriodFilter } from '../partsCalc'
import { useIsMobile } from '../utils/useIsMobile'

interface PartsDashboardChartsProps {
  plans: PlanWithParts[]
  allPlansCount?: number
  readinessFilter?: string[]
  onReadinessFilterChange?: (statuses: string[]) => void
  customerFilter?: string[]
  onCustomerFilterChange?: (customers: string[]) => void
  periodFilter?: string[]
  onPeriodFilterChange?: (periods: string[]) => void
  /** Filter LOKASI (dari dropdown "📍 Lokasi" di toolbar) — nilai = customer.location / unit.location UPPERCASE */
  jobFilter?: string[]
  onJobFilterChange?: (locations: string[]) => void
  /** Filter JENIS PEKERJAAN (dari tab breakdown "Job") — nilai = serviceType (PS1/PS2/PS3/FGC) */
  serviceJobFilter?: string[]
  onServiceJobFilterChange?: (jobs: string[]) => void
  onResetFilters?: () => void
  hasActiveFilters?: boolean
  onNavigate?: (filter: { readiness?: string; customer?: string; period?: string; job?: string }) => void
  isCompact?: boolean
  /** Isi penuh tinggi parent (dipakai di dashboard agar bawahnya sejajar panel sebelah). */
  fillHeight?: boolean
  today?: string
  urgentPlanIds?: Set<string>
}

type CalculationBasis = 'units' | 'qty'
type BreakdownTab = 'customer' | 'period' | 'job'

const READINESS_COLORS = {
  ready: '#10b981',        // Green (Ready)
  partial: '#f59e0b',      // Amber (Partial)
  'not-ready': '#ef4444',  // Red (Pending / Belum Ready)
}

const READINESS_LABELS: Record<string, string> = {
  ready: 'Ready (Siap)',
  partial: 'Partial (Sebagian)',
  'not-ready': 'Pending (Belum Siap)',
}

export function PartsDashboardCharts({
  plans,
  allPlansCount: _allPlansCount,
  readinessFilter = [],
  onReadinessFilterChange,
  customerFilter = [],
  onCustomerFilterChange,
  periodFilter = [],
  onPeriodFilterChange,
  jobFilter = [],
  onJobFilterChange,
  serviceJobFilter = [],
  onServiceJobFilterChange,
  onResetFilters,
  hasActiveFilters = false,
  onNavigate,
  isCompact = false,
  fillHeight = false,
  today = new Date().toISOString().slice(0, 10),
  urgentPlanIds,
}: PartsDashboardChartsProps) {
  const isMobile = useIsMobile(768)
  const [basis, setBasis] = useState<CalculationBasis>('units')
  const [breakdownTab, setBreakdownTab] = useState<BreakdownTab>('customer')
  const [hoveredSegment, setHoveredSegment] = useState<string | null>(null)

  // Filter plans khusus untuk Donut Chart & Kartu KPI metrik utama
  // Mengikuti pilihan aktif di Breakdown (Customer, Periode, Job)
  const plansForDonutAndKpi = useMemo(() => {
    let res = plans

    if (customerFilter.length > 0) {
      res = res.filter((p) => customerFilter.includes(p.customerDisplayName || 'Customer Umum'))
    }

    if (periodFilter.length > 0) {
      res = res.filter((p) => matchPeriodFilter(p.effectiveDate, periodFilter, today, p.plan.status, urgentPlanIds, p.plan.id))
    }

    // ---- FILTER LOKASI (dropdown "📍 Lokasi"): nilai = customer.location / unit.location (UPPERCASE) ----
        if (jobFilter.length > 0) {
          res = res.filter((p) => {
            const loc = (p.customer?.location || p.unit?.location || '').trim().toUpperCase()
            if (!loc) return true // plan tanpa lokasi tetap tampil (konsisten dengan filter list di Parts.tsx)
            return jobFilter.includes(loc)
          })
        }

        // ---- FILTER JENIS PEKERJAAN (tab breakdown "Job"): nilai = serviceType (PS1/PS2/PS3/FGC) ----
        if (serviceJobFilter.length > 0) {
          res = res.filter((p) => {
            const j = (p.plan.serviceType || p.plan.job || 'PS').trim().toUpperCase()
            return serviceJobFilter.includes(j)
          })
        }

        return res
      }, [plans, customerFilter, periodFilter, jobFilter, serviceJobFilter, urgentPlanIds])

  // 1. STATISTIK KESIAPAN (TERSINKRONISASI DENGAN FILTER BREAKDOWN)
  const stats = useMemo(() => {
    const totalPlans = plansForDonutAndKpi.length
    let totalPartQty = 0
    let readyPlans = 0
    let partialPlans = 0
    let notReadyPlans = 0

    let readyQty = 0
    let partialQty = 0
    let notReadyQty = 0

    const uniqueSkus = new Set<string>()

    for (const p of plansForDonutAndKpi) {
      totalPartQty += p.totalQty
      for (const pt of p.parts) {
        if (pt.material && pt.material !== '—') {
          uniqueSkus.add(pt.material.trim().toUpperCase())
        }
      }

      const r = p.readinessKey
      if (r === 'ready') {
        readyPlans++
        readyQty += p.totalQty
      } else if (r === 'partial') {
        partialPlans++
        partialQty += p.totalQty
      } else {
        notReadyPlans++
        notReadyQty += p.totalQty
      }
    }

    const pendingPlans = notReadyPlans + partialPlans
    const pendingQty = notReadyQty + partialQty

    const planReadyPct = totalPlans > 0 ? Math.round((readyPlans / totalPlans) * 100) : 0
    const planPendingPct = totalPlans > 0 ? Math.round((pendingPlans / totalPlans) * 100) : 0

    const qtyReadyPct = totalPartQty > 0 ? Math.round((readyQty / totalPartQty) * 100) : 0
    const qtyPendingPct = totalPartQty > 0 ? Math.round((pendingQty / totalPartQty) * 100) : 0

    return {
      totalPlans,
      totalPartQty,
      uniqueSkuCount: uniqueSkus.size,
      readyPlans,
      partialPlans,
      notReadyPlans,
      pendingPlans,
      readyQty,
      partialQty,
      notReadyQty,
      pendingQty,
      planReadyPct,
      planPendingPct,
      qtyReadyPct,
      qtyPendingPct,
    }
  }, [plansForDonutAndKpi])

  // Nilai aktif sesuai pilihan basis: Units vs Qty
  const activeReadyPct = basis === 'units' ? stats.planReadyPct : stats.qtyReadyPct
  const activePendingPct = basis === 'units' ? stats.planPendingPct : stats.qtyPendingPct

  // 2. DATA UNTUK DONUT CHART
  const donutData = useMemo(() => {
    const isUnits = basis === 'units'
    const total = isUnits ? stats.totalPlans : stats.totalPartQty
    if (total === 0) return []

    const items = [
      {
        key: 'ready',
        label: 'Ready',
        value: isUnits ? stats.readyPlans : stats.readyQty,
        color: READINESS_COLORS.ready,
        badgeText: isUnits ? `${stats.readyPlans} unit` : `${stats.readyQty.toLocaleString()} pcs`,
      },
      {
        key: 'partial',
        label: 'Partial',
        value: isUnits ? stats.partialPlans : stats.partialQty,
        color: READINESS_COLORS.partial,
        badgeText: isUnits ? `${stats.partialPlans} unit` : `${stats.partialQty.toLocaleString()} pcs`,
      },
      {
        key: 'not-ready',
        label: 'Not Ready',
        value: isUnits ? stats.notReadyPlans : stats.notReadyQty,
        color: READINESS_COLORS['not-ready'],
        badgeText: isUnits ? `${stats.notReadyPlans} unit` : `${stats.notReadyQty.toLocaleString()} pcs`,
      },
    ]

    const radius = 52
    const circumference = 2 * Math.PI * radius
    let accumulated = 0

    return items.map((item) => {
      const pct = total > 0 ? (item.value / total) * 100 : 0
      const strokeDash = (pct / 100) * circumference
      const strokeOffset = -(accumulated / 100) * circumference
      accumulated += pct

      return {
        ...item,
        pct: Math.round(pct * 10) / 10,
        strokeDash,
        strokeOffset,
        circumference,
        radius,
      }
    })
  }, [basis, stats])

  // 3. BREAKDOWN PER CUSTOMER
  const customerBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        name: string
        totalPlans: number
        totalQty: number
        ready: number
        partial: number
        notReady: number
      }
    >()

    for (const p of plans) {
      const cName = p.customerDisplayName || 'Customer Umum'
      let entry = map.get(cName)
      if (!entry) {
        entry = {
          name: cName,
          totalPlans: 0,
          totalQty: 0,
          ready: 0,
          partial: 0,
          notReady: 0,
        }
        map.set(cName, entry)
      }

      entry.totalPlans += 1
      entry.totalQty += p.totalQty

      const r = p.readinessKey
      if (r === 'ready') entry.ready += 1
      else if (r === 'partial') entry.partial += 1
      else entry.notReady += 1
    }

    return Array.from(map.values())
      .sort((a, b) => b.totalPlans - a.totalPlans || b.totalQty - a.totalQty)
      .slice(0, 50)
  }, [plans])

  // 4. BREAKDOWN PER PERIODE WAKTU
  const periodBreakdown = useMemo(() => {
    const buckets = [
      { key: 'overdue', label: 'Overdue' },
      { key: 'thisWeek', label: 'Minggu 1' },
      { key: 'w2', label: 'Minggu 2' },
      { key: 'w3', label: 'Minggu 3' },
      { key: 'w4', label: 'Minggu 4' },
      { key: 'nextmonth', label: 'Bulan Depan+' },
    ]

    return buckets.map((b) => {
      const filtered = plans.filter((p) => {
        if (b.key === 'thisWeek') return p.periodBucket === 'thisWeek' || (p.periodBucket as string) === 'beli'
        return p.periodBucket === b.key
      })

      const totalPlans = filtered.length
      let totalQty = 0
      let ready = 0
      let partial = 0
      let notReady = 0

      for (const p of filtered) {
        totalQty += p.totalQty
        const r = p.readinessKey
        if (r === 'ready') ready++
        else if (r === 'partial') partial++
        else notReady++
      }

      const readyPct = totalPlans > 0 ? Math.round((ready / totalPlans) * 100) : 0

      return {
        key: b.key,
        label: b.label,
        totalPlans,
        totalQty,
        ready,
        partial,
        notReady,
        readyPct,
      }
    })
  }, [plans])

  // 5. BREAKDOWN PER JENIS PEKERJAAN (JOB)
  const jobBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        job: string
        totalPlans: number
        totalQty: number
        ready: number
        partial: number
        notReady: number
      }
    >()

    for (const p of plans) {
      const job = (p.plan.serviceType || p.plan.job || 'PS').trim().toUpperCase()
      let entry = map.get(job)
      if (!entry) {
        entry = {
          job,
          totalPlans: 0,
          totalQty: 0,
          ready: 0,
          partial: 0,
          notReady: 0,
        }
        map.set(job, entry)
      }

      entry.totalPlans += 1
      entry.totalQty += p.totalQty

      const r = p.readinessKey
      if (r === 'ready') entry.ready += 1
      else if (r === 'partial') entry.partial += 1
      else entry.notReady += 1
    }

    return Array.from(map.values())
      .sort((a, b) => b.totalPlans - a.totalPlans)
      .slice(0, 30)
  }, [plans])

  // Click Handler for Readiness (Support in-page filter or navigation to /parts)
  const handleReadinessClick = (key: string) => {
    if (onNavigate) {
      onNavigate({ readiness: key })
      return
    }
    if (!onReadinessFilterChange) return
    if (readinessFilter.includes(key)) {
      onReadinessFilterChange([])
    } else {
      onReadinessFilterChange([key])
    }
  }

  // Click Handler for Customer (Dukungan multi-choice toggle)
  const handleCustomerClick = (name: string) => {
    if (onNavigate) {
      onNavigate({ customer: name })
      return
    }
    if (!onCustomerFilterChange) return
    if (customerFilter.includes(name)) {
      onCustomerFilterChange(customerFilter.filter((c) => c !== name))
    } else {
      onCustomerFilterChange([...customerFilter, name])
    }
  }

  // Click Handler for Period (Dukungan multi-choice toggle)
  const handlePeriodClick = (key: string) => {
    if (onNavigate) {
      onNavigate({ period: key })
      return
    }
    if (!onPeriodFilterChange) return
    if (periodFilter.includes(key)) {
      onPeriodFilterChange(periodFilter.filter((p) => p !== key))
    } else {
      onPeriodFilterChange([...periodFilter, key])
    }
  }

  // Click Handler for Job (jenis pekerjaan — terpisah dari filter Lokasi)
  const handleJobClick = (job: string) => {
    if (onNavigate) {
      onNavigate({ job })
      return
    }
    if (!onServiceJobFilterChange) return
    if (serviceJobFilter.includes(job)) {
      onServiceJobFilterChange(serviceJobFilter.filter((j) => j !== job))
    } else {
      onServiceJobFilterChange([...serviceJobFilter, job])
    }
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        marginBottom: isCompact ? '0' : '14px',
        ...(fillHeight ? { flex: 1, minHeight: 0 } : {}),
      }}
    >
      {/* BARIS 1: KARTU KPI METRIK UTAMA */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, minmax(0, 1fr))',
          gap: isCompact ? '6px' : (isMobile ? '8px' : '10px'),
        }}
      >
        {/* KPI 1: TOTAL SERVICE PLAN */}
        <div
          onClick={() => {
            if (onReadinessFilterChange) {
              onReadinessFilterChange([])
            } else if (onResetFilters) {
              onResetFilters()
            } else if (onNavigate) {
              onNavigate({})
            }
          }}
          style={{
            background: readinessFilter.length === 0 ? 'var(--accent-soft)' : 'var(--panel)',
            border: `1.5px solid ${readinessFilter.length === 0 ? 'var(--accent)' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: isCompact ? '8px 10px' : '10px 12px',
            boxShadow: 'var(--shadow-xs)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '4px',
            cursor: onReadinessFilterChange || onResetFilters || onNavigate ? 'pointer' : 'default',
            transition: 'all 0.15s ease',
          }}
          title={
            onReadinessFilterChange
              ? 'Klik untuk menampilkan seluruh status kesiapan part (Semua Kesiapan)'
              : onNavigate
              ? 'Klik untuk melihat seluruh kebutuhan part plan service di menu spare part'
              : 'Total Plan'
          }
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: isCompact ? '10px' : '10.5px', fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              📦 Total Plan
            </span>
            <span
              style={{
                fontSize: '9.5px',
                padding: '1px 5px',
                borderRadius: '4px',
                background: 'var(--bg-soft)',
                color: 'var(--muted)',
                fontWeight: 700,
              }}
            >
              {stats.uniqueSkuCount} SKU
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <span style={{ fontSize: isCompact ? '20px' : '22px', fontWeight: 900, color: 'var(--text)', lineHeight: 1 }}>
              {stats.totalPlans}
            </span>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)' }}>
              Unit Plan
            </span>
          </div>

          <div style={{ fontSize: '10.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>Kuantitas:</span>
            <strong style={{ color: 'var(--accent)', fontWeight: 800 }}>
              {stats.totalPartQty.toLocaleString()} pcs
            </strong>
          </div>
        </div>

        {/* KPI 2: READY (SIAP) */}
        <div
          onClick={() => handleReadinessClick('ready')}
          style={{
            background: readinessFilter.includes('ready') ? 'rgba(16, 185, 129, 0.12)' : 'var(--panel)',
            border: `1.5px solid ${readinessFilter.includes('ready') ? '#10b981' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: isCompact ? '8px 10px' : '10px 12px',
            boxShadow: 'var(--shadow-xs)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '4px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          title="Klik untuk melihat plan berstatus Ready di menu spare part"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: isCompact ? '10px' : '10.5px', fontWeight: 800, color: '#10b981', display: 'flex', alignItems: 'center', gap: '3px' }}>
              <span>🟢</span> Ready (Siap)
            </span>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 900,
                color: '#10b981',
                background: 'rgba(16, 185, 129, 0.14)',
                padding: '1px 5px',
                borderRadius: '4px',
              }}
            >
              {stats.planReadyPct}%
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <span style={{ fontSize: isCompact ? '20px' : '22px', fontWeight: 900, color: '#10b981', lineHeight: 1 }}>
              {stats.readyPlans}
            </span>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)' }}>
              Unit
            </span>
          </div>

          <div style={{ fontSize: '10.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>Qty Siap:</span>
            <strong style={{ color: '#10b981', fontWeight: 800 }}>
              {stats.readyQty.toLocaleString()} pcs
            </strong>
          </div>
        </div>

        {/* KPI 3: PENDING / NOT READY (BELUM SIAP) */}
        <div
          onClick={() => handleReadinessClick('not-ready')}
          style={{
            background: readinessFilter.includes('not-ready') ? 'rgba(239, 68, 68, 0.12)' : 'var(--panel)',
            border: `1.5px solid ${readinessFilter.includes('not-ready') ? '#ef4444' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: isCompact ? '8px 10px' : '10px 12px',
            boxShadow: 'var(--shadow-xs)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '4px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          title="Klik untuk melihat plan berstatus Belum Siap (Pending) di menu spare part"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: isCompact ? '10px' : '10.5px', fontWeight: 800, color: '#ef4444', display: 'flex', alignItems: 'center', gap: '3px' }}>
              <span>🔴</span> Belum Siap
            </span>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 900,
                color: '#ef4444',
                background: 'rgba(239, 68, 68, 0.14)',
                padding: '1px 5px',
                borderRadius: '4px',
              }}
            >
              {stats.totalPlans > 0 ? Math.round((stats.notReadyPlans / stats.totalPlans) * 100) : 0}%
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <span style={{ fontSize: isCompact ? '20px' : '22px', fontWeight: 900, color: '#ef4444', lineHeight: 1 }}>
              {stats.notReadyPlans}
            </span>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)' }}>
              Unit
            </span>
          </div>

          <div style={{ fontSize: '10.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>Qty Pending:</span>
            <strong style={{ color: '#ef4444', fontWeight: 800 }}>
              {stats.notReadyQty.toLocaleString()} pcs
            </strong>
          </div>
        </div>

        {/* KPI 4: PARTIAL (SEBAGIAN) */}
        <div
          onClick={() => handleReadinessClick('partial')}
          style={{
            background: readinessFilter.includes('partial') ? 'rgba(245, 158, 11, 0.12)' : 'var(--panel)',
            border: `1.5px solid ${readinessFilter.includes('partial') ? '#f59e0b' : 'var(--border)'}`,
            borderRadius: '10px',
            padding: isCompact ? '8px 10px' : '10px 12px',
            boxShadow: 'var(--shadow-xs)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '4px',
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
          title="Klik untuk melihat plan berstatus Sebagian (Partial) di menu spare part"
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: isCompact ? '10px' : '10.5px', fontWeight: 800, color: '#f59e0b', display: 'flex', alignItems: 'center', gap: '3px' }}>
              <span>🟡</span> Sebagian (Partial)
            </span>
            <span
              style={{
                fontSize: '10px',
                fontWeight: 900,
                color: '#f59e0b',
                background: 'rgba(245, 158, 11, 0.14)',
                padding: '1px 5px',
                borderRadius: '4px',
              }}
            >
              {stats.totalPlans > 0 ? Math.round((stats.partialPlans / stats.totalPlans) * 100) : 0}%
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <span style={{ fontSize: isCompact ? '20px' : '22px', fontWeight: 900, color: '#f59e0b', lineHeight: 1 }}>
              {stats.partialPlans}
            </span>
            <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--muted)' }}>
              Unit
            </span>
          </div>

          <div style={{ fontSize: '10.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>Qty Partial:</span>
            <strong style={{ color: '#f59e0b', fontWeight: 800 }}>
              {stats.partialQty.toLocaleString()} pcs
            </strong>
          </div>
        </div>
      </div>

      {/* BARIS 2: DIAGRAM DONUT KESIAPAN & DIAGRAM DISTRIBUSI / BREAKDOWN */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: isCompact || isMobile ? '1fr' : 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: isCompact ? '8px' : '10px',
          /* fillHeight: baris 1 (donut) setinggi kontennya saja agar simetris,
             baris 2 (Breakdown) mengambil sisa tinggi supaya daftar customer terisi penuh. */
          ...(fillHeight ? { flex: 1, minHeight: 0, gridTemplateRows: 'auto 1fr' } : {}),
        }}
      >
        {/* PANEL KIRI: DIAGRAM DONUT KESIAPAN */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: isCompact ? '6px 12px' : '6px 14px',
            boxShadow: 'var(--shadow-xs)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '5px',
          }}
        >
          {/* Header Panel Donut + Toggle Basis (Unit vs Qty) */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: isCompact ? '12.5px' : '13px', fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span>🎯</span> Kesiapan Spare Part Plan Service
              </h3>
              <span style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                {customerFilter.length > 0 ? (
                  <span style={{ color: 'var(--accent)', fontWeight: 750 }}>
                    ⚡ Filter: {customerFilter.length === 1 ? customerFilter[0] : `${customerFilter.length} Customer terpilih`}
                  </span>
                ) : periodFilter.length > 0 ? (
                  <span style={{ color: 'var(--accent)', fontWeight: 750 }}>
                    ⚡ Filter Periode: {periodFilter.length} terpilih
                  </span>
                ) : jobFilter.length > 0 ? (
                                  <span style={{ color: 'var(--accent)', fontWeight: 750 }}>
                                    ⚡ Filter Lokasi: {jobFilter.length} terpilih
                                  </span>
                                ) : serviceJobFilter.length > 0 ? (
                                  <span style={{ color: 'var(--accent)', fontWeight: 750 }}>
                                    ⚡ Filter Pekerjaan: {serviceJobFilter.length} terpilih
                                  </span>
                                ) : onNavigate ? (
                  'Klik diagram / legenda untuk buka menu spare part terfilter'
                ) : (
                  'Rasio ketersediaan suku cadang dari plan service'
                )}
              </span>
            </div>

            {/* Toggle Basis: Unit Plan vs Qty Pcs */}
            <div
              style={{
                display: 'inline-flex',
                background: 'var(--bg-soft)',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                padding: '2px',
                gap: '2px',
              }}
            >
              <button
                type="button"
                onClick={() => setBasis('units')}
                style={{
                  padding: '2px 7px',
                  fontSize: '10.5px',
                  fontWeight: basis === 'units' ? 800 : 600,
                  borderRadius: '4px',
                  border: 'none',
                  background: basis === 'units' ? 'var(--panel)' : 'transparent',
                  color: basis === 'units' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: basis === 'units' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                }}
              >
                🚜 Unit
              </button>
              <button
                type="button"
                onClick={() => setBasis('qty')}
                style={{
                  padding: '2px 7px',
                  fontSize: '10.5px',
                  fontWeight: basis === 'qty' ? 800 : 600,
                  borderRadius: '4px',
                  border: 'none',
                  background: basis === 'qty' ? 'var(--panel)' : 'transparent',
                  color: basis === 'qty' ? 'var(--accent)' : 'var(--muted)',
                  boxShadow: basis === 'qty' ? 'var(--shadow-xs)' : 'none',
                  cursor: 'pointer',
                }}
              >
                📦 Qty Pcs
              </button>
            </div>
          </div>

          {/* Isi Donut Chart & Legenda */}
          <div
            style={{
              display: 'flex',
              flexDirection: isMobile ? 'column' : 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: isMobile ? '14px' : '20px',
              padding: '0',
            }}
          >
            {/* SVG Donut Chart */}
            <div
              onClick={() => handleReadinessClick('ready')}
              style={{
                position: 'relative',
                width: isMobile ? '160px' : (isCompact ? '185px' : '210px'),
                height: isMobile ? '160px' : (isCompact ? '185px' : '210px'),
                flexShrink: 0,
                cursor: onNavigate ? 'pointer' : 'default',
              }}
              title={onNavigate ? 'Klik untuk melihat detail di menu Spare Part' : undefined}
            >
              <svg viewBox="0 0 140 140" style={{ width: '100%', height: '100%', transform: 'rotate(-90deg)' }}>
                {/* Background Ring */}
                <circle cx="70" cy="70" r="52" fill="none" stroke="var(--border-subtle, #e2e8f0)" strokeWidth="15" />

                {/* Slices */}
                {donutData.map((slice) => {
                  if (slice.value <= 0) return null
                  const isHovered = hoveredSegment === slice.key
                  const isFiltered = readinessFilter.includes(slice.key)

                  return (
                    <circle
                      key={slice.key}
                      cx="70"
                      cy="70"
                      r={slice.radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isHovered || isFiltered ? 18 : 15}
                      strokeDasharray={`${slice.strokeDash} ${slice.circumference - slice.strokeDash}`}
                      strokeDashoffset={slice.strokeOffset}
                      style={{
                        transition: 'stroke-width 0.2s ease, opacity 0.2s ease',
                        cursor: 'pointer',
                        opacity: hoveredSegment && !isHovered ? 0.45 : 1,
                      }}
                      onMouseEnter={() => setHoveredSegment(slice.key)}
                      onMouseLeave={() => setHoveredSegment(null)}
                      onClick={(e) => {
                        e.stopPropagation()
                        handleReadinessClick(slice.key)
                      }}
                    />
                  )
                })}
              </svg>

              {/* Teks Tengah Lingkaran Donut */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                  textAlign: 'center',
                }}
              >
                <span
                  style={{
                    fontSize: isMobile ? '28px' : (isCompact ? '30px' : '34px'),
                    fontWeight: 900,
                    lineHeight: 1,
                    color: activeReadyPct >= 75 ? '#10b981' : activeReadyPct >= 40 ? '#f59e0b' : '#ef4444',
                  }}
                >
                  {activeReadyPct}%
                </span>
                <span style={{ fontSize: isCompact ? '11px' : '12px', fontWeight: 800, color: 'var(--muted)', marginTop: '4px', letterSpacing: '0.8px' }}>
                  READY
                </span>
                <span style={{ fontSize: isCompact ? '10px' : '11px', color: 'var(--faint)', marginTop: '2px' }}>
                  {activePendingPct}% pending
                </span>
              </div>
            </div>

            {/* Legenda Kesiapan Interaktif */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: isMobile ? 'none' : 1, width: isMobile ? '100%' : 'auto', minWidth: isMobile ? '100%' : '150px' }}>
              {donutData.map((item) => {
                const isSelected = readinessFilter.includes(item.key)
                const isHovered = hoveredSegment === item.key

                return (
                  <div
                    key={item.key}
                    onClick={() => handleReadinessClick(item.key)}
                    onMouseEnter={() => setHoveredSegment(item.key)}
                    onMouseLeave={() => setHoveredSegment(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: isMobile ? '7px 10px' : '5px 8px',
                      borderRadius: '6px',
                      background: isSelected ? 'var(--accent-soft)' : isHovered ? 'var(--bg-soft)' : 'transparent',
                      cursor: 'pointer',
                      fontSize: isCompact ? '11.5px' : '12px',
                      transition: 'all 0.15s ease',
                      border: isSelected ? `1px solid ${item.color}` : '1px solid transparent',
                    }}
                    title={onNavigate ? `Klik untuk buka menu Spare Part berstatus ${item.label}` : `Klik untuk filter status ${item.label}`}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <span
                        style={{
                          width: '10px',
                          height: '10px',
                          borderRadius: '50%',
                          background: item.color,
                          display: 'inline-block',
                          flexShrink: 0,
                        }}
                      />
                      <span style={{ fontWeight: isSelected ? 800 : 600, color: 'var(--text)' }}>
                        {item.label}
                      </span>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: isCompact ? '11px' : '11.5px', color: 'var(--muted)' }}>
                        {item.badgeText}
                      </span>
                      <strong style={{ fontSize: isCompact ? '11.5px' : '12px', color: item.color, minWidth: '36px', textAlign: 'right' }}>
                        {item.pct}%
                      </strong>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* PANEL KANAN: DIAGRAM DISTRIBUSI / BREAKDOWN KESIAPAN (STACKED BARS) */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            padding: isCompact ? '10px 12px' : '12px 14px',
            boxShadow: 'var(--shadow-xs)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: '8px',
            ...(fillHeight ? { minHeight: 0 } : {}),
          }}
        >
          {/* Header Panel Breakdown + Tab Navigasi */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: isCompact ? '12.5px' : '13px', fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <span>📊</span> Breakdown Kesiapan Part
              </h3>
              <span style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                {customerFilter.length > 0 || periodFilter.length > 0 || jobFilter.length > 0 || serviceJobFilter.length > 0 ? (
                  <span style={{ color: 'var(--accent)', fontWeight: 750 }}>
                    ⚡ {customerFilter.length + periodFilter.length + jobFilter.length + serviceJobFilter.length} kategori dipilih (Multi-pilihan)
                  </span>
                ) : onNavigate ? (
                  'Klik baris untuk buka daftar terfilter di menu Spare Part'
                ) : (
                  'Klik baris untuk multi-pilihan filter sinkron'
                )}
              </span>
            </div>

            {/* Tab Selector & Reset: Per Customer, Per Periode, Per Job */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', width: isMobile ? '100%' : 'auto', justifyContent: isMobile ? 'space-between' : 'flex-end', marginTop: isMobile ? '2px' : '0' }}>
              <div
                style={{
                  display: 'inline-flex',
                  background: 'var(--bg-soft)',
                  border: '1px solid var(--border)',
                  borderRadius: '6px',
                  padding: '2px',
                  gap: '2px',
                  flex: isMobile ? 1 : 'none',
                }}
              >
                <button
                  type="button"
                  onClick={() => setBreakdownTab('customer')}
                  style={{
                    padding: '2px 7px',
                    fontSize: '10.5px',
                    fontWeight: breakdownTab === 'customer' ? 800 : 600,
                    borderRadius: '4px',
                    border: 'none',
                    background: breakdownTab === 'customer' ? 'var(--panel)' : 'transparent',
                    color: breakdownTab === 'customer' ? 'var(--accent)' : 'var(--muted)',
                    boxShadow: breakdownTab === 'customer' ? 'var(--shadow-xs)' : 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: isMobile ? 1 : 'none',
                    gap: '4px',
                  }}
                  title="Breakdown per Pelanggan (Multi-pilihan)"
                >
                  <span>🏢 Cust</span>
                  {customerFilter.length > 0 && (
                    <span style={{ fontSize: '9px', padding: '0 4px', borderRadius: '10px', background: 'var(--accent)', color: '#fff', fontWeight: 800 }}>
                      {customerFilter.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('period')}
                  style={{
                    padding: '2px 7px',
                    fontSize: '10.5px',
                    fontWeight: breakdownTab === 'period' ? 800 : 600,
                    borderRadius: '4px',
                    border: 'none',
                    background: breakdownTab === 'period' ? 'var(--panel)' : 'transparent',
                    color: breakdownTab === 'period' ? 'var(--accent)' : 'var(--muted)',
                    boxShadow: breakdownTab === 'period' ? 'var(--shadow-xs)' : 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: isMobile ? 1 : 'none',
                    gap: '4px',
                  }}
                  title="Breakdown per Periode Waktu (Multi-pilihan)"
                >
                  <span>📅 Periode</span>
                  {periodFilter.length > 0 && (
                    <span style={{ fontSize: '9px', padding: '0 4px', borderRadius: '10px', background: 'var(--accent)', color: '#fff', fontWeight: 800 }}>
                      {periodFilter.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setBreakdownTab('job')}
                  style={{
                    padding: '2px 7px',
                    fontSize: '10.5px',
                    fontWeight: breakdownTab === 'job' ? 800 : 600,
                    borderRadius: '4px',
                    border: 'none',
                    background: breakdownTab === 'job' ? 'var(--panel)' : 'transparent',
                    color: breakdownTab === 'job' ? 'var(--accent)' : 'var(--muted)',
                    boxShadow: breakdownTab === 'job' ? 'var(--shadow-xs)' : 'none',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flex: isMobile ? 1 : 'none',
                    gap: '4px',
                  }}
                  title="Breakdown per Jenis Pekerjaan (Multi-pilihan)"
                >
                  <span>🛠️ Job</span>
                  {serviceJobFilter.length > 0 && (
                    <span style={{ fontSize: '9px', padding: '0 4px', borderRadius: '10px', background: 'var(--accent)', color: '#fff', fontWeight: 800 }}>
                      {serviceJobFilter.length}
                    </span>
                  )}
                </button>
              </div>

              {((breakdownTab === 'customer' && customerFilter.length > 0) ||
                (breakdownTab === 'job' && serviceJobFilter.length > 0) ||
                (breakdownTab === 'period' && periodFilter.some((p) => ['overdue', 'thisWeek', 'beli', 'w1', 'w2', 'w3', 'w4', 'nextmonth'].includes(p)))) && (
                <button
                  type="button"
                  onClick={() => {
                    if (breakdownTab === 'customer') {
                      onCustomerFilterChange?.([])
                    } else if (breakdownTab === 'job') {
                      onServiceJobFilterChange?.([])
                    } else if (breakdownTab === 'period') {
                      const breakdownPeriodBuckets = ['overdue', 'thisWeek', 'beli', 'w1', 'w2', 'w3', 'w4', 'nextmonth']
                      onPeriodFilterChange?.(periodFilter.filter((p) => !breakdownPeriodBuckets.includes(p)))
                    }
                  }}
                  style={{
                    fontSize: '9.5px',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    background: 'rgba(239, 68, 68, 0.08)',
                    color: 'var(--danger)',
                    cursor: 'pointer',
                    fontWeight: 750,
                  }}
                  title="Reset filter tab breakdown ini"
                >
                  ✕ Reset
                </button>
              )}
            </div>
          </div>

          {/* LIST DIAGRAM BATANG TUMPUK (STACKED PROGRESS BARS) DENGAN MULTI-CHOICE CHECKBOX */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              maxHeight: fillHeight ? undefined : (isCompact ? '180px' : '165px'),
              overflowY: 'auto',
              paddingRight: '4px',
              /* fillHeight: dasar tinggi kecil (220px) + flex-grow supaya daftar ini tidak
                 mendorong panel kiri jadi lebih tinggi dari panel kanan. Panel kanan yang
                 menentukan tinggi baris, panel kiri menyesuaikan; sisa ruang diserap daftar. */
              ...(fillHeight ? { flex: '1 1 auto', height: '220px', minHeight: 0 } : {}),
            }}
          >
            {/* 1. TAMPILAN PER CUSTOMER */}
            {breakdownTab === 'customer' &&
              customerBreakdown.map((row) => {
                const total = row.totalPlans
                const rPct = total > 0 ? Math.round((row.ready / total) * 100) : 0
                const pPct = total > 0 ? Math.round((row.partial / total) * 100) : 0
                const nrPct = total > 0 ? Math.round((row.notReady / total) * 100) : 0
                const isSelected = customerFilter.includes(row.name)

                return (
                  <div
                    key={row.name}
                    onClick={() => handleCustomerClick(row.name)}
                    style={{
                      padding: '4px 6px',
                      borderRadius: '5px',
                      background: isSelected ? 'var(--accent-soft)' : 'transparent',
                      border: isSelected ? '1px solid var(--accent)' : '1px solid transparent',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    title={`Klik untuk toggle pilih customer ${row.name} (Multi-pilihan)`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flex: 1, paddingRight: 6 }}>
                        <span style={{ fontSize: '11.5px', color: isSelected ? 'var(--accent)' : 'var(--muted)', fontWeight: 800, flexShrink: 0 }}>
                          {isSelected ? '☑' : '☐'}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: isSelected ? 800 : 650, color: isSelected ? 'var(--accent)' : 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {row.name}
                        </span>
                      </div>
                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: rPct >= 75 ? '#10b981' : rPct >= 40 ? '#f59e0b' : '#ef4444', flexShrink: 0 }}>
                        {rPct}% Ready <span style={{ fontSize: '9.5px', color: 'var(--muted)', fontWeight: 500 }}>({row.ready}/{total} unit)</span>
                      </span>
                    </div>

                    {/* Stacked Bar */}
                    <div
                      style={{
                        height: '6px',
                        borderRadius: '3px',
                        background: 'var(--bg-soft)',
                        overflow: 'hidden',
                        display: 'flex',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {rPct > 0 && <div style={{ width: `${rPct}%`, background: READINESS_COLORS.ready }} title={`Ready: ${row.ready} unit`} />}
                      {pPct > 0 && <div style={{ width: `${pPct}%`, background: READINESS_COLORS.partial }} title={`Partial: ${row.partial} unit`} />}
                      {nrPct > 0 && <div style={{ width: `${nrPct}%`, background: READINESS_COLORS['not-ready'] }} title={`Pending: ${row.notReady} unit`} />}
                    </div>
                  </div>
                )
              })}

            {/* 2. TAMPILAN PER PERIODE */}
            {breakdownTab === 'period' &&
              periodBreakdown.map((row) => {
                const total = row.totalPlans
                const rPct = total > 0 ? Math.round((row.ready / total) * 100) : 0
                const pPct = total > 0 ? Math.round((row.partial / total) * 100) : 0
                const nrPct = total > 0 ? Math.round((row.notReady / total) * 100) : 0
                const isSelected = periodFilter.includes(row.key)

                return (
                  <div
                    key={row.key}
                    onClick={() => handlePeriodClick(row.key)}
                    style={{
                      padding: '4px 6px',
                      borderRadius: '5px',
                      background: isSelected ? 'var(--accent-soft)' : 'transparent',
                      border: isSelected ? '1px solid var(--accent)' : '1px solid transparent',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    title={`Klik untuk toggle pilih periode ${row.label} (Multi-pilihan)`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '11.5px', color: isSelected ? 'var(--accent)' : 'var(--muted)', fontWeight: 800, flexShrink: 0 }}>
                          {isSelected ? '☑' : '☐'}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: isSelected ? 800 : 650, color: isSelected ? 'var(--accent)' : 'var(--text)' }}>
                          {row.label}
                        </span>
                      </div>
                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: rPct >= 75 ? '#10b981' : rPct >= 40 ? '#f59e0b' : '#ef4444', flexShrink: 0 }}>
                        {rPct}% Ready <span style={{ fontSize: '9.5px', color: 'var(--muted)', fontWeight: 500 }}>({row.ready}/{total} unit · {row.totalQty} pcs)</span>
                      </span>
                    </div>

                    {/* Stacked Bar */}
                    <div
                      style={{
                        height: '6px',
                        borderRadius: '3px',
                        background: 'var(--bg-soft)',
                        overflow: 'hidden',
                        display: 'flex',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {rPct > 0 && <div style={{ width: `${rPct}%`, background: READINESS_COLORS.ready }} title={`Ready: ${row.ready} unit`} />}
                      {pPct > 0 && <div style={{ width: `${pPct}%`, background: READINESS_COLORS.partial }} title={`Partial: ${row.partial} unit`} />}
                      {nrPct > 0 && <div style={{ width: `${nrPct}%`, background: READINESS_COLORS['not-ready'] }} title={`Pending: ${row.notReady} unit`} />}
                    </div>
                  </div>
                )
              })}

            {/* 3. TAMPILAN PER JENIS PEKERJAAN (JOB) */}
            {breakdownTab === 'job' &&
              jobBreakdown.map((row) => {
                const total = row.totalPlans
                const rPct = total > 0 ? Math.round((row.ready / total) * 100) : 0
                const pPct = total > 0 ? Math.round((row.partial / total) * 100) : 0
                const nrPct = total > 0 ? Math.round((row.notReady / total) * 100) : 0
                const isSelected = serviceJobFilter.includes(row.job)

                return (
                  <div
                    key={row.job}
                    onClick={() => handleJobClick(row.job)}
                    style={{
                      padding: '4px 6px',
                      borderRadius: '5px',
                      background: isSelected ? 'var(--accent-soft)' : 'transparent',
                      border: isSelected ? '1px solid var(--accent)' : '1px solid transparent',
                      cursor: 'pointer',
                      transition: 'all 0.15s ease',
                    }}
                    title={`Klik untuk toggle pilih pekerjaan ${row.job} (Multi-pilihan)`}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '11.5px', color: isSelected ? 'var(--accent)' : 'var(--muted)', fontWeight: 800, flexShrink: 0 }}>
                          {isSelected ? '☑' : '☐'}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: isSelected ? 800 : 650, color: isSelected ? 'var(--accent)' : 'var(--text)' }}>
                          {row.job}
                        </span>
                      </div>
                      <span style={{ fontSize: '10.5px', fontWeight: 800, color: rPct >= 75 ? '#10b981' : rPct >= 40 ? '#f59e0b' : '#ef4444', flexShrink: 0 }}>
                        {rPct}% Ready <span style={{ fontSize: '9.5px', color: 'var(--muted)', fontWeight: 500 }}>({row.ready}/{total} unit · {row.totalQty} pcs)</span>
                      </span>
                    </div>

                    {/* Stacked Bar */}
                    <div
                      style={{
                        height: '6px',
                        borderRadius: '3px',
                        background: 'var(--bg-soft)',
                        overflow: 'hidden',
                        display: 'flex',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      {rPct > 0 && <div style={{ width: `${rPct}%`, background: READINESS_COLORS.ready }} title={`Ready: ${row.ready} unit`} />}
                      {pPct > 0 && <div style={{ width: `${pPct}%`, background: READINESS_COLORS.partial }} title={`Partial: ${row.partial} unit`} />}
                      {nrPct > 0 && <div style={{ width: `${nrPct}%`, background: READINESS_COLORS['not-ready'] }} title={`Pending: ${row.notReady} unit`} />}
                    </div>
                  </div>
                )
              })}
          </div>

          {/* Legend Singkat Bar Tumpuk */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '10px',
              color: 'var(--muted)',
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: '4px',
            }}
          >
            <div style={{ display: 'flex', gap: '8px' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: READINESS_COLORS.ready }} /> Ready
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: READINESS_COLORS.partial }} /> Partial
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: '7px', height: '7px', borderRadius: '2px', background: READINESS_COLORS['not-ready'] }} /> Pending
              </span>
            </div>

            {hasActiveFilters && onResetFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--danger)',
                  fontWeight: 700,
                  fontSize: '10px',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                ↺ Reset Filter
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
