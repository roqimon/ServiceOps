import { REALTIME_RECONNECTED_EVENT, STOCK_SNAPSHOTS_CHANGED_EVENT } from '../../db'
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import type { BranchSummary, SearchResultItem, SearchQueryItem } from '../../types/stock'
import { searchStockBatch } from '../../services/stockDb'
import { synchronizeStockSnapshotsFromServer } from '../../services/stockSnapshotSync'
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
  canEdit?: boolean
  canClearAll?: boolean
}

export const NationalStockView: React.FC<NationalStockViewProps> = ({
  defaultOriginBranch = 'PLB',
  initialSearchQuery = '',
  autoExecuteOnMount = false,
  forcedSubTab,
  hideSubTabSwitcher = false,
  canEdit = true,
  canClearAll = false,
}) => {
  const isMobile = useIsMobile(768)
  const [activeSubTab, setActiveSubTab] = useState<'checker' | 'database'>('checker')
  const currentTab = forcedSubTab || activeSubTab
  const [branches, setBranches] = useState<BranchSummary[]>([])
  const [originBranch, setOriginBranch] = useState<string>(defaultOriginBranch)
  const [lastSearchItems, setLastSearchItems] = useState<SearchQueryItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<SearchResultItem[]>([])
  const [snapshotSyncStatus, setSnapshotSyncStatus] = useState<'loading' | 'online' | 'offline' | 'stale' | 'cache-error'>('loading')
  const [snapshotSyncError, setSnapshotSyncError] = useState('')
  const [missingOnServerPlants, setMissingOnServerPlants] = useState<string[]>([])
  const executedInitialRef = useRef(false)
  const lastSearchRef = useRef<SearchQueryItem[]>([])
  const searchSequence = useRef(0)

  // Update originBranch jika prop defaultOriginBranch berubah
  useEffect(() => {
    if (defaultOriginBranch) {
      setOriginBranch((prev) => (prev !== defaultOriginBranch ? defaultOriginBranch : prev))
    }
  }, [defaultOriginBranch])

  const refreshBranches = useCallback(async () => {
    setSnapshotSyncStatus('loading')
    const result = await synchronizeStockSnapshotsFromServer()
    setBranches(result.summaries)
    setSnapshotSyncStatus(result.status)
    setSnapshotSyncError(result.error || '')
    setMissingOnServerPlants(result.missingOnServerPlants || [])
    return result
  }, [])

  // Pastikan daftar kode cabang selalu terisi minimal 12 cabang resmi ServiceOps
  const activeBranchCodes = useMemo(() => {
    if (branches && branches.length > 0) return branches.map((b) => b.plant)
    return SERVICEOPS_BRANCHES.map((b) => b.code)
  }, [branches])

  // Eksekusi Pencarian
  const handleExecuteSearch = useCallback(async (items: SearchQueryItem[], plants?: string[]) => {
    // Filter item metadata unit (Model, Serial No, Component Hours, dll.)
    const validItems = items.filter((it) => !isUnitMetadataRow(it.partNumber, it.description))
    if (validItems.length === 0) {
      alert('Daftar yang dimasukkan hanya berisi informasi Unit / Model / Serial No, tidak ada Part Number suku cadang.')
      return
    }
    const request = ++searchSequence.current
    lastSearchRef.current = validItems
    setLastSearchItems(validItems)
    setIsSearching(true)

    try {
      const refreshed = !plants && snapshotSyncStatus === 'loading' ? await refreshBranches() : null
      const codes = plants?.length ? plants : refreshed?.summaries.length ? refreshed.summaries.map(branch => branch.plant) : activeBranchCodes
      const results = await searchStockBatch(validItems, codes, originBranch)
      if (request === searchSequence.current) setSearchResults(results)
    } catch (err) {
      console.error('Error executing search:', err)
      alert('Terjadi kesalahan saat mencari stok: ' + err)
    } finally {
      if (request === searchSequence.current) setIsSearching(false)
    }
  }, [activeBranchCodes, originBranch, refreshBranches, snapshotSyncStatus])

  const searchFnRef = useRef(handleExecuteSearch)
  searchFnRef.current = handleExecuteSearch

  useEffect(() => {
    void refreshBranches()
    let active = true
    const onReconnectOrFocus = () => {
      void refreshBranches().then(result => {
        if (active && result.status === 'online' && lastSearchRef.current.length) {
          const plants = result.summaries.map(branch => branch.plant)
          void searchFnRef.current(lastSearchRef.current, plants)
        }
      })
    }
    window.addEventListener('focus', onReconnectOrFocus)
    window.addEventListener('online', onReconnectOrFocus)
    window.addEventListener(REALTIME_RECONNECTED_EVENT, onReconnectOrFocus)
    window.addEventListener(STOCK_SNAPSHOTS_CHANGED_EVENT, onReconnectOrFocus)
    return () => {
      active = false
      window.removeEventListener('focus', onReconnectOrFocus)
      window.removeEventListener('online', onReconnectOrFocus)
      window.removeEventListener(REALTIME_RECONNECTED_EVENT, onReconnectOrFocus)
      window.removeEventListener(STOCK_SNAPSHOTS_CHANGED_EVENT, onReconnectOrFocus)
    }
  }, [refreshBranches])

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
      const request = ++searchSequence.current
      setIsSearching(true)
      try {
        const results = await searchStockBatch(lastSearchItems, activeBranchCodes, newBranch)
        if (request === searchSequence.current) setSearchResults(results)
      } catch (err) {
        console.error('Error re-calculating search by origin branch:', err)
      } finally {
        if (request === searchSequence.current) setIsSearching(false)
      }
    }
  }

  const effectiveBranchCount = branches.length > 0 ? branches.length : 12
  const serverBranchCount = branches.filter((branch) => !branch.isLocalOnlySnapshot).length
  const localOnlyCount = branches.filter((branch) => branch.isLocalOnlySnapshot).length

  return (
    <div className="stock-container">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap', marginBottom: '10px' }}>
        <span style={{ fontSize: '11.5px', color: 'var(--muted)' }}>
          {snapshotSyncStatus === 'loading'
            ? 'Memeriksa snapshot stok bersama…'
            : snapshotSyncStatus === 'offline'
              ? `Server stok tidak dapat dibaca; menampilkan cache lokal${snapshotSyncError ? `: ${snapshotSyncError}` : '.'}`
              : snapshotSyncStatus === 'cache-error'
                ? `Server stok dapat dibaca, tetapi cache lokal gagal diselaraskan${snapshotSyncError ? `: ${snapshotSyncError}` : '.'}`
              : snapshotSyncStatus === 'stale'
              ? `Cache dipertahankan; ${missingOnServerPlants.join(', ')} tidak memiliki snapshot aktif atau penanda penghapusan server yang lebih baru.`
              : `Server menyimpan ${serverBranchCount} snapshot cabang.`}
        </span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => { void refreshBranches() }}
          disabled={snapshotSyncStatus === 'loading'}
          title="Muat ulang manifest dan snapshot stok dari server"
        >
          ↻ Perbarui data
        </button>
      </div>
      {snapshotSyncStatus === 'online' && localOnlyCount > 0 && (
        <div style={{ marginBottom: '12px', padding: '9px 11px', border: '1px solid rgba(180, 83, 9, 0.35)', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text)', fontSize: '12px' }}>
          {localOnlyCount} snapshot lama hanya ada di cache perangkat ini dan belum tersimpan di server. Datanya dipertahankan di perangkat ini; unggah ulang file yang benar untuk membagikannya.
        </div>
      )}
      {snapshotSyncStatus === 'offline' && (
        <div style={{ marginBottom: '12px', padding: '9px 11px', border: '1px solid rgba(180, 83, 9, 0.35)', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text)', fontSize: '12px' }}>
          Data yang terlihat berasal dari cache dan mungkin sudah usang. Upload atau penghapusan tetap memerlukan konfirmasi server.
        </div>
      )}
      {snapshotSyncStatus === 'cache-error' && (
        <div style={{ marginBottom: '12px', padding: '9px 11px', border: '1px solid rgba(180, 83, 9, 0.35)', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text)', fontSize: '12px' }}>
          Server bisa dibaca, tetapi cache perangkat gagal diperbarui. Data cache sebelumnya dipertahankan; coba muat ulang atau periksa ruang penyimpanan browser.{snapshotSyncError ? ` Detail: ${snapshotSyncError}` : ''}
        </div>
      )}
      {snapshotSyncStatus === 'stale' && (
        <div style={{ marginBottom: '12px', padding: '9px 11px', border: '1px solid rgba(180, 83, 9, 0.35)', borderRadius: '8px', background: 'rgba(245, 158, 11, 0.08)', color: 'var(--text)', fontSize: '12px' }}>
          Snapshot {missingOnServerPlants.join(', ')} masih disimpan di cache karena manifest server tidak membuktikan penghapusan yang lebih baru. Periksa konfigurasi atau data server sebelum menghapus cache ini.
        </div>
      )}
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
          originBranch={originBranch}
          canEdit={canEdit}
          canClearAll={canClearAll}
        />
      )}
    </div>
  )
}
