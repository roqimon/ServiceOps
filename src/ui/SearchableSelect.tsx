import { useEffect, useMemo, useRef, useState } from 'react'

export interface Option {
  value: string
  label: string
  sublabel?: string
  keywords?: string
}

/** Combobox searchable dengan checkbox multi-select — pola seragam dengan menu Part Requirement (Parts.tsx). */
export function SearchableSelect({
  label,
  placeholder,
  value,
  onChange,
  options,
}: {
  label: string
  placeholder: string
  value: string[]
  onChange: (val: string[]) => void
  options: Option[]
}) {
  const [open, setOpen] = useState(false)
  const [typedQuery, setTypedQuery] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const realSelectedValues = useMemo(() => value.filter((v) => v !== 'all'), [value])
  const selectedOpts = useMemo(
    () => options.filter((o) => o.value !== 'all' && realSelectedValues.includes(o.value)),
    [options, realSelectedValues],
  )

  const displayValue = useMemo(() => {
    if (typedQuery !== null) return typedQuery
    if (realSelectedValues.length === 0) return ''
    if (realSelectedValues.length === 1) {
      const opt = options.find((o) => o.value === realSelectedValues[0])
      return opt ? opt.label : realSelectedValues[0]
    }
    if (realSelectedValues.length <= 2) {
      return selectedOpts.map((o) => o.label).join(', ')
    }
    return `${selectedOpts[0]?.label || ''}, ${selectedOpts[1]?.label || ''} (+${realSelectedValues.length - 2})`
  }, [typedQuery, realSelectedValues, selectedOpts, options])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setTypedQuery(null)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const filteredOptions = useMemo(() => {
    const q = (typedQuery ?? '').trim().toLowerCase()
    if (!q) return options
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        (o.sublabel && o.sublabel.toLowerCase().includes(q)) ||
        (o.keywords && o.keywords.toLowerCase().includes(q)) ||
        o.value.toLowerCase().includes(q),
    )
  }, [options, typedQuery])

  const toggleOption = (val: string) => {
    if (val === 'all') {
      onChange([])
      setTypedQuery(null)
      return
    }
    const exists = realSelectedValues.includes(val)
    let next: string[]
    if (exists) {
      next = realSelectedValues.filter((v) => v !== val)
    } else {
      next = [...realSelectedValues, val]
    }
    onChange(next)
    setTypedQuery(null)
  }

  const selectAll = () => {
    const allReal = options.filter((o) => o.value !== 'all').map((o) => o.value)
    onChange(allReal)
  }

  const clearAll = (e?: React.MouseEvent) => {
    e?.stopPropagation()
    onChange([])
    setTypedQuery(null)
  }

  return (
    <div className="filter-col" ref={containerRef}>
      <div className="combobox-wrap">
        <input
          type="text"
          className="combobox-input"
          placeholder={placeholder || label}
          value={displayValue}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setTypedQuery(e.target.value)
            setOpen(true)
          }}
          style={{
            fontWeight: realSelectedValues.length > 0 ? 750 : 500,
            color: realSelectedValues.length > 0 ? 'var(--accent)' : 'var(--text)',
            borderColor: realSelectedValues.length > 0 ? 'var(--accent)' : undefined,
            background: realSelectedValues.length > 0 ? 'var(--accent-soft)' : undefined,
          }}
        />
        <div className="combobox-actions">
          {realSelectedValues.length > 0 && (
            <button type="button" className="combobox-clear" onClick={clearAll} title="Hapus pilihan">
              ✕
            </button>
          )}
          <button type="button" className="combobox-arrow" onClick={() => setOpen(!open)} title="Buka / tutup pilihan">
            ▾
          </button>
        </div>

        {open && (
          <div className="combobox-menu" style={{ minWidth: 200, zIndex: 100 }}>
            <div className="combobox-menu-header">
              <button
                type="button"
                className="combobox-menu-btn"
                onMouseDown={(e) => {
                  e.preventDefault()
                  selectAll()
                }}
              >
                Pilih Semua
              </button>
              <button
                type="button"
                className="combobox-menu-btn text-muted"
                onMouseDown={(e) => {
                  e.preventDefault()
                  clearAll()
                }}
              >
                Hapus {realSelectedValues.length > 0 ? `(${realSelectedValues.length})` : ''}
              </button>
            </div>

            {filteredOptions.length === 0 ? (
              <div className="combobox-empty">Tidak ada pilihan yang cocok</div>
            ) : (
              filteredOptions.map((opt) => {
                const isAllOpt = opt.value === 'all'
                const isChecked = isAllOpt ? realSelectedValues.length === 0 : realSelectedValues.includes(opt.value)
                return (
                  <div
                    key={opt.value}
                    className={`combobox-option ${isChecked ? 'selected' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault()
                      toggleOption(opt.value)
                    }}
                  >
                    <div className={`combobox-checkbox ${isChecked ? 'checked' : ''}`}>
                      {isChecked ? '✓' : ''}
                    </div>
                    <div className="combobox-option-text">
                      <div className="combobox-option-label">{opt.label}</div>
                      {opt.sublabel && <div className="combobox-option-sub">{opt.sublabel}</div>}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </div>
  )
}