import React, { useState, useEffect, useRef, useMemo } from 'react'
import { fmt, parseDMYToISO, todayISO, sysTodayISO, addDays, addMonths, MONTH_NAMES_ID } from '../dates'
import { IconCal } from './Icons'

export interface DatePickerProps {
  value: string // ISO 'YYYY-MM-DD' or empty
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
  id?: string
  name?: string
  title?: string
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
  id,
  name,
  title,
}: DatePickerProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [inputValue, setInputValue] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Calendar view navigation (Year and Month)
  const initialDate = value || sysTodayISO()
  const [viewYear, setViewYear] = useState<number>(() => {
    const y = parseInt(initialDate.split('-')[0], 10)
    return isNaN(y) ? new Date().getFullYear() : y
  })
  const [viewMonth, setViewMonth] = useState<number>(() => {
    const m = parseInt(initialDate.split('-')[1], 10)
    return isNaN(m) ? new Date().getMonth() + 1 : m
  })

  // Sync internal input display text whenever value changes
  useEffect(() => {
    setInputValue(value ? fmt(value) : '')
    if (value) {
      const parts = value.split('-').map(Number)
      if (parts[0] && parts[1]) {
        setViewYear(parts[0])
        setViewMonth(parts[1])
      }
    }
  }, [value])

  // Close popover when clicking outside or pressing Escape
  useEffect(() => {
    if (!isOpen) return
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false)
        // Revert input text to formatted value if unconfirmed
        setInputValue(value ? fmt(value) : '')
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setIsOpen(false)
        setInputValue(value ? fmt(value) : '')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, value])

  // Handle direct text typing in input
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    setInputValue(raw)

    const parsedISO = parseDMYToISO(raw)
    if (parsedISO) {
      // If valid date, check min / max limits
      if (min && parsedISO < min) return
      if (max && parsedISO > max) return
      onChange(parsedISO)
      const [y, m] = parsedISO.split('-').map(Number)
      setViewYear(y)
      setViewMonth(m)
    } else if (raw.trim() === '') {
      onChange('')
    }
  }

  const handleBlur = () => {
    // On blur, normalize text if valid or revert to previous valid value
    const parsedISO = parseDMYToISO(inputValue)
    if (parsedISO) {
      onChange(parsedISO)
      setInputValue(fmt(parsedISO))
    } else if (inputValue.trim() === '') {
      onChange('')
      setInputValue('')
    } else {
      setInputValue(value ? fmt(value) : '')
    }
  }

  const handleSelectDate = (isoStr: string) => {
    if (disabled) return
    if (min && isoStr < min) return
    if (max && isoStr > max) return
    onChange(isoStr)
    setInputValue(fmt(isoStr))
    setIsOpen(false)
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange('')
    setInputValue('')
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

  const jumpToToday = () => {
    const today = sysTodayISO()
    const [y, m] = today.split('-').map(Number)
    setViewYear(y)
    setViewMonth(m)
    handleSelectDate(today)
  }

  // Days in calendar calculation
  const calendarDays = useMemo(() => {
    // First day of month (0 = Sun, 1 = Mon, ..., 6 = Sat)
    const firstDay = new Date(viewYear, viewMonth - 1, 1).getDay()
    // Convert to Monday-start (0 = Mon, ..., 6 = Sun)
    const startOffset = firstDay === 0 ? 6 : firstDay - 1

    const daysInCurrentMonth = new Date(viewYear, viewMonth, 0).getDate()
    const daysInPrevMonth = new Date(viewYear, viewMonth - 1, 0).getDate()

    const todayStr = sysTodayISO()
    const days = []

    // Previous month filler days
    for (let i = startOffset - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i
      const prevM = viewMonth === 1 ? 12 : viewMonth - 1
      const prevY = viewMonth === 1 ? viewYear - 1 : viewYear
      const iso = `${prevY}-${String(prevM).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: false,
        isSelected: iso === value,
        isToday: iso === todayStr,
        isDisabled: Boolean((min && iso < min) || (max && iso > max)),
      })
    }

    // Current month days
    for (let d = 1; d <= daysInCurrentMonth; d++) {
      const iso = `${viewYear}-${String(viewMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: true,
        isSelected: iso === value,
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
      days.push({
        dayNum: d,
        iso,
        isCurrentMonth: false,
        isSelected: iso === value,
        isToday: iso === todayStr,
        isDisabled: Boolean((min && iso < min) || (max && iso > max)),
      })
    }

    return days
  }, [viewYear, viewMonth, value, min, max])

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
          onClick={() => !disabled && setIsOpen(true)}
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

        {/* Floating action buttons inside the input box */}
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
            onClick={() => !disabled && setIsOpen(!isOpen)}
            title="Buka kalender"
            disabled={disabled}
            tabIndex={-1}
          >
            <IconCal size={16} />
          </button>
        </div>
      </div>

      {/* Floating Popover Calendar */}
      {isOpen && !disabled && (
        <div className="date-picker-popover">
          {/* Header Month / Year controls */}
          <div className="date-picker-header">
            <button
              type="button"
              className="date-picker-nav-btn"
              onClick={prevMonth}
              title="Bulan sebelumnya"
            >
              ‹
            </button>

            <div className="date-picker-title">
              <span style={{ fontWeight: 800 }}>{MONTH_NAMES_ID[viewMonth - 1]}</span>{' '}
              <span style={{ color: 'var(--muted)', fontWeight: 600 }}>{viewYear}</span>
            </div>

            <button
              type="button"
              className="date-picker-nav-btn"
              onClick={nextMonth}
              title="Bulan berikutnya"
            >
              ›
            </button>
          </div>

          {/* Days of Week (Mon - Sun) */}
          <div className="date-picker-weekdays">
            {dayNames.map((n, idx) => (
              <div
                key={n}
                className="date-picker-weekday"
                style={{ color: idx >= 5 ? 'var(--warn)' : 'var(--faint)' }}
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
              if (d.isDisabled) cellClass += ' is-disabled'

              return (
                <button
                  key={`${d.iso}-${i}`}
                  type="button"
                  className={cellClass}
                  disabled={d.isDisabled}
                  onClick={() => handleSelectDate(d.iso)}
                  title={fmt(d.iso)}
                >
                  <span>{d.dayNum}</span>
                </button>
              )
            })}
          </div>

          {/* Quick Preset Shortcuts */}
          {showShortcuts && (
            <div className="date-picker-shortcuts">
              <span className="date-picker-shortcuts-label">Cepat:</span>
              <button
                type="button"
                className="date-picker-preset-pill"
                onClick={jumpToToday}
                title="Pilih hari ini"
              >
                Hari Ini
              </button>
              <button
                type="button"
                className="date-picker-preset-pill"
                onClick={() => handleSelectDate(addDays(todayISO(), 7))}
                title="+7 Hari"
              >
                +7 Hari
              </button>
              <button
                type="button"
                className="date-picker-preset-pill"
                onClick={() => handleSelectDate(addMonths(todayISO(), 1))}
                title="+1 Bulan"
              >
                +1 Bln
              </button>
              <button
                type="button"
                className="date-picker-preset-pill"
                onClick={() => handleSelectDate(addMonths(todayISO(), 3))}
                title="+3 Bulan"
              >
                +3 Bln
              </button>
              <button
                type="button"
                className="date-picker-preset-pill"
                onClick={() => handleSelectDate(addMonths(todayISO(), 6))}
                title="+6 Bulan"
              >
                +6 Bln
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
