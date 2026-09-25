import React, { useState, useRef, useEffect, useCallback } from 'react'
import { parseQueryString } from '../utils/multiTagFilter'

export interface ExpandableSearchFilterProps {
  chips: string[]
  onChipsChange: (chips: string[]) => void
  pendingText: string
  onPendingTextChange: (text: string) => void
  placeholder?: string
  defaultExpanded?: boolean
  className?: string
  style?: React.CSSProperties
  onReset?: () => void
}

export const ExpandableSearchFilter: React.FC<ExpandableSearchFilterProps> = ({
  chips,
  onChipsChange,
  pendingText,
  onPendingTextChange,
  placeholder = 'Ketik "Swp, plan, PS2 or PS3"...',
  defaultExpanded = false,
  className,
  style,
  onReset,
}) => {
  const activeCount = chips.length + (pendingText.trim() ? 1 : 0)
  const hasFilters = activeCount > 0
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded || hasFilters)
  const [isFocused, setIsFocused] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Jika ada filter aktif dari luar, pastikan tetap terbuka atau siap diakses
  useEffect(() => {
    if (hasFilters && !isExpanded) {
      // jika ada filter aktif tapi sedang tertutup, biarkan user tetap tahu lewat badge
    }
  }, [hasFilters, isExpanded])

  // Focus input saat expand
  useEffect(() => {
    if (isExpanded) {
      inputRef.current?.focus()
    }
  }, [isExpanded])

  // Handle klik di luar untuk auto-commit uncommitted text
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsFocused(false)
        if (pendingText.trim()) {
          commitPendingText(pendingText)
        }
        // Jika tidak ada filter sama sekali, collapse kembali ke icon
        if (chips.length === 0 && !pendingText.trim()) {
          setIsExpanded(false)
        }
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [chips.length, pendingText])

  const commitPendingText = useCallback(
    (text: string) => {
      const parsed = parseQueryString(text)
      if (parsed.length > 0) {
        onChipsChange([...chips, ...parsed.map((t) => t.raw)])
      }
      onPendingTextChange('')
    },
    [chips, onChipsChange, onPendingTextChange]
  )

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (pendingText.trim()) {
        commitPendingText(pendingText)
      }
    } else if (e.key === ',') {
      e.preventDefault()
      if (pendingText.trim()) {
        commitPendingText(pendingText)
      }
    } else if (e.key === 'Backspace' && !pendingText && chips.length > 0) {
      // Hapus chip terakhir bila input kosong
      onChipsChange(chips.slice(0, -1))
    } else if (e.key === 'Escape') {
      setIsFocused(false)
      if (chips.length === 0 && !pendingText.trim()) {
        setIsExpanded(false)
      }
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text')
    if (pasted.includes(',') || pasted.includes(' or ') || pasted.includes(' OR ') || pasted.includes(' ') || pasted.includes('|')) {
      e.preventDefault()
      const combined = `${pendingText} ${pasted}`.trim()
      const parsed = parseQueryString(combined)
      if (parsed.length > 0) {
        onChipsChange([...chips, ...parsed.map((t) => t.raw)])
      }
      onPendingTextChange('')
    }
  }

  const removeChip = (idxToRemove: number) => {
    onChipsChange(chips.filter((_, idx) => idx !== idxToRemove))
  }

  const handleClearAll = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChipsChange([])
    onPendingTextChange('')
    if (onReset) onReset()
    inputRef.current?.focus()
  }

  const toggleExpand = () => {
    if (isExpanded) {
      // Jika ditutup saat ada pending text, commit dulu
      if (pendingText.trim()) {
        commitPendingText(pendingText)
      }
      setIsExpanded(false)
    } else {
      setIsExpanded(true)
    }
  }

  // Tampilan Ikon (Collapsed)
  if (!isExpanded) {
    return (
      <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', ...style }}>
        <button
          type="button"
          onClick={toggleExpand}
          className={`btn small ${hasFilters ? 'primary' : 'ghost'} ${className || ''}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '5px 9px',
            borderRadius: 8,
            height: 30,
            border: hasFilters ? '1px solid var(--accent)' : '1px solid var(--border)',
            background: hasFilters ? 'var(--accent-soft)' : 'var(--panel)',
            color: hasFilters ? 'var(--accent)' : 'var(--text-soft)',
            cursor: 'pointer',
            transition: 'all 0.2s ease',
            whiteSpace: 'nowrap',
          }}
          title={
            hasFilters
              ? `Filter Pencarian Aktif (${activeCount}): ${chips.join(', ')}. Klik untuk membuka.`
              : 'Buka Search Bar Multi-Filter (Koma / Spasi = AND, "or" = OR)'
          }
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <span style={{ fontSize: '11.5px', fontWeight: hasFilters ? 700 : 500 }}>
            {hasFilters ? `Filter (${activeCount})` : 'Cari'}
          </span>
          {hasFilters && (
            <span
              onClick={handleClearAll}
              style={{
                marginLeft: 2,
                cursor: 'pointer',
                borderRadius: '50%',
                padding: '0 3px',
                fontSize: '11px',
                fontWeight: 'bold',
                color: 'var(--danger)',
              }}
              title="Hapus semua filter pencarian"
            >
              ×
            </span>
          )}
        </button>
      </div>
    )
  }

  // Tampilan Terbuka (Expanded)
  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 5,
        minWidth: '240px',
        maxWidth: '520px',
        flex: '1 1 280px',
        padding: '3px 8px',
        borderRadius: 8,
        border: isFocused ? '1px solid var(--accent)' : hasFilters ? '1px solid var(--accent)' : '1px solid var(--border)',
        background: isFocused ? 'var(--panel)' : hasFilters ? 'var(--accent-soft)' : 'var(--panel)',
        boxShadow: isFocused ? '0 0 0 2px rgba(37, 99, 235, 0.15)' : 'none',
        transition: 'border-color 0.18s, box-shadow 0.18s, background 0.18s',
        minHeight: 30,
        boxSizing: 'border-box',
        ...style,
      }}
      onClick={() => inputRef.current?.focus()}
    >
      {/* Icon Kaca Pembesar & Tombol Minimize */}
      <span
        onClick={(e) => {
          e.stopPropagation()
          toggleExpand()
        }}
        title="Klik untuk mengecilkan ke icon"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          cursor: 'pointer',
          color: hasFilters ? 'var(--accent)' : 'var(--muted)',
          marginRight: 2,
          flexShrink: 0,
        }}
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
      </span>

      {/* Chips yang sudah ter-commit */}
      {chips.map((chip, idx) => (
        <span
          key={`${chip}-${idx}`}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '1px 6px',
            borderRadius: 5,
            background: 'var(--panel-hover, rgba(0, 0, 0, 0.06))',
            color: 'var(--accent)',
            border: '1px solid var(--accent)',
            fontSize: '11px',
            fontWeight: 600,
            lineHeight: 1.4,
            whiteSpace: 'nowrap',
          }}
        >
          <span>{chip}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              removeChip(idx)
            }}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--muted)',
              padding: '0 1px',
              fontSize: '12px',
              lineHeight: 1,
              display: 'inline-flex',
              alignItems: 'center',
              fontWeight: 'bold',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--danger)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted)')}
            title={`Hapus filter "${chip}"`}
          >
            ×
          </button>
        </span>
      ))}

      {/* Input Field Inline */}
      <input
        ref={inputRef}
        type="text"
        value={pendingText}
        onChange={(e) => onPendingTextChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        placeholder={chips.length === 0 ? placeholder : 'Tambah filter (koma/Enter)...'}
        style={{
          border: 'none',
          outline: 'none',
          background: 'transparent',
          color: 'var(--text)',
          fontSize: '11.5px',
          flex: '1 1 80px',
          minWidth: '60px',
          padding: '2px 0',
          margin: 0,
        }}
      />

      {/* Tombol Clear All & Minimize */}
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 'auto', flexShrink: 0 }}>
        {hasFilters && (
          <button
            type="button"
            onClick={handleClearAll}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--muted)',
              fontSize: '12px',
              padding: '0 3px',
              lineHeight: 1,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--danger)')}
            onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted)')}
            title="Reset filter ini"
          >
            ×
          </button>
        )}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            toggleExpand()
          }}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: 'var(--muted)',
            fontSize: '10px',
            padding: '0 2px',
            lineHeight: 1,
          }}
          title="Kecilkan ke ikon"
        >
          ▲
        </button>
      </div>
    </div>
  )
}
export default ExpandableSearchFilter
