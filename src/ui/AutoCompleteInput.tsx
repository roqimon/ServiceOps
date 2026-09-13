import { useMemo, useRef, useState, useEffect } from 'react'

interface Props {
  value: string
  suggestions: string[]
  placeholder?: string
  onChange: (v: string) => void
  style?: React.CSSProperties
  focusStyle?: React.CSSProperties
  isEditing?: boolean
}

/** Input dengan autocomplete dropdown custom — menampilkan saran saat mengetik.
 *  Filter case-insensitive (contains), klik saran untuk mengisi. */
export default function AutoCompleteInput({ value, suggestions, placeholder, onChange, style, focusStyle, isEditing }: Props) {
  const [open, setOpen] = useState(false)
  const [highlight, setHighlight] = useState(-1)
  const wrapRef = useRef<HTMLDivElement>(null)

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase()
    if (!q) return suggestions.slice(0, 8)
    return suggestions.filter((s) => s.toLowerCase().startsWith(q)).slice(0, 8)
  }, [value, suggestions])

  // Tutup dropdown saat klik di luar
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  function pick(s: string) {
    onChange(s)
    setOpen(false)
    setHighlight(-1)
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true)
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlight((h) => Math.min(h + 1, filtered.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlight((h) => Math.max(h - 1, 0))
    } else if (e.key === 'Enter') {
      if (open && highlight >= 0 && filtered[highlight]) {
        e.preventDefault()
        pick(filtered[highlight])
      } else {
        setOpen(false)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
      setHighlight(-1)
    }
  }

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setHighlight(-1)
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        style={isEditing ? focusStyle : style}
      />
      {open && filtered.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 50,
            background: 'var(--panel-elevated)',
            border: '1px solid var(--border-strong)',
            borderRadius: 6,
            boxShadow: 'var(--shadow-md)',
            maxHeight: 180,
            overflowY: 'auto',
            marginTop: 2,
          }}
        >
          {filtered.map((s, i) => (
            <div
              key={s}
              onMouseDown={(e) => { e.preventDefault(); pick(s) }}
              onMouseEnter={() => setHighlight(i)}
              style={{
                padding: '6px 10px',
                fontSize: 12.5,
                cursor: 'pointer',
                background: i === highlight ? 'var(--accent-soft)' : 'transparent',
                color: i === highlight ? 'var(--accent)' : 'var(--text)',
                fontWeight: i === highlight ? 650 : 400,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {s}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}