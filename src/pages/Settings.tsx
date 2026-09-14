import { useState, useEffect, useRef, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { useTheme } from '../theme'
import type { Mechanic } from '../types'
import {
  exportDBJson,
  importDBJson,
  parseBackupFile,
  getEmergencySnapshot,
  rollbackEmergencySnapshot,
  setEditorPin,
  type BackupPreviewSummary,
  fetchBackupList,
  createManualCheckpoint,
  restoreFromServerBackup,
  type BackupEntry,
} from '../db'
import { Modal } from '../ui/Modal'
import { PaginationBar } from '../ui/PaginationBar'
import { notify, copyText, saveWorkbook } from '../export'
import { IconSun, IconMoon, IconCopy, IconDownload, IconMessageSquare } from '../ui/Icons'
import { FeedbackViewContent } from '../ui'
import { cleanZoneName } from '../rules'
import { fetchBranchRecords, updateBranchPin, createBranch, deleteBranch, type BranchRecord } from '../supabase'
import { safeGetItem, safeSetItem } from '../utils/storage'
import {
  getClientFonnteToken,
  setClientFonnteToken,
  getDirectFonnteStatus,
  sendDirectFonnteMessage,
  type FonnteDeviceStatus,
} from '../fonnteClient'

type SettingsTab = 'backup' | 'whatsapp' | 'security' | 'wifi' | 'theme' | 'feedback'

export interface WaBotStatusResponse {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected'
  qrDataUrl: string | null
  connectedPhone: string | null
  historyCount: number
  lastActivity: string | null
}

export interface WaHistoryItem {
  id: string
  timestamp: string
  recipientPhone: string
  text: string
  status: 'sent' | 'failed'
  error?: string
  taskTitle?: string
}

export interface WaAlertConfig {
  enabled: boolean
  sendTime: string
  testMode: boolean
  testPhone: string
}

export interface WaAlertSettings {
  overdue: WaAlertConfig
  h7: WaAlertConfig
  h30: WaAlertConfig
  warranty30: WaAlertConfig
  mom: WaAlertConfig
}

const DEFAULT_ALERT_SETTINGS: WaAlertSettings = {
  overdue: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '0821-8968-2825' },
  h7: { enabled: true, sendTime: '08:30', testMode: false, testPhone: '0821-8968-2825' },
  h30: { enabled: true, sendTime: '09:00', testMode: false, testPhone: '0821-8968-2825' },
  warranty30: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '0821-8968-2825' },
  mom: { enabled: true, sendTime: '08:00', testMode: false, testPhone: '0821-8968-2825' },
}

const ALERT_CATEGORIES_META = [
  {
    key: 'overdue' as const,
    name: 'Service Overdue (Jatuh Tempo)',
    badgeColor: '#ef4444',
    badgeBg: 'rgba(239, 68, 68, 0.12)',
    badgeBorder: 'rgba(239, 68, 68, 0.3)',
    icon: '🔴',
    description: 'Peringatan otomatis untuk unit alat yang servis berkala (PS1, PS2, PS3, FGC) sudah melewati tanggal jatuh tempo.',
    targetRecipient: 'Customer / PIC Unit',
    defaultTime: '08:00',
  },
  {
    key: 'h7' as const,
    name: 'Service H-7 (Mendekati Jadwal)',
    badgeColor: '#f59e0b',
    badgeBg: 'rgba(245, 158, 11, 0.12)',
    badgeBorder: 'rgba(245, 158, 11, 0.3)',
    icon: '🟡',
    description: 'Pengingat awal 7 hari sebelum tanggal servis berkala jatuh tempo agar customer dan tim cabang siap.',
    targetRecipient: 'Customer / PIC Unit',
    defaultTime: '08:30',
  },
  {
    key: 'h30' as const,
    name: 'Service H-30 (Perencanaan Bulanan)',
    badgeColor: '#10b981',
    badgeBg: 'rgba(16, 185, 129, 0.12)',
    badgeBorder: 'rgba(16, 185, 129, 0.3)',
    icon: '🟢',
    description: 'Perencanaan servis 30 hari ke depan untuk alokasi pengadaan suku cadang resmi dan jadwal mekanik.',
    targetRecipient: 'PIC Service Cabang / Customer',
    defaultTime: '09:00',
  },
  {
    key: 'warranty30' as const,
    name: 'Garansi Unit H-30 (Masa Garansi Berakhir)',
    badgeColor: '#3b82f6',
    badgeBg: 'rgba(59, 130, 246, 0.12)',
    badgeBorder: 'rgba(59, 130, 246, 0.3)',
    icon: '🔵',
    description: 'Peringatan 30 hari sebelum masa garansi unit berakhir agar customer dapat menjadwalkan inspeksi akhir.',
    targetRecipient: 'Customer / Owner Unit',
    defaultTime: '08:00',
  },
  {
    key: 'mom' as const,
    name: 'MOM Action Items (Tindak Lanjut Rapat)',
    badgeColor: '#8b5cf6',
    badgeBg: 'rgba(139, 92, 246, 0.12)',
    badgeBorder: 'rgba(139, 92, 246, 0.3)',
    icon: '📋',
    description: 'Pengingat notulen rapat (MOM) yang berstatus Open langsung ke nomor WhatsApp PIC mekanik terkait.',
    targetRecipient: 'Mekanik / PIC yang Ditugaskan',
    defaultTime: '08:00',
  },
]

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES_5 = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55']

