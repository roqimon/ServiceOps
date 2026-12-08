import { useEffect, useMemo, useRef, useState } from 'react'

const MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

const WEEKDAYS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) {
    return { year: Number(m[1]), month: Number(m[2]) - 1, day: Number(m[3]) }
  }
  const now = new Date()
  return { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() }
}

function toIso(year: number, month0: number, day: number): string {
  return `${year}-${String(month0 + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function isoToDdMmYyyy(iso: string): string {
  const m = (iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso
}

export function ddMmYyyyToIso(dmy: string): string {
  const m = (dmy || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  return m ? `${m[3]}-${m[2]}-${m[1]}` : dmy
}

function todayJakartaIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const y = parts.find((p) => p.type === 'year')?.value || '2026'
  const m = parts.find((p) => p.type === 'month')?.value || '01'
  const d = parts.find((p) => p.type === 'day')?.value || '01'
  return `${y}-${m}-${d}`
}

/**
 * Modern Soft-UI Date Picker dengan tampilan & output terformat DD/MM/YYYY.
 * Mendukung mode value ISO (`YYYY-MM-DD`) maupun `DD/MM/YYYY`.
 */
export function ModernDatePicker({
  value,
  onChange,
  valueFormat = 'iso',
  align = 'right',
  ariaLabel = 'Pilih tanggal',
}: {
  value: string
  onChange: (nextVal: string) => void
  valueFormat?: 'iso' | 'dmy'
  align?: 'left' | 'right'
  ariaLabel?: string
}) {
  const normalizedIso = valueFormat === 'dmy' ? ddMmYyyyToIso(value) : value
  const selected = useMemo(() => parseIsoParts(normalizedIso), [normalizedIso])
  const todayIso = useMemo(() => todayJakartaIso(), [])

  const [open, setOpen] = useState(false)
  const [viewYear, setViewYear] = useState(selected.year)
  const [viewMonth, setViewMonth] = useState(selected.month)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDocMouseDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocMouseDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const openPopover = () => {
    setViewYear(selected.year)
    setViewMonth(selected.month)
    setOpen((v) => !v)
  }

  const commitIso = (nextIso: string) => {
    onChange(valueFormat === 'dmy' ? isoToDdMmYyyy(nextIso) : nextIso)
    setOpen(false)
  }

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const cells = useMemo(() => {
    const firstDayJs = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay()
    const mondayOffset = (firstDayJs + 6) % 7
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate()
    const prevMonthDays = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate()

    const list: Array<{ iso: string; day: number; inMonth: boolean }> = []
    for (let i = mondayOffset - 1; i >= 0; i--) {
      const py = viewMonth === 0 ? viewYear - 1 : viewYear
      const pm = viewMonth === 0 ? 11 : viewMonth - 1
      const d = prevMonthDays - i
      list.push({ iso: toIso(py, pm, d), day: d, inMonth: false })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ iso: toIso(viewYear, viewMonth, d), day: d, inMonth: true })
    }
    while (list.length % 7 !== 0) {
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear
      const nm = viewMonth === 11 ? 0 : viewMonth + 1
      const d = list.length - mondayOffset - daysInMonth + 1
      list.push({ iso: toIso(ny, nm, d), day: d, inMonth: false })
    }
    return list
  }, [viewYear, viewMonth])

  const yesterdayIso = useMemo(() => {
    const p = parseIsoParts(todayIso)
    const dt = new Date(Date.UTC(p.year, p.month, p.day))
    dt.setUTCDate(dt.getUTCDate() - 1)
    return dt.toISOString().slice(0, 10)
  }, [todayIso])

  return (
    <div ref={wrapRef} className="at-dp-wrap">
      <button
        type="button"
        className={`at-dp-trigger ${open ? 'open' : ''}`}
        onClick={openPopover}
        aria-label={ariaLabel}
        aria-expanded={open}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          style={{ color: '#475569', flexShrink: 0 }}
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
        <span style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
          {isoToDdMmYyyy(normalizedIso) || 'dd/mm/yyyy'}
        </span>
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          style={{ color: '#94A3B8', marginLeft: 'auto', flexShrink: 0 }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          className={`at-dp-popover ${align === 'left' ? 'align-left' : 'align-right'}`}
          role="dialog"
          aria-label="Kalender Pilih Tanggal"
        >
          <div className="at-dp-head">
            <button type="button" className="at-dp-nav" onClick={prevMonth} aria-label="Bulan sebelumnya">
              ‹
            </button>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0F172A' }}>
              {MONTHS_ID[viewMonth]} {viewYear}
            </div>
            <button type="button" className="at-dp-nav" onClick={nextMonth} aria-label="Bulan berikutnya">
              ›
            </button>
          </div>

          <div className="at-dp-weekdays">
            {WEEKDAYS_ID.map((wd) => (
              <div key={wd} className="at-dp-wd">
                {wd}
              </div>
            ))}
          </div>

          <div className="at-dp-grid">
            {cells.map((c) => {
              const isSelected = c.iso === normalizedIso
              const isToday = c.iso === todayIso
              return (
                <button
                  key={c.iso}
                  type="button"
                  onClick={() => commitIso(c.iso)}
                  className={`at-dp-day ${c.inMonth ? '' : 'muted'} ${isSelected ? 'selected' : ''} ${isToday ? 'today' : ''}`}
                >
                  {c.day}
                </button>
              )
            })}
          </div>

          <div className="at-dp-foot">
            <button type="button" className="at-dp-quick" onClick={() => commitIso(yesterdayIso)}>
              Kemarin
            </button>
            <button type="button" className="at-dp-quick primary" onClick={() => commitIso(todayIso)}>
              Hari Ini
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
