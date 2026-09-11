import React from 'react'

export interface PaginationBarProps {
  page: number
  pageSize: number | 'all'
  totalCount: number
  itemLabel?: string
  subLabel?: string
  pageSizeOptions?: (number | 'all')[]
  onPageChange: (newPage: number) => void
  onPageSizeChange: (newSize: number | 'all') => void
}

function generatePageNumbers(current: number, total: number): (number | '...')[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1)
  }
  const pages: (number | '...')[] = [1]
  if (current > 3) {
    pages.push('...')
  }
  const start = Math.max(2, current - 1)
  const end = Math.min(total - 1, current + 1)
  for (let i = start; i <= end; i++) {
    pages.push(i)
  }
  if (current < total - 2) {
    pages.push('...')
  }
  pages.push(total)
  return pages
}

export function PaginationBar({
  page,
  pageSize,
  totalCount,
  itemLabel = 'item',
  subLabel = '',
  pageSizeOptions = [10, 15, 25, 50, 100, 'all'],
  onPageChange,
  onPageSizeChange,
}: PaginationBarProps) {
  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(totalCount / pageSize))
  const validPage = Math.max(1, Math.min(page, totalPages))
  const startIdx = totalCount === 0 ? 0 : pageSize === 'all' ? 1 : (validPage - 1) * pageSize + 1
  const endIdx = pageSize === 'all' ? totalCount : Math.min(validPage * (pageSize as number), totalCount)

  // Jangan render jika data kosong
  if (totalCount === 0) return null

  return (
    <div
      className="table-pagination-bar"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '8px',
        padding: '8px 12px',
        background: 'var(--panel)',
        borderTop: '1px solid var(--border)',
        fontSize: '12px',
        borderRadius: '0 0 6px 6px',
        userSelect: 'none',
      }}
    >
      {/* Informasi Item Aktif */}
      <div style={{ color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
        <span>
          Menampilkan{' '}
          <strong style={{ color: 'var(--text)' }}>{startIdx.toLocaleString()}</strong>–
          <strong style={{ color: 'var(--text)' }}>{endIdx.toLocaleString()}</strong> dari{' '}
          <strong style={{ color: 'var(--accent)' }}>{totalCount.toLocaleString()}</strong> {itemLabel}
          {subLabel && <span style={{ color: 'var(--muted)', fontWeight: 500 }}> {subLabel}</span>}
        </span>
      </div>

      {/* Kontrol Navigasi Halaman */}
      {pageSize !== 'all' && totalPages > 1 && (
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => onPageChange(1)}
            disabled={validPage <= 1}
            style={{ padding: '2px 7px', fontSize: '11px', minWidth: '26px' }}
            title="Halaman Pertama"
          >
            «
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => onPageChange(Math.max(1, validPage - 1))}
            disabled={validPage <= 1}
            style={{ padding: '2px 7px', fontSize: '11px', minWidth: '26px' }}
            title="Halaman Sebelumnya"
          >
            ‹
          </button>

          {generatePageNumbers(validPage, totalPages).map((pNum, idx) => {
            if (pNum === '...') {
              return (
                <span key={`dots-${idx}`} style={{ padding: '0 4px', color: 'var(--muted)', fontSize: '11px' }}>
                  …
                </span>
              )
            }
            const isCurrent = pNum === validPage
            return (
              <button
                key={pNum}
                type="button"
                className={isCurrent ? 'btn small primary' : 'btn small ghost'}
                onClick={() => onPageChange(Number(pNum))}
                style={{
                  minWidth: '26px',
                  height: '26px',
                  padding: '0 5px',
                  fontSize: '11.5px',
                  fontWeight: isCurrent ? 800 : 500,
                }}
              >
                {pNum}
              </button>
            )
          })}

          <button
            type="button"
            className="btn small ghost"
            onClick={() => onPageChange(Math.min(totalPages, validPage + 1))}
            disabled={validPage >= totalPages}
            style={{ padding: '2px 7px', fontSize: '11px', minWidth: '26px' }}
            title="Halaman Berikutnya"
          >
            ›
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => onPageChange(totalPages)}
            disabled={validPage >= totalPages}
            style={{ padding: '2px 7px', fontSize: '11px', minWidth: '26px' }}
            title="Halaman Terakhir"
          >
            »
          </button>
        </div>
      )}

      {/* Pilihan Jumlah Data Per Halaman */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ color: 'var(--muted)', fontSize: '11px' }}>Per halaman:</span>
        <select
          value={pageSize}
          onChange={(e) => {
            const val = e.target.value === 'all' ? 'all' : Number(e.target.value)
            onPageSizeChange(val)
          }}
          style={{
            padding: '2px 6px',
            fontSize: '11.5px',
            borderRadius: '4px',
            border: '1px solid var(--border)',
            background: 'var(--panel)',
            color: 'var(--text)',
            cursor: 'pointer',
            outline: 'none',
          }}
        >
          {pageSizeOptions.map((opt) => (
            <option key={String(opt)} value={opt}>
              {opt === 'all' ? `Semua (${totalCount})` : opt}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
