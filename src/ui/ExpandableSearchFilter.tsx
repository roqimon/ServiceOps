import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { parseQueryString } from '../utils/multiTagFilter'
import { KNOWN_CUSTOMER_CODES, KNOWN_CUSTOMER_ALIASES, getCustomerCode, getCustomerShortName } from '../customerColors'
import type { Customer } from '../types'

export interface SearchSuggestion {
  value: string
  label: string
  sublabel?: string
  category?: 'customer' | 'job' | 'status' | 'readiness' | 'general'
}

export function buildDefaultSuggestions(customers: Customer[] = []): SearchSuggestion[] {
  const suggestions: SearchSuggestion[] = []
  const seenValues = new Set<string>()

  function addSuggestion(s: SearchSuggestion) {
    const key = s.value.trim().toLowerCase()
    if (!key || seenValues.has(key)) return
    seenValues.add(key)
    suggestions.push(s)
  }

  // 1. Presets Pilihan Populer: Job / Multi-OR
  addSuggestion({ value: 'PS2 or PS3', label: 'PS2 or PS3', sublabel: 'Pilihan Servis PS2 atau PS3', category: 'job' })
  addSuggestion({ value: 'PS1 or PS2 or PS3', label: 'PS1 or PS2 or PS3', sublabel: 'Pilihan Servis PS1/PS2/PS3', category: 'job' })
  addSuggestion({ value: 'PS1', label: 'PS1', sublabel: 'Periodic Service 1 (250H)', category: 'job' })
  addSuggestion({ value: 'PS2', label: 'PS2', sublabel: 'Periodic Service 2 (500H)', category: 'job' })
  addSuggestion({ value: 'PS3', label: 'PS3', sublabel: 'Periodic Service 3 (1000H)', category: 'job' })
  addSuggestion({ value: 'FGC', label: 'FGC', sublabel: 'Final General Check', category: 'job' })

  // 2. Status Presets
  addSuggestion({ value: 'planned', label: 'Planned', sublabel: 'Jadwal Terencana', category: 'status' })
  addSuggestion({ value: 'in-progress', label: 'In Progress', sublabel: 'Sedang Berjalan', category: 'status' })
  addSuggestion({ value: 'overdue', label: 'Overdue', sublabel: 'Terlambat / Lewat Jadwal', category: 'status' })
  addSuggestion({ value: 'done', label: 'Done', sublabel: 'Pekerjaan Selesai', category: 'status' })

  // 3. Kesiapan Part (Readiness)
  addSuggestion({ value: 'ready', label: 'Ready', sublabel: 'Spare Part Siap Lengkap', category: 'readiness' })
  addSuggestion({ value: 'partial', label: 'Partial', sublabel: 'Spare Part Sebagian', category: 'readiness' })
  addSuggestion({ value: 'not-ready', label: 'Not Ready', sublabel: 'Spare Part Belum Siap', category: 'readiness' })
  addSuggestion({ value: 'by-customer', label: 'By Customer', sublabel: 'Disediakan Pelanggan', category: 'readiness' })

  // 4. Pelanggan Resmi & Singkatan (SWP, Steelindo, AKS, AMM, UTT, dll.)
  for (const [fullName, aliases] of Object.entries(KNOWN_CUSTOMER_ALIASES)) {
    const code = KNOWN_CUSTOMER_CODES[fullName] || aliases[0]
    // Singkatan utama (misal: SWP)
    if (code) {
      addSuggestion({ value: code, label: code, sublabel: fullName, category: 'customer' })
    }
    // Alias / nama pendek (misal: Steelindo)
    for (const alias of aliases) {
      if (alias !== code) {
        addSuggestion({ value: alias, label: alias, sublabel: `${code ? code + ' · ' : ''}${fullName}`, category: 'customer' })
      }
    }
    // Nama lengkap resmi
    addSuggestion({ value: fullName, label: fullName, sublabel: `Kode: ${code || aliases.join(', ')}`, category: 'customer' })
  }

  // 5. Data Customer Dinamis dari Database
  for (const c of customers) {
    if (!c || !c.name) continue
    const code = getCustomerCode(c.name, c.code)
    const shortName = getCustomerShortName(c.name)
    if (code && code !== 'CUS') {
      addSuggestion({ value: code, label: code, sublabel: c.name, category: 'customer' })
    }
    if (shortName && shortName !== c.name && shortName.length > 2) {
      addSuggestion({ value: shortName, label: shortName, sublabel: `${code ? code + ' · ' : ''}${c.name}`, category: 'customer' })
    }
    addSuggestion({ value: c.name, label: c.name, sublabel: `Kode: ${code}`, category: 'customer' })
  }

  return suggestions
}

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
  customers?: Customer[]
  suggestions?: SearchSuggestion[]
}

