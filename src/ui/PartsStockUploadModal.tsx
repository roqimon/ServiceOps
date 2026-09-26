import { useState, useMemo } from 'react'
import { Modal } from './Modal'
import { Badge } from './Badge'
import type { PartStatus } from '../types'
import { fmt } from '../dates'

export interface SimulationPlanResult {
  planId: string
  customer: string
  model: string
  serial: string
  date: string
  job: string
  oldStatus: PartStatus
  newStatus: PartStatus
  totalPartsNeeded: number
  partsFulfilled: number
  missingParts: {
    material: string
    description: string
    needed: number
    allocated: number
  }[]
}

export interface SimulationShortage {
  material: string
  description: string
  totalNeeded: number
  stockPplb: number
  deficit: number
  uom: string
}

export interface SimulationSummary {
  totalTargetPlans: number
  readyCount: number
  partialCount: number
  notReadyCount: number
  unchangedCount: number
  totalMatchedSku: number
  totalPplbStockQty: number
  plans: SimulationPlanResult[]
  shortages: SimulationShortage[]
}

interface PartsStockUploadModalProps {
  open: boolean
  onClose: () => void
  fileName: string
  periodLabel: string
  supportLabel: string
  summary: SimulationSummary
  onApply: (statusMap: Record<string, PartStatus>) => void
  canEdit?: boolean
}

