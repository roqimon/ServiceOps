import React, { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { fmt, todayISO, sysTodayISO, MONTH_NAMES_ID } from '../dates'

export interface PeriodFilterPickerProps {
  label?: string
  value: string[] // e.g. ['w1'], ['overdue'], ['range:2026-09-01..2026-09-15'], or []
  onChange: (vals: string[]) => void
  counts?: Record<string, number>
  placeholder?: string
  style?: React.CSSProperties
  className?: string
}

export function PeriodFilterPicker({
  label = '📅 Periode',
  value,
  onChange,
  counts = {},
  placeholder = '📅 Periode',
  style,
  className = '',
}: PeriodFilterPickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

  const today = todayISO()

  // Determine active preset or range from value
  const activeRangeStr = useMemo(() => {
    const r = value.find((v) => v.startsWith('range:') || v.includes('..'))
    return r ? r.replace(/^range:/, '') : null
  }, [value])

  const [rangeStart, setRangeStart] = useState<string | null>(() => {
    if (activeRangeStr) {
      const parts = activeRangeStr.split('..')
      return parts[0] || null
    }
    return null
  })
  const [rangeEnd, setRangeEnd] = useState<string | null>(() => {
    if (activeRangeStr) {
      const parts = activeRangeStr.split('..')
      return parts[1] || null
    }
    return null
  })
  const [hoverDate, setHoverDate] = useState<string | null>(null)

  // Calendar view year and month
  const initialDate = rangeStart || today
  const [viewYear, setViewYear] = useState<number>(() => {
    const y = parseInt(initialDate.split('-')[0], 10)
    return isNaN(y) ? new Date().getFullYear() : y
  })
  const [viewMonth, setViewMonth] = useState<number>(() => {
    const m = parseInt(initialDate.split('-')[1], 10)
    return isNaN(m) ? new Date().getMonth() + 1 : m
  })

  // Sync range state when value prop changes
  useEffect(() => {
    if (activeRangeStr) {
      const parts = activeRangeStr.split('..')
      setRangeStart(parts[0] || null)
      setRangeEnd(parts[1] || null)
      if (parts[0]) {
        const [y, m] = parts[0].split('-').map(Number)
        if (y && m) {
          setViewYear(y)
          setViewMonth(m)
        }
      }
    } else {
      setRangeStart(null)
      setRangeEnd(null)
    }
  }, [activeRangeStr])

  // Update floating popover position
  const updateCoords = () => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const popoverHeight = 460
    const popoverWidth = 340
    const spaceBelow = window.innerHeight - rect.bottom
    const top =
      spaceBelow < popoverHeight && rect.top > popoverHeight
        ? Math.max(8, rect.top - popoverHeight - 6)
        : Math.min(window.innerHeight - popoverHeight - 8, rect.bottom + 6)
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - popoverWidth - 8)
    setCoords({ top, left })
  }

  // Handle outside click & Escape
  useEffect(() => {
    if (!isOpen) return

    updateCoords()
    const onScroll = () => updateCoords()
    const onResize = () => updateCoords()

    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)

    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setIsOpen(false)
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setIsOpen(false)
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen])

  // Presets definition with live counts
  const PRESETS: { key: string; label: string; sub: string; isOverdue?: boolean; isDone?: boolean; isUrgent?: boolean; isInProgress?: boolean }[] = [
    { key: 'done', label: '✅ Done', sub: 'Servis selesai', isDone: true },
    { key: 'in-progress', label: '🔧 In Progress', sub: 'Sedang diservis', isInProgress: true },
    { key: 'overdue', label: '🔴 Overdue', sub: 'Lewat jadwal', isOverdue: true },
    { key: 'prior', label: '⚡ Prior', sub: 'Prioritas alert', isUrgent: true },
    { key: 'w1', label: 'W1', sub: 'Minggu ini' },
    { key: 'w2', label: 'W2', sub: 'Minggu 2' },
    { key: 'w3', label: 'W3', sub: 'Minggu 3' },
    { key: 'w4', label: 'W4', sub: 'Minggu 4' },
    { key: 'm1', label: 'M1', sub: 'Bulan ini (W1-W4)' },
    { key: 'm2', label: 'M2', sub: 'Bulan 2' },
    { key: 'm3', label: 'M3', sub: 'Bulan 3' },
    { key: 'm4', label: 'M4', sub: 'Bulan 4' },
  ]

  const isPresetActive = (key: string) => {
    if (activeRangeStr) return false
    if (key === 'all') return value.length === 0 || value.includes('all')
    if (key === 'prior' || key === 'urgent') return value.includes('prior') || value.includes('urgent')
    if (key === 'in-progress' || key === 'inprogress') return value.includes('in-progress') || value.includes('inprogress')
    if (key === 'w1') return value.includes('w1') || value.includes('thisWeek') || value.includes('beli')
    return value.includes(key)
  }

  // Aturan grup periode:
  // - Done & Overdue: bebas dikombinasikan.
  // - W1-W4: bebas multi-pilih.
  // - M1: menaungi W1-W4 (bulan ini). M1 + minggu mana pun = M1.
  // - M2-M4: bebas multi-pilih.
  const WEEK_KEYS = ['w1', 'w2', 'w3', 'w4']
  const MONTH_KEYS = ['m1', 'm2', 'm3', 'm4']

  const normalizeWeekKey = (v: string) => (v === 'thisWeek' || v === 'beli' ? 'w1' : v)

  const handleTogglePreset = (key: string) => {
    if (key === 'all') {
      onChange([])
      setRangeStart(null)
      setRangeEnd(null)
      return
    }

    // Clear calendar range when picking presets
    setRangeStart(null)
    setRangeEnd(null)

    const cleanCurrent = value
      .filter((v) => v !== 'all' && !v.startsWith('range:') && !v.includes('..'))
      .map(normalizeWeekKey)

    const isUrgentKey = key === 'prior' || key === 'urgent'
    const isInProgressKey = key === 'in-progress' || key === 'inprogress'
    const isActive = isUrgentKey
      ? cleanCurrent.includes('prior') || cleanCurrent.includes('urgent')
      : isInProgressKey
      ? cleanCurrent.includes('in-progress') || cleanCurrent.includes('inprogress')
      : cleanCurrent.includes(key)

    let next: string[]

    if (key === 'm1') {
      // M1 mencakup W1-W4. Aktifkan M1 dan buang semua minggu.
      next = isActive
        ? cleanCurrent.filter((v) => v !== 'm1')
        : [...cleanCurrent.filter((v) => !WEEK_KEYS.includes(v)), 'm1']
    } else if (WEEK_KEYS.includes(key)) {
      const hasM1 = cleanCurrent.includes('m1')
      if (hasM1 && !isActive) {
        // M1 + W1 = M1: minggu sudah tercakup, pertahankan M1 saja.
        next = cleanCurrent
      } else {
        // W1-W4 bebas multi-pilih.
        next = isActive ? cleanCurrent.filter((v) => v !== key) : [...cleanCurrent, key]
      }
    } else if (MONTH_KEYS.includes(key)) {
      // M2-M4: bebas multi-pilih.
      next = isActive ? cleanCurrent.filter((v) => v !== key) : [...cleanCurrent, key]
    } else if (isUrgentKey) {
      next = isActive ? cleanCurrent.filter((v) => v !== 'prior' && v !== 'urgent') : [...cleanCurrent.filter((v) => v !== 'urgent'), 'prior']
    } else if (isInProgressKey) {
      next = isActive ? cleanCurrent.filter((v) => v !== 'in-progress' && v !== 'inprogress') : [...cleanCurrent.filter((v) => v !== 'inprogress'), 'in-progress']
    } else {
      // Done / Overdue: bebas dikombinasikan.
      next = isActive ? cleanCurrent.filter((v) => v !== key) : [...cleanCurrent, key]
    }

    onChange(Array.from(new Set(next)))
  }

  const handleSelectCalendarDate = (isoStr: string) => {
    if (!rangeStart || (rangeStart && rangeEnd)) {
      setRangeStart(isoStr)
      setRangeEnd(null)
    } else {
      let start = rangeStart
      let end = isoStr
      if (end < start) {
        const temp = start
        start = end
        end = temp
      }
      setRangeStart(start)
      setRangeEnd(end)
    }
  }

  const handleApplyCustomRange = () => {
    if (rangeStart && rangeEnd) {
      let start = rangeStart
      let end = rangeEnd
      if (end < start) {
        const temp = start
        start = end
        end = temp
      }
      onChange([`range:${start}..${end}`])
      setIsOpen(false)
    } else if (rangeStart) {
      onChange([`range:${rangeStart}..${rangeStart}`])
      setIsOpen(false)
    }
  }

  const handleClear = (e?: React.MouseEvent) => {
    e?.stopPropagation()
    onChange([])
    setRangeStart(null)
    setRangeEnd(null)
  }

  const prevMonth = () => {
    if (viewMonth === 1) {
      setViewMonth(12)
      setViewYear((y) => y - 1)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const nextMonth = () => {
    if (viewMonth === 12) {
      setViewMonth(1)
      setViewYear((y) => y + 1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const prevYear = () => setViewYear((y) => y - 1)
  const nextYear = () => setViewYear((y) => y + 1)

  // Map key to clean display name
  const PRESET_DISPLAY_NAMES: Record<string, string> = {
    overdue: 'Overdue',
    w1: 'W1',
    thisWeek: 'W1',
    beli: 'W1',
    w2: 'W2',
    w3: 'W3',
    w4: 'W4',
    m1: 'M1',
    m2: 'M2',
    m3: 'M3',
    nextmonth: 'M+',
    done: 'Done',
    'in-progress': 'In Progress',
    inprogress: 'In Progress',
    prior: 'Prior',
    urgent: 'Prior',
  }

  // Format trigger label (supports single preset with count, multi-choice combination, and range)
  const triggerLabel = useMemo(() => {
    if (activeRangeStr) {
      const parts = activeRangeStr.split('..')
      const s = parts[0] ? fmt(parts[0]) : ''
      const e = parts[1] ? fmt(parts[1]) : ''
      return `📅 ${s} - ${e}`
    }

    const cleanVals = value.filter((v) => v !== 'all' && !v.startsWith('range:') && !v.includes('..'))
    if (cleanVals.length === 0) {
      return placeholder || label
    }

    const hasOverdue = cleanVals.includes('overdue')
    const hasDone = cleanVals.includes('done')
    const hasUrgent = cleanVals.includes('prior') || cleanVals.includes('urgent')
    const hasInProgress = cleanVals.includes('in-progress') || cleanVals.includes('inprogress')
    const prefix = hasOverdue ? '🔴 ' : hasInProgress ? '🔧 ' : hasUrgent ? '⚡ ' : hasDone ? '✅ ' : '📅 '

    if (cleanVals.length === 1) {
      const v = cleanVals[0]
      const name = PRESET_DISPLAY_NAMES[v] || v
      const cnt = v === 'prior' || v === 'urgent'
        ? (counts.prior ?? counts.urgent)
        : (v === 'in-progress' || v === 'inprogress')
        ? (counts['in-progress'] ?? counts.inProgress ?? counts.inprogress)
        : (v === 'w1' ? (counts.w1 ?? counts.thisWeek) : counts[v])
      return cnt !== undefined ? `${prefix}${name} (${cnt})` : `${prefix}${name}`
    }

    const names = cleanVals.map((v) => PRESET_DISPLAY_NAMES[v] || v)
    if (names.length === 2) {
      return `${prefix}${names[0]}, ${names[1]}`
    }
    if (names.length === 3) {
      return `${prefix}${names[0]}, ${names[1]}, ${names[2]}`
    }
    return `${prefix}${names[0]}, ${names[1]} (+${names.length - 2})`
  }, [value, activeRangeStr, placeholder, label, counts])

  const hasFilter = value.length > 0 && !value.includes('all')

  // Calendar day calculation
  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth - 1, 1).getDay()
    const startOffset = firstDay === 0 ? 6 : firstDay - 1

    const daysInCurrentMonth = new Date(viewYear, viewMonth, 0).getDate()
    const daysInPrevMonth = new Date(viewYear, viewMonth - 1, 0).getDate()

    const todayStr = sysTodayISO()
    const days = []

    const effectiveEnd = rangeEnd || (rangeStart && hoverDate ? hoverDate : null)
    const selMin = rangeStart && effectiveEnd ? (rangeStart <= effectiveEnd ? rangeStart : effectiveEnd) : rangeStart
    const selMax = rangeStart && effectiveEnd ? (rangeStart <= effectiveEnd ? effectiveEnd : rangeStart) : rangeStart

    // Previous month filler days
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i
      const prevM = viewMonth === 1 ? 12 : viewMonth - 1
      const prevY = viewMonth === 1 ? viewYear - 1 : viewYear
      const iso = `${prevY}-${String(prevM).padStart(2, '0')}-${String(d).padStart(2, '0')}`

      const isStart = iso === rangeStart
      const isEnd = iso === rangeEnd
      const inRange = selMin && selMax && iso >= selMin && iso <= selMax && !isStart && !isEnd

      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: false,
        isStart,
        isEnd,
        inRange,
        isToday: iso === todayStr,
      })
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`

      const isStart = iso === rangeStart
      const isEnd = iso === rangeEnd
      const inRange = selMin && selMax && iso >= selMin && iso <= selMax && !isStart && !isEnd

      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: true,
        isStart,
        isEnd,
        inRange,
        isToday: iso === todayStr,
      })
    }

    // Next month filler days (fill up to 35 or 42 grid slots)
    const totalSlots = days.length <= 35 ? 35 : 42
    const remaining = totalSlots - days.length
    for (let d = 1; d <= remaining; d++) {
      const nextM = viewMonth === 12 ? 1 : viewMonth + 1
      const nextY = viewMonth === 12 ? viewYear + 1 : viewYear
      const iso = `${nextY}-${String(nextM).padStart(2, '0')}-${String(d).padStart(2, '0')}`

      const isStart = iso === rangeStart
      const isEnd = iso === rangeEnd
      const inRange = selMin && selMax && iso >= selMin && iso <= selMax && !isStart && !isEnd

      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: false,
        isStart,
        isEnd,
        inRange,
        isToday: iso === todayStr,
      })
    }

    return days
  }, [viewYear, viewMonth, rangeStart, rangeEnd, hoverDate])

  const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

  return (
    <div className={`filter-col ${className}`} ref={containerRef} style={style}>
      <button
        type="button"
        className={`period-filter-btn ${hasFilter ? 'has-filter' : ''}`}
        onClick={() => {
          setIsOpen(!isOpen)
          if (!isOpen) updateCoords()
        }}
        title="Buka filter periode & rentang tanggal"
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {triggerLabel}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 4 }}>
          {hasFilter && (
            <span
              onClick={handleClear}
              style={{
                color: 'var(--muted)',
                padding: '0 3px',
                fontSize: 11,
                cursor: 'pointer',
                borderRadius: 4,
              }}
              title="Reset ke semua periode"
            >
              ✕
            </span>
          )}
          <span style={{ fontSize: 10, opacity: 0.6 }}>▾</span>
        </span>
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={popoverRef}
            className="date-picker-popover"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              zIndex: 999999,
              width: 335,
            }}
          >
            {/* Header Title */}
            <div style={{ paddingBottom: 8, borderBottom: '1px solid var(--border)', marginBottom: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>📅</span>
                <span>Periode</span>
              </div>
            </div>

            {/* SECTION 1: PRESET CEPAT */}
            <div style={{ marginBottom: 10 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 750,
                  color: 'var(--accent)',
                  marginBottom: 6,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 750, color: 'var(--accent)' }}>Pintasan Periode</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {value.length > 0 && !value.includes('all') && !activeRangeStr && (
                    <span style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 600 }}>
                      {value.length} dipilih
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleClear()}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--danger, #ef4444)',
                      fontSize: 10.5,
                      cursor: 'pointer',
                      fontWeight: 700,
                      padding: '1px 4px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      borderRadius: 4,
                    }}
                    title="Reset semua pilihan filter"
                  >
                    <span>✕</span>
                    <span>Reset</span>
                  </button>
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {/* Baris 1: Done + Overdue + In Progress + Prior */}
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                  {PRESETS.filter((p) => p.isDone || p.isOverdue || p.isUrgent || p.isInProgress).map((p) => {
                    const active = isPresetActive(p.key)
                    const cnt = p.key === 'prior' || p.key === 'urgent'
                      ? (counts.prior ?? counts.urgent)
                      : (p.key === 'in-progress' || p.key === 'inprogress')
                      ? (counts['in-progress'] ?? counts.inProgress ?? counts.inprogress)
                      : (p.key === 'w1' ? counts.w1 ?? counts.thisWeek : counts[p.key])
                    return (
                      <button
                        key={p.key}
                        type="button"
                        className={`date-picker-preset-pill ${p.isOverdue ? 'pill-overdue' : ''} ${p.isDone ? 'pill-done' : ''} ${p.isUrgent ? 'pill-urgent pill-prior' : ''} ${p.isInProgress ? 'pill-inprogress' : ''} ${active ? 'active' : ''}`}
                        onClick={() => handleTogglePreset(p.key)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        title={`${p.label} · ${p.sub}`}
                      >
                        <span>{p.label}</span>
                        {cnt !== undefined && (
                          <span style={{ fontSize: 9.5, opacity: active ? 0.95 : 0.75, fontWeight: 700, padding: '0 3px', background: active ? 'rgba(0,0,0,0.2)' : 'var(--panel)', borderRadius: 10 }}>
                            {cnt}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
                {/* Baris 2: W1-W4 */}
                <div style={{ display: 'flex', gap: 5 }}>
                  {PRESETS.filter((p) => p.key.startsWith('w')).map((p) => {
                    const active = isPresetActive(p.key)
                    const cnt = p.key === 'w1' ? counts.w1 ?? counts.thisWeek : counts[p.key]
                    return (
                      <button
                        key={p.key}
                        type="button"
                        className={`date-picker-preset-pill ${active ? 'active' : ''}`}
                        onClick={() => handleTogglePreset(p.key)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        title={`${p.label} · ${p.sub}`}
                      >
                        <span>{p.label}</span>
                        {cnt !== undefined && (
                          <span style={{ fontSize: 9.5, opacity: active ? 0.95 : 0.75, fontWeight: 700, padding: '0 3px', background: active ? 'rgba(0,0,0,0.2)' : 'var(--panel)', borderRadius: 10 }}>
                            {cnt}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
                {/* Baris 3: M1-M4 */}
                <div style={{ display: 'flex', gap: 5 }}>
                  {PRESETS.filter((p) => p.key.startsWith('m')).map((p) => {
                    const active = isPresetActive(p.key)
                    const cnt = p.key === 'w1' ? counts.w1 ?? counts.thisWeek : counts[p.key]
                    return (
                      <button
                        key={p.key}
                        type="button"
                        className={`date-picker-preset-pill ${active ? 'active' : ''}`}
                        onClick={() => handleTogglePreset(p.key)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        title={`${p.label} · ${p.sub}`}
                      >
                        <span>{p.label}</span>
                        {cnt !== undefined && (
                          <span style={{ fontSize: 9.5, opacity: active ? 0.95 : 0.75, fontWeight: 700, padding: '0 3px', background: active ? 'rgba(0,0,0,0.2)' : 'var(--panel)', borderRadius: 10 }}>
                            {cnt}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* SECTION 2: RENTANG TANGGAL KUSTOM (A - B) */}
            <div style={{ borderTop: '1px dashed var(--border)', paddingTop: 8 }}>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 750,
                  color: 'var(--text)',
                  marginBottom: 6,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 750, color: 'var(--text)' }}>Rentang Tanggal</span>
                {rangeStart && (
                  <button
                    type="button"
                    onClick={() => {
                      setRangeStart(null)
                      setRangeEnd(null)
                    }}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: 'var(--danger, #ef4444)',
                      fontSize: 10,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Reset Kalender
                  </button>
                )}
              </div>

              {/* Header Month / Year controls */}
              <div className="date-picker-header" style={{ marginBottom: 6, padding: '0 0 4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button type="button" className="date-picker-nav-btn" onClick={prevYear} title="Tahun sebelumnya">
                    «
                  </button>
                  <button type="button" className="date-picker-nav-btn" onClick={prevMonth} title="Bulan sebelumnya">
                    ‹
                  </button>
                </div>

                <div className="date-picker-title" style={{ fontSize: 12.5 }}>
                  <span style={{ fontWeight: 800 }}>{MONTH_NAMES_ID[viewMonth - 1]}</span>{' '}
                  <span style={{ color: 'var(--accent)', fontWeight: 750, marginLeft: 2 }}>{viewYear}</span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <button type="button" className="date-picker-nav-btn" onClick={nextMonth} title="Bulan berikutnya">
                    ›
                  </button>
                  <button type="button" className="date-picker-nav-btn" onClick={nextYear} title="Tahun berikutnya">
                    »
                  </button>
                </div>
              </div>

              {/* Days of Week */}
              <div className="date-picker-weekdays" style={{ marginBottom: 4 }}>
                {dayNames.map((n, idx) => (
                  <div
                    key={n}
                    className="date-picker-weekday"
                    style={{ color: idx >= 5 ? 'var(--warn, #f59e0b)' : 'var(--faint)', fontSize: 10 }}
                  >
                    {n}
                  </div>
                ))}
              </div>

              {/* Calendar Grid */}
              <div className="date-picker-grid" style={{ gap: 2 }}>
                {calendarDays.map((d, i) => {
                  let cellClass = 'date-picker-cell'
                  if (!d.isCurrentMonth) cellClass += ' outside-month'
                  if (d.isToday) cellClass += ' is-today'
                  if (d.isStart) cellClass += ' range-start'
                  if (d.isEnd) cellClass += ' range-end'
                  if (d.inRange) cellClass += ' in-range'

                  return (
                    <button
                      key={`${d.iso}-${i}`}
                      type="button"
                      className={cellClass}
                      onClick={() => handleSelectCalendarDate(d.iso)}
                      onMouseEnter={() => {
                        if (rangeStart && !rangeEnd) setHoverDate(d.iso)
                      }}
                      onMouseLeave={() => {
                        if (hoverDate) setHoverDate(null)
                      }}
                      style={{ height: 26, fontSize: 11 }}
                      title={fmt(d.iso)}
                    >
                      <span>{d.dayNum}</span>
                    </button>
                  )
                })}
              </div>

              {/* Range Status Info */}
              <div
                style={{
                  fontSize: 10.5,
                  padding: '4px 6px',
                  borderRadius: 6,
                  background: 'var(--panel-2)',
                  marginTop: 6,
                  color: 'var(--text)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span>
                  {rangeStart && rangeEnd ? (
                    <>
                      <b>{fmt(rangeStart)}</b> — <b>{fmt(rangeEnd)}</b>
                    </>
                  ) : rangeStart ? (
                    <>
                      <b>{fmt(rangeStart)}</b> — <em>pilih tanggal akhir</em>
                    </>
                  ) : (
                    <em>pilih tanggal mulai</em>
                  )}
                </span>
              </div>
            </div>

            {/* Footer Action Bar */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                borderTop: '1px solid var(--border)',
                marginTop: 8,
                paddingTop: 6,
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
                {rangeStart && (
                  <button
                    type="button"
                    className="btn small primary"
                    onClick={handleApplyCustomRange}
                    style={{ fontSize: 10.5, height: 24, padding: '2px 10px' }}
                  >
                    ✓ Terapkan
                  </button>
                )}
                {value.length > 0 && !value.includes('all') && !rangeStart ? (
                  <button
                    type="button"
                    className="btn small primary"
                    onClick={() => setIsOpen(false)}
                    style={{ fontSize: 10.5, height: 24, padding: '2px 10px' }}
                  >
                    ✓ Selesai ({value.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => setIsOpen(false)}
                    style={{ fontSize: 10.5, height: 24, padding: '2px 8px' }}
                  >
                    Tutup
                  </button>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