export const ExpandableSearchFilter: React.FC<ExpandableSearchFilterProps> = ({
  chips,
  onChipsChange,
  pendingText,
  onPendingTextChange,
  placeholder = 'Ketik "SWP, plan, PS2 or PS3"...',
  defaultExpanded = false,
  className,
  style,
  onReset,
  customers = [],
  suggestions,
}) => {
  const activeCount = chips.length + (pendingText.trim() ? 1 : 0)
  const hasFilters = activeCount > 0
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded)
  const [isFocused, setIsFocused] = useState(false)
  const [alignRight, setAlignRight] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Master suggestions
  const allSuggestions = useMemo(() => {
    if (suggestions && suggestions.length > 0) return suggestions
    return buildDefaultSuggestions(customers)
  }, [suggestions, customers])

  // Filtered suggestions sesuai teks yang sedang diketik
  const filteredSuggestions = useMemo(() => {
    const q = pendingText.trim().toLowerCase()
    if (!q) {
      // Default rekomendasi saat input masih kosong
      return allSuggestions
        .filter((item) => !chips.some((c) => c.toLowerCase() === item.value.toLowerCase()))
        .slice(0, 8)
    }

    return allSuggestions
      .filter((item) => {
        if (chips.some((c) => c.toLowerCase() === item.value.toLowerCase())) return false
        const val = item.value.toLowerCase()
        const lab = item.label.toLowerCase()
        const sub = (item.sublabel || '').toLowerCase()
        return val.includes(q) || lab.includes(q) || sub.includes(q)
      })
      .slice(0, 10)
  }, [allSuggestions, pendingText, chips])

  // Reset highlight index bila daftar saran berubah
  useEffect(() => {
    setHighlightedIndex(0)
  }, [filteredSuggestions.length, pendingText])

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
      if (window.innerWidth - rect.left < 450 && rect.right > 400) {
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

  const selectSuggestion = (item: SearchSuggestion) => {
    onChipsChange([...chips, item.value])
    onPendingTextChange('')
    setHighlightedIndex(0)
    inputRef.current?.focus()
  }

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
    if (e.key === 'ArrowDown') {
      if (filteredSuggestions.length > 0) {
        e.preventDefault()
        setHighlightedIndex((prev) => (prev < filteredSuggestions.length - 1 ? prev + 1 : 0))
      }
    } else if (e.key === 'ArrowUp') {
      if (filteredSuggestions.length > 0) {
        e.preventDefault()
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredSuggestions.length - 1))
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // Jika ada saran yang sedang di-highlight
      if (filteredSuggestions.length > 0 && highlightedIndex >= 0 && filteredSuggestions[highlightedIndex]) {
        selectSuggestion(filteredSuggestions[highlightedIndex])
      } else if (pendingText.trim()) {
        commitPendingText(pendingText)
      }
    } else if (e.key === ' ' || e.key === ',') {
      const trimmed = pendingText.trim()
      // Space = Comma: Jadikan chip langsung jika ada teks
      if (trimmed) {
        // Jangan commit jika teks hanya 'or' atau berakhiran ' or' (agar user tetap bisa ngetik "PS2 or PS3")
        if (trimmed.toLowerCase() !== 'or' && !trimmed.toLowerCase().endsWith(' or')) {
          e.preventDefault()
          // Jika teks sama persis dengan saran yang di-highlight, ambil sarannya
          if (filteredSuggestions[highlightedIndex] && trimmed.toLowerCase() === filteredSuggestions[highlightedIndex].value.toLowerCase()) {
            selectSuggestion(filteredSuggestions[highlightedIndex])
          } else {
            commitPendingText(trimmed)
          }
          setHighlightedIndex(0)
        }
      } else {
        // Abaikan spasi jika input kosong
        e.preventDefault()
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
            width: '450px',
            maxWidth: 'min(92vw, 490px)',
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
              placeholder={chips.length === 0 ? placeholder : 'Tambah lagi (spasi/koma/pilih)...'}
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

          {/* Daftar Rekomendasi (Klik atau Navigasi Panah Bawah/Atas + Enter) */}
          {filteredSuggestions.length > 0 && (
            <div
              style={{
                maxHeight: '190px',
                overflowY: 'auto',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--panel)',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              <div
                style={{
                  padding: '4px 9px',
                  fontSize: '10px',
                  fontWeight: 700,
                  color: 'var(--muted)',
                  background: 'var(--bg-soft)',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  letterSpacing: '0.4px',
                }}
              >
                <span>REKOMENDASI (KLIK ATAU ↑↓ ENTER)</span>
                <span style={{ fontSize: '9.5px', fontWeight: 500 }}>
                  {filteredSuggestions.length} pilihan
                </span>
              </div>
              {filteredSuggestions.map((item, idx) => {
                const isSelected = idx === highlightedIndex
                return (
                  <div
                    key={`${item.value}-${idx}`}
                    ref={(el) => {
                      if (isSelected && el) {
                        el.scrollIntoView({ block: 'nearest' })
                      }
                    }}
                    onClick={() => selectSuggestion(item)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    style={{
                      padding: '6px 10px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'transparent',
                      borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                      transition: 'background 0.08s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden' }}>
                      <span
                        style={{
                          fontSize: '11px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: isSelected ? 'var(--accent)' : 'var(--bg-soft)',
                          color: isSelected ? '#ffffff' : 'var(--accent)',
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {item.value}
                      </span>
                      <span
                        style={{
                          fontSize: '11.5px',
                          color: isSelected ? 'var(--text)' : 'var(--muted)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          fontWeight: isSelected ? 600 : 400,
                        }}
                      >
                        {item.sublabel ? item.sublabel : item.label}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: '10px',
                        color: 'var(--accent)',
                        opacity: isSelected ? 1 : 0,
                        fontWeight: 700,
                        flexShrink: 0,
                        marginLeft: 6,
                      }}
                    >
                      Pilih ↵
                    </span>
                  </div>
                )
              })}
            </div>
          )}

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
              Ketik <strong>Spasi</strong> atau <strong>Koma</strong> untuk jadikan chip • Gunakan{' '}
              <strong>↑↓</strong> dan <strong>Enter</strong> untuk pilih rekomendasi.
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default ExpandableSearchFilter
