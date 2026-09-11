import { useMemo, useState } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { upsert, remove, newId } from '../db'
import type { PendingPart } from '../types'
import { todayISO } from '../dates'
import AutoCompleteInput from '../ui/AutoCompleteInput'
import { DatePicker } from '../ui/DatePicker'

type StatusKey = 'pending' | 'ordered' | 'received' | 'cancelled'

const STATUS_META: Record<StatusKey, { label: string; color: string; bg: string }> = {
  pending: { label: '⏳ Pending', color: 'var(--warn)', bg: 'rgba(255, 193, 7, 0.08)' },
  ordered: { label: '📦 Ordered', color: 'var(--accent)', bg: 'rgba(59, 130, 246, 0.08)' },
  received: { label: '✅ Received', color: 'var(--good)', bg: 'rgba(34, 197, 94, 0.08)' },
  cancelled: { label: '❌ Cancelled', color: 'var(--danger)', bg: 'rgba(239, 68, 68, 0.08)' },
}

const STATUS_ORDER: StatusKey[] = ['pending', 'ordered', 'received', 'cancelled']

function emptyRow(): PendingPart {
  const now = todayISO()
  return {
    id: newId(),
    customer: '',
    modelSn: '',
    pn: '',
    description: '',
    qty: 1,
    status: 'pending',
    pic: '',
    eta: '',
    createdAt: now,
    updatedAt: now,
  }
}

