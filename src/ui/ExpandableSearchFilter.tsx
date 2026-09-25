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
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded)
  const [isFocused, setIsFocused] = useState(false)
  const [alignRight, setAlignRight] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Focus input saat popover terbuka
  useEffect(() => {
    if (isExpanded) {
      inputRef.current?.focus()
    }
  }, [isExpanded])

  // Evaluasi alignment popover (left vs right) agar tidak overflow tepi layar
  useEffect(() => {
    if (isExpanded && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect()
      if (window.innerWidth - rect.left < 440 && rect.right > 400) {
        setAlignRight(true)
      } else {
        setAlignRight(false)
      }
    }
  }, [isExpanded])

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

  // Klik di luar menutup popover dan menyimpan kata yang sedang diketik
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsFocused(false)
        if (pendingText.trim()) {
          commitPendingText(pendingText)
        }
        setIsExpanded(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [pendingText, commitPendingText])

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
      onChipsChange(chips.slice(0, -1))
    } else if (e.key === 'Escape') {
      setIsFocused(false)
      if (pendingText.trim()) {
        commitPendingText(pendingText)
      }
      setIsExpanded(false)
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text')
    if (
      pasted.includes(',') ||
      pasted.includes(' or ') ||
      pasted.includes(' OR ') ||
      pasted.includes(' ') ||
      pasted.includes('|')
    ) {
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

  const handleClearAll = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    onChipsChange([])
    onPendingTextChange('')
    if (onReset) onReset()
    setIsExpanded(false)
  }

  const toggleExpand = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIsExpanded((prev) => {
      const next = !prev
      if (!next && pendingText.trim()) {
        commitPendingText(pendingText)
      }
      return next
    })
  }

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        ...style,
      }}
    >
      {/* Trigger Button Tetap (Fixed size, tidak mendesak tombol lain saat dibuka) */}
      <button
        type="button"
        onClick={toggleExpand}
        className={`btn small ${hasFilters || isExpanded ? 'primary' : 'ghost'} ${className || ''}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 10px',
          borderRadius: 8,
          height: 30,
          border: hasFilters || isExpanded ? '1px solid var(--accent)' : '1px solid var(--border)',
          background: hasFilters || isExpanded ? 'var(--accent-soft)' : 'var(--panel)',
          color: hasFilters || isExpanded ? 'var(--accent)' : 'var(--text-soft)',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
        title={
          hasFilters
            ? `Filter Aktif (${activeCount}): ${chips.join(', ')}. Klik untuk melihat / edit.`
            : 'Buka Search Bar Multi-Filter (Koma / Spasi = AND, "or" = OR)'
        }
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
        <span style={{ fontSize: '12px', fontWeight: hasFilters || isExpanded ? 700 : 500 }}>
          {hasFilters ? `Filter (${activeCount})` : 'Cari'}
        </span>
        <span style={{ fontSize: '9px', opacity: 0.7, marginLeft: -2 }}>
          {isExpanded ? '▲' : '▼'}
        </span>
        {hasFilters && (
          <span
            onClick={handleClearAll}
            style={{
              marginLeft: 3,
              cursor: 'pointer',
              borderRadius: '50%',
              padding: '0 3px',
              fontSize: '12px',
              fontWeight: 'bold',
              color: 'var(--danger)',
              lineHeight: 1,
            }}
            title="Reset semua filter pencarian"
          >
            ×
          </span>
        )}
      </button>

      {/* Floating Popover Dropdown (Muncul melayang tanpa menggeser tombol lain) */}
      {isExpanded && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: alignRight ? 'auto' : 0,
            right: alignRight ? 0 : 'auto',
            zIndex: 1200,
            width: '420px',
            maxWidth: 'min(90vw, 480px)',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            boxShadow: '0 12px 32px -4px rgba(0, 0, 0, 0.22), 0 4px 12px rgba(0, 0, 0, 0.08)',
            padding: '11px 13px',
            display: 'flex',
            flexDirection: 'column',
            gap: '9px',
            boxSizing: 'border-box',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header Popover */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: 'var(--text)' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span>Filter Pencarian</span>
              {hasFilters && (
                <span
                  style={{
                    fontSize: '10.5px',
                    color: 'var(--accent)',
                    background: 'var(--accent-soft)',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontWeight: 600,
                  }}
                >
                  {activeCount} aktif
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    onChipsChange([])
                    onPendingTextChange('')
                    if (onReset) onReset()
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--danger, #ef4444)',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                  title="Reset semua filter pencarian"
                >
                  Reset Semua
                </button>
              )}
              <button
                type="button"
                onClick={toggleExpand}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--muted)',
                  fontSize: '13px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  padding: '0 4px',
                  lineHeight: 1,
                }}
                title="Tutup pencarian"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Input Box dengan Chips */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '5px',
              padding: '4px 8px',
              borderRadius: '8px',
              border: isFocused ? '1px solid var(--accent)' : '1px solid var(--border)',
              background: 'var(--bg-soft, rgba(0, 0, 0, 0.02))',
              boxShadow: isFocused ? '0 0 0 2px rgba(37, 99, 235, 0.15)' : 'none',
              minHeight: '34px',
              cursor: 'text',
              transition: 'border-color 0.15s, box-shadow 0.15s',
            }}
            onClick={() => inputRef.current?.focus()}
          >
            {chips.map((chip, idx) => (
              <span
                key={`${chip}-${idx}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: 'var(--panel-hover, rgba(0, 0, 0, 0.06))',
                  color: 'var(--accent)',
                  border: '1px solid var(--accent)',
                  fontSize: '11.5px',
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
                  title={`Hapus "${chip}"`}
                >
                  ×
                </button>
              </span>
            ))}

            <input
              ref={inputRef}
              type="text"
              value={pendingText}
              onChange={(e) => onPendingTextChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              placeholder={chips.length === 0 ? placeholder : 'Tambah lagi (koma / spasi / "or")...'}
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--text)',
                fontSize: '12px',
                flex: '1 1 120px',
                minWidth: '100px',
                padding: '3px 0',
                margin: 0,
              }}
            />
          </div>

          {/* Petunjuk Penggunaan */}
          <div
            style={{
              fontSize: '10.5px',
              color: 'var(--muted)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '5px',
              lineHeight: 1.4,
              paddingTop: '2px',
            }}
          >
            <span style={{ color: 'var(--accent)', flexShrink: 0 }}>💡</span>
            <span>
              Koma (,) atau spasi = <strong>AND</strong> • kata <strong>or</strong> = <strong>OR</strong>. Contoh:{' '}
              <code style={{ background: 'var(--bg-soft)', padding: '1px 4px', borderRadius: 3 }}>
                Swp, plan, PS2 or PS3
              </code>
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default ExpandableSearchFilter
