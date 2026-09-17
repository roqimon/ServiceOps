import { useMemo, useRef, useState, useEffect } from 'react'

interface Props {
  value: string
  suggestions: string[]
  placeholder?: string
  onChange: (v: string) => void
  style?: React.CSSProperties
  focusStyle?: React.CSSProperties
  isEditing?: boolean
  className?: string
  onKeyDown?: (e: React.KeyboardEvent) => void
}

/** Input dengan autocomplete dropdown custom — menampilkan saran saat mengetik.
 *  Filter case-insensitive (contains), klik saran untuk mengisi. */
export default function AutoCompleteInput({ value, suggestions, placeholder, onChange, style, focusStyle, isEditing, className, onKeyDown }: Props) {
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

  function handleKeyDown(e: React.KeyboardEvent) {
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
        return // Jangan trigger parent onKeyDown (mis. save)
      } else {
        setOpen(false)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
      setHighlight(-1)
      return // Jangan trigger parent onKeyDown (Escape cancel)
    }
    onKeyDown?.(e)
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
        onKeyDown={handleKeyDown}
        className={className}
        style={isEditing ? focusStyle : style}
      />
      {open && filtered.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 100,
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 6,
            boxShadow: '0 4px 16px rgba(0,0,0,0.12)',
            maxHeight: 200,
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
                padding: '7px 12px',
                fontSize: 12.5,
                cursor: 'pointer',
                background: i === highlight ? '#eff6ff' : '#ffffff',
                color: '#1e293b',
                fontWeight: i === highlight ? 600 : 400,
                borderLeft: i === highlight ? '3px solid #2563eb' : '3px solid transparent',
                borderBottom: i < filtered.length - 1 ? '1px solid #f1f5f9' : 'none',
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