export default function PendingParts() {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const [statusFilter, setStatusFilter] = useState<StatusKey | 'all'>('all')
  const [editingId, setEditingId] = useState<string | null>(null)

  const rows = useMemo(() => {
    let list = [...db.pendingParts]
    if (statusFilter !== 'all') list = list.filter((r) => r.status === statusFilter)
    return list.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
  }, [db.pendingParts, statusFilter])

  const counts = useMemo(() => {
    const c: Record<StatusKey, number> = { pending: 0, ordered: 0, received: 0, cancelled: 0 }
    for (const r of db.pendingParts) c[r.status] = (c[r.status] ?? 0) + 1
    return c
  }, [db.pendingParts])

  const totalQty = useMemo(() => db.pendingParts.reduce((s, r) => s + (r.qty || 0), 0), [db.pendingParts])

  // Nilai unik per kolom untuk autocomplete — gabungan data master + data yang sudah diisi
  const suggestions = useMemo(() => {
    const uniq = (arr: (string | undefined)[]) => Array.from(new Set(arr.filter(Boolean).map((v) => v!.trim()).filter(Boolean))).sort()
    const cust = uniq([
      ...db.customers.map((c) => c.name),
      ...db.pendingParts.map((r) => r.customer),
    ])
    console.log('[suggestions] customers:', db.customers.length, 'pending:', db.pendingParts.length, 'cust:', cust.length)
    return {
      customer: cust,
      modelSn: uniq([
        ...db.units.map((u) => `${u.model} - ${u.serial || ''}`.trim()),
        ...db.pendingParts.map((r) => r.modelSn),
      ]),
      pn: uniq([
        ...db.materials.map((m) => m.code),
        ...db.pendingParts.map((r) => r.pn),
      ]),
      description: uniq([
        ...db.materials.map((m) => m.description),
        ...db.pendingParts.map((r) => r.description),
      ]),
      pic: uniq([
        ...db.mechanics.map((m) => m.name),
        ...db.pendingParts.map((r) => r.pic),
      ]),
    }
  }, [db.customers, db.units, db.materials, db.mechanics, db.pendingParts])

  function addRow() {
    if (!canEdit) return
    const row = emptyRow()
    upsert('pendingParts', row)
    setEditingId(row.id)
  }

  function updateRow(id: string, patch: Partial<PendingPart>) {
    if (!canEdit) return
    const row = db.pendingParts.find((r) => r.id === id)
    if (!row) return
    upsert('pendingParts', { ...row, ...patch, updatedAt: todayISO() })
  }

  function deleteRow(id: string) {
    if (!canEdit) return
    remove('pendingParts', id)
    if (editingId === id) setEditingId(null)
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    border: '1px solid transparent',
    background: 'transparent',
    padding: '4px 6px',
    borderRadius: 4,
    fontSize: 12.5,
    color: 'var(--foreground)',
    outline: 'none',
  }
  const inputFocusStyle: React.CSSProperties = {
    ...inputStyle,
    border: '1px solid var(--accent)',
    background: 'var(--bg-soft)',
  }

  return (
    <div>
      <header className="topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <h1>Pending Part</h1>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
            Monitoring spare part yang tidak ada stock — diisi manual
          </span>
        </div>
        <div className="flex desktop-only" style={{ gap: 8 }}>
          {canEdit && (
            <button className="btn primary" onClick={addRow} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span>＋</span> Tambah Part
            </button>
          )}
        </div>
      </header>

      {/* KPI Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, margin: '12px 0' }}>
        <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>Total Part</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{db.pendingParts.length}</div>
        </div>
        <div style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
          <div style={{ fontSize: 11, color: 'var(--muted)' }}>Total Qty</div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>{totalQty}</div>
        </div>
        {STATUS_ORDER.map((s) => (
          <div key={s} style={{ background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 14px' }}>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>{STATUS_META[s].label}</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: STATUS_META[s].color }}>{counts[s]}</div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusKey | 'all')}
          style={{
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            fontSize: 12.5,
            color: 'var(--foreground)',
            outline: 'none',
          }}
        >
          <option value="all">Semua Status</option>
          {STATUS_ORDER.map((s) => (
            <option key={s} value={s}>{STATUS_META[s].label}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="table-card desktop-only">
        <div className="table-wrap" style={{ overflowX: 'auto', width: '100%' }}>
          <table className="data compact" style={{ width: '100%', minWidth: '980px' }}>
            <thead>
              <tr>
                <th style={{ width: 40 }}>No</th>
                <th style={{ minWidth: 140 }}>Customer</th>
                <th style={{ minWidth: 130 }}>Model - SN</th>
                <th style={{ minWidth: 110 }}>PN</th>
                <th style={{ minWidth: 200 }}>Deskripsi</th>
                <th style={{ width: 60 }}>Qty</th>
                <th style={{ width: 130 }}>Status</th>
                <th style={{ minWidth: 100 }}>PIC</th>
                <th style={{ width: 110 }}>ETA</th>
                <th style={{ width: 50 }}>Hapus</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '30px 0', color: 'var(--muted)' }}>
                    {db.pendingParts.length === 0
                      ? 'Belum ada data. Klik "＋ Tambah Part" untuk mulai monitoring.'
                      : 'Tidak ada data yang cocok dengan filter.'}
                  </td>
                </tr>
              )}
              {rows.map((r, idx) => {
                const isEditing = canEdit && editingId === r.id
                const st = STATUS_META[r.status]
                return (
                  <tr
                    key={r.id}
                    onClick={() => { if (canEdit) setEditingId(r.id) }}
                    style={{
                      cursor: canEdit ? 'pointer' : 'default',
                      background: isEditing ? 'var(--bg-soft)' : st.bg,
                      transition: 'background 0.15s ease',
                    }}
                  >
                    <td style={{ color: 'var(--muted)', fontSize: 11 }}>{idx + 1}</td>
                    <td>
                      <AutoCompleteInput
                        value={r.customer}
                        suggestions={suggestions.customer}
                        placeholder="Nama customer…"
                        onChange={(v) => updateRow(r.id, { customer: v })}
                        style={inputStyle}
                        focusStyle={inputFocusStyle}
                        isEditing={isEditing}
                      />
                    </td>
                    <td>
                      <AutoCompleteInput
                        value={r.modelSn}
                        suggestions={suggestions.modelSn}
                        placeholder="Model - SN…"
                        onChange={(v) => updateRow(r.id, { modelSn: v })}
                        style={inputStyle}
                        focusStyle={inputFocusStyle}
                        isEditing={isEditing}
                      />
                    </td>
                    <td>
                      <AutoCompleteInput
                        value={r.pn}
                        suggestions={suggestions.pn}
                        placeholder="Part Number…"
                        onChange={(v) => updateRow(r.id, { pn: v })}
                        style={inputStyle}
                        focusStyle={inputFocusStyle}
                        isEditing={isEditing}
                      />
                    </td>
                    <td>
                      <AutoCompleteInput
                        value={r.description}
                        suggestions={suggestions.description}
                        placeholder="Deskripsi part…"
                        onChange={(v) => updateRow(r.id, { description: v })}
                        style={inputStyle}
                        focusStyle={inputFocusStyle}
                        isEditing={isEditing}
                      />
                    </td>
                    <td>
                      <input
                        type="number"
                        min={1}
                        value={r.qty}
                        readOnly={!canEdit}
                        onChange={(e) => updateRow(r.id, { qty: Math.max(1, parseInt(e.target.value) || 1) })}
                        style={{ ...(isEditing ? inputFocusStyle : inputStyle), textAlign: 'center', width: 50, cursor: canEdit ? 'text' : 'default' }}
                      />
                    </td>
                    <td>
                      <select
                        value={r.status}
                        disabled={!canEdit}
                        onChange={(e) => updateRow(r.id, { status: e.target.value as StatusKey })}
                        style={{
                          padding: '4px 8px',
                          borderRadius: 6,
                          border: '1px solid var(--border)',
                          background: 'var(--panel)',
                          fontSize: 12,
                          color: st.color,
                          fontWeight: 600,
                          outline: 'none',
                          cursor: canEdit ? 'pointer' : 'default',
                        }}
                      >
                        {STATUS_ORDER.map((s) => (
                          <option key={s} value={s}>{STATUS_META[s].label}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <AutoCompleteInput
                        value={r.pic || ''}
                        suggestions={suggestions.pic}
                        placeholder="Nama PIC…"
                        onChange={(v) => updateRow(r.id, { pic: v })}
                        style={inputStyle}
                        focusStyle={inputFocusStyle}
                        isEditing={isEditing}
                      />
                    </td>
                    <td>
                      <div style={{ pointerEvents: canEdit ? 'auto' : 'none' }}>
                        <DatePicker
                          value={r.eta || ''}
                          onChange={(val) => updateRow(r.id, { eta: val })}
                          inputStyle={{
                            ...(isEditing ? inputFocusStyle : inputStyle),
                            padding: '4px 28px 4px 6px',
                            fontSize: 12,
                          }}
                          placeholder="dd/mm/yyyy"
                        />
                      </div>
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {canEdit ? (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); deleteRow(r.id) }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--danger)',
                            cursor: 'pointer',
                            fontSize: 14,
                            padding: '4px 6px',
                            borderRadius: 4,
                          }}
                          title="Hapus baris"
                        >
                          🗑
                        </button>
                      ) : (
                        <span style={{ color: 'var(--muted)', fontSize: 11 }}>—</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Monitoring Cards for Pending Parts */}
      <div className="mobile-only" style={{ marginTop: 12 }}>
        {rows.length === 0 ? (
          <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--muted)', background: 'var(--panel)', borderRadius: 8, border: '1px solid var(--border)' }}>
            <div style={{ fontSize: 24, marginBottom: 8 }}>📦</div>
            <div style={{ fontWeight: 600, fontSize: 13 }}>Tidak ada part yang cocok dengan filter</div>
          </div>
        ) : (
          rows.map((r) => {
            const st = STATUS_META[r.status]
            return (
              <div
                key={r.id}
                className="mobile-plan-card"
                style={{ background: 'var(--panel)' }}
              >
                <div className="mobile-card-top">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="mono" style={{ fontSize: 13, fontWeight: 800, color: 'var(--accent)' }}>
                      {r.pn || '(Belum ada PN)'}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', marginTop: 2 }}>
                      {r.description || 'Tanpa deskripsi'}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '3px 8px',
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 750,
                      color: st.color,
                      background: st.bg,
                      border: `1px solid ${st.color}40`,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {st.label}
                  </span>
                </div>

                <div className="mobile-card-row" style={{ marginTop: 4 }}>
                  <div style={{ fontSize: 11.5, color: 'var(--text)' }}>
                    🏢 <strong>{r.customer || '—'}</strong>
                    {r.modelSn && <span style={{ color: 'var(--muted)', marginLeft: 6 }}>({r.modelSn})</span>}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text)' }}>
                    {r.qty} Qty
                  </div>
                </div>

                <div className="mobile-card-row" style={{ paddingTop: 6, borderTop: '1px dashed var(--border)', fontSize: 11, color: 'var(--muted)' }}>
                  <div>
                    👤 PIC: <strong style={{ color: 'var(--text)' }}>{r.pic || '—'}</strong>
                  </div>
                  <div>
                    📅 ETA: <strong style={{ color: 'var(--text)' }}>{r.eta || '—'}</strong>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="desktop-only" style={{ marginTop: 10, fontSize: 11.5, color: 'var(--muted)' }}>
        {canEdit
          ? '💡 Klik baris untuk mengedit. Semua kolom bisa diedit langsung. Data tersimpan otomatis.'
          : '🔒 Mode Lihat (Read-Only): Masuk Mode Editor dengan PIN di menu samping untuk menambah atau mengubah data.'}
      </div>
    </div>
  )
}