export function formatTime24(isoString?: string | null): string {
  if (!isoString) return '-'
  const d = new Date(isoString)
  if (isNaN(d.getTime())) return isoString
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

// ============================================================================
// Inline SVG Icons khusus untuk kemewahan & ketajaman visual
// ============================================================================
function IconShield({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  )
}

function IconWhatsApp({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  )
}

function IconKey({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m11 12 8.5-8.5" />
      <path d="M16 7l2.5 2.5" />
      <path d="M18.5 4.5L21 7" />
    </svg>
  )
}

function IconSmartphone({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
      <path d="M12 18h.01" />
    </svg>
  )
}

function IconPalette({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </svg>
  )
}

function IconZap({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
    </svg>
  )
}

function IconRefresh({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </svg>
  )
}

function IconUpload({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  )
}

function IconEye({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function IconEyeOff({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
      <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </svg>
  )
}

function IconCheck({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function IconUndo({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
    </svg>
  )
}

function formatBytes(bytes?: number): string {
  if (!bytes) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`
}

function formatDailyDate(name: string): string {
  const m = name.match(/ServiceOps_Daily_(\d{4}-\d{2}-\d{2})/)
  if (m) {
    const [y, mo, d] = m[1].split('-').map(Number)
    const date = new Date(y, mo - 1, d)
    return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return name
}

function formatIntradayTime(name: string, mtime?: string): string {
  const m = name.match(/checkpoint_\d{4}-\d{2}-\d{2}_(\d{2})-(\d{2})(?:-(\d{2}))?/)
  if (m) {
    return `${m[1]}:${m[2]}${m[3] ? `:${m[3]}` : ''}`
  }
  if (mtime) {
    return new Date(mtime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
  return name
}

export default function Settings() {
  const { db } = useApp()
  const { canEdit, isHost, login, logout, isSuperAdmin, currentBranch } = useAuth()
  const { theme, setTheme } = useTheme()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab') as SettingsTab | null
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (tabParam && ['whatsapp', 'wifi', 'theme', 'feedback', 'security', 'backup'].includes(tabParam)) {
      return tabParam
    }
    return 'whatsapp'
  })

  useEffect(() => {
    if (tabParam && ['whatsapp', 'wifi', 'theme', 'feedback', 'security', 'backup'].includes(tabParam)) {
      setActiveTab(tabParam)
    }
  }, [tabParam])

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab)
    setSearchParams({ tab })
  }

  // Bot WhatsApp MOM State
  const [waStatusData, setWaStatusData] = useState<WaBotStatusResponse>({
    status: 'disconnected',
    qrDataUrl: null,
    connectedPhone: null,
    historyCount: 0,
    lastActivity: null,
  })
  const [waHistory, setWaHistory] = useState<WaHistoryItem[]>([])
  const [waPage, setWaPage] = useState(1)
  const [waPageSize, setWaPageSize] = useState<number | 'all'>(25)

  const paginatedWaHistory = useMemo(() => {
    if (waPageSize === 'all') return waHistory
    const total = Math.max(1, Math.ceil(waHistory.length / waPageSize))
    const vPage = Math.min(waPage, total)
    const start = (vPage - 1) * waPageSize
    return waHistory.slice(start, start + waPageSize)
  }, [waHistory, waPage, waPageSize])
  const [waLoading, setWaLoading] = useState(false)
  const [waSendingTest, setWaSendingTest] = useState(false)
  const [waTestPhone, setWaTestPhone] = useState('0821-8968-2825')
  const [selectedEmpName, setSelectedEmpName] = useState<string>('Rohim')
  const [showEmpSuggestions, setShowEmpSuggestions] = useState(false)
  const empInputRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (empInputRef.current && !empInputRef.current.contains(e.target as Node)) {
        setShowEmpSuggestions(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Autocomplete karyawan: cari berdasarkan nama atau nomor HP
  const filteredEmployees = useMemo(() => {
    const q = waTestPhone.trim().toLowerCase()
    const all = (db.mechanics || []).filter((m) => m && m.name)
    if (!q) return all.slice(0, 10)
    const qClean = q.replace(/[^0-9]/g, '')
    return all.filter((m) => {
      const nameMatch = m.name.toLowerCase().includes(q)
      const phoneMatch = m.phone
        ? (qClean ? m.phone.replace(/[^0-9]/g, '').includes(qClean) : false) || m.phone.toLowerCase().includes(q)
        : false
      const roleMatch = m.role ? m.role.toLowerCase().includes(q) : false
      return nameMatch || phoneMatch || roleMatch
    }).slice(0, 10)
  }, [db.mechanics, waTestPhone])

  const handleSelectEmployee = (m: Mechanic) => {
    if (m.phone) {
      setWaTestPhone(m.phone)
    } else {
      setWaTestPhone(m.name)
      notify(`Perhatian: ${m.name} belum memiliki nomor HP di Master Data Karyawan.`, 'err')
    }
    setSelectedEmpName(m.name)
    setShowEmpSuggestions(false)
  }

  const [waTestText, setWaTestText] = useState(
    'Halo Mas Rohim\n\nIni adalah pesan uji coba dari Bot WhatsApp Lokal ServiceOps.\nBot berjalan otomatis di laptop saat jam kerja (08:00 - 17:00).'
  )
  const [waFeedback, setWaFeedback] = useState<{ type: 'ok' | 'err'; message: string } | null>(null)
  const [fonnteToken, setFonnteToken] = useState<string>(() => getClientFonnteToken())
  const [fonnteStatus, setFonnteStatus] = useState<FonnteDeviceStatus | null>(null)
  const [fonnteLoading, setFonnteLoading] = useState(false)

  const fetchFonnteStatus = async (tok?: string) => {
    setFonnteLoading(true)
    try {
      const res = await getDirectFonnteStatus(tok || fonnteToken)
      setFonnteStatus(res)
    } catch {
      // non-fatal
    } finally {
      setFonnteLoading(false)
    }
  }

  const fetchWaStatus = async () => {
    try {
      const res = await fetch(`/api/wa/status?branch=${encodeURIComponent(currentBranch)}`)
      if (res.ok) {
        const data: WaBotStatusResponse = await res.json()
        setWaStatusData(data)
      }
    } catch {
      // non-fatal
    }
  }

  const fetchWaHistory = async () => {
    try {
      const res = await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`)
      if (res.ok) {
        const data = await res.json()
        if (data.ok && Array.isArray(data.history)) {
          setWaHistory(data.history)
        }
      }
    } catch {
      // non-fatal
    }
  }

  const [alertSettings, setAlertSettings] = useState<WaAlertSettings>(DEFAULT_ALERT_SETTINGS)
  const [savingAlertSettings, setSavingAlertSettings] = useState(false)
  const [dispatchingAlerts, setDispatchingAlerts] = useState<string | null>(null)

  const fetchAlertSettings = async () => {
    try {
      const res = await fetch(`/api/wa/alert-settings?branch=${encodeURIComponent(currentBranch)}`)
      if (res.ok) {
        const data = await res.json()
        if (data.ok && data.settings) {
          setAlertSettings({ ...DEFAULT_ALERT_SETTINGS, ...data.settings })
          localStorage.setItem(`serviceops_alert_settings_${currentBranch}`, JSON.stringify(data.settings))
          return
        }
      }
    } catch {}
    try {
      const saved = localStorage.getItem(`serviceops_alert_settings_${currentBranch}`)
      if (saved) setAlertSettings({ ...DEFAULT_ALERT_SETTINGS, ...JSON.parse(saved) })
    } catch {}
  }

  const handleSaveAlertSettings = async () => {
    setSavingAlertSettings(true)
    setWaFeedback(null)
    try {
      localStorage.setItem(`serviceops_alert_settings_${currentBranch}`, JSON.stringify(alertSettings))
      const res = await fetch(`/api/wa/alert-settings?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch: currentBranch, settings: alertSettings }),
      })
      if (res.ok) {
        setWaFeedback({ type: 'ok', message: '✅ Pengaturan jadwal alert WhatsApp otomatis berhasil disimpan.' })
      } else {
        setWaFeedback({ type: 'ok', message: '✅ Pengaturan alert disimpan di browser.' })
      }
    } catch {
      setWaFeedback({ type: 'ok', message: '✅ Pengaturan alert disimpan di browser.' })
    } finally {
      setSavingAlertSettings(false)
    }
  }

  const handleDispatchCategory = async (catKey: keyof WaAlertSettings | 'all') => {
    setDispatchingAlerts(catKey)
    setWaFeedback(null)
    try {
      const targetPhone = alertSettings[catKey === 'all' ? 'overdue' : catKey]?.testPhone || '0821-8968-2825'
      const types = catKey === 'all' ? ['overdue', 'h7', 'h30', 'warranty30', 'mom'] : [catKey]

      const res = await fetch('/api/wa/alert-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch: currentBranch,
          testPhone: targetPhone,
          types,
        }),
      })
      const data = await res.json()
      if (data.ok) {
        setWaFeedback({
          type: 'ok',
          message: `✅ Berhasil memicu ${data.sent || 1} alert ${catKey === 'all' ? 'semua kategori' : catKey} ke ${targetPhone}! Silakan periksa WhatsApp.`,
        })
        fetchWaHistory()
      } else {
        setWaFeedback({ type: 'err', message: `❌ Gagal memicu alert: ${data.error || 'Terjadi kesalahan'}` })
      }
    } catch (err: any) {
      setWaFeedback({ type: 'err', message: `❌ Kesalahan: ${err?.message || err}` })
    } finally {
      setDispatchingAlerts(null)
    }
  }

  const handleClearHistory = async () => {
    if (!confirm('Apakah Anda yakin ingin menghapus semua log riwayat pesan WhatsApp hari ini?')) return
    try {
      await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'DELETE',
      })
      setWaHistory([])
      setWaFeedback({ type: 'ok', message: '✅ Riwayat pesan WhatsApp berhasil dibersihkan.' })
    } catch {
      setWaHistory([])
      setWaFeedback({ type: 'ok', message: '✅ Riwayat tampilan berhasil dibersihkan.' })
    }
  }

  useEffect(() => {
    fetchFonnteStatus()
    fetchWaStatus()
    fetchWaHistory()
    fetchAlertSettings()
    if (activeTab === 'whatsapp') {
      const timer = setInterval(() => {
        fetchFonnteStatus()
        fetchWaStatus()
      }, 5000)
      return () => clearInterval(timer)
    }
  }, [activeTab, currentBranch])

  const handleWaConnect = async () => {
    setWaLoading(true)
    setWaFeedback(null)
    try {
      const res = await fetch(`/api/wa/connect?branch=${encodeURIComponent(currentBranch)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: currentBranch }) })
      const data = await res.json()
      if (data.ok) {
        setWaFeedback({ type: 'ok', message: 'Memulai sesi WhatsApp... Silakan tunggu QR Code muncul.' })
        await fetchWaStatus()
      } else {
        setWaFeedback({ type: 'err', message: data.message || 'Gagal memulai koneksi WhatsApp.' })
      }
    } catch (err: any) {
      setWaFeedback({ type: 'err', message: err?.message || 'Gagal menghubungi server lokal.' })
    } finally {
      setWaLoading(false)
    }
  }

  const handleWaDisconnect = async () => {
    if (!confirm('Apakah Anda yakin ingin memutuskan sesi WhatsApp di laptop ini? Anda harus scan QR ulang jika ingin menghubungkan kembali.')) return
    setWaLoading(true)
    setWaFeedback(null)
    try {
      const res = await fetch(`/api/wa/disconnect?branch=${encodeURIComponent(currentBranch)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ branch: currentBranch }) })
      const data = await res.json()
      if (data.ok) {
        setWaFeedback({ type: 'ok', message: 'Sesi WhatsApp berhasil diputuskan.' })
        await fetchWaStatus()
        await fetchWaHistory()
      } else {
        setWaFeedback({ type: 'err', message: data.message || 'Gagal memutuskan sesi WhatsApp.' })
      }
    } catch (err: any) {
      setWaFeedback({ type: 'err', message: err?.message || 'Gagal memutuskan sesi WhatsApp.' })
    } finally {
      setWaLoading(false)
    }
  }

  const handleWaSendTest = async () => {
    if (!waTestPhone.trim()) {
      setWaFeedback({ type: 'err', message: 'Silakan masukkan nomor HP tujuan atau nama karyawan.' })
      return
    }

    // Resolusi otomatis jika user mengetik nama karyawan langsung tanpa klik dropdown
    let targetPhone = waTestPhone.trim()
    const matchedEmp = db.mechanics.find(
      (m) => m.name.toLowerCase() === targetPhone.toLowerCase() || (m.phone && m.phone === targetPhone)
    )
    if (matchedEmp) {
      if (!matchedEmp.phone) {
        setWaFeedback({ type: 'err', message: `Karyawan ${matchedEmp.name} belum memiliki nomor HP di Master Data.` })
        return
      }
      targetPhone = matchedEmp.phone
    }

    setWaSendingTest(true)
    setWaFeedback(null)
    try {
      // 1. Jika Fonnte terhubung, kirim langsung via Cloud API (berjalan langsung di browser / Vercel)
      if (fonnteStatus?.device_status === 'connect') {
        const fRes = await sendDirectFonnteMessage(targetPhone, waTestText, fonnteToken)
        if (fRes.ok) {
          setWaFeedback({
            type: 'ok',
            message: `✅ Pesan berhasil dikirim via Fonnte Cloud ke ${selectedEmpName ? `${selectedEmpName} (${targetPhone})` : targetPhone}! Silakan periksa WhatsApp penerima.`,
          })
          fetchFonnteStatus()
          fetchWaHistory()
          return
        }
      }

      // 2. Fallback: Router server lokal / Baileys
      const res = await fetch('/api/wa/send-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branch: currentBranch,
          phone: targetPhone,
          text: waTestText,
          taskTitle: selectedEmpName ? `Pesan Uji Coba (${selectedEmpName})` : 'Pesan Uji Coba',
        }),
      })
      const data = await res.json()
      if (data.ok) {
        setWaFeedback({
          type: 'ok',
          message: `✅ Pesan berhasil dikirim ke ${selectedEmpName ? `${selectedEmpName} (${targetPhone})` : targetPhone}! Silakan periksa WhatsApp penerima.`,
        })
        fetchWaHistory()
      } else {
        setWaFeedback({ type: 'err', message: `❌ Gagal kirim: ${data.error || 'Terjadi kesalahan'}` })
      }
    } catch (err: any) {
      setWaFeedback({ type: 'err', message: `❌ Kesalahan jaringan: ${err?.message || err}` })
    } finally {
      setWaSendingTest(false)
    }
  }

  // Auto-Backup & Rolling Checkpoints State
  const [backupData, setBackupData] = useState<{ daily: BackupEntry[]; intraday: BackupEntry[] }>({ daily: [], intraday: [] })
  const [loadingBackups, setLoadingBackups] = useState(false)
  const [creatingCheckpoint, setCreatingCheckpoint] = useState(false)
  const [serverRestoreModal, setServerRestoreModal] = useState<{ entry: BackupEntry; type: 'daily' | 'intraday' } | null>(null)

  // Manual File Restore State
  const [pendingFileRestore, setPendingFileRestore] = useState<{ rawJson: string; fileName: string; summary: BackupPreviewSummary } | null>(null)
  const [emergencySnapshot, setEmergencySnapshot] = useState<{ timestamp: string } | null>(() => getEmergencySnapshot())

  // Security / PIN State (PIN default 1993, sepenuhnya dirahasiakan tanpa bocor)
  const [newPinInput, setNewPinInput] = useState('')
  const [confirmPinInput, setConfirmPinInput] = useState('')
  const [showNewPin, setShowNewPin] = useState(false)
  const [pinEntry, setPinEntry] = useState('')
  const [pinError, setPinError] = useState('')
  const [showNumpad, setShowNumpad] = useState(false)

  // WiFi / Host Info & Cloud Server Target
  const isCurrentCloud = typeof window !== 'undefined' && (
    window.location.hostname.includes('vercel.app') ||
    (window.location.protocol === 'https:' && !window.location.hostname.includes('localhost') && !window.location.hostname.includes('127.0.0.1'))
  )
  const [serverTarget, setServerTarget] = useState<'local' | 'cloud'>(() => {
    if (isCurrentCloud) return 'cloud'
    return (safeGetItem('serviceops:wifi_server_target', 'local') as 'local' | 'cloud') || 'local'
  })
  const [hostIp, setHostIp] = useState<string>('')
  const [copiedUrl, setCopiedUrl] = useState(false)

  const loadBackups = async () => {
    setLoadingBackups(true)
    try {
      const res = await fetchBackupList()
      if (res.ok) {
        setBackupData({ daily: res.daily, intraday: res.intraday })
      }
    } finally {
      setLoadingBackups(false)
    }
  }

  useEffect(() => {
    loadBackups()

    fetch('/api/db-meta')
      .then((r) => r.json())
      .then((data) => {
        if (data?.hostIp && data.hostIp !== '127.0.0.1') {
          setHostIp(data.hostIp)
        } else if (window.location.hostname && window.location.hostname !== 'localhost') {
          setHostIp(window.location.hostname)
        } else {
          setHostIp('10.133.20.96')
        }
      })
      .catch(() => {
        setHostIp(window.location.hostname || '10.133.20.96')
      })
  }, [])

  const handleManualCheckpoint = async () => {
    setCreatingCheckpoint(true)
    try {
      const res = await createManualCheckpoint()
      if (res.ok) {
        notify('⚡ Checkpoint snapshot baru berhasil dibuat!')
        await loadBackups()
      } else {
        notify(res.message || 'Gagal membuat checkpoint', 'err')
      }
    } finally {
      setCreatingCheckpoint(false)
    }
  }

  const handleExecuteServerRestore = async () => {
    if (!serverRestoreModal) return
    const { type, entry } = serverRestoreModal
    const res = await restoreFromServerBackup(type, entry.name)
    if (res.ok) {
      setEmergencySnapshot(getEmergencySnapshot())
      setServerRestoreModal(null)
      await loadBackups()
      notify(`✓ Database berhasil dipulihkan dari ${type === 'daily' ? 'Backup Harian' : 'Checkpoint'}!`)
    } else {
      notify(res.error || 'Gagal memulihkan database', 'err')
    }
  }

  // Export Full Backup JSON
  const handleExportFullBackup = () => {
    try {
      const json = exportDBJson()
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const dateStr = new Date().toISOString().slice(0, 10)
      a.download = `ServiceOps_FullBackup_${dateStr}.json`
      a.click()
      URL.revokeObjectURL(url)
      notify('💾 Export Full Backup (.json) berhasil diunduh!')
    } catch (e) {
      notify(`Export backup gagal: ${e instanceof Error ? e.message : String(e)}`, 'err')
    }
  }

  // Pilih file backup JSON dari komputer
  const handleSelectBackupFile = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const text = String(reader.result)
      const res = parseBackupFile(text)
      if (!res.ok || !res.summary) {
        notify(res.error || 'Format file backup tidak valid', 'err')
        return
      }
      setPendingFileRestore({
        rawJson: text,
        fileName: file.name,
        summary: res.summary,
      })
    }
    reader.readAsText(file)
  }

  // Konfirmasi & eksekusi Restore File Manual
  const handleConfirmFileRestore = () => {
    if (!pendingFileRestore) return
    const res = importDBJson(pendingFileRestore.rawJson)
    if (res.ok) {
      setEmergencySnapshot(getEmergencySnapshot())
      setPendingFileRestore(null)
      loadBackups()
      notify('✓ Database berhasil dipulihkan dari file JSON!')
    } else {
      notify(res.error || 'Gagal memulihkan database', 'err')
    }
  }

  // Urungkan restore jika keliru
  const handleRollbackSnapshot = () => {
    if (confirm('Kembalikan database ke kondisi cadangan darurat sebelum restore terakhir?')) {
      const res = rollbackEmergencySnapshot()
      if (res.ok) {
        setEmergencySnapshot(null)
        loadBackups()
        notify('✓ Berhasil mengembalikan database ke kondisi sebelum restore (Undo)')
      } else {
        notify(res.error || 'Gagal mengembalikan cadangan darurat', 'err')
      }
    }
  }

  // Export Excel 7 Sheet
  const handleExportAllData = async () => {
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.utils.book_new()

      const addSheet = (name: string, headers: string[], rows: string[][]) => {
        const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
        XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31) || 'Sheet1')
      }

      addSheet('Customers', ['Kode', 'Nama Customer', 'Lokasi', 'Kontak'], db.customers.map((c) => [
        c.code ?? '', c.name, cleanZoneName(c.location || c.areaZone) || c.location || '', c.contact ?? '',
      ]))

      addSheet('Units', ['Serial Number', 'Model Unit', 'Family', 'Customer ID', 'Delivery Date', 'HM', 'Lokasi', 'Zona'], db.units.map((u) => [
        u.serial, u.model, u.productFamily ?? '', u.customerId ?? '', u.deliveryDate ?? '', String(u.hm ?? ''), u.location ?? '', u.areaZone ?? '',
      ]))

      addSheet('Service Plans', ['Unit ID', 'Job', 'Basis', 'Planned Date', 'Status', 'Part Status', 'Mekanik IDs', 'Lokasi', 'Zona'], db.servicePlans.map((p) => [
        p.unitId ?? '', p.job ?? '', p.basis ?? '', p.plannedDate ?? '', p.status ?? '', p.partStatus ?? '', (p.mechanicIds ?? []).join(', '), p.location ?? '', p.areaZone ?? '',
      ]))

      addSheet('Karyawan', ['ID', 'Nama Karyawan', 'Bagian / Jabatan', 'No HP', 'Status Aktif'], db.mechanics.map((m) => [
        m.id, m.name, m.role || m.specialty || '', m.phone || '', m.active ? 'Aktif' : 'Non-aktif',
      ]))

      saveWorkbook(XLSX, wb, 'ServiceOps_Export_SemuaData.xlsx')
      notify('Export Excel berhasil diunduh (Semua Sheet)')
    } catch (e) {
      notify(`Export gagal: ${e instanceof Error ? e.message : String(e)}`, 'err')
    }
  }

  // Update PIN Editor (PIN default 1993, tanpa membocorkan PIN lama)
  const handleSavePin = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPinInput.trim() || newPinInput.length < 4) {
      notify('PIN baru minimal harus 4 digit angka', 'err')
      return
    }
    if (newPinInput !== confirmPinInput) {
      notify('Konfirmasi PIN baru tidak cocok', 'err')
      return
    }
    setEditorPin(newPinInput.trim())
    setNewPinInput('')
    setConfirmPinInput('')
    notify('✓ PIN Editor berhasil diperbarui dengan aman!')
  }

  // Login PIN
  const handlePinLogin = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!pinEntry) {
      setPinError('Silakan masukkan PIN')
      return
    }
    const res = login(pinEntry)
    if (res.ok) {
      notify('Berhasil masuk sebagai Editor!')
      setPinEntry('')
      setPinError('')
      setShowNumpad(false)
    } else {
      setPinError(res.error || 'PIN salah')
      setPinEntry('')
    }
  }

  const handleKeypadPress = (val: string) => {
    setPinError('')
    if (val === 'CLEAR') {
      setPinEntry('')
    } else if (val === 'BACK') {
      setPinEntry((p) => p.slice(0, -1))
    } else {
      if (pinEntry.length < 8) {
        setPinEntry((p) => p + val)
      }
    }
  }

  const displayIp = hostIp || (typeof window !== 'undefined' && window.location.hostname && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1' ? window.location.hostname : '10.133.20.96')
  const port = typeof window !== 'undefined' && window.location.port ? window.location.port : '5174'
  const localUrl = `http://${displayIp}:${port}/`
  const cloudUrl = isCurrentCloud && typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://service-ops-ten.vercel.app/'
  const fullUrl = serverTarget === 'cloud' ? cloudUrl : localUrl
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(fullUrl)}`

  const handleCopyUrl = () => {
    copyText(fullUrl, serverTarget === 'cloud' ? 'Link URL Cloud (Vercel) berhasil disalin!' : 'Link URL WiFi Kantor (Localhost) berhasil disalin ke clipboard!')
    setCopiedUrl(true)
    setTimeout(() => setCopiedUrl(false), 2200)
  }

  // Branch & Access Rights Management State (Khusus Super User roqimon/HO)
  const [branchRecords, setBranchRecords] = useState<BranchRecord[]>([])
  const [loadingBranches, setLoadingBranches] = useState(false)
  const [branchSearch, setBranchSearch] = useState('')
  const [revealedPins, setRevealedPins] = useState<Record<string, boolean>>({})
  const [editPinModal, setEditPinModal] = useState<{ branch: BranchRecord; newPin: string } | null>(null)
  const [createBranchModal, setCreateBranchModal] = useState<{ open: boolean; code: string; name: string; region: string; pin: string }>({
    open: false,
    code: '',
    name: '',
    region: '',
    pin: '1993',
  })

  const loadBranches = async () => {
    if (!isSuperAdmin) return
    setLoadingBranches(true)
    try {
      const list = await fetchBranchRecords()
      setBranchRecords(list)
    } finally {
      setLoadingBranches(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'security' && isSuperAdmin) {
      loadBranches()
    }
  }, [activeTab, isSuperAdmin])

  // Redirect non-SU jika membuka tab security
  useEffect(() => {
    if (!isSuperAdmin && activeTab === 'security') {
      setActiveTab('backup')
      setSearchParams({ tab: 'backup' })
    }
  }, [isSuperAdmin, activeTab, setSearchParams])

  const handleUpdateBranchPin = async () => {
    if (!editPinModal) return
    const { branch, newPin } = editPinModal
    if (!newPin.trim() || newPin.trim().length < 4) {
      notify('PIN minimal harus 4 karakter', 'err')
      return
    }
    const res = await updateBranchPin(branch.code, newPin.trim())
    if (res.ok) {
      notify(`✓ PIN Cabang ${branch.code} (${branch.name}) berhasil diperbarui!`)
      setEditPinModal(null)
      await loadBranches()
    } else {
      notify(res.error || 'Gagal mengubah PIN', 'err')
    }
  }

  const handleResetBranchPin = async (b: BranchRecord) => {
    if (!confirm(`Reset PIN untuk ${b.name} (${b.code}) kembali ke sandi standar '1993'?`)) return
    const res = await updateBranchPin(b.code, '1993')
    if (res.ok) {
      notify(`✓ PIN Cabang ${b.code} berhasil di-reset ke 1993`)
      await loadBranches()
    } else {
      notify(res.error || 'Gagal mereset PIN', 'err')
    }
  }

  const handleCreateBranch = async () => {
    const { code, name, region, pin } = createBranchModal
    const c = code.trim().toUpperCase()
    const n = name.trim()
    if (!c || !n) {
      notify('Kode Cabang dan Nama Cabang wajib diisi', 'err')
      return
    }
    const res = await createBranch(c, n, region.trim(), pin.trim() || '1993')
    if (res.ok) {
      notify(`✓ Cabang ${c} (${n}) berhasil ditambahkan!`)
      setCreateBranchModal({ open: false, code: '', name: '', region: '', pin: '1993' })
      await loadBranches()
    } else {
      notify(res.error || 'Gagal menambah cabang', 'err')
    }
  }

  const handleDeleteBranch = async (b: BranchRecord) => {
    if (b.code === 'HO') {
      notify('Cabang Kantor Pusat (HO) tidak boleh dihapus', 'err')
      return
    }
    if (!confirm(`Hapus cabang ${b.name} (${b.code}) dari sistem? Hak akses cabang ini akan dicabut.`)) return
    const res = await deleteBranch(b.code)
    if (res.ok) {
      notify(`✓ Cabang ${b.code} berhasil dihapus dari sistem`)
      await loadBranches()
    } else {
      notify(res.error || 'Gagal menghapus cabang', 'err')
    }
  }

  const filteredBranchRecords = useMemo(() => {
    const q = branchSearch.trim().toLowerCase()
    if (!q) return branchRecords
    return branchRecords.filter(
      (b) => b.code.toLowerCase().includes(q) || b.name.toLowerCase().includes(q) || b.region.toLowerCase().includes(q)
    )
  }, [branchRecords, branchSearch])

  // Navigasi Tab: Urutan disesuaikan dengan frekuensi penggunaan (Backup di paling bawah)
  const menuTabs = useMemo(() => {
    const base: { id: SettingsTab; title: string; desc: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = [
      { id: 'whatsapp', title: 'WhatsApps', desc: `Bot WA (${currentBranch})`, icon: IconWhatsApp },
      { id: 'wifi', title: 'Koneksi HP & WiFi', desc: 'QR barcode & akses LAN', icon: IconSmartphone },
      { id: 'theme', title: 'Tema Tampilan', desc: 'Mode terang & gelap', icon: IconPalette },
      { id: 'feedback', title: 'Kotak Saran & Bug', desc: 'Ide saran & lapor kendala', icon: IconMessageSquare },
    ]
    if (isSuperAdmin) {
      base.push({ id: 'security', title: 'Hak Akses & PIN', desc: 'Tracking PIN seluruh cabang', icon: IconKey })
    }
    // Backup & Database ditaruh paling bawah karena jarang digunakan
    base.push({ id: 'backup', title: 'Backup & Database', desc: 'Snapshot & arsip data', icon: IconShield })
    return base
  }, [isSuperAdmin, currentBranch])

  const isPinFormValid = newPinInput.length >= 4 && newPinInput === confirmPinInput

  return (
    <div className="settings-page">
      {/* TOPBAR ELEGAN & KONSISTEN DENGAN HALAMAN LAIN */}
      <header className="topbar">
        <div>
          <h1>
            Pengaturan <span className="sub">/ System Preferences</span>
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              padding: '4px 12px',
              borderRadius: 20,
              fontWeight: 700,
              background: 'rgba(16, 185, 129, 0.12)',
              color: '#10b981',
              border: '1px solid rgba(16, 185, 129, 0.28)',
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#10b981' }} />
            Auto-Backup Aktif
          </span>

          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              padding: '4px 12px',
              borderRadius: 20,
              fontWeight: 700,
              background: canEdit ? 'rgba(37, 99, 235, 0.12)' : 'rgba(234, 179, 8, 0.12)',
              color: canEdit ? 'var(--accent)' : '#eab308',
              border: canEdit ? '1px solid var(--accent-border)' : '1px solid rgba(234, 179, 8, 0.3)',
            }}
          >
            {canEdit ? '👑 Mode Editor' : '🔒 Mode Lihat'}
          </span>
        </div>
      </header>

      {/* DUA KOLOM: SIDEBAR NAVIGASI KOKOH & AREA KONTEN UTAMA */}
      <div className="settings-container">
        {/* SIDEBAR NAVIGASI — FIXED WIDTH 260PX DENGAN ACTIVE PILL INDIKATOR */}
        <aside className="settings-sidebar">
          {menuTabs.map((t) => {
            const active = activeTab === t.id
            const IconComp = t.icon
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => handleSelectTab(t.id)}
                className={`settings-nav-btn${active ? ' active' : ''}`}
              >
                <div className="settings-nav-icon-wrap">
                  <IconComp size={18} />
                </div>
                <div className="settings-nav-content" style={{ width: '100%' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <span className="settings-nav-title">{t.title}</span>
                    {t.id === 'whatsapp' && (
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 750,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background:
                            waStatusData.status === 'connected'
                              ? 'rgba(34, 197, 94, 0.15)'
                              : waStatusData.status === 'qr'
                                ? 'rgba(234, 179, 8, 0.15)'
                                : 'rgba(148, 163, 184, 0.15)',
                          color:
                            waStatusData.status === 'connected'
                              ? '#10b981'
                              : waStatusData.status === 'qr'
                                ? '#eab308'
                                : 'var(--muted)',
                        }}
                      >
                        {waStatusData.status === 'connected' ? 'Aktif' : waStatusData.status === 'qr' ? 'QR' : 'Off'}
                      </span>
                    )}
                  </div>
                  <span className="settings-nav-desc">{t.desc}</span>
                </div>
              </button>
            )
          })}
        </aside>

        {/* AREA KONTEN KANAN */}
        <main className="settings-body">
          {/* ========================================================================= */}
          {/* TAB 1: BACKUP & DATABASE (PREMIUM REFINED) */}
          {/* ========================================================================= */}
          {activeTab === 'backup' && (
            <>
              {/* HERO STATUS BANNER */}
              <section className="settings-hero-card">
                <div className="settings-hero-header">
                  <div className="settings-hero-info">
                    <div className="settings-hero-icon">
                      <IconShield size={22} />
                    </div>
                    <div>
                      <h2 className="settings-hero-title">Perlindungan Data Otomatis &amp; Anti-Bloat Aktif</h2>
                      <p className="settings-hero-subtitle">
                        Maksimal 50 hari arsip riwayat harian dan 10 checkpoint rolling (mulai 08:00, tiap 1 jam) tersimpan secara lossless.
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        fontSize: 11,
                        padding: '3px 10px',
                        borderRadius: 12,
                        fontWeight: 750,
                        background: 'rgba(16, 185, 129, 0.15)',
                        color: '#10b981',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                      }}
                    >
                      Lossless JSON Snapshot
                    </span>
                  </div>
                </div>

                {/* 4 KPI STATUS BOX */}
                <div className="settings-kpi-grid">
                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: 'var(--accent)' }}>
                      {backupData.daily.length} <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>/ 50</span>
                    </span>
                    <span className="settings-kpi-label">📦 Arsip Harian Tersimpan</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: '#10b981' }}>
                      {backupData.intraday.length} <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>/ 10</span>
                    </span>
                    <span className="settings-kpi-label">⏱️ Rolling Hari Ini (Tiap 1 Jam)</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num">
                      {db.servicePlans.length} <span style={{ fontSize: 13, color: 'var(--muted)', fontWeight: 600 }}>Plan</span>
                    </span>
                    <span className="settings-kpi-label">📊 Database Aktif ({db.units.length} Unit)</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: '#6366f1' }}>
                      Otomatis
                    </span>
                    <span className="settings-kpi-label">🛡️ Rotasi &amp; Purge Aman</span>
                  </div>
                </div>
              </section>

              {/* ACTION TOOLBAR KOKOH (MIN-WIDTH TETAP SUPAYA TIDAK BERGESER) */}
              <div className="settings-toolbar-wrap">
                <div className="settings-toolbar-left">
                  {canEdit && (
                    <button
                      type="button"
                      className="btn primary small"
                      onClick={handleManualCheckpoint}
                      disabled={creatingCheckpoint}
                      style={{ minWidth: 200 }}
                      title="Simpan kondisi data saat ini ke daftar checkpoint rolling"
                    >
                      <IconZap size={14} className={creatingCheckpoint ? 'settings-spin' : ''} />
                      <span>{creatingCheckpoint ? 'Menyimpan Snapshot...' : 'Buat Checkpoint Sekarang'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn small"
                    onClick={handleExportFullBackup}
                    style={{ minWidth: 155 }}
                    title="Unduh file cadangan lengkap (.json) ke komputer"
                  >
                    <IconDownload size={14} />
                    <span>Export Full Backup</span>
                  </button>

                  {canEdit && (
                    <>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => document.getElementById('settings-file-restore-input')?.click()}
                        style={{ minWidth: 155 }}
                        title="Pulihkan database dari file JSON backup"
                      >
                        <IconUpload size={14} />
                        <span>Import File Backup</span>
                      </button>

                      <input
                        id="settings-file-restore-input"
                        type="file"
                        accept=".json"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          if (e.target.files && e.target.files[0]) handleSelectBackupFile(e.target.files[0])
                          e.target.value = ''
                        }}
                      />
                    </>
                  )}

                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={handleExportAllData}
                    style={{ minWidth: 140 }}
                    title="Unduh seluruh tabel master dan plan ke Excel (7 sheet)"
                  >
                    <span>📊</span>
                    <span>Unduh Excel (.xlsx)</span>
                  </button>

                  {canEdit && emergencySnapshot && (
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={handleRollbackSnapshot}
                      style={{ minWidth: 150, color: 'var(--warn)', borderColor: 'var(--warn-border)' }}
                      title="Batalkan proses restore terakhir dan kembalikan ke kondisi sebelumnya"
                    >
                      <IconUndo size={14} />
                      <span>Urungkan Restore</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="btn ghost small"
                  onClick={loadBackups}
                  disabled={loadingBackups}
                  style={{ minWidth: 105 }}
                  title="Segarkan daftar file cadangan dari server lokal"
                >
                  <IconRefresh size={14} className={loadingBackups ? 'settings-spin' : ''} />
                  <span>{loadingBackups ? 'Memuat...' : 'Segarkan'}</span>
                </button>
              </div>

              {/* DUA LIST: CHECKPOINT HARI INI & ARSIP HARIAN */}
              <div className="settings-dual-grid">
                {/* 1. CHECKPOINTS ROLLING HARI INI */}
                <div className="settings-history-card">
                  <div className="settings-history-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 16 }}>⏱️</span>
                      <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>Checkpoint Rolling Hari Ini</strong>
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        padding: '2px 8px',
                        borderRadius: 10,
                        background: 'var(--accent-soft)',
                        color: 'var(--accent)',
                        fontWeight: 750,
                      }}
                    >
                      {backupData.intraday.length} / 10 Slot
                    </span>
                  </div>

                  <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.45 }}>
                    Merekam otomatis mulai jam 08:00 dengan interval 1 jam jika ada perubahan data. Melindungi sesi kerja hari ini.
                  </div>

                  <div className="settings-history-list">
                    {backupData.intraday.length === 0 ? (
                      <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                        Belum ada checkpoint hari ini. Checkpoint dimulai otomatis pukul 08:00 (interval 1 jam), atau klik tombol <strong>Buat Checkpoint Sekarang</strong> di atas untuk snapshot instan.
                      </div>
                    ) : (
                      backupData.intraday.map((entry, idx) => {
                        const timeLabel = formatIntradayTime(entry.name, entry.mtime)
                        return (
                          <div key={entry.name} className="settings-history-row">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontWeight: 750, color: idx === 0 ? 'var(--accent)' : 'var(--text)', fontSize: 12.5 }}>
                                {timeLabel}
                              </span>
                              {idx === 0 && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    background: 'var(--good-soft)',
                                    color: 'var(--good)',
                                    border: '1px solid var(--good-border)',
                                    padding: '1px 6px',
                                    borderRadius: 4,
                                    fontWeight: 750,
                                  }}
                                >
                                  Terbaru
                                </span>
                              )}
                              <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                                • {entry.summary?.plans ?? '?'} plan, {formatBytes(entry.size)}
                              </span>
                            </div>

                            {canEdit && (
                              <button
                                type="button"
                                className="btn ghost small"
                                onClick={() => setServerRestoreModal({ entry, type: 'intraday' })}
                                style={{ padding: '3px 9px', fontSize: 11.5, color: 'var(--accent)', fontWeight: 650 }}
                                title="Pulihkan database ke titik checkpoint ini"
                              >
                                ↺ Pulihkan
                              </button>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>

                {/* 2. ARSIP BACKUP HARIAN */}
                <div className="settings-history-card">
                  <div className="settings-history-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 16 }}>📦</span>
                      <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>Arsip Backup Harian</strong>
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        padding: '2px 8px',
                        borderRadius: 10,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        color: 'var(--text)',
                        fontWeight: 750,
                      }}
                    >
                      {backupData.daily.length} / 50 Hari
                    </span>
                  </div>

                  <div style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.45 }}>
                    1 arsip snapshot per hari secara permanen (hingga 50 hari ke belakang) tanpa membebani kapasitas disk.
                  </div>

                  <div className="settings-history-list">
                    {backupData.daily.length === 0 ? (
                      <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>
                        Belum ada arsip harian tersimpan.
                      </div>
                    ) : (
                      backupData.daily.map((entry, idx) => {
                        const dateLabel = formatDailyDate(entry.name)
                        return (
                          <div key={entry.name} className="settings-history-row">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <span style={{ fontWeight: 700, color: 'var(--text)', fontSize: 12.5 }}>
                                📅 {dateLabel}
                              </span>
                              {idx === 0 && (
                                <span
                                  style={{
                                    fontSize: 10,
                                    background: 'var(--accent-soft)',
                                    color: 'var(--accent)',
                                    border: '1px solid var(--accent-border)',
                                    padding: '1px 6px',
                                    borderRadius: 4,
                                    fontWeight: 750,
                                  }}
                                >
                                  Hari Ini
                                </span>
                              )}
                              <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                                • {entry.summary?.plans ?? '?'} plan, {formatBytes(entry.size)}
                              </span>
                            </div>

                            {canEdit && (
                              <button
                                type="button"
                                className="btn ghost small"
                                onClick={() => setServerRestoreModal({ entry, type: 'daily' })}
                                style={{ padding: '3px 9px', fontSize: 11.5, color: 'var(--accent)', fontWeight: 650 }}
                                title="Pulihkan database ke kondisi tanggal ini"
                              >
                                ↺ Pulihkan
                              </button>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ========================================================================= */}
          {/* TAB: WHATSAPPS (CLEAN & MINIMALIST) */}
          {/* ========================================================================= */}
          {/* ========================================================================= */}
          {/* TAB: WHATSAPPS (FONNTE CLOUD & BAILEYS) */}
          {/* ========================================================================= */}
          {activeTab === 'whatsapp' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* HERO BANNER CARD - FONNTE CLOUD FIRST */}
              <section className="settings-hero-card">
                <div className="settings-hero-header">
                  <div className="settings-hero-info">
                    <div
                      className="settings-hero-icon"
                      style={{
                        background:
                          fonnteStatus?.device_status === 'connect' || waStatusData.status === 'connected'
                            ? 'linear-gradient(135deg, #10b981 0%, #059669 100%)'
                            : 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                        color: '#ffffff',
                      }}
                    >
                      <IconWhatsApp size={22} />
                    </div>
                    <div>
                      <h2 className="settings-hero-title">WhatsApp Gateway</h2>
                      <p className="settings-hero-subtitle">
                        Auto-alert resmi Servis, Garansi, dan MOM. Berjalan via Cloud API (Fonnte) bebas VPS/RDP.
                      </p>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 11.5,
                        padding: '4px 12px',
                        borderRadius: 14,
                        fontWeight: 750,
                        background:
                          fonnteStatus?.device_status === 'connect' || waStatusData.status === 'connected'
                            ? 'rgba(16, 185, 129, 0.15)'
                            : 'rgba(234, 179, 8, 0.15)',
                        color:
                          fonnteStatus?.device_status === 'connect' || waStatusData.status === 'connected'
                            ? '#10b981'
                            : '#eab308',
                        border:
                          fonnteStatus?.device_status === 'connect' || waStatusData.status === 'connected'
                            ? '1px solid rgba(16, 185, 129, 0.3)'
                            : '1px solid rgba(234, 179, 8, 0.3)',
                      }}
                    >
                      {fonnteStatus?.device_status === 'connect'
                        ? `🟢 Cloud Terhubung (+${fonnteStatus.device || 'Online'})`
                        : waStatusData.status === 'connected'
                          ? `🟢 Baileys Terhubung (${waStatusData.connectedPhone})`
                          : '🟡 Perlu Scan QR / Setup'}
                    </span>

                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => {
                        fetchFonnteStatus()
                        fetchWaStatus()
                      }}
                      disabled={fonnteLoading}
                      style={{ fontWeight: 700, fontSize: 11.5, padding: '4px 10px' }}
                    >
                      {fonnteLoading ? '⏳...' : '🔄 Cek Status'}
                    </button>
                  </div>
                </div>

                {/* KPI STATUS GRID */}
                <div className="settings-kpi-grid">
                  <div className="settings-kpi-box">
                    <span
                      className="settings-kpi-num"
                      style={{
                        color: fonnteStatus?.device_status === 'connect' || waStatusData.status === 'connected' ? '#10b981' : 'var(--muted)',
                        fontSize: 15,
                      }}
                    >
                      {fonnteStatus?.device_status === 'connect'
                        ? '🟢 FONNTE CLOUD'
                        : waStatusData.status === 'connected'
                          ? '🟢 BAILEYS LOKAL'
                          : '⚪ TERPUTUS'}
                    </span>
                    <span className="settings-kpi-label">Provider Aktif</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: 'var(--accent)', fontSize: 15 }}>
                      {fonnteStatus?.quota || '1.000'} <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>/ bln</span>
                    </span>
                    <span className="settings-kpi-label">Sisa Kuota Pesan</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: 'var(--text)', fontSize: 13, fontWeight: 750 }}>
                      {waHistory.length} <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>Pesan</span>
                    </span>
                    <span className="settings-kpi-label">Terkirim Hari Ini</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: '#10b981', fontSize: 14, fontWeight: 800 }}>
                      Rp 0 (Free)
                    </span>
                    <span className="settings-kpi-label">Bebas Biaya Server</span>
                  </div>
                </div>
              </section>

              {/* CARD: FONNTE CLOUD CONFIGURATION */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 14, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>☁️ Fonnte Cloud WhatsApp Gateway (Rekomendasi)</span>
                      {fonnteStatus?.device_status === 'connect' && (
                        <span style={{ fontSize: 11, background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>
                          ONLINE
                        </span>
                      )}
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, display: 'block' }}>
                      Kirim alert langsung dari cloud (Vercel) ke WhatsApp tujuan tanpa perlu server Windows atau RDP.
                    </span>
                  </div>
                  <a
                    href="https://md.fonnte.com/"
                    target="_blank"
                    rel="noreferrer"
                    className="btn ghost small"
                    style={{ fontSize: 11.5, fontWeight: 650 }}
                  >
                    Buka Dashboard Fonnte ↗
                  </a>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 300px' }}>
                    <input
                      type="password"
                      className="input"
                      value={fonnteToken}
                      onChange={(e) => setFonnteToken(e.target.value)}
                      placeholder="Masukkan Token Fonnte..."
                      style={{ width: '100%', fontFamily: 'monospace', fontSize: 12.5 }}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn primary small"
                    onClick={() => {
                      setClientFonnteToken(fonnteToken)
                      fetchFonnteStatus(fonnteToken)
                      setWaFeedback({ type: 'ok', message: 'Token Fonnte berhasil disimpan di browser.' })
                    }}
                    style={{ fontWeight: 700 }}
                  >
                    Simpan Token
                  </button>
                </div>
              </div>

              {/* FEEDBACK ALERT */}
              {waFeedback && (
                <div
                  style={{
                    padding: '10px 14px',
                    borderRadius: 8,
                    fontSize: 13,
                    fontWeight: 600,
                    background: waFeedback.type === 'ok' ? 'var(--good-soft)' : 'var(--danger-soft)',
                    color: waFeedback.type === 'ok' ? 'var(--good)' : 'var(--danger)',
                    border: `1px solid ${waFeedback.type === 'ok' ? 'var(--good)' : 'var(--danger)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>{waFeedback.message}</span>
                  <button
                    type="button"
                    onClick={() => setWaFeedback(null)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* ========================================================================= */}
              {/* CARD: KONFIGURASI ALERT OTOMATIS BERDASARKAN KATEGORI */}
              {/* ========================================================================= */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '20px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <strong style={{ fontSize: 15, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>⚡ Pengaturan Alert Otomatis WhatsApp</span>
                      <span style={{ fontSize: 11, background: 'rgba(37, 99, 235, 0.12)', color: 'var(--accent)', padding: '2px 8px', borderRadius: 10, fontWeight: 750 }}>
                        5 Kategori Alert
                      </span>
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, display: 'block' }}>
                      Atur jadwal jam pengiriman harian (Senin–Jumat), mode uji coba pengalihan nomor, dan aktifkan alert per kategori.
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={() => handleDispatchCategory('all')}
                      disabled={dispatchingAlerts !== null}
                      style={{ fontSize: 12, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      title="Kirim 1 sampel alert untuk semua kategori aktif ke nomor pengalihan"
                    >
                      <span>{dispatchingAlerts === 'all' ? '⏳ Mengirim...' : '🚀 Picu Semua Alert Sekarang'}</span>
                    </button>

                    <button
                      type="button"
                      className="btn primary small"
                      onClick={handleSaveAlertSettings}
                      disabled={savingAlertSettings}
                      style={{ fontSize: 12, fontWeight: 750, padding: '6px 16px' }}
                    >
                      {savingAlertSettings ? '⏳ Menyimpan...' : '💾 Simpan Pengaturan Alert'}
                    </button>
                  </div>
                </div>

                {/* DAFTAR 5 KATEGORI ALERT */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {ALERT_CATEGORIES_META.map((cat) => {
                    const cfg = alertSettings[cat.key] || DEFAULT_ALERT_SETTINGS[cat.key]
                    const isEnabled = cfg.enabled

                    return (
                      <div
                        key={cat.key}
                        style={{
                          borderRadius: 10,
                          border: `1px solid ${isEnabled ? cat.badgeBorder : 'var(--border)'}`,
                          background: isEnabled ? 'var(--panel-2)' : 'var(--panel)',
                          padding: '14px 16px',
                          transition: 'all 0.15s ease',
                          opacity: isEnabled ? 1 : 0.65,
                        }}
                      >
                        {/* Top Bar: Icon, Name, Target, and Enable Toggle */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 18 }}>{cat.icon}</span>
                            <div>
                              <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>{cat.name}</strong>
                              <span
                                style={{
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  marginLeft: 8,
                                  padding: '2px 8px',
                                  borderRadius: 10,
                                  background: cat.badgeBg,
                                  color: cat.badgeColor,
                                }}
                              >
                                Penerima: {cat.targetRecipient}
                              </span>
                            </div>
                          </div>

                          {/* Toggle Switch */}
                          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', userSelect: 'none' }}>
                            <span style={{ fontSize: 11.5, fontWeight: 700, color: isEnabled ? cat.badgeColor : 'var(--muted)' }}>
                              {isEnabled ? 'AKTIF' : 'NONAKTIF'}
                            </span>
                            <input
                              type="checkbox"
                              checked={isEnabled}
                              onChange={(e) => {
                                setAlertSettings((prev) => ({
                                  ...prev,
                                  [cat.key]: { ...prev[cat.key], enabled: e.target.checked },
                                }))
                              }}
                              style={{ width: 18, height: 18, cursor: 'pointer' }}
                            />
                          </label>
                        </div>

                        <p style={{ margin: '6px 0 10px 0', fontSize: 12, color: 'var(--muted)', lineHeight: 1.5 }}>
                          {cat.description}
                        </p>

                        {/* Controls Bar: Jam Kirim, Mode Test, No HP Test, dan Tombol Kirim Sampel */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: 12,
                            paddingTop: 10,
                            borderTop: '1px dashed var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                            {/* Jam Pengiriman Format 24 Jam */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>⏰ Jam Kirim (24 Jam):</span>
                              <select
                                className="input"
                                value={(cfg.sendTime || cat.defaultTime).split(':')[0] || '08'}
                                disabled={!isEnabled}
                                onChange={(e) => {
                                  const curM = (cfg.sendTime || cat.defaultTime).split(':')[1] || '00'
                                  const newTime = `${e.target.value}:${curM}`
                                  setAlertSettings((prev) => ({
                                    ...prev,
                                    [cat.key]: { ...prev[cat.key], sendTime: newTime },
                                  }))
                                }}
                                style={{ fontSize: 12, padding: '3px 6px', width: 62, fontWeight: 700 }}
                              >
                                {HOURS_24.map((h) => (
                                  <option key={h} value={h}>{h}</option>
                                ))}
                              </select>
                              <span style={{ fontWeight: 800, color: 'var(--muted)' }}>:</span>
                              <select
                                className="input"
                                value={(cfg.sendTime || cat.defaultTime).split(':')[1] || '00'}
                                disabled={!isEnabled}
                                onChange={(e) => {
                                  const curH = (cfg.sendTime || cat.defaultTime).split(':')[0] || '08'
                                  const newTime = `${curH}:${e.target.value}`
                                  setAlertSettings((prev) => ({
                                    ...prev,
                                    [cat.key]: { ...prev[cat.key], sendTime: newTime },
                                  }))
                                }}
                                style={{ fontSize: 12, padding: '3px 6px', width: 62, fontWeight: 700 }}
                              >
                                {MINUTES_5.map((m) => (
                                  <option key={m} value={m}>{m}</option>
                                ))}
                              </select>
                              <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>WIB</span>
                            </div>

                            {/* Mode Uji Coba (Test Mode) */}
                            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: isEnabled ? 'pointer' : 'default' }}>
                              <input
                                type="checkbox"
                                checked={cfg.testMode}
                                disabled={!isEnabled}
                                onChange={(e) => {
                                  const checked = e.target.checked
                                  setAlertSettings((prev) => ({
                                    ...prev,
                                    [cat.key]: { ...prev[cat.key], testMode: checked },
                                  }))
                                }}
                                style={{ cursor: isEnabled ? 'pointer' : 'default' }}
                              />
                              <span style={{ fontSize: 11.5, fontWeight: 650, color: cfg.testMode ? 'var(--warn)' : 'var(--muted)' }}>
                                Mode Uji Coba (Alihkan Nomor)
                              </span>
                            </label>

                            {/* Nomor HP Test (Jika Mode Test) */}
                            {cfg.testMode && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span style={{ fontSize: 11, color: 'var(--muted)' }}>Ke:</span>
                                <input
                                  type="text"
                                  className="input"
                                  value={cfg.testPhone}
                                  disabled={!isEnabled}
                                  placeholder="0821-8968-2825"
                                  onChange={(e) => {
                                    const val = e.target.value
                                    setAlertSettings((prev) => ({
                                      ...prev,
                                      [cat.key]: { ...prev[cat.key], testPhone: val },
                                    }))
                                  }}
                                  style={{ fontSize: 11.5, padding: '3px 8px', width: 140 }}
                                />
                              </div>
                            )}
                          </div>

                          {/* Tombol Picu Uji Coba Cepat Kategori Ini */}
                          <button
                            type="button"
                            className="btn ghost small"
                            onClick={() => handleDispatchCategory(cat.key)}
                            disabled={!isEnabled || dispatchingAlerts !== null}
                            style={{ fontSize: 11, fontWeight: 700, padding: '4px 10px' }}
                            title={`Kirim 1 sampel pesan template resmi ${cat.name} ke nomor test`}
                          >
                            {dispatchingAlerts === cat.key ? '⏳ Mengirim...' : `🧪 Picu 1 Sampel ${cat.icon}`}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* QR CODE SCANNER (MUNCUL JIKA BAILEYS SCANNING) */}
              {waStatusData.status === 'qr' && waStatusData.qrDataUrl && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    padding: 24,
                    background: 'var(--panel)',
                    borderRadius: 12,
                    border: '2px dashed #eab308',
                    boxShadow: 'var(--shadow-md, 0 4px 14px rgba(0,0,0,0.08))',
                    color: 'var(--text)',
                  }}
                >
                  <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 12, color: 'var(--text)' }}>
                    📱 Scan QR Code WhatsApp di HP:
                  </div>
                  <div style={{ background: '#ffffff', padding: 8, borderRadius: 8, display: 'inline-flex' }}>
                    <img
                      src={waStatusData.qrDataUrl}
                      alt="Scan WhatsApp QR"
                      style={{ width: 230, height: 230, borderRadius: 4, display: 'block' }}
                    />
                  </div>
                  <div style={{ marginTop: 12, fontSize: 12.5, color: 'var(--muted)', textAlign: 'center' }}>
                    Buka <strong>WhatsApp di HP</strong> &gt; menu <strong>Perangkat Tertaut (Linked Devices)</strong> &gt; <strong>Tautkan Perangkat</strong>.
                  </div>
                </div>
              )}

              {/* UJI COBA KIRIM PESAN LANGSUNG */}
              {(fonnteStatus?.device_status === 'connect' || waStatusData.status === 'connected') && (
                <div
                  style={{
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '20px 22px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <strong style={{ fontSize: 15, color: 'var(--text)', display: 'block' }}>
                        🧪 Uji Coba Kirim Pesan WhatsApp Langsung
                      </strong>
                      <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                        Kirim pesan test langsung untuk menguji apakah bot aktif dan dapat menjangkau WhatsApp penerima.
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 270px' }}>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
                        Nomor HP / Nama Karyawan:
                      </label>
                      <div ref={empInputRef} style={{ position: 'relative', width: '100%' }}>
                        <input
                          type="text"
                          className="input"
                          value={waTestPhone}
                          onChange={(e) => {
                            setWaTestPhone(e.target.value)
                            setShowEmpSuggestions(true)
                            const matched = db.mechanics.find(
                              (m) => m.name.toLowerCase() === e.target.value.toLowerCase() || m.phone === e.target.value
                            )
                            setSelectedEmpName(matched ? matched.name : '')
                          }}
                          onFocus={() => setShowEmpSuggestions(true)}
                          placeholder="Ketik nama (cth: Rohim, Wira) atau no HP..."
                          style={{ width: '100%', paddingRight: selectedEmpName ? 105 : 12 }}
                        />

                        {selectedEmpName && (
                          <span
                            style={{
                              position: 'absolute',
                              right: 8,
                              top: '50%',
                              transform: 'translateY(-50%)',
                              fontSize: 11,
                              fontWeight: 700,
                              background: 'rgba(37, 99, 235, 0.12)',
                              color: 'var(--accent)',
                              padding: '2px 8px',
                              borderRadius: 4,
                              pointerEvents: 'none',
                              whiteSpace: 'nowrap',
                              maxWidth: 115,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={`Karyawan: ${selectedEmpName}`}
                          >
                            👤 {selectedEmpName}
                          </span>
                        )}

                        {/* Dropdown Autocomplete Karyawan */}
                        {showEmpSuggestions && filteredEmployees.length > 0 && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 4px)',
                              left: 0,
                              right: 0,
                              background: 'var(--panel)',
                              border: '1px solid var(--border)',
                              borderRadius: 8,
                              boxShadow: '0 8px 24px rgba(0,0,0,0.2)',
                              zIndex: 100,
                              maxHeight: 220,
                              overflowY: 'auto',
                            }}
                          >
                            <div
                              style={{
                                padding: '6px 12px',
                                fontSize: 11,
                                fontWeight: 750,
                                color: 'var(--muted)',
                                borderBottom: '1px solid var(--border)',
                                background: 'var(--panel-2)',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                              }}
                            >
                              <span>Pilih Karyawan ({filteredEmployees.length}):</span>
                              <span style={{ fontSize: 10, color: 'var(--muted)' }}>Klik untuk isi no HP</span>
                            </div>
                            {filteredEmployees.map((m) => (
                              <div
                                key={m.id}
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                  handleSelectEmployee(m)
                                }}
                                style={{
                                  padding: '8px 12px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  borderBottom: '1px solid var(--border-soft, rgba(148, 163, 184, 0.1))',
                                  transition: 'background 0.1s ease',
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                              >
                                <div>
                                  <div style={{ fontWeight: 750, fontSize: 13, color: 'var(--text)' }}>
                                    👤 {m.name}
                                  </div>
                                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                    {m.role || 'Mekanik'}
                                  </div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                  <div style={{ fontWeight: 700, fontSize: 12, color: m.phone ? 'var(--accent)' : 'var(--warn)' }}>
                                    {m.phone || 'Belum ada No HP'}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div style={{ flex: '2 1 340px' }}>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
                        Isi Pesan Uji Coba:
                      </label>
                      <textarea
                        className="input"
                        rows={2}
                        value={waTestText}
                        onChange={(e) => setWaTestText(e.target.value)}
                        style={{ width: '100%', resize: 'vertical' }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="btn primary small"
                      onClick={handleWaSendTest}
                      disabled={waSendingTest}
                      style={{ fontWeight: 700, padding: '8px 20px' }}
                    >
                      {waSendingTest ? '⏳ Mengirim...' : `🚀 Kirim Pesan Uji Coba${selectedEmpName ? ` ke ${selectedEmpName}` : ''}`}
                    </button>
                  </div>
                </div>
              )}

              {/* RIWAYAT PENGIRIMAN PESAN HARI INI */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '20px 22px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <strong style={{ fontSize: 15, color: 'var(--text)', display: 'block' }}>
                      📜 Riwayat Pesan Terkirim Hari Ini ({waHistory.length})
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      Log riwayat pengiriman pesan bot WhatsApp (otomatis maupun manual test).
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={fetchWaHistory}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}
                      title="Segarkan riwayat pesan WhatsApp"
                    >
                      <IconRefresh size={14} />
                      <span>Segarkan</span>
                    </button>
                    {waHistory.length > 0 && (
                      <button
                        type="button"
                        className="btn ghost danger small"
                        onClick={handleClearHistory}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700 }}
                        title="Hapus semua log riwayat pesan WhatsApp hari ini"
                      >
                        <span>🗑️ Hapus Riwayat</span>
                      </button>
                    )}
                  </div>
                </div>

                {waHistory.length === 0 ? (
                  <div
                    style={{
                      padding: 24,
                      textAlign: 'center',
                      background: 'var(--panel-2)',
                      borderRadius: 8,
                      color: 'var(--muted)',
                      fontSize: 13,
                    }}
                  >
                    Belum ada riwayat pesan yang terkirim dari bot hari ini.
                  </div>
                ) : (
                  <>
                    <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                      <table className="table" style={{ fontSize: 12, width: '100%' }}>
                        <thead>
                          <tr>
                            <th style={{ width: 140 }}>Waktu</th>
                            <th style={{ width: 150 }}>Penerima</th>
                            <th>Task / Pesan</th>
                            <th style={{ width: 100 }}>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedWaHistory.map((h, i) => (
                            <tr key={h.id || i}>
                              <td className="faint" style={{ fontFamily: 'monospace', fontWeight: 600 }}>
                                {formatTime24(h.timestamp)}
                              </td>
                              <td style={{ fontWeight: 650 }}>{h.recipientPhone}</td>
                              <td>
                                {h.taskTitle && (
                                  <strong style={{ display: 'block', color: 'var(--accent)', marginBottom: 2 }}>
                                    {h.taskTitle}
                                  </strong>
                                )}
                                <span
                                  className="faint"
                                  style={{
                                    display: 'block',
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    maxWidth: 420,
                                  }}
                                  title={h.text}
                                >
                                  {h.text}
                                </span>
                              </td>
                              <td>
                                {h.status === 'sent' ? (
                                  <span style={{ color: 'var(--good, #10b981)', fontWeight: 700 }}>✓ Terkirim</span>
                                ) : (
                                  <span style={{ color: 'var(--danger)', fontWeight: 700 }} title={h.error}>
                                    ✕ Gagal
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <PaginationBar
                      page={waPage}
                      pageSize={waPageSize}
                      totalCount={waHistory.length}
                      itemLabel="pesan"
                      pageSizeOptions={[25, 50, 100, 'all']}
                      onPageChange={setWaPage}
                      onPageSizeChange={(s) => {
                        setWaPageSize(s)
                        setWaPage(1)
                      }}
                    />
                  </>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 2: HAK AKSES & PIN CABANG (KHUSUS SUPER USER: roqimon) */}
          {/* ========================================================================= */}
          {activeTab === 'security' && isSuperAdmin && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 960 }}>
              {/* HERO BANNER SUPER USER */}
              <div
                style={{
                  background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.08) 0%, rgba(99, 102, 241, 0.05) 100%)',
                  border: '1px solid rgba(37, 99, 235, 0.25)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '20px 24px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 16,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 12,
                      display: 'grid',
                      placeItems: 'center',
                      background: 'rgba(37, 99, 235, 0.15)',
                      color: 'var(--accent)',
                      border: '1px solid var(--accent-border)',
                      fontSize: 22,
                    }}
                  >
                    👑
                  </div>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: 'var(--text)' }}>
                        Manajemen Hak Akses &amp; PIN Cabang
                      </h2>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 750,
                          padding: '2px 8px',
                          borderRadius: 20,
                          background: 'rgba(37, 99, 235, 0.15)',
                          color: 'var(--accent)',
                        }}
                      >
                        Super User: roqimon
                      </span>
                    </div>
                    <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 0' }}>
                      Lacak sandi akses, perbarui PIN, dan tambahkan cabang operasional baru. PIN cabang dirahasiakan dari publik dan hanya dikelola oleh Super User.
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={loadBranches}
                    disabled={loadingBranches}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  >
                    <IconRefresh size={14} />
                    <span>{loadingBranches ? 'Memuat...' : 'Segarkan'}</span>
                  </button>

                  <button
                    type="button"
                    className="btn primary small"
                    onClick={() => setCreateBranchModal({ open: true, code: '', name: '', region: '', pin: '1993' })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                  >
                    <span>+ Tambah Cabang Baru</span>
                  </button>
                </div>
              </div>

              {/* TABEL TRACKING HAK AKSES SELURUH CABANG */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '20px 22px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <strong style={{ fontSize: 15, color: 'var(--text)', display: 'block' }}>
                      📋 Daftar Tracking PIN Seluruh Cabang ({filteredBranchRecords.length})
                    </strong>
                    <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                      Tersimpan secara aman di database cloud Supabase &amp; tersinkronisasi langsung saat login cabang.
                    </span>
                  </div>

                  <div style={{ width: 260 }}>
                    <input
                      type="text"
                      className="input small"
                      placeholder="Cari kode atau nama cabang..."
                      value={branchSearch}
                      onChange={(e) => setBranchSearch(e.target.value)}
                      style={{ width: '100%' }}
                    />
                  </div>
                </div>

                <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                  <table className="table" style={{ fontSize: 12.5, width: '100%' }}>
                    <thead>
                      <tr>
                        <th style={{ width: 45, textAlign: 'center' }}>No</th>
                        <th style={{ width: 110 }}>Kode Cabang</th>
                        <th>Nama Cabang &amp; Wilayah Operasional</th>
                        <th style={{ width: 180 }}>PIN Akses Editor</th>
                        <th style={{ width: 110 }}>Tipe Akun</th>
                        <th style={{ width: 170, textAlign: 'right' }}>Aksi Kelola</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredBranchRecords.length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: 24, color: 'var(--muted)' }}>
                            {loadingBranches ? 'Sedang memuat data cabang dari cloud...' : 'Tidak ada data cabang yang cocok.'}
                          </td>
                        </tr>
                      ) : (
                        filteredBranchRecords.map((b, idx) => {
                          const isHO = b.code === 'HO'
                          const isRevealed = Boolean(revealedPins[b.code])
                          return (
                            <tr key={b.code} style={isHO ? { background: 'rgba(37, 99, 235, 0.04)' } : undefined}>
                              <td style={{ textAlign: 'center', color: 'var(--muted)', fontWeight: 600 }}>{idx + 1}</td>
                              <td>
                                <span
                                  style={{
                                    display: 'inline-block',
                                    padding: '3px 8px',
                                    borderRadius: 6,
                                    fontSize: 12,
                                    fontWeight: 800,
                                    fontFamily: 'var(--font-mono)',
                                    background: isHO ? 'rgba(37, 99, 235, 0.15)' : 'var(--panel-2)',
                                    color: isHO ? 'var(--accent)' : 'var(--text)',
                                    border: isHO ? '1px solid var(--accent-border)' : '1px solid var(--border)',
                                  }}
                                >
                                  {b.code}
                                </span>
                              </td>
                              <td>
                                <strong style={{ color: 'var(--text)', display: 'block' }}>{b.name}</strong>
                                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{b.region}</span>
                              </td>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  <span
                                    style={{
                                      fontFamily: 'var(--font-mono)',
                                      fontWeight: 800,
                                      fontSize: 13,
                                      letterSpacing: isRevealed ? 1 : 2,
                                      padding: '2px 8px',
                                      borderRadius: 4,
                                      background: 'var(--panel-2)',
                                      border: '1px solid var(--border)',
                                      minWidth: 70,
                                      display: 'inline-block',
                                      textAlign: 'center',
                                      color: isHO ? 'var(--accent)' : 'var(--text)',
                                    }}
                                  >
                                    {isRevealed ? b.pin : '••••••'}
                                  </span>

                                  <button
                                    type="button"
                                    onClick={() => setRevealedPins((prev) => ({ ...prev, [b.code]: !prev[b.code] }))}
                                    title={isRevealed ? 'Sembunyikan PIN' : 'Tampilkan PIN'}
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      cursor: 'pointer',
                                      color: 'var(--muted)',
                                      padding: 4,
                                      display: 'grid',
                                      placeItems: 'center',
                                    }}
                                  >
                                    {isRevealed ? <IconEyeOff size={14} /> : <IconEye size={14} />}
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      copyText(b.pin, `PIN ${b.code} berhasil disalin ke clipboard!`)
                                    }}
                                    title="Salin PIN"
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      cursor: 'pointer',
                                      color: 'var(--muted)',
                                      padding: 4,
                                      display: 'grid',
                                      placeItems: 'center',
                                    }}
                                  >
                                    <IconCopy size={13} />
                                  </button>
                                </div>
                              </td>
                              <td>
                                {isHO ? (
                                  <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--accent)', background: 'rgba(37, 99, 235, 0.12)', padding: '2px 8px', borderRadius: 12 }}>
                                    Super User
                                  </span>
                                ) : (
                                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', background: 'var(--panel-2)', padding: '2px 8px', borderRadius: 12 }}>
                                    Cabang
                                  </span>
                                )}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                  <button
                                    type="button"
                                    className="btn ghost small"
                                    onClick={() => setEditPinModal({ branch: b, newPin: b.pin })}
                                    style={{ fontSize: 11.5, padding: '3px 8px' }}
                                    title="Ubah PIN Sandi Cabang"
                                  >
                                    ✏️ Edit PIN
                                  </button>

                                  {!isHO && (
                                    <button
                                      type="button"
                                      className="btn ghost small"
                                      onClick={() => handleResetBranchPin(b)}
                                      style={{ fontSize: 11.5, padding: '3px 8px' }}
                                      title="Reset PIN ke standar 1993"
                                    >
                                      🔄 Reset
                                    </button>
                                  )}

                                  {!isHO && (
                                    <button
                                      type="button"
                                      className="btn ghost small danger"
                                      onClick={() => handleDeleteBranch(b)}
                                      style={{ fontSize: 11.5, padding: '3px 8px' }}
                                      title="Hapus Cabang"
                                    >
                                      🗑️
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* MODAL EDIT PIN CABANG */}
              {editPinModal && (
                <Modal
                  title={`🔐 Ubah PIN Cabang: ${editPinModal.branch.name} (${editPinModal.branch.code})`}
                  onClose={() => setEditPinModal(null)}
                  footer={
                    <>
                      <button type="button" className="btn ghost" onClick={() => setEditPinModal(null)}>
                        Batal
                      </button>
                      <button type="button" className="btn primary" onClick={handleUpdateBranchPin}>
                        Simpan PIN Baru
                      </button>
                    </>
                  }
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <p style={{ fontSize: 13, color: 'var(--muted)', margin: 0 }}>
                      PIN ini akan langsung aktif untuk login editor di <strong>{editPinModal.branch.name} ({editPinModal.branch.code})</strong>.
                    </p>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 6 }}>
                        PIN Akses Baru:
                      </label>
                      <input
                        type="text"
                        className="input"
                        value={editPinModal.newPin}
                        onChange={(e) => setEditPinModal({ ...editPinModal, newPin: e.target.value })}
                        placeholder="Minimal 4 karakter"
                        style={{ width: '100%', fontSize: 15, fontWeight: 800, letterSpacing: 2 }}
                        autoFocus
                      />
                    </div>
                  </div>
                </Modal>
              )}

              {/* MODAL TAMBAH CABANG BARU */}
              {createBranchModal.open && (
                <Modal
                  title="🏢 Tambah Cabang &amp; Hak Akses Baru"
                  onClose={() => setCreateBranchModal({ ...createBranchModal, open: false })}
                  footer={
                    <>
                      <button
                        type="button"
                        className="btn ghost"
                        onClick={() => setCreateBranchModal({ ...createBranchModal, open: false })}
                      >
                        Batal
                      </button>
                      <button type="button" className="btn primary" onClick={handleCreateBranch}>
                        Simpan Cabang Baru
                      </button>
                    </>
                  }
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                        Kode Cabang (3–4 Karakter Huruf Besar):
                      </label>
                      <input
                        type="text"
                        className="input"
                        placeholder="Contoh: BDG, MDN, KDI"
                        value={createBranchModal.code}
                        onChange={(e) => setCreateBranchModal({ ...createBranchModal, code: e.target.value.toUpperCase() })}
                        maxLength={6}
                        style={{ width: '100%', textTransform: 'uppercase', fontWeight: 800 }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                        Nama Cabang:
                      </label>
                      <input
                        type="text"
                        className="input"
                        placeholder="Contoh: Cabang Bandung / Site Kendari"
                        value={createBranchModal.name}
                        onChange={(e) => setCreateBranchModal({ ...createBranchModal, name: e.target.value })}
                        style={{ width: '100%' }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                        Wilayah Operasional:
                      </label>
                      <input
                        type="text"
                        className="input"
                        placeholder="Contoh: Jawa Barat / Sulawesi Tenggara"
                        value={createBranchModal.region}
                        onChange={(e) => setCreateBranchModal({ ...createBranchModal, region: e.target.value })}
                        style={{ width: '100%' }}
                      />
                    </div>

                    <div>
                      <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', display: 'block', marginBottom: 4 }}>
                        PIN Akses Editor Awal:
                      </label>
                      <input
                        type="text"
                        className="input"
                        placeholder="Default: 1993"
                        value={createBranchModal.pin}
                        onChange={(e) => setCreateBranchModal({ ...createBranchModal, pin: e.target.value })}
                        style={{ width: '100%', fontWeight: 800, letterSpacing: 2 }}
                      />
                    </div>
                  </div>
                </Modal>
              )}
            </div>
          )}

                    {/* ========================================================================= */}
          {/* TAB 3: KONEKSI HP & BARCODE WIFI (PREMIUM QR CARD) */}
          {/* ========================================================================= */}
          {activeTab === 'wifi' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 740 }}>
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '22px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 18,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>📱</span> Akses Smartphone via WiFi &amp; Cloud
                    </h2>
                    <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 0' }}>
                      Sesuaikan tujuan akses smartphone sesuai lokasi server aplikasi: <strong>Localhost / WiFi Kantor</strong> atau <strong>Cloud Vercel</strong>.
                    </p>
                  </div>

                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '3px 10px',
                      borderRadius: 20,
                      background: isCurrentCloud ? 'rgba(59, 130, 246, 0.12)' : 'rgba(16, 185, 129, 0.12)',
                      color: isCurrentCloud ? '#3b82f6' : '#10b981',
                      border: isCurrentCloud ? '1px solid rgba(59, 130, 246, 0.3)' : '1px solid rgba(16, 185, 129, 0.3)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    <span style={{ fontSize: 8 }}>●</span>
                    {isCurrentCloud ? 'Server Aktif: Cloud (Vercel)' : 'Server Aktif: Laptop Host (Localhost)'}
                  </span>
                </div>

                {/* PILIHAN TARGET SERVER */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '12px 14px', background: 'var(--panel-2)', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>Pilih Lokasi Server Akses Smartphone:</span>
                    <span style={{ fontSize: 11, color: 'var(--muted)' }}>Klik tombol untuk mengubah QR &amp; link</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                    <button
                      type="button"
                      onClick={() => {
                        setServerTarget('local')
                        safeSetItem('serviceops:wifi_server_target', 'local')
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 3,
                        padding: '10px 14px',
                        borderRadius: 'var(--radius)',
                        border: serverTarget === 'local' ? '2px solid var(--accent)' : '1px solid var(--border)',
                        background: serverTarget === 'local' ? 'var(--accent-subtle, rgba(37,99,235,0.08))' : 'var(--panel)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                        <span style={{ fontSize: 15 }}>🏠</span>
                        <strong style={{ fontSize: 13, color: serverTarget === 'local' ? 'var(--accent)' : 'var(--text)' }}>
                          WiFi Kantor (Localhost)
                        </strong>
                        {serverTarget === 'local' && <span style={{ marginLeft: 'auto', color: 'var(--accent)', fontSize: 12 }}>✓</span>}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        http://{displayIp}:{port}/
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setServerTarget('cloud')
                        safeSetItem('serviceops:wifi_server_target', 'cloud')
                      }}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'flex-start',
                        gap: 3,
                        padding: '10px 14px',
                        borderRadius: 'var(--radius)',
                        border: serverTarget === 'cloud' ? '2px solid var(--accent)' : '1px solid var(--border)',
                        background: serverTarget === 'cloud' ? 'var(--accent-subtle, rgba(37,99,235,0.08))' : 'var(--panel)',
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                        <span style={{ fontSize: 15 }}>☁️</span>
                        <strong style={{ fontSize: 13, color: serverTarget === 'cloud' ? 'var(--accent)' : 'var(--text)' }}>
                          Cloud Production (Vercel)
                        </strong>
                        {serverTarget === 'cloud' && <span style={{ marginLeft: 'auto', color: 'var(--accent)', fontSize: 12 }}>✓</span>}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        https://service-ops-ten.vercel.app/
                      </span>
                    </button>
                  </div>
                </div>

                {/* QR CODE & LINK CARD */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 20,
                    padding: 18,
                    background: 'var(--panel-2)',
                    borderRadius: 'var(--radius-lg)',
                    border: '1px solid var(--border)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div
                    style={{
                      width: 140,
                      height: 140,
                      background: '#ffffff',
                      padding: 6,
                      borderRadius: 10,
                      display: 'grid',
                      placeItems: 'center',
                      boxShadow: 'var(--shadow-sm)',
                      flexShrink: 0,
                    }}
                  >
                    <img
                      src={qrUrl}
                      alt="Barcode Akses HP"
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  </div>

                  <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 750,
                          padding: '2px 8px',
                          borderRadius: 4,
                          background: serverTarget === 'cloud' ? 'rgba(59, 130, 246, 0.15)' : 'rgba(16, 185, 129, 0.15)',
                          color: serverTarget === 'cloud' ? '#3b82f6' : '#10b981',
                        }}
                      >
                        {serverTarget === 'cloud' ? '☁️ URL Cloud (Vercel)' : '🏠 URL Intranet (WiFi Kantor)'}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {serverTarget === 'cloud'
                          ? 'Akses online via internet / paket data seluler:'
                          : 'Akses offline via jaringan WiFi kantor:'}
                      </span>
                    </div>

                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 14,
                        fontWeight: 750,
                        color: 'var(--accent)',
                        background: 'var(--panel)',
                        padding: '8px 12px',
                        borderRadius: 'var(--radius)',
                        border: '1px solid var(--border)',
                        wordBreak: 'break-all',
                        userSelect: 'all',
                      }}
                    >
                      {fullUrl}
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn small primary"
                        onClick={handleCopyUrl}
                        style={{ minWidth: 130, gap: 6 }}
                      >
                        {copiedUrl ? <IconCheck size={14} /> : <IconCopy size={14} />}
                        <span>{copiedUrl ? 'Tersalin ✓' : 'Salin URL Link'}</span>
                      </button>

                      <a
                        href={fullUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn small ghost"
                        style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        <span>🔗</span>
                        <span>Buka di Tab Baru</span>
                      </a>
                    </div>
                  </div>
                </div>

                {/* PANDUAN RINGKAS 3 LANGKAH DINAMIS */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginTop: 4 }}>
                  <div style={{ background: 'var(--panel-2)', padding: '12px 14px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block', marginBottom: 2 }}>
                      {serverTarget === 'cloud' ? '1. Jaringan Internet' : '1. WiFi Yang Sama'}
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {serverTarget === 'cloud'
                        ? 'HP dapat menggunakan jaringan apa saja (paket data seluler 4G/5G atau WiFi mana pun).'
                        : 'Pastikan HP terhubung ke jaringan WiFi yang sama dengan laptop host ini.'}
                    </span>
                  </div>

                  <div style={{ background: 'var(--panel-2)', padding: '12px 14px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block', marginBottom: 2 }}>
                      2. Scan / Buka Browser
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      Buka aplikasi Kamera bawaan HP lalu scan QR Code, atau buka browser Chrome / Safari.
                    </span>
                  </div>

                  <div style={{ background: 'var(--panel-2)', padding: '12px 14px', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
                    <strong style={{ fontSize: 12, color: 'var(--text)', display: 'block', marginBottom: 2 }}>
                      {serverTarget === 'cloud' ? '3. Cloud Real-Time' : '3. Akses Langsung LAN'}
                    </strong>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {serverTarget === 'cloud'
                        ? 'Data tersinkronisasi otomatis dengan database Supabase Cloud dari mana saja.'
                        : 'Mengakses database lokal secara langsung melalui jaringan WiFi tanpa menggunakan kuota internet.'}
                    </span>
                  </div>
                </div>

                {/* TIPS TROUBLESHOOTING FIREWALL KHUSUS LOCALHOST */}
                {serverTarget === 'local' && (
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--muted)',
                      padding: '10px 14px',
                      background: 'var(--panel-2)',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px dashed var(--border)',
                      lineHeight: 1.45,
                    }}
                  >
                    💡 <strong>Tips Troubleshooting WiFi:</strong> Jika di HP muncul <em>"Situs tidak dapat dijangkau"</em>, buka folder aplikasi di laptop dan klik ganda <strong><code>Akses_HP_WiFi.bat</code></strong>, lalu pilih menu <strong>[2]</strong> untuk membuka izin Windows Firewall.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 4: TEMA TAMPILAN (PREMIUM CARDS) */}
          {/* ========================================================================= */}
          {activeTab === 'theme' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 680 }}>
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '22px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 18,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div>
                  <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)', margin: 0 }}>
                    🌓 Preferensi Tema Tampilan
                  </h2>
                  <p style={{ fontSize: 12.5, color: 'var(--muted)', margin: '4px 0 0' }}>
                    Pilih suasana pencahayaan antarmuka yang nyaman untuk lingkungan kerja Anda.
                  </p>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                  {/* MODE TERANG */}
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: 18,
                      borderRadius: 'var(--radius-lg)',
                      border: theme === 'light' ? '2px solid var(--accent)' : '1px solid var(--border)',
                      background: theme === 'light' ? 'var(--accent-soft)' : 'var(--panel-2)',
                      color: 'var(--text)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      boxShadow: theme === 'light' ? '0 0 0 1px var(--accent-border)' : 'none',
                      transition: 'border-color 0.12s ease, background 0.12s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 9,
                          display: 'grid',
                          placeItems: 'center',
                          background: theme === 'light' ? 'var(--accent)' : 'var(--panel)',
                          color: theme === 'light' ? '#ffffff' : 'var(--muted)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <IconSun size={20} />
                      </div>
                      {theme === 'light' && (
                        <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <IconCheck size={16} /> Aktif
                        </span>
                      )}
                    </div>

                    <div>
                      <strong style={{ fontSize: 14, display: 'block', color: 'var(--text)' }}>
                        Mode Terang (Light)
                      </strong>
                      <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, display: 'block', lineHeight: 1.35 }}>
                        Latar belakang putih bersih dengan kontras tajam. Optimal untuk ruangan kerja berlampu terang.
                      </span>
                    </div>
                  </button>

                  {/* MODE GELAP */}
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: 18,
                      borderRadius: 'var(--radius-lg)',
                      border: theme === 'dark' ? '2px solid var(--accent)' : '1px solid var(--border)',
                      background: theme === 'dark' ? 'var(--accent-soft)' : 'var(--panel-2)',
                      color: 'var(--text)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      boxShadow: theme === 'dark' ? '0 0 0 1px var(--accent-border)' : 'none',
                      transition: 'border-color 0.12s ease, background 0.12s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                      <div
                        style={{
                          width: 36,
                          height: 36,
                          borderRadius: 9,
                          display: 'grid',
                          placeItems: 'center',
                          background: theme === 'dark' ? 'var(--accent)' : 'var(--panel)',
                          color: theme === 'dark' ? '#ffffff' : 'var(--muted)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <IconMoon size={20} />
                      </div>
                      {theme === 'dark' && (
                        <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <IconCheck size={16} /> Aktif
                        </span>
                      )}
                    </div>

                    <div>
                      <strong style={{ fontSize: 14, display: 'block', color: 'var(--text)' }}>
                        Mode Gelap (Dark)
                      </strong>
                      <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2, display: 'block', lineHeight: 1.35 }}>
                        Latar belakang biru navy redup yang nyaman di mata pada malam hari dan menghemat baterai laptop.
                      </span>
                    </div>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 6: KOTAK SARAN, BUG & REQ FITUR */}
          {/* ========================================================================= */}
          {activeTab === 'feedback' && (
            <div style={{ maxWidth: 760, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: '16px 20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <span style={{ fontSize: 22 }}>💬</span>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>
                      Kotak Saran, Temuan Bug &amp; Request Fitur
                    </h2>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                    Sampaikan saran perbaikan alur kerja, request fitur baru, atau laporkan temuan bug sistem langsung ke tim pengembang.
                  </p>
                </div>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 750,
                    padding: '3px 9px',
                    borderRadius: 99,
                    background: 'var(--accent-soft)',
                    color: 'var(--accent)',
                    border: '1px solid var(--accent-border)',
                  }}
                >
                  Direct Feedback
                </span>
              </div>

              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: '20px',
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <FeedbackViewContent />
              </div>
            </div>
          )}
        </main>
      </div>

      {/* ========================================================================= */}
      {/* MODAL KONFIRMASI RESTORE SERVER BACKUP */}
      {/* ========================================================================= */}
      {serverRestoreModal && (
        <Modal
          title={`Konfirmasi Pulihkan dari ${serverRestoreModal.type === 'daily' ? 'Backup Harian' : 'Checkpoint Intraday'}`}
          onClose={() => setServerRestoreModal(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                📁 File: <strong style={{ color: 'var(--text)' }}>{serverRestoreModal.entry.name}</strong>
                <span style={{ marginLeft: 8 }}>
                  • Waktu: <strong>{new Date(serverRestoreModal.entry.mtime).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</strong>
                </span>
                <span style={{ marginLeft: 8 }}>
                  • Ukuran: <strong>{formatBytes(serverRestoreModal.entry.size)}</strong>
                </span>
              </div>

              {serverRestoreModal.entry.summary && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)' }}>{serverRestoreModal.entry.summary.plans ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Plan Service</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.units ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Unit</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.customers ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Customer</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.mechanics ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Mekanik</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.partRequirements ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Part Req</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.matrix ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Matrix Family</div>
                  </div>
                </div>
              )}
            </div>

            <div style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger-border)', borderRadius: 8, padding: '10px 12px', fontSize: 12, color: 'var(--danger)', lineHeight: 1.5 }}>
              <strong>⚠️ Peringatan:</strong> Memulihkan snapshot ini akan menggantikan data aktif saat ini.
              Sistem telah mencadangkan kondisi saat ini ke <em>Emergency Snapshot</em> sehingga Anda dapat mengurungkannya (Undo Restore) jika perlu.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="btn ghost" onClick={() => setServerRestoreModal(null)}>
                Batal
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={handleExecuteServerRestore}
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)', color: '#fff', fontWeight: 700 }}
              >
                Ya, Pulihkan ke Kondisi Ini
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* ========================================================================= */}
      {/* MODAL KONFIRMASI RESTORE FILE MANUAL (.JSON) */}
      {/* ========================================================================= */}
      {pendingFileRestore && (
        <Modal
          title="Konfirmasi Restore Database Penuh (File JSON)"
          onClose={() => setPendingFileRestore(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: 'var(--panel-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '12px 14px' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                📁 File Backup: <strong style={{ color: 'var(--text)' }}>{pendingFileRestore.fileName}</strong>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--accent)' }}>{pendingFileRestore.summary.plans}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Plan Service</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.units}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Unit</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.customers}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Customer</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.mechanics}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Mekanik</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.partRequirements}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Part Req</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.matrix}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Matrix Family</div>
                </div>
              </div>
            </div>

            <div style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger-border)', borderRadius: 8, padding: '10px 12px', fontSize: 12, color: 'var(--danger)', lineHeight: 1.5 }}>
              <strong>⚠️ Peringatan:</strong> Proses restore ini akan menggantikan seluruh database aktif dengan isi file backup ini.
              Sistem otomatis menyimpan <em>Emergency Snapshot</em> sebagai cadangan pengurung (Undo).
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
              <button type="button" className="btn ghost" onClick={() => setPendingFileRestore(null)}>
                Batal
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={handleConfirmFileRestore}
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)', color: '#fff', fontWeight: 700 }}
              >
                Ya, Pulihkan Seluruh Database
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}
