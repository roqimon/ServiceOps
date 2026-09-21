import React, { useState, useMemo, useEffect } from 'react'
import type { SearchResultItem } from '../../types/stock'
import { exportSearchResultsToExcel } from '../../services/stockExcelExport'
import { SERVICEOPS_BRANCHES, getBranchesSortedByDistance } from '../../data/branches'
import { useIsMobile } from '../../utils/useIsMobile'

interface StockResultsProps {
  results: SearchResultItem[]
  activeBranches: string[]
  originBranch: string
  onChangeOriginBranch: (branchCode: string) => void
  onClearResults: () => void
}

type ColorFilterType = 'all' | 'green' | 'blue' | 'orange' | 'red'
type StoStrategy = 'single' | 'split'
type SortField = 'no' | 'material' | 'description' | 'uom' | 'needed' | 'keterangan' | string
type SortDirection = 'asc' | 'desc' | null

export const StockResults: React.FC<StockResultsProps> = ({
  results,
  activeBranches,
  originBranch,
  onChangeOriginBranch,
  onClearResults,
}) => {
  const isMobile = useIsMobile(768)
  const [mobileViewMode, setMobileViewMode] = useState<'cards' | 'table'>('cards')
  const [expandedBranchItems, setExpandedBranchItems] = useState<Record<string, boolean>>({})

  const toggleExpandBranch = (partKey: string) => {
    setExpandedBranchItems((prev) => ({ ...prev, [partKey]: !prev[partKey] }))
  }

  const [colorFilter, setColorFilter] = useState<ColorFilterType>('all')
  const [stoStrategy, setStoStrategy] = useState<StoStrategy>('single')
  const [keyword, setKeyword] = useState<string>('')
  const [sortByProximity, setSortByProximity] = useState<boolean>(true)
  const [hideZeroBranches, setHideZeroBranches] = useState<boolean>(true)
  const [copied, setCopied] = useState<boolean>(false)
  const [sortField, setSortField] = useState<SortField | null>(null)
  const [sortDirection, setSortDirection] = useState<SortDirection>(null)

  const hasRequestedQty = useMemo(() => {
    return results.some((r) => r.requestedQty !== undefined)
  }, [results])

  // Hitung Ringkasan 4 Warna & Persentase Ketersediaan
  const stats = useMemo(() => {
    const total = results.length
    const greenCount = results.filter((r) => r.statusColor === 'green').length
    const blueCount = results.filter((r) => r.statusColor === 'blue').length
    const orangeCount = results.filter((r) => r.statusColor === 'orange').length
    const redCount = results.filter((r) => r.statusColor === 'red').length

    return {
      total,
      greenCount,
      blueCount,
      orangeCount,
      redCount,
      greenPct: total > 0 ? Math.round((greenCount / total) * 100) : 0,
      bluePct: total > 0 ? Math.round((blueCount / total) * 100) : 0,
      orangePct: total > 0 ? Math.round((orangeCount / total) * 100) : 0,
      redPct: total > 0 ? Math.round((redCount / total) * 100) : 0,
    }
  }, [results])

  const allBranches = useMemo(() => {
    if (activeBranches && activeBranches.length > 0) return activeBranches
    return SERVICEOPS_BRANCHES.map((b) => b.code)
  }, [activeBranches])

  // Urutan Kolom Cabang (Selalu Cabang Aktif / Origin di Paling Depan)
  const sortedBranchColumns = useMemo(() => {
    const others = allBranches.filter((b) => b !== originBranch)
    if (!sortByProximity) {
      return [originBranch, ...others]
    }
    const sorted = getBranchesSortedByDistance(originBranch, others)
    return [originBranch, ...sorted.map((s) => s.code)]
  }, [sortByProximity, originBranch, allBranches])

  // Sembunyikan Kolom Cabang Kosong (Saat buka pertama, tampilkan seluruh cabang)
  const visibleBranchColumns = useMemo(() => {
    if (results.length === 0) return sortedBranchColumns
    if (!hideZeroBranches) return sortedBranchColumns
    return sortedBranchColumns.filter((code) => {
      if (code === originBranch) return true
      return results.some((item) => (item.branchQuantities[code] || 0) > 0)
    })
  }, [hideZeroBranches, sortedBranchColumns, results, originBranch])

  // Cabang-cabang selain cabang tujuan (untuk diletakkan setelah Total IW)
  const visibleOtherBranches = useMemo(() => {
    return visibleBranchColumns.filter((b) => b !== originBranch)
  }, [visibleBranchColumns, originBranch])

  // Rekomendasi STO / Keterangan Cerdas: Dukung strategi 1 Cabang Lengkap (Single) dan Bagi Terdekat (Split)
  const getStoRecommendation = (item: SearchResultItem) => {
    const originStock = item.branchQuantities[originBranch] || 0
    const needed = item.requestedQty || 1

    // Jika di cabang aktif stok ada & mencukupi kebutuhan: tulis Full warna hijau
    if (originStock >= needed) {
      return {
        badgeClass: 'badge-green',
        text: 'Full',
        primaryCode: originBranch,
        altText: `Stok ${originBranch}: ${originStock} ${item.uom || 'PC'} (Siap diambil)`,
      }
    }

    if (item.totalNationalQty === 0 || !item.found) {
      return {
        badgeClass: 'badge-red',
        text: 'Kosong Se-IW',
        primaryCode: undefined,
        altText: '',
      }
    }

    const otherBranches = activeBranches.filter((b) => b !== originBranch)
    const sorted = getBranchesSortedByDistance(originBranch, otherBranches)
    const suppliers = sorted.filter((s) => (item.branchQuantities[s.code] || 0) > 0)

    if (suppliers.length === 0) {
      return {
        badgeClass: 'badge-red',
        text: 'Kosong Se-IW',
        primaryCode: undefined,
        altText: '',
      }
    }

    const deficit = Math.max(1, needed - originStock)

    // 1. Opsi Single Source (1 Cabang Lengkap)
    const singleAdequate = suppliers.find(
      (s) => (item.branchQuantities[s.code] || 0) >= deficit
    )
    const singleText = singleAdequate
      ? `${singleAdequate.code}(${item.branchQuantities[singleAdequate.code] || 0})`
      : ''

    // 2. Opsi Split (Bagi Terdekat)
    let accumulated = 0
    const splitParts: string[] = []
    for (const sup of suppliers) {
      const q = item.branchQuantities[sup.code] || 0
      splitParts.push(`${sup.code}(${q})`)
      accumulated += q
      if (accumulated >= deficit) break
    }
    const splitText = splitParts.join(' ')

    // Output sesuai strategi aktif
    if (stoStrategy === 'single' && singleAdequate) {
      return {
        badgeClass: 'badge-orange',
        text: singleText,
        primaryCode: singleAdequate.code,
        altText: splitParts.length > 1 ? `Bagi Terdekat: ${splitText}` : '',
      }
    }

    return {
      badgeClass: 'badge-orange',
      text: splitText,
      primaryCode: suppliers[0]?.code,
      altText: singleAdequate ? `1 Cabang Lengkap: ${singleText}` : '',
    }
  }

  // Pasangkan original index ke setiap item agar sorting 'No' bisa mengembalikan urutan asli pencarian
  const indexedResults = useMemo(() => {
    return results.map((item, idx) => ({ ...item, _origIndex: idx }))
  }, [results])

  // Filter & Sort Hasil
  const filteredResults = useMemo(() => {
    let list = indexedResults.filter((item) => {
      if (colorFilter !== 'all' && item.statusColor !== colorFilter) return false

      if (keyword.trim()) {
        const q = keyword.trim().toUpperCase()
        const matchMat = item.material.toUpperCase().includes(q) || item.normalized.includes(q)
        const matchDesc = item.description.toUpperCase().includes(q)
        if (!matchMat && !matchDesc) return false
      }

      return true
    })

    if (!sortField || !sortDirection) return list

    return [...list].sort((a, b) => {
      let cmp = 0
      if (sortField === 'no') {
        cmp = a._origIndex - b._origIndex
      } else if (sortField === 'material') {
        cmp = (a.actualMaterial || a.material).localeCompare(b.actualMaterial || b.material)
      } else if (sortField === 'description') {
        cmp = (a.description || '').localeCompare(b.description || '')
      } else if (sortField === 'uom') {
        cmp = (a.uom || '').localeCompare(b.uom || '')
      } else if (sortField === 'needed') {
        cmp = (a.requestedQty || 0) - (b.requestedQty || 0)
      } else if (sortField === 'keterangan') {
        const aText = getStoRecommendation(a)?.text || ''
        const bText = getStoRecommendation(b)?.text || ''
        cmp = aText.localeCompare(bText)
      } else {
        // Cabang asal atau cabang lainnya
        const aQty = a.branchQuantities[sortField] || 0
        const bQty = b.branchQuantities[sortField] || 0
        cmp = aQty - bQty
      }
      return sortDirection === 'asc' ? cmp : -cmp
    })
  }, [indexedResults, colorFilter, keyword, sortField, sortDirection, stoStrategy, originBranch, activeBranches])

  // Handler Sorting Kolom (Toggle asc -> desc -> reset)
  const handleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortDirection === 'asc') setSortDirection('desc')
      else if (sortDirection === 'desc') {
        setSortField(null)
        setSortDirection(null)
      }
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  // Indikator visual sorting
  const renderSortIndicator = (field: SortField) => {
    if (sortField !== field || !sortDirection) {
      return <span style={{ opacity: 0.35, marginLeft: '4px', fontSize: '10px' }}>↕</span>
    }
    return (
      <span style={{ color: 'var(--accent)', marginLeft: '4px', fontSize: '11px', fontWeight: 800 }}>
        {sortDirection === 'asc' ? '▲' : '▼'}
      </span>
    )
  }

  // Batasi jumlah part per halaman agar render DOM instan & browser tidak lag
  const [pageSize, setPageSize] = useState<number>(50)
  const [currentPage, setCurrentPage] = useState<number>(1)

  useEffect(() => {
    setCurrentPage(1)
  }, [colorFilter, keyword, results, sortField, sortDirection])

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(filteredResults.length / pageSize))

  const paginatedResults = useMemo(() => {
    if (pageSize === 0) return filteredResults
    const start = (currentPage - 1) * pageSize
    return filteredResults.slice(start, start + pageSize)
  }, [filteredResults, currentPage, pageSize])

  // Salin tabel ke clipboard dalam format TSV (dari Part Number s/d Kolom Cabang Asal/Basis e.g. PLB)
  const handleCopyTable = async () => {
    try {
      const headers = [
        'Part Number',
        'Deskripsi',
        'UoM',
        'Butuh',
        'Keterangan',
        originBranch,
      ]
      const rows = filteredResults.map((item) => {
        const stoRec = getStoRecommendation(item)
        const originQty = item.branchQuantities[originBranch] || 0
        return [
          item.actualMaterial || item.material,
          item.description || '-',
          item.uom || 'PC',
          item.requestedQty ?? '—',
          stoRec ? stoRec.text : '—',
          originQty,
        ].join('\t')
      })
      const tsv = [headers.join('\t'), ...rows].join('\n')

      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(tsv)
      } else {
        const ta = document.createElement('textarea')
        ta.value = tsv
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.focus()
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }

      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Gagal menyalin tabel:', err)
      alert('Gagal menyalin ke clipboard.')
    }
  }

  const handleExportExcel = async () => {
    await exportSearchResultsToExcel(
      results,
      visibleBranchColumns,
      originBranch,
      `Stok_IW_${originBranch}_${new Date().toISOString().slice(0, 10)}.xlsx`,
      stoStrategy
    )
  }

  // Jika belum ada part yang dicari (buka pertama kali atau di-clear), sembunyikan area hasil/tabel
  if (results.length === 0) {
    return null
  }

  return (
    <div className="card" style={{ padding: isMobile ? '10px 12px' : '12px 16px', marginBottom: '12px' }}>
      {/* Top Toolbar (Responsive & Clean) */}
      <div
        style={{
          display: 'flex',
          flexDirection: isMobile ? 'column' : 'row',
          justifyContent: 'space-between',
          alignItems: isMobile ? 'stretch' : 'center',
          gap: isMobile ? '8px' : '10px',
          marginBottom: '8px',
        }}
      >
        {/* Color Filters Bar (Scrollable chips on mobile) */}
        <div className="mobile-chip-scroller" style={{ width: isMobile ? '100%' : 'auto', margin: 0 }}>
          <button
            className={`btn btn-sm ${colorFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setColorFilter('all')}
            style={{ padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
          >
            Semua ({stats.total})
          </button>
          <button
            className={`btn btn-sm ${colorFilter === 'green' ? 'btn-good' : 'btn-secondary'}`}
            onClick={() => setColorFilter('green')}
            style={{ padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
          >
            🟢 Full {originBranch} ({stats.greenCount}{!isMobile && `/${stats.greenPct}%`})
          </button>
          {stats.blueCount > 0 && (
            <button
              className={`btn btn-sm ${colorFilter === 'blue' ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setColorFilter('blue')}
              style={{ padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
            >
              🔵 Partial ({stats.blueCount}{!isMobile && `/${stats.bluePct}%`})
            </button>
          )}
          <button
            className={`btn btn-sm ${colorFilter === 'orange' ? 'badge-orange' : 'btn-secondary'}`}
            style={colorFilter === 'orange' ? { background: '#ea580c', color: '#fff', border: 'none', padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' } : { padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
            onClick={() => setColorFilter('orange')}
          >
            🟠 Cabang Lain ({stats.orangeCount}{!isMobile && `/${stats.orangePct}%`})
          </button>
          <button
            className={`btn btn-sm ${colorFilter === 'red' ? 'btn-danger' : 'btn-secondary'}`}
            onClick={() => setColorFilter('red')}
            style={{ padding: '5px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
          >
            🔴 Kosong ({stats.redCount}{!isMobile && `/${stats.redPct}%`})
          </button>
        </div>

        {/* Right: Quick Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', width: isMobile ? '100%' : 'auto' }}>
          {/* View mode toggle on mobile: Cards vs Matrix Table */}
          {isMobile && (
            <div style={{ display: 'inline-flex', background: 'var(--bg-soft)', padding: '2px', borderRadius: '6px', border: '1px solid var(--border)' }}>
              <button
                type="button"
                className={`btn btn-sm ${mobileViewMode === 'cards' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '4px 9px', fontSize: '11.5px', border: 'none', borderRadius: '4px', fontWeight: mobileViewMode === 'cards' ? 800 : 500 }}
                onClick={() => setMobileViewMode('cards')}
              >
                📱 Kartu
              </button>
              <button
                type="button"
                className={`btn btn-sm ${mobileViewMode === 'table' ? 'btn-primary' : 'btn-secondary'}`}
                style={{ padding: '4px 9px', fontSize: '11.5px', border: 'none', borderRadius: '4px', fontWeight: mobileViewMode === 'table' ? 800 : 500 }}
                onClick={() => setMobileViewMode('table')}
              >
                📊 Matriks
              </button>
            </div>
          )}

          <select
            className="search-input"
            style={{ width: isMobile ? 'auto' : 'auto', flex: isMobile ? '1 1 auto' : 'none', padding: '5px 8px', fontSize: '12px', fontWeight: 600, height: '32px' }}
            value={stoStrategy}
            onChange={(e) => setStoStrategy(e.target.value as StoStrategy)}
            title="Pilih Strategi STO: 1 Cabang Lengkap (Single Source) vs Bagi Terdekat (Split Multi-Cabang)"
          >
            <option value="single">📦 1 Cabang Lengkap</option>
            <option value="split">⚡ Bagi Terdekat</option>
          </select>

          <input
            type="text"
            className="search-input"
            style={{ width: isMobile ? '110px' : '140px', flex: isMobile ? '1 1 110px' : 'none', padding: '5px 8px', fontSize: '12px', height: '32px' }}
            placeholder="Cari part..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: isMobile ? '0' : 'auto' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11.5px', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={sortByProximity}
                onChange={(e) => setSortByProximity(e.target.checked)}
              />
              <span>Jarak</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '11.5px', cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <input
                type="checkbox"
                checked={hideZeroBranches}
                onChange={(e) => setHideZeroBranches(e.target.checked)}
              />
              <span>Hide 0</span>
            </label>

            <button
              className="btn btn-secondary btn-sm"
              onClick={handleCopyTable}
              disabled={filteredResults.length === 0}
              style={{
                padding: '4px 8px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                fontWeight: 600,
                fontSize: '11.5px',
                height: '30px',
                color: copied ? 'var(--good)' : undefined,
                borderColor: copied ? 'var(--good-border)' : undefined,
                background: copied ? 'var(--good-soft)' : undefined,
                opacity: filteredResults.length === 0 ? 0.5 : 1,
                cursor: filteredResults.length === 0 ? 'not-allowed' : 'pointer',
              }}
              title={`Salin ke clipboard (Part Number s/d ${originBranch})`}
            >
              {copied ? '✅' : '📋'} {!isMobile && 'Copy'}
            </button>

            <button
              className="btn btn-good btn-sm"
              onClick={handleExportExcel}
              disabled={results.length === 0}
              style={{
                padding: '4px 10px',
                fontWeight: 600,
                fontSize: '11.5px',
                height: '30px',
                opacity: results.length === 0 ? 0.5 : 1,
                cursor: results.length === 0 ? 'not-allowed' : 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              📥 {!isMobile && 'Excel'}
            </button>

            {results.length > 0 && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={onClearResults}
                style={{ padding: '4px 8px', fontSize: '11.5px', height: '30px' }}
                title="Reset data hasil pencarian"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* VIEW MODE: MOBILE CARDS vs PIVOT MATRIX DENGAN FREEZE COLUMNS */}
      {isMobile && mobileViewMode === 'cards' ? (
        <div className="stock-mobile-cards-list" style={{ marginTop: '8px' }}>
          {filteredResults.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '36px 16px',
                color: 'var(--muted)',
                background: 'var(--bg-soft)',
                borderRadius: '8px',
              }}
            >
              <div style={{ fontSize: '28px', marginBottom: '6px' }}>📦</div>
              <div style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)' }}>
                Tidak ada part yang sesuai dengan filter
              </div>
              <div style={{ fontSize: '11.5px', color: 'var(--muted)', marginTop: '2px' }}>
                Coba ubah kata kunci pencarian atau reset filter warna
              </div>
            </div>
          ) : (
            paginatedResults.map((item, idx) => {
              const stoRec = getStoRecommendation(item)
              const originQty = item.branchQuantities[originBranch] || 0
              const rowNum = item._origIndex !== undefined ? item._origIndex + 1 : idx + 1
              const itemKey = item.actualMaterial || item.material || String(idx)
              const isExpanded = !!expandedBranchItems[itemKey]

              // Cabang-cabang lain yang memiliki stok > 0
              const otherBranchesWithStock = visibleOtherBranches
                .map((b) => ({ code: b, qty: item.branchQuantities[b] || 0 }))
                .filter((b) => b.qty > 0)

              return (
                <div key={itemKey + idx} className="stock-mobile-card">
                  {/* Header: No, Part Number, Substitute & Status Badge */}
                  <div className="stock-mobile-card-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 700 }}>
                        #{rowNum}
                      </span>
                      <span className="stock-mobile-pn">
                        {item.actualMaterial || item.material}
                      </span>
                      {item.isSubstitute && (
                        <span className="badge badge-amber" style={{ fontSize: '9.5px', padding: '1px 5px' }}>
                          ITC {item.substituteOriginalQuery}
                        </span>
                      )}
                    </div>

                    {/* Status Badge */}
                    <div>
                      {stoRec ? (
                        stoRec.text === 'Full' || stoRec.text === 'Ready' ? (
                          <span
                            className="badge badge-green"
                            style={{
                              fontSize: '11.5px',
                              padding: '2px 8px',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                              background: 'rgba(16, 185, 129, 0.18)',
                              color: '#10b981',
                              border: '1px solid rgba(16, 185, 129, 0.4)',
                            }}
                          >
                            🟢 Full
                          </span>
                        ) : stoRec.text.startsWith('Kosong') ? (
                          <span
                            className="badge badge-red"
                            style={{
                              fontSize: '11.5px',
                              padding: '2px 8px',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            🔴 Kosong
                          </span>
                        ) : (
                          <span
                            className="badge badge-orange"
                            style={{
                              fontSize: '11.5px',
                              padding: '2px 8px',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            ⚡ {stoRec.text}
                          </span>
                        )
                      ) : null}
                    </div>
                  </div>

                  {/* Description */}
                  <div className="stock-mobile-desc">
                    {item.description || '-'}
                  </div>

                  {/* 2-Column Meta Grid: Butuh vs Stok Cabang Asal */}
                  <div className="stock-mobile-meta-grid">
                    <div className="stock-mobile-meta-item">
                      <span className="stock-mobile-meta-label">Kebutuhan:</span>
                      <span className="stock-mobile-meta-value">
                        <span className={`qty-pill qty-pill-${item.statusColor}`}>
                          {item.requestedQty !== undefined ? item.requestedQty : '1'}
                        </span>
                        <span style={{ fontSize: '11px', color: 'var(--muted)', fontWeight: 600 }}>
                          {item.uom || 'PC'}
                        </span>
                      </span>
                    </div>

                    <div className="stock-mobile-meta-item">
                      <span className="stock-mobile-meta-label">Stok {originBranch} (Lokal):</span>
                      <span
                        className="stock-mobile-meta-value"
                        style={{
                          color: originQty >= (item.requestedQty || 1) ? '#10b981' : originQty > 0 ? '#ea580c' : '#ef4444',
                          fontFamily: 'var(--font-mono)',
                        }}
                      >
                        {originQty > 0 ? `🟢 ${originQty}` : '🔴 0'} {item.uom || 'PC'}
                      </span>
                    </div>
                  </div>

                  {/* Banner Rekomendasi Sourcing STO jika lokal kurang tapi ada di cabang lain */}
                  {originQty < (item.requestedQty || 1) && item.totalNationalQty > 0 && (
                    <div
                      style={{
                        fontSize: '11.5px',
                        padding: '6px 9px',
                        borderRadius: '6px',
                        background: 'rgba(234, 88, 12, 0.08)',
                        border: '1px solid rgba(234, 88, 12, 0.25)',
                        color: 'var(--text)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '6px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>
                        ⚡ <b>Sumber STO:</b> {stoRec.text}
                      </span>
                      <span style={{ fontSize: '10.5px', color: 'var(--muted)' }}>
                        Total Se-IW: <b>{item.totalNationalQty} pcs</b>
                      </span>
                    </div>
                  )}

                  {/* Rincian Cabang-Cabang Lain (Expandable) */}
                  {otherBranchesWithStock.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => toggleExpandBranch(itemKey)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '3px 0',
                          fontSize: '11px',
                          fontWeight: 700,
                          color: 'var(--accent)',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                        }}
                      >
                        <span>{isExpanded ? '▲ Sembunyikan' : '▼ Rincian Stok Cabang Lain'} ({otherBranchesWithStock.length} cabang tersedia)</span>
                      </button>

                      {isExpanded && (
                        <div className="stock-mobile-branches-drawer">
                          {otherBranchesWithStock.map((b) => {
                            const bLocs = (item.locations || []).filter(
                              (l) => (l.plant || '').toUpperCase() === b.code.toUpperCase()
                            )
                            const bLocTip = bLocs.length > 0
                              ? bLocs.map((l) => `Rak ${l.storageBin || '—'}: ${l.qty}`).join(', ')
                              : ''

                            return (
                              <span
                                key={b.code}
                                className="stock-mobile-branch-chip"
                                style={{
                                  background: 'rgba(234, 88, 12, 0.12)',
                                  color: '#ea580c',
                                  border: '1px solid rgba(234, 88, 12, 0.3)',
                                }}
                                title={bLocTip}
                              >
                                🏢 {b.code}: {b.qty} {item.uom || 'PC'} {bLocTip ? `(${bLocTip})` : ''}
                              </span>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      ) : (
        /* VIEW MODE: PIVOT MATRIX DENGAN FREEZE COLUMNS */
        <div className="sticky-table-container">
          <table className="data-table" style={{ borderCollapse: 'separate', borderSpacing: 0 }}>
          <thead>
            <tr>
              <th
                className="freeze-col-1"
                style={{ width: '38px', textAlign: 'center', padding: '8px 4px', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => handleSort('no')}
                title="Klik untuk mengurutkan Nomor Urut"
              >
                No {renderSortIndicator('no')}
              </th>
              <th
                className="freeze-col-2 freeze-divider"
                style={{ minWidth: '130px', padding: '8px 10px', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => handleSort('material')}
                title="Klik untuk mengurutkan Part Number"
              >
                Part Number {renderSortIndicator('material')}
              </th>
              <th
                style={{ minWidth: '160px', padding: '8px 10px', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => handleSort('description')}
                title="Klik untuk mengurutkan Deskripsi"
              >
                Deskripsi {renderSortIndicator('description')}
              </th>
              <th
                style={{ width: '48px', minWidth: '44px', textAlign: 'center', padding: '8px 4px', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => handleSort('uom')}
                title="Klik untuk mengurutkan UoM"
              >
                UoM {renderSortIndicator('uom')}
              </th>
              <th
                style={{ textAlign: 'center', width: '52px', minWidth: '46px', padding: '8px 4px', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => handleSort('needed')}
                title="Klik untuk mengurutkan Kebutuhan"
              >
                Butuh {renderSortIndicator('needed')}
              </th>
              <th
                style={{ minWidth: '120px', textAlign: 'center', padding: '8px 6px', cursor: 'pointer', userSelect: 'none' }}
                onClick={() => handleSort('keterangan')}
                title="Klik untuk mengurutkan Keterangan / Status"
              >
                Keterangan {renderSortIndicator('keterangan')}
              </th>

              {/* Kolom Cabang Tujuan (e.g. PLB) */}
              <th
                style={{
                  textAlign: 'center',
                  minWidth: '52px',
                  background: 'var(--accent-soft)',
                  padding: '8px 4px',
                  cursor: 'pointer',
                  userSelect: 'none',
                }}
                onClick={() => handleSort(originBranch)}
                title={`Klik untuk mengurutkan stok ${originBranch} (Cabang Basis)`}
              >
                <span style={{ fontWeight: 800, color: 'var(--accent)', fontSize: '12px' }}>
                  {originBranch}
                </span>
                {renderSortIndicator(originBranch)}
              </th>

              {/* Kolom Cabang-Cabang Lain (Clean Header tanpa KM) */}
              {visibleOtherBranches.map((b) => {
                const distance = getBranchesSortedByDistance(originBranch, [b])[0]?.distanceKm || 0

                return (
                  <th
                    key={b}
                    style={{
                      textAlign: 'center',
                      minWidth: '50px',
                      padding: '8px 4px',
                      cursor: 'pointer',
                      userSelect: 'none',
                    }}
                    onClick={() => handleSort(b)}
                    title={`Klik untuk mengurutkan stok ${b} (~${distance} km)`}
                  >
                    <span style={{ fontWeight: 800, color: 'var(--text)', fontSize: '12px' }}>
                      {b}
                    </span>
                    {renderSortIndicator(b)}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {filteredResults.length === 0 ? (
              <tr>
                <td
                  colSpan={6 + visibleBranchColumns.length}
                  style={{
                    textAlign: 'center',
                    padding: '36px 16px',
                    color: 'var(--muted)',
                    background: 'var(--panel)',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '28px' }}>📦</span>
                    <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text)' }}>
                      Tidak ada part yang sesuai dengan filter
                    </span>
                    <span style={{ fontSize: '11.5px', color: 'var(--faint)' }}>
                      Coba ubah kata kunci pencarian atau reset filter warna
                    </span>
                  </div>
                </td>
              </tr>
            ) : (
              paginatedResults.map((item, idx) => {
                const isReady = item.totalNationalQty > 0
                const stoRec = getStoRecommendation(item)
                const rowNum = item._origIndex !== undefined ? item._origIndex + 1 : idx + 1

                  return (
                    <tr key={idx}>
                      <td className="freeze-col-1" style={{ color: 'var(--muted)', textAlign: 'center', padding: '5px 4px', fontSize: '12px' }}>
                        {rowNum}
                      </td>

                      {/* Part Number */}
                      <td className="freeze-col-2 freeze-divider" style={{ padding: '5px 8px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', alignItems: 'flex-start' }}>
                          <span className="part-badge">
                            {item.actualMaterial || item.material}
                          </span>
                          {item.isSubstitute && (
                            <span className="badge badge-amber" style={{ fontSize: '9.5px', padding: '1px 4px' }}>
                              ITC {item.substituteOriginalQuery}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Deskripsi */}
                      <td style={{ padding: '5px 8px' }}>
                        <span style={{ fontWeight: 500, fontSize: '12.5px', lineHeight: 1.3 }}>{item.description}</span>
                      </td>

                      {/* UoM (Pill berformat jelas) */}
                      <td style={{ textAlign: 'center', padding: '5px 4px' }}>
                        <span className="uom-pill">
                          {item.uom || 'PC'}
                        </span>
                      </td>

                      {/* Qty Butuh (Container kecil dengan 4 warna indikasi status) */}
                      <td style={{ textAlign: 'center', padding: '5px 4px' }}>
                        <span
                          className={`qty-pill qty-pill-${item.statusColor}`}
                          title={`${item.statusLabel}${item.requestedQty !== undefined ? ` • Kebutuhan: ${item.requestedQty}` : ''}`}
                        >
                          {item.requestedQty !== undefined ? item.requestedQty : '—'}
                        </span>
                      </td>

                      {/* Keterangan (Hijau jika Full) */}
                      <td style={{ textAlign: 'center', padding: '5px 6px' }}>
                        {stoRec ? (
                          stoRec.text === 'Full' || stoRec.text === 'Ready' ? (
                            <span
                              className="badge badge-green"
                              style={{
                                fontSize: '11.5px',
                                padding: '2px 8px',
                                fontFamily: 'var(--font-mono)',
                                fontWeight: 800,
                                whiteSpace: 'nowrap',
                                background: 'rgba(16, 185, 129, 0.18)',
                                color: '#10b981',
                                border: '1px solid rgba(16, 185, 129, 0.4)',
                              }}
                              title={stoRec.altText}
                            >
                              🟢 Full
                            </span>
                          ) : stoRec.text.startsWith('Kosong') ? (
                            <span
                              className="badge badge-red"
                              style={{
                                fontSize: '11.5px',
                                padding: '2px 8px',
                                fontFamily: 'var(--font-mono)',
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              🔴 Kosong
                            </span>
                          ) : (
                            <span
                              className="badge badge-orange"
                              style={{
                                fontSize: '11.5px',
                                padding: '2px 8px',
                                fontFamily: 'var(--font-mono)',
                                fontWeight: 700,
                                whiteSpace: 'nowrap',
                              }}
                              title={`${stoRec.text}${stoRec.altText ? ` • Alternatif (${stoRec.altText})` : ''}`}
                            >
                              ⚡ {stoRec.text}
                            </span>
                          )
                        ) : (
                          <span style={{ color: 'var(--faint)' }}>—</span>
                        )}
                      </td>

                      {/* Cabang Tujuan (e.g. PLB) - Tanpa Garis Biru Vertikal */}
                      {(() => {
                        const originQty = item.branchQuantities[originBranch] || 0
                        const hasOriginStock = originQty > 0
                        const originLocs = (item.locations || []).filter(
                          (l) => (l.plant || '').toUpperCase() === originBranch.toUpperCase()
                        )
                        const originTooltip = originLocs.length > 0
                          ? `Stok ${originBranch}: ${originQty} ${item.uom || 'PC'}\n` +
                            originLocs
                              .map(
                                (l) =>
                                  `📍 Rak: ${l.storageBin || '—'} (SLoc: ${l.storageLocation || '—'}) = ${l.qty} ${l.uom || 'PC'}${l.aging ? ` [Aging: ${l.aging}]` : ''}`
                              )
                              .join('\n')
                          : `Stok ${originBranch}: ${originQty} ${item.uom || 'PC'}`

                        return (
                          <td
                            className="origin-branch-cell"
                            style={{
                              textAlign: 'center',
                              padding: '4px 3px',
                            }}
                            title={originTooltip}
                          >
                            <span
                              className={`stock-pill ${hasOriginStock ? 'has-stock' : 'zero-stock'}`}
                            >
                              {originQty}
                            </span>
                          </td>
                        )
                      })()}

                      {/* Kolom Cabang Lainnya */}
                      {visibleOtherBranches.map((branch) => {
                        const qty = item.branchQuantities[branch] || 0
                        const hasBranchStock = qty > 0
                        const bLocs = (item.locations || []).filter(
                          (l) => (l.plant || '').toUpperCase() === branch.toUpperCase()
                        )
                        const bTooltip = bLocs.length > 0
                          ? `Stok ${branch}: ${qty} ${item.uom || 'PC'}\n` +
                            bLocs
                              .map(
                                (l) =>
                                  `📍 Rak: ${l.storageBin || '—'} (SLoc: ${l.storageLocation || '—'}) = ${l.qty} ${l.uom || 'PC'}${l.aging ? ` [Aging: ${l.aging}]` : ''}`
                              )
                              .join('\n')
                          : `Stok ${branch}: ${qty} ${item.uom || 'PC'}`

                        return (
                          <td
                            key={branch}
                            style={{
                              textAlign: 'center',
                              padding: '4px 3px',
                            }}
                            title={bTooltip}
                          >
                            <span
                              className={`stock-pill ${hasBranchStock ? 'has-stock' : 'zero-stock'}`}
                            >
                              {qty}
                            </span>
                          </td>
                        )
                      })}
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      )}

        {/* Pagination & Safe Row Limit Controls */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: '8px',
            paddingTop: '6px',
            borderTop: '1px solid var(--border)',
            flexWrap: 'wrap',
            gap: '8px',
            fontSize: '12px',
          }}
        >
          {/* Info Jumlah */}
          <div style={{ color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span>
              Menampilkan{' '}
              <strong style={{ color: 'var(--text)' }}>
                {filteredResults.length === 0
                  ? 0
                  : `${pageSize === 0 ? 1 : (currentPage - 1) * pageSize + 1}–${pageSize === 0 ? filteredResults.length : Math.min(currentPage * pageSize, filteredResults.length)}`}
              </strong>{' '}
              dari <strong style={{ color: 'var(--text)' }}>{filteredResults.length}</strong> part
            </span>
            {filteredResults.length < results.length && (
              <span style={{ fontSize: '11px', color: 'var(--faint)' }}>
                (difilter dari {results.length} total)
              </span>
            )}
          </div>

          {/* Controls: Page Size & Navigasi */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', color: 'var(--muted)', fontSize: '11.5px' }}>
              <span>Baris:</span>
              <select
                className="select"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setCurrentPage(1)
                }}
                style={{ height: '26px', padding: '1px 6px', fontSize: '11.5px', borderRadius: '4px' }}
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={0}>Semua ({filteredResults.length})</option>
              </select>
            </div>

            {totalPages > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage(1)}
                  style={{ padding: '3px 7px', fontSize: '11px' }}
                  title="Halaman Pertama"
                >
                  ⏮
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  style={{ padding: '3px 8px', fontSize: '11px', fontWeight: 700 }}
                  title="Halaman Sebelumnya"
                >
                  ◀
                </button>
                <span style={{ padding: '0 6px', fontWeight: 700, fontSize: '11.5px', color: 'var(--text)' }}>
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  style={{ padding: '3px 8px', fontSize: '11px', fontWeight: 700 }}
                  title="Halaman Berikutnya"
                >
                  ▶
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  style={{ padding: '3px 7px', fontSize: '11px' }}
                  title="Halaman Terakhir"
                >
                  ⏭
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
  )
}
