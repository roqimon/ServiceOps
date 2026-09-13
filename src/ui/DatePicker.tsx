import React, { useState, useEffect, useRef, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { fmt, parseDMYToISO, todayISO, sysTodayISO, addDays, addMonths, startOfWeek, MONTH_NAMES_ID } from '../dates'
import { IconCal } from './Icons'

export interface DatePickerProps {
  value: string // ISO 'YYYY-MM-DD' or 'YYYY-MM-DD..YYYY-MM-DD' or empty
  onChange: (isoValue: string) => void
  placeholder?: string
  className?: string
  style?: React.CSSProperties
  inputStyle?: React.CSSProperties
  disabled?: boolean
  required?: boolean
  min?: string // ISO 'YYYY-MM-DD'
  max?: string // ISO 'YYYY-MM-DD'
  showShortcuts?: boolean
  allowRange?: boolean // default true
  id?: string
  name?: string
  title?: string
}

function formatDisplayValue(val: string): string {
  if (!val) return ''
  if (val.includes('..') || val.includes(' - ')) {
    const parts = (val.includes('..') ? val.split('..') : val.split(' - ')).map((s) => s.trim())
    const s = parts[0] ? fmt(parts[0]) : ''
    const e = parts[1] ? fmt(parts[1]) : ''
    if (s && e) return `${s} - ${e}`
    if (s) return s
    return ''
  }
  return fmt(val)
}

function parseInputToISO(raw: string): { isRange: boolean; start: string; end?: string; rawISO: string } | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (trimmed.includes(' - ') || trimmed.includes('..') || trimmed.includes(' s/d ')) {
    const splitChar = trimmed.includes(' - ') ? ' - ' : trimmed.includes('..') ? '..' : ' s/d '
    const [p1, p2] = trimmed.split(splitChar).map((x) => x.trim())
    const iso1 = parseDMYToISO(p1) || (p1.match(/^\d{4}-\d{2}-\d{2}$/) ? p1 : '')
    const iso2 = parseDMYToISO(p2) || (p2.match(/^\d{4}-\d{2}-\d{2}$/) ? p2 : '')
    if (iso1 && iso2) {
      const [start, end] = iso1 <= iso2 ? [iso1, iso2] : [iso2, iso1]
      return { isRange: true, start, end, rawISO: `${start}..${end}` }
    }
    if (iso1) return { isRange: false, start: iso1, rawISO: iso1 }
  }
  const single = parseDMYToISO(trimmed) || (trimmed.match(/^\d{4}-\d{2}-\d{2}$/) ? trimmed : '')
  if (single) {
    return { isRange: false, start: single, rawISO: single }
  }
  return null
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'dd/mm/yyyy',
  className = '',
  style,
  inputStyle,
  disabled = false,
  required = false,
  min,
  max,
  showShortcuts = true,
  allowRange = true,
  id,
  name,
  title,
}: DatePickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

  const isValueRange = value ? value.includes('..') || value.includes(' - ') : false
  const [pickerMode, setPickerMode] = useState<'single' | 'range'>(() => (isValueRange ? 'range' : 'single'))

  // Range state
  const [rangeStart, setRangeStart] = useState<string | null>(() => {
    if (isValueRange) {
      const parts = value.split(/\.\.| - /)
      return parts[0]?.trim() || null
    }
    return null
  })
  const [rangeEnd, setRangeEnd] = useState<string | null>(() => {
    if (isValueRange) {
      const parts = value.split(/\.\.| - /)
      return parts[1]?.trim() || null
    }
    return null
  })
  const [hoverDate, setHoverDate] = useState<string | null>(null)

  // Calendar view navigation (Year and Month)
  const initialDate = (rangeStart || (isValueRange ? '' : value) || sysTodayISO()).slice(0, 10)
  const [viewYear, setViewYear] = useState<number>(() => {
    const y = parseInt(initialDate.split('-')[0], 10)
    return isNaN(y) ? new Date().getFullYear() : y
  })
  const [viewMonth, setViewMonth] = useState<number>(() => {
    const m = parseInt(initialDate.split('-')[1], 10)
    return isNaN(m) ? new Date().getMonth() + 1 : m
  })

  // Sync display text when value changes
  useEffect(() => {
    setInputValue(formatDisplayValue(value))
    if (value) {
      if (value.includes('..') || value.includes(' - ')) {
        const parts = value.split(/\.\.| - /)
        const s = parts[0]?.trim() || null
        const e = parts[1]?.trim() || null
        setRangeStart(s)
        setRangeEnd(e)
        setPickerMode('range')
        if (s) {
          const [y, m] = s.split('-').map(Number)
          if (y && m) {
            setViewYear(y)
            setViewMonth(m)
          }
        }
      } else {
        setRangeStart(null)
        setRangeEnd(null)
        const parts = value.split('-').map(Number)
        if (parts[0] && parts[1]) {
          setViewYear(parts[0])
          setViewMonth(parts[1])
        }
      }
    } else {
      setRangeStart(null)
      setRangeEnd(null)
    }
  }, [value])

  // Update floating popover position
  const updateCoords = () => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const popoverHeight = 390
    const popoverWidth = 320
    const spaceBelow = window.innerHeight - rect.bottom
    const top =
      spaceBelow < popoverHeight && rect.top > popoverHeight
        ? Math.max(8, rect.top - popoverHeight - 6)
        : Math.min(window.innerHeight - popoverHeight - 8, rect.bottom + 6)
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - popoverWidth - 8)
    setCoords({ top, left })
  }

  // Handle click outside and Escape key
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
        setInputValue(formatDisplayValue(value))
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setIsOpen(false)
        setInputValue(formatDisplayValue(value))
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, value])

  // Handle direct text typing in input
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    setInputValue(raw)

    const parsed = parseInputToISO(raw)
    if (parsed) {
      if (parsed.isRange && parsed.end) {
        setRangeStart(parsed.start)
        setRangeEnd(parsed.end)
        setPickerMode('range')
        onChange(parsed.rawISO)
        const [y, m] = parsed.start.split('-').map(Number)
        if (y && m) {
          setViewYear(y)
          setViewMonth(m)
        }
      } else {
        if (min && parsed.start < min) return
        if (max && parsed.start > max) return
        onChange(parsed.start)
        const [y, m] = parsed.start.split('-').map(Number)
        if (y && m) {
          setViewYear(y)
          setViewMonth(m)
        }
      }
    } else if (raw.trim() === '') {
      onChange('')
      setRangeStart(null)
      setRangeEnd(null)
    }
  }

  const handleBlur = () => {
    const parsed = parseInputToISO(inputValue)
    if (parsed) {
      onChange(parsed.rawISO)
      setInputValue(formatDisplayValue(parsed.rawISO))
    } else if (inputValue.trim() === '') {
      onChange('')
      setInputValue('')
      setRangeStart(null)
      setRangeEnd(null)
    } else {
      setInputValue(formatDisplayValue(value))
    }
  }

  const handleSelectSingleDate = (isoStr: string) => {
    if (disabled) return
    if (min && isoStr < min) return
    if (max && isoStr > max) return
    onChange(isoStr)
    setInputValue(fmt(isoStr))
    setIsOpen(false)
  }

  const handleSelectRangeDate = (isoStr: string) => {
    if (disabled) return
    if (!rangeStart || (rangeStart && rangeEnd)) {
      setRangeStart(isoStr)
      setRangeEnd(null)
      setInputValue(`${fmt(isoStr)} - ...`)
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
      const rangeVal = `${start}..${end}`
      onChange(rangeVal)
      setInputValue(`${fmt(start)} - ${fmt(end)}`)
      setIsOpen(false)
    }
  }

  const handleApplyRange = () => {
    if (rangeStart && rangeEnd) {
      let start = rangeStart
      let end = rangeEnd
      if (end < start) {
        const temp = start
        start = end
        end = temp
      }
      const rangeVal = `${start}..${end}`
      onChange(rangeVal)
      setInputValue(`${fmt(start)} - ${fmt(end)}`)
      setIsOpen(false)
    } else if (rangeStart) {
      onChange(rangeStart)
      setInputValue(fmt(rangeStart))
      setIsOpen(false)
    }
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange('')
    setInputValue('')
    setRangeStart(null)
    setRangeEnd(null)
    setIsOpen(false)
    inputRef.current?.focus()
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

  // Presets calculation
  const today = todayISO()
  const ws = startOfWeek(today)

  const singlePresets = useMemo(
    () => [
      { key: 'today', label: '⚡ Hari Ini', iso: today },
      { key: 'overdue', label: '🔴 Overdue', iso: addDays(today, -1), isOverdue: true },
      { key: 'w1', label: 'W1', iso: today },
      { key: 'w2', label: 'W2', iso: addDays(today, 7) },
      { key: 'w3', label: 'W3', iso: addDays(today, 14) },
      { key: 'w4', label: 'W4', iso: addDays(today, 21) },
      { key: 'm1', label: 'M1', iso: addMonths(today, 1) },
      { key: 'm2', label: 'M2', iso: addMonths(today, 2) },
      { key: 'm3', label: 'M3', iso: addMonths(today, 3) },
    ],
    [today],
  )

  const rangePresets = useMemo(
    () => [
      { key: 'today', label: '⚡ Hari Ini', start: today, end: today },
      {
        key: 'overdue',
        label: '🔴 Overdue',
        start: addDays(today, -30),
        end: addDays(today, -1),
        isOverdue: true,
      },
      { key: 'w1', label: 'W1', start: ws, end: addDays(ws, 6) },
      { key: 'w2', label: 'W2', start: addDays(ws, 7), end: addDays(ws, 13) },
      { key: 'w3', label: 'W3', start: addDays(ws, 14), end: addDays(ws, 20) },
      { key: 'w4', label: 'W4', start: addDays(ws, 21), end: addDays(ws, 27) },
      { key: 'm1', label: 'M1', start: ws, end: addDays(ws, 27) },
      { key: 'm2', label: 'M2', start: addDays(ws, 28), end: addDays(ws, 55) },
      { key: 'm3', label: 'M3', start: addDays(ws, 56), end: addDays(ws, 83) },
    ],
    [today, ws],
  )

  const handleSelectPreset = (p: { iso?: string; start?: string; end?: string }) => {
    if (pickerMode === 'single' && p.iso) {
      handleSelectSingleDate(p.iso)
      const [y, m] = p.iso.split('-').map(Number)
      if (y && m) {
        setViewYear(y)
        setViewMonth(m)
      }
    } else if (p.start && p.end) {
      setRangeStart(p.start)
      setRangeEnd(p.end)
      const rangeVal = `${p.start}..${p.end}`
      onChange(rangeVal)
      setInputValue(`${fmt(p.start)} - ${fmt(p.end)}`)
      setIsOpen(false)
      const [y, m] = p.start.split('-').map(Number)
      if (y && m) {
        setViewYear(y)
        setViewMonth(m)
      }
    }
  }

  // Days in calendar calculation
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

      const isStart = pickerMode === 'range' && iso === rangeStart
      const isEnd = pickerMode === 'range' && iso === rangeEnd
      const inRange =
        pickerMode === 'range' &&
        selMin &&
        selMax &&
        iso >= selMin &&
        iso <= selMax &&
        !isStart &&
        !isEnd

      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: false,
        isSelected: pickerMode === 'single' ? iso === value : isStart || isEnd,
        isStart,
        isEnd,
        inRange,
        isToday: iso === todayStr,
        isDisabled: Boolean((min && iso < min) || (max && iso > max)),
      })
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`

      const isStart = pickerMode === 'range' && iso === rangeStart
      const isEnd = pickerMode === 'range' && iso === rangeEnd
      const inRange =
        pickerMode === 'range' &&
        selMin &&
        selMax &&
        iso >= selMin &&
        iso <= selMax &&
        !isStart &&
        !isEnd

      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: true,
        isSelected: pickerMode === 'single' ? iso === value : isStart || isEnd,
        isStart,
        isEnd,
        inRange,
        isToday: iso === todayStr,
        isDisabled: Boolean((min && iso < min) || (max && iso > max)),
      })
    }

    // Next month filler days (fill up to 35 or 42 grid slots)
    const totalSlots = days.length <= 35 ? 35 : 42
    const remaining = totalSlots - days.length
    for (let d = 1; d <= remaining; d++) {
      const nextM = viewMonth === 12 ? 1 : viewMonth + 1
      const nextY = viewMonth === 12 ? viewYear + 1 : viewYear
      const iso = `${nextY}-${String(nextM).padStart(2, '0')}-${String(d).padStart(2, '0')}`

      const isStart = pickerMode === 'range' && iso === rangeStart
      const isEnd = pickerMode === 'range' && iso === rangeEnd
      const inRange =
        pickerMode === 'range' &&
        selMin &&
        selMax &&
        iso >= selMin &&
        iso <= selMax &&
        !isStart &&
        !isEnd

      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: false,
        isSelected: pickerMode === 'single' ? iso === value : isStart || isEnd,
        isStart,
        isEnd,
        inRange,
        isToday: iso === todayStr,
        isDisabled: Boolean((min && iso < min) || (max && iso > max)),
      })
    }

    return days
  }, [viewYear, viewMonth, value, min, max, pickerMode, rangeStart, rangeEnd, hoverDate])

  const dayNames = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']

  return (
    <div
      ref={containerRef}
      className={`date-picker-wrap ${className}`}
      style={{ position: 'relative', display: 'inline-block', width: '100%', ...style }}
    >
      <div className="date-picker-control" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          ref={inputRef}
          type="text"
          id={id}
          name={name}
          title={title}
          value={inputValue}
          onChange={handleInputChange}
          onBlur={handleBlur}
          onClick={() => {
            if (!disabled) {
              setIsOpen(true)
              updateCoords()
            }
          }}
          placeholder={placeholder}
          disabled={disabled}
          required={required}
          className="input date-picker-input"
          style={{
            width: '100%',
            paddingRight: value && !disabled ? '58px' : '36px',
            fontVariantNumeric: 'tabular-nums',
            letterSpacing: '0.02em',
            fontWeight: value ? 650 : 400,
            cursor: disabled ? 'not-allowed' : 'text',
            ...inputStyle,
          }}
        />

        {/* Floating action buttons inside input */}
        <div
          style={{
            position: 'absolute',
            right: 6,
            top: '50%',
            transform: 'translateY(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 2,
          }}
        >
          {value && !disabled && (
            <button
              type="button"
              className="date-picker-clear-btn"
              onClick={handleClear}
              title="Hapus tanggal"
              tabIndex={-1}
            >
              ✕
            </button>
          )}

          <button
            type="button"
            className="date-picker-toggle-btn"
            onClick={() => {
              if (!disabled) {
                setIsOpen(!isOpen)
                if (!isOpen) updateCoords()
              }
            }}
            title="Buka kalender"
            disabled={disabled}
            tabIndex={-1}
          >
            <IconCal size={16} />
          </button>
        </div>
      </div>

      {/* Floating Popover Calendar */}
      {isOpen &&
        !disabled &&
        createPortal(
          <div
            ref={popoverRef}
            className="date-picker-popover"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              zIndex: 999999,
            }}
          >
            {/* Mode Switcher Tab (1 Tanggal vs Rentang Tanggal) */}
            {allowRange && (
              <div className="date-picker-tabs">
                <button
                  type="button"
                  className={`date-picker-tab ${pickerMode === 'single' ? 'active' : ''}`}
                  onClick={() => setPickerMode('single')}
                >
                  📅 1 Tanggal
                </button>
                <button
                  type="button"
                  className={`date-picker-tab ${pickerMode === 'range' ? 'active' : ''}`}
                  onClick={() => setPickerMode('range')}
                >
                  📆 Rentang (A - B)
                </button>
              </div>
            )}

            {/* Header Month / Year controls */}
            <div className="date-picker-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <button
                  type="button"
                  className="date-picker-nav-btn"
                  onClick={prevYear}
                  title="Tahun sebelumnya"
                >
                  «
                </button>
                <button
                  type="button"
                  className="date-picker-nav-btn"
                  onClick={prevMonth}
                  title="Bulan sebelumnya"
                >
                  ‹
                </button>
              </div>

              <div className="date-picker-title">
                <span style={{ fontWeight: 800 }}>{MONTH_NAMES_ID[viewMonth - 1]}</span>{' '}
                <span style={{ color: 'var(--accent)', fontWeight: 750, marginLeft: 2 }}>{viewYear}</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                <button
                  type="button"
                  className="date-picker-nav-btn"
                  onClick={nextMonth}
                  title="Bulan berikutnya"
                >
                  ›
                </button>
                <button
                  type="button"
                  className="date-picker-nav-btn"
                  onClick={nextYear}
                  title="Tahun berikutnya"
                >
                  »
                </button>
              </div>
            </div>

            {/* Days of Week (Mon - Sun) */}
            <div className="date-picker-weekdays">
              {dayNames.map((n, idx) => (
                <div
                  key={n}
                  className="date-picker-weekday"
                  style={{ color: idx >= 5 ? 'var(--warn, #f59e0b)' : 'var(--faint)' }}
                >
                  {n}
                </div>
              ))}
            </div>

            {/* Calendar Day Grid */}
            <div className="date-picker-grid">
              {calendarDays.map((d, i) => {
                let cellClass = 'date-picker-cell'
                if (!d.isCurrentMonth) cellClass += ' outside-month'
                if (d.isToday) cellClass += ' is-today'
                if (d.isSelected) cellClass += ' is-selected'
                if (d.isStart) cellClass += ' range-start'
                if (d.isEnd) cellClass += ' range-end'
                if (d.inRange) cellClass += ' in-range'
                if (d.isDisabled) cellClass += ' is-disabled'

                return (
                  <button
                    key={`${d.iso}-${i}`}
                    type="button"
                    className={cellClass}
                    disabled={d.isDisabled}
                    onClick={() => {
                      if (pickerMode === 'single') {
                        handleSelectSingleDate(d.iso)
                      } else {
                        handleSelectRangeDate(d.iso)
                      }
                    }}
                    onMouseEnter={() => {
                      if (pickerMode === 'range' && rangeStart && !rangeEnd) {
                        setHoverDate(d.iso)
                      }
                    }}
                    onMouseLeave={() => {
                      if (pickerMode === 'range' && hoverDate) {
                        setHoverDate(null)
                      }
                    }}
                    title={fmt(d.iso)}
                  >
                    <span>{d.dayNum}</span>
                  </button>
                )
              })}
            </div>

            {/* Range Selection Status Hint */}
            {pickerMode === 'range' && (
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
                      Range: <b>{fmt(rangeStart)}</b> s/d <b>{fmt(rangeEnd)}</b>
                    </>
                  ) : rangeStart ? (
                    <>
                      Mulai: <b>{fmt(rangeStart)}</b> · <em>Pilih tanggal akhir (B)</em>
                    </>
                  ) : (
                    <em>Klik tanggal mulai (A) lalu selesai (B)</em>
                  )}
                </span>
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
                      cursor: 'pointer',
                      fontWeight: 700,
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>
            )}

            {/* Quick Preset Shortcuts: Overdue, W1, W2, W3, W4, M1, M2, M3 */}
            {showShortcuts && (
              <div className="date-picker-shortcuts">
                <span className="date-picker-shortcuts-label">Cepat:</span>
                {(pickerMode === 'single' ? singlePresets : rangePresets).map((p) => {
                  let isAct = false
                  if (pickerMode === 'single' && 'iso' in p) {
                    isAct = value === p.iso
                  } else if (pickerMode === 'range' && 'start' in p && 'end' in p) {
                    isAct = rangeStart === p.start && rangeEnd === p.end
                  }

                  return (
                    <button
                      key={p.key}
                      type="button"
                      className={`date-picker-preset-pill ${p.isOverdue ? 'pill-overdue' : ''} ${
                        isAct ? 'active' : ''
                      }`}
                      onClick={() => handleSelectPreset(p)}
                      title={`Pilih ${p.label}`}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>
            )}

            {/* Bottom Footer Actions */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTop: '1px solid var(--border)',
                marginTop: 8,
                paddingTop: 6,
                gap: 6,
              }}
            >
              {value ? (
                <button
                  type="button"
                  onClick={handleClear}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--danger, #ef4444)',
                    fontSize: 10.5,
                    cursor: 'pointer',
                    fontWeight: 650,
                    padding: '2px 4px',
                  }}
                >
                  ✕ Kosongkan
                </button>
              ) : (
                <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>
                  {pickerMode === 'range' ? 'Pilih rentang tanggal' : 'Pilih tanggal di atas'}
                </span>
              )}

              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginLeft: 'auto' }}>
                {pickerMode === 'range' && rangeStart && (
                  <button
                    type="button"
                    className="btn small primary"
                    onClick={handleApplyRange}
                    style={{ fontSize: 10.5, height: 22, padding: '1px 8px' }}
                  >
                    ✓ Terapkan
                  </button>
                )}
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => setIsOpen(false)}
                  style={{ fontSize: 10.5, height: 22, padding: '1px 8px' }}
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}