export function PartsStockUploadModal({
  open,
  onClose,
  fileName,
  periodLabel,
  supportLabel,
  summary,
  onApply,
  canEdit = true,
}: PartsStockUploadModalProps) {
  const [activeTab, setActiveTab] = useState<'plans' | 'shortages'>('plans')
  const [filterStatus, setFilterStatus] = useState<string>('all')
  const [searchFilter, setSearchFilter] = useState<string>('')

  const statusMap = useMemo(() => {
    const map: Record<string, PartStatus> = {}
    for (const p of summary.plans) {
      map[p.planId] = p.newStatus
    }
    return map
  }, [summary.plans])

  const filteredPlans = useMemo(() => {
    return summary.plans.filter((p) => {
      if (filterStatus !== 'all' && p.newStatus !== filterStatus) return false
      if (searchFilter.trim()) {
        const q = searchFilter.toLowerCase().trim()
        const mCustomer = p.customer.toLowerCase().includes(q)
        const mModel = p.model.toLowerCase().includes(q)
        const mSerial = p.serial.toLowerCase().includes(q)
        const mJob = p.job.toLowerCase().includes(q)
        return mCustomer || mModel || mSerial || mJob
      }
      return true
    })
  }, [summary.plans, filterStatus, searchFilter])

  if (!open) return null

  const handleApply = () => {
    if (!canEdit) return
    onApply(statusMap)
    onClose()
  }

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>✅ Data Stok PPLB & Status Part Berhasil Diperbarui Otomatis</span>
          <span style={{ fontSize: 11, background: 'rgba(37,99,235,0.1)', color: 'var(--accent)', border: '1px solid rgba(37,99,235,0.25)', padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>
            {fileName}
          </span>
        </div>
      }
      onClose={onClose}
      width="920px"
      height="85vh"
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>
            Data dievaluasi: <strong>{summary.totalTargetPlans} Plan</strong> · Gudang aktif: <strong>PPLB (Palembang)</strong> · <span style={{ color: '#10b981', fontWeight: 800 }}>✓ Tersimpan Otomatis ke Database</span>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn primary"
              onClick={onClose}
              style={{ fontWeight: 700, padding: '6px 16px' }}
            >
              ✓ Selesai (Tutup)
            </button>
          </div>
        </div>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Banner Info Parameter */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '10px 14px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 12.5,
          }}
        >
          <div>
            <span style={{ color: 'var(--muted)' }}>Rentang Periode Servis: </span>
            <strong style={{ color: 'var(--text)' }}>{periodLabel || 'Semua Periode'}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--muted)' }}>Filter Support: </span>
            <strong style={{ color: 'var(--text)' }}>{supportLabel}</strong>
          </div>
          <div>
            <span style={{ color: 'var(--muted)' }}>Stok PPLB Cocok: </span>
            <strong style={{ color: 'var(--good)' }}>{summary.totalMatchedSku} SKU ({summary.totalPplbStockQty} pcs)</strong>
          </div>
        </div>

        {/* Metrik Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <div
            onClick={() => { setActiveTab('plans'); setFilterStatus('ready') }}
            style={{
              cursor: 'pointer',
              background: filterStatus === 'ready' && activeTab === 'plans' ? 'rgba(34, 197, 94, 0.15)' : 'var(--panel)',
              border: `1.5px solid ${filterStatus === 'ready' && activeTab === 'plans' ? '#22c55e' : 'var(--border)'}`,
              borderRadius: 8,
              padding: '12px 14px',
              transition: 'all 0.15s ease',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#22c55e', textTransform: 'uppercase' }}>Ready (Lengkap)</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)', marginTop: 4 }}>{summary.readyCount}</div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>Semua part tersedia di PPLB</div>
          </div>

          <div
            onClick={() => { setActiveTab('plans'); setFilterStatus('partial') }}
            style={{
              cursor: 'pointer',
              background: filterStatus === 'partial' && activeTab === 'plans' ? 'rgba(234, 179, 8, 0.15)' : 'var(--panel)',
              border: `1.5px solid ${filterStatus === 'partial' && activeTab === 'plans' ? '#eab308' : 'var(--border)'}`,
              borderRadius: 8,
              padding: '12px 14px',
              transition: 'all 0.15s ease',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#eab308', textTransform: 'uppercase' }}>Partial (Sebagian)</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)', marginTop: 4 }}>{summary.partialCount}</div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>Sebagian part tersedia</div>
          </div>

          <div
            onClick={() => { setActiveTab('plans'); setFilterStatus('not-ready') }}
            style={{
              cursor: 'pointer',
              background: filterStatus === 'not-ready' && activeTab === 'plans' ? 'rgba(239, 68, 68, 0.15)' : 'var(--panel)',
              border: `1.5px solid ${filterStatus === 'not-ready' && activeTab === 'plans' ? '#ef4444' : 'var(--border)'}`,
              borderRadius: 8,
              padding: '12px 14px',
              transition: 'all 0.15s ease',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#ef4444', textTransform: 'uppercase' }}>Not Ready (Defisit)</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)', marginTop: 4 }}>{summary.notReadyCount}</div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>Stok 0 / tidak mencukupi</div>
          </div>

          <div
            onClick={() => setActiveTab('shortages')}
            style={{
              cursor: 'pointer',
              background: activeTab === 'shortages' ? 'rgba(99, 102, 241, 0.15)' : 'var(--panel)',
              border: `1.5px solid ${activeTab === 'shortages' ? '#6366f1' : 'var(--border)'}`,
              borderRadius: 8,
              padding: '12px 14px',
              transition: 'all 0.15s ease',
            }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: '#6366f1', textTransform: 'uppercase' }}>Daftar Kurang Stok</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--text)', marginTop: 4 }}>{summary.shortages.length} SKU</div>
            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>Part yang defisit di PPLB</div>
          </div>
        </div>

        {/* Tab Selector & Filter Bar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 8, gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`btn small ${activeTab === 'plans' ? 'primary' : 'ghost'}`}
              onClick={() => setActiveTab('plans')}
              style={{ fontSize: 12 }}
            >
              Rincian Service Plans ({filteredPlans.length})
            </button>
            <button
              type="button"
              className={`btn small ${activeTab === 'shortages' ? 'primary' : 'ghost'}`}
              onClick={() => setActiveTab('shortages')}
              style={{ fontSize: 12 }}
            >
              Part Defisit / Shortage ({summary.shortages.length})
            </button>
          </div>

          {activeTab === 'plans' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="input small"
                style={{ fontSize: 11.5, padding: '3px 8px' }}
              >
                <option value="all">Semua Status Hasil ({summary.plans.length})</option>
                <option value="ready">Hanya Ready ({summary.readyCount})</option>
                <option value="partial">Hanya Partial ({summary.partialCount})</option>
                <option value="not-ready">Hanya Not Ready ({summary.notReadyCount})</option>
              </select>

              <input
                type="text"
                placeholder="Cari Customer, Unit, SN..."
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                className="input small"
                style={{ width: 170, fontSize: 11.5, padding: '3px 8px' }}
              />
            </div>
          )}
        </div>

        {/* Content Area */}
        {activeTab === 'plans' ? (
          <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--panel)', borderBottom: '1px solid var(--border)', color: 'var(--muted)' }}>
                  <th style={{ padding: '8px 10px' }}>No</th>
                  <th style={{ padding: '8px 10px' }}>Tgl Plan</th>
                  <th style={{ padding: '8px 10px' }}>Customer</th>
                  <th style={{ padding: '8px 10px' }}>Unit & Model</th>
                  <th style={{ padding: '8px 10px' }}>Job</th>
                  <th style={{ padding: '8px 10px' }}>Status Saat Ini</th>
                  <th style={{ padding: '8px 10px' }}>Status Baru</th>
                  <th style={{ padding: '8px 10px' }}>Part Kurang / Belum Ada</th>
                </tr>
              </thead>
              <tbody>
                {filteredPlans.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ padding: '24px 0', textAlign: 'center', color: 'var(--muted)' }}>
                      Tidak ada plan yang cocok dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredPlans.map((p, idx) => {
                    const statusTone = (s: PartStatus) => {
                      if (s === 'ready') return 'green'
                      if (s === 'partial') return 'amber'
                      if (s === 'by-customer') return 'blue'
                      return 'red'
                    }
                    const statusLabel = (s: PartStatus) => {
                      if (s === 'ready') return 'Ready'
                      if (s === 'partial') return 'Partial'
                      if (s === 'by-customer') return 'By Customer'
                      return 'Not Ready'
                    }

                    return (
                      <tr key={p.planId} style={{ borderBottom: '1px solid var(--border)', background: idx % 2 === 1 ? 'rgba(0,0,0,0.02)' : 'transparent' }}>
                        <td style={{ padding: '8px 10px', color: 'var(--muted)' }}>{idx + 1}</td>
                        <td style={{ padding: '8px 10px', whiteSpace: 'nowrap', fontWeight: 600 }}>{fmt(p.date)}</td>
                        <td style={{ padding: '8px 10px', fontWeight: 700 }}>{p.customer}</td>
                        <td style={{ padding: '8px 10px' }}>
                          <div>{p.model}</div>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>SN: {p.serial}</div>
                        </td>
                        <td style={{ padding: '8px 10px' }}>
                          <span style={{ fontWeight: 700, fontSize: 11, background: 'var(--panel)', padding: '2px 6px', borderRadius: 4, border: '1px solid var(--border)' }}>
                            {p.job}
                          </span>
                        </td>
                        <td style={{ padding: '8px 10px' }}>
                          <Badge tone={statusTone(p.oldStatus)}>
                            {statusLabel(p.oldStatus)}
                          </Badge>
                        </td>
                        <td style={{ padding: '8px 10px' }}>
                          <Badge tone={statusTone(p.newStatus)} dot>
                            {statusLabel(p.newStatus)}
                          </Badge>
                        </td>
                        <td style={{ padding: '8px 10px', maxWidth: 260 }}>
                          {p.missingParts.length === 0 ? (
                            <span style={{ color: 'var(--good)', fontSize: 11, fontWeight: 700 }}>✓ Semua part lengkap</span>
                          ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              {p.missingParts.slice(0, 3).map((mp, mIdx) => (
                                <div key={mIdx} style={{ fontSize: 11, color: 'var(--danger)' }}>
                                  • {mp.material}: butuh {mp.needed} (tersedia {mp.allocated})
                                </div>
                              ))}
                              {p.missingParts.length > 3 && (
                                <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                                  +{p.missingParts.length - 3} part lainnya...
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 6 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
              <thead>
                <tr style={{ background: 'var(--panel)', borderBottom: '1px solid var(--border)', color: 'var(--muted)' }}>
                  <th style={{ padding: '8px 10px' }}>No</th>
                  <th style={{ padding: '8px 10px' }}>Part Number</th>
                  <th style={{ padding: '8px 10px' }}>Deskripsi Material</th>
                  <th style={{ padding: '8px 10px' }}>Total Kebutuhan</th>
                  <th style={{ padding: '8px 10px' }}>Stok Gudang PPLB</th>
                  <th style={{ padding: '8px 10px' }}>Defisit / Kekurangan</th>
                </tr>
              </thead>
              <tbody>
                {summary.shortages.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '24px 0', textAlign: 'center', color: 'var(--good)' }}>
                      🎉 Hebat! Seluruh part servis yang dibutuhkan tercukupi oleh stok gudang PPLB.
                    </td>
                  </tr>
                ) : (
                  summary.shortages.map((s, idx) => (
                    <tr key={s.material} style={{ borderBottom: '1px solid var(--border)', background: idx % 2 === 1 ? 'rgba(0,0,0,0.02)' : 'transparent' }}>
                      <td style={{ padding: '8px 10px', color: 'var(--muted)' }}>{idx + 1}</td>
                      <td style={{ padding: '8px 10px', fontWeight: 700, fontFamily: 'monospace' }}>{s.material}</td>
                      <td style={{ padding: '8px 10px' }}>{s.description || '—'}</td>
                      <td style={{ padding: '8px 10px', fontWeight: 600 }}>{s.totalNeeded} {s.uom}</td>
                      <td style={{ padding: '8px 10px', color: s.stockPplb > 0 ? 'var(--warn)' : 'var(--muted)', fontWeight: 700 }}>
                        {s.stockPplb} {s.uom}
                      </td>
                      <td style={{ padding: '8px 10px', color: 'var(--danger)', fontWeight: 800 }}>
                        -{s.deficit} {s.uom}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}
