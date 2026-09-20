import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { BranchSummary, SearchResultItem, SearchQueryItem } from '../../types/stock'
import { getAllBranchSummaries, searchStockBatch, saveMultipleBranchesStock } from '../../services/stockDb'
import { parseSmartInput, isUnitMetadataRow } from '../../utils/stockNormalizer'
import { SERVICEOPS_BRANCHES } from '../../data/branches'
import { BatchSearch } from './BatchSearch'
import { StockResults } from './StockResults'
import { StockUploader } from './StockUploader'
import { useIsMobile } from '../../utils/useIsMobile'
import './stock.css'

interface NationalStockViewProps {
  defaultOriginBranch?: string
  initialSearchQuery?: string
  autoExecuteOnMount?: boolean
  forcedSubTab?: 'checker' | 'database'
  hideSubTabSwitcher?: boolean
}

export const NationalStockView: React.FC<NationalStockViewProps> = ({
  defaultOriginBranch = 'PLB',
  initialSearchQuery = '',
  autoExecuteOnMount = false,
  forcedSubTab,
  hideSubTabSwitcher = false,
}) => {
  const isMobile = useIsMobile(768)
  const [activeSubTab, setActiveSubTab] = useState<'checker' | 'database'>('checker')
  const currentTab = forcedSubTab || activeSubTab
  const [branches, setBranches] = useState<BranchSummary[]>([])
  const [originBranch, setOriginBranch] = useState<string>(defaultOriginBranch)
  const [lastSearchItems, setLastSearchItems] = useState<SearchQueryItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([])
  const executedInitialRef = useRef(false)

  // Update originBranch jika prop defaultOriginBranch berubah
  useEffect(() => {
    if (defaultOriginBranch) {
      setOriginBranch((prev) => (prev !== defaultOriginBranch ? defaultOriginBranch : prev))
    }
  }, [defaultOriginBranch])

  // Muat ringkasan cabang dari IndexedDB & Auto-seed jika database masih kosong (hanya 1x saat mount)
  const seededRef = useRef(false)
  useEffect(() => {
    if (seededRef.current) return
    seededRef.current = true

    const init = async () => {
      try {
        const data = await getAllBranchSummaries()
        if (data.length < 5) {
          try {
            const response = await fetch('/sample_serviceops_branches.json')
            if (response.ok) {
              const branchDataList = await response.json()
              await saveMultipleBranchesStock(branchDataList)
              const updated = await getAllBranchSummaries()
              setBranches(updated)
              return
            }
          } catch (e) {
            console.warn('Auto-seed ServiceOps branches skipped:', e)
          }
        }
        setBranches(data)
      } catch (err) {
        console.error('Failed to load branches:', err)
      }
    }

    init()
  }, [])

  const refreshBranches = useCallback(async () => {
    try {
      const data = await getAllBranchSummaries()
      setBranches(data)
    } catch (err) {
      console.error('Failed to refresh branches:', err)
    }
  }, [])

  // Pastikan daftar kode cabang selalu terisi minimal 12 cabang resmi ServiceOps
  const activeBranchCodes = useMemo(() => {
    if (branches && branches.length > 0) return branches.map((b) => b.plant)
    return SERVICEOPS_BRANCHES.map((b) => b.code)
  }, [branches])

  // Eksekusi Pencarian
  const handleExecuteSearch = useCallback(async (items: SearchQueryItem[]) => {
    // Filter item metadata unit (Model, Serial No, Component Hours, dll.)
    const validItems = items.filter((it) => !isUnitMetadataRow(it.partNumber, it.description))
    if (validItems.length === 0) {
      alert('Daftar yang dimasukkan hanya berisi informasi Unit / Model / Serial No, tidak ada Part Number suku cadang.')
      return
    }
    setLastSearchItems(validItems)
    setIsSearching(true)

    try {
      const results = await searchStockBatch(validItems, activeBranchCodes, originBranch)
      setSearchResults(results)
    } catch (err) {
      console.error('Error executing search:', err)
      alert('Terjadi kesalahan saat mencari stok: ' + err)
    } finally {
      setIsSearching(false)
    }
  }, [activeBranchCodes, originBranch])

  const searchFnRef = useRef(handleExecuteSearch)
  searchFnRef.current = handleExecuteSearch

  // Jalankan pencarian otomatis jika dipicu dari prop initialSearchQuery (misal dari tombol Shortage Sourcing)
  useEffect(() => {
    if (initialSearchQuery && autoExecuteOnMount && !executedInitialRef.current) {
      executedInitialRef.current = true
      const parsed = parseSmartInput(initialSearchQuery)
      if (parsed.items.length > 0) {
        searchFnRef.current(parsed.items)
      }
    }
  }, [initialSearchQuery, autoExecuteOnMount])

  // Ganti Cabang Asal (Origin Branch)
  const handleChangeOriginBranch = async (newBranch: string) => {
    setOriginBranch(newBranch)
    if (lastSearchItems.length > 0) {
      setIsSearching(true)
      try {
        const results = await searchStockBatch(lastSearchItems, activeBranchCodes, newBranch)
        setSearchResults(results)
      } catch (err) {
        console.error('Error re-calculating search by origin branch:', err)
      } finally {
        setIsSearching(false)
      }
    }
  }

  const effectiveBranchCount = branches.length > 0 ? branches.length : 12

  return (
    <div className="stock-container">
      {/* Sub-Navigasi Terpadu: Cek Stok vs Kelola Database Stok (Sembunyikan jika dikontrol dari halaman Sourcing) */}
      {!hideSubTabSwitcher && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '16px',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div
            style={{
              display: isMobile ? 'flex' : 'inline-flex',
              width: isMobile ? '100%' : 'auto',
              background: 'var(--bg-soft)',
              padding: '3px',
              borderRadius: '8px',
              border: '1px solid var(--border)',
              gap: '3px',
            }}
          >
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setActiveSubTab('checker')}
              style={{
                flex: isMobile ? 1 : 'initial',
                padding: '7px 12px',
                fontSize: isMobile ? '12px' : '12.5px',
                fontWeight: 600,
                background: currentTab === 'checker' ? 'var(--panel)' : 'transparent',
                color: currentTab === 'checker' ? 'var(--accent)' : 'var(--muted)',
                border: 'none',
                borderRadius: '6px',
                boxShadow: currentTab === 'checker' ? 'var(--shadow-xs)' : 'none',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              🔎 Cek Stok
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setActiveSubTab('database')}
              style={{
                flex: isMobile ? 1 : 'initial',
                padding: '7px 12px',
                fontSize: isMobile ? '12px' : '12.5px',
                fontWeight: 600,
                background: currentTab === 'database' ? 'var(--panel)' : 'transparent',
                color: currentTab === 'database' ? 'var(--accent)' : 'var(--muted)',
                border: 'none',
                borderRadius: '6px',
                boxShadow: currentTab === 'database' ? 'var(--shadow-xs)' : 'none',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              🏢 Database ({effectiveBranchCount})
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11.5px', color: 'var(--muted)' }}>
            <span>Terhubung ke {effectiveBranchCount} Cabang Nasional</span>
          </div>
        </div>
      )}

      {/* SUB-TAB 1: FORM SEARCH & HASIL MATRIKS */}
      {currentTab === 'checker' && (
        <div>
          <BatchSearch
            onExecuteSearch={handleExecuteSearch}
            isSearching={isSearching}
            branchCount={effectiveBranchCount}
            initialText={initialSearchQuery}
          />

          <StockResults
            results={searchResults}
            activeBranches={activeBranchCodes}
            originBranch={originBranch}
            onChangeOriginBranch={handleChangeOriginBranch}
            onClearResults={() => setSearchResults([])}
          />
        </div>
      )}

      {/* SUB-TAB 2: UPLOAD & KELOLA DATA STOK CABANG */}
      {currentTab === 'database' && (
        <StockUploader
          branches={branches}
          onRefreshBranches={refreshBranches}
        />
      )}
    </div>
  )
}
