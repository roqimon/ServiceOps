import { useState, useEffect, useRef, useMemo } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { useTheme } from '../theme'
import { WA_ADMIN } from '../waAdmin'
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
  fetchBackupStatus,
  type BackupStatusResponse,
  createManualCheckpoint,
  restoreFromServerBackup,
  type BackupEntry,
  authHeadersForApi,
} from '../db'
import { Modal } from '../ui/Modal'
import { LoginModal } from '../ui/LoginModal'
import { PaginationBar } from '../ui/PaginationBar'
import { notify, copyText, saveWorkbook } from '../export'
import { IconSun, IconMoon, IconCopy, IconDownload, IconMessageSquare } from '../ui/Icons'
import { FeedbackViewContent } from '../ui/FeedbackModal'
import { cleanZoneName } from '../rules'
import { fmtDMY } from '../dates'
import {
  fetchBranchRecords,
  updateBranchPin,
  createBranch,
  deleteBranch,
  type BranchRecord,
  loadWaAlertConfigFromSupabase,
  saveWaAlertConfigToSupabase,
  loadWaTemplatesFromSupabase,
  type CloudWaAlertConfig,
} from '../supabase'
import { safeGetItem, safeSetItem } from '../utils/storage'
import { getBranchSession, pb } from '../pocketbase'

function getWaHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  try {
    const s = getBranchSession()
    if (s) headers['x-branch-session'] = s
    if (pb?.authStore?.token) headers['Authorization'] = `Bearer ${pb.authStore.token}`
  } catch {}
  return headers
}
import {
  getClientFonnteToken,
  setClientFonnteToken,
  getDirectFonnteStatus,
  sendDirectFonnteMessage,
  type FonnteDeviceStatus,
} from '../fonnteClient'
import {
  ALERT_CATEGORIES,
  buildAlertQueue,
  type AlertMode,
  type TargetRouting,
  type AlertCategoryKey,
  type WaQueueItem,
} from '../waAlertQueue'
import { WhatsAppTemplateView } from './WhatsAppTemplateView'
import { DailyDigestAlertView } from './DailyDigestAlertView'
import './whatsapp-center.css'
import {
  loadWATemplates,
  saveWATemplates,
  type WATemplatesStore,
  DEFAULT_WA_TEMPLATES,
  applyWATokens,
  type WATokenData,
} from '../waTemplates'

type SettingsTab = 'backup' | 'whatsapp' | 'security' | 'wifi' | 'theme' | 'feedback' | 'audit'

/**
 * Daftar tunggal seluruh tab yang sah.
 * KENAPA konstanta: sebelumnya daftar ini disalin manual di tiga tempat
 * (init state, effect tabParam, handleSelectTab) dan tab baru mudah terlupa
 * di salah satunya — akibatnya deep-link ?tab=... diam-diam jatuh ke tab lain.
 */
const ALL_TABS: SettingsTab[] = ['backup', 'whatsapp', 'security', 'wifi', 'theme', 'feedback', 'audit']

/** Tab yang hanya boleh diakses user login (Mode Editor). */
const SENSITIVE_TABS: SettingsTab[] = ['whatsapp', 'backup', 'security', 'audit']

/**
 * Format waktu audit (epoch ms) ke bentuk lokal yang mudah dibaca.
 * Mengembalikan '-' bila nilai tidak valid, supaya tabel tidak menampilkan
 * "Invalid Date" ke pengguna.
 */
function formatAuditTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '-'
  try {
    return new Date(ts).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    return '-'
  }
}

/**
 * Rapikan isi diff audit agar bisa dibaca manusia.
 * Bentuk dari server: objek { nama_field: { old, new } } — untuk create hanya
 * `new`, untuk delete hanya `old`. Menerima string JSON juga demi kompatibilitas.
 * SELALU mengembalikan string: React melempar error #31 bila objek di-render.
 */
function formatAuditDiff(raw: Record<string, any> | string | null): string {
  if (raw === null || raw === undefined) return '(tidak ada detail)'
  let parsed: any = raw
  if (typeof raw === 'string') {
    if (!raw.trim()) return '(tidak ada detail)'
    try {
      parsed = JSON.parse(raw)
    } catch {
      return raw
    }
  }
  if (parsed === null || typeof parsed !== 'object') return String(parsed)
  const fields = parsed?.fields ?? parsed?.changes ?? parsed
  if (fields && typeof fields === 'object' && !Array.isArray(fields)) {
    const lines: string[] = []
    for (const [key, val] of Object.entries(fields as Record<string, any>)) {
      if (val && typeof val === 'object' && ('old' in val || 'new' in val || 'from' in val || 'to' in val)) {
        const from = 'old' in val ? val.old : val.from
        const to = 'new' in val ? val.new : val.to
        if (from === undefined) lines.push(`${key}: ${JSON.stringify(to)}`)
        else if (to === undefined) lines.push(`${key}: ${JSON.stringify(from)} (dihapus)`)
        else lines.push(`${key}: ${JSON.stringify(from)} → ${JSON.stringify(to)}`)
      } else {
        lines.push(`${key}: ${JSON.stringify(val)}`)
      }
    }
    if (lines.length > 0) return lines.join('\n')
  }
  try {
    return JSON.stringify(parsed, null, 2)
  } catch {
    return '(detail tidak dapat ditampilkan)'
  }
}

/** Satu baris jejak audit dari /api/audit-logs. */
interface AuditLogRow {
  id: string
  branch: string
  entity: string
  entity_id: string
  action: string
  user: string
  /**
   * Server sudah mengembalikan diff sebagai OBJEK (bukan string JSON).
   * Tipe union dipertahankan supaya data lama/format lain tidak bikin crash.
   */
  diff: Record<string, any> | string | null
  correlation_id?: string | null
  created_at: number
}

export interface WaBotStatusResponse {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected'
  qrDataUrl: string | null
  connectedPhone: string | null
  historyCount: number
  lastActivity: string | null
  qrTimestamp?: number | null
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
  dispatchDelaySecs?: number
  waSentMap?: Record<string, { sent: boolean; sentAt?: string }>
}

const DEFAULT_ALERT_SETTINGS: WaAlertSettings = {
  overdue: { enabled: true, sendTime: '08:30', testMode: false, testPhone: '' },
  h7: { enabled: true, sendTime: '08:30', testMode: false, testPhone: '' },
  h30: { enabled: true, sendTime: '08:30', testMode: false, testPhone: '' },
  warranty30: { enabled: true, sendTime: '08:30', testMode: false, testPhone: '' },
  dispatchDelaySecs: 60,
  waSentMap: {},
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
]

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES_5 = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55']
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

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

function IconClockHistory({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 3v6h6" />
      <path d="M12 7v5l3 2" />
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
  const m = name.match(/ServiceOps_Daily_(?:[A-Za-z0-9]+_)?(\d{4}-\d{2}-\d{2})/)
  if (m) {
    const [y, mo, d] = m[1].split('-').map(Number)
    const date = new Date(y, mo - 1, d)
    return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return name
}

function formatIntradayTime(name: string, mtime?: string): string {
  const m = name.match(/checkpoint_(?:[A-Za-z0-9]+_)?\d{4}-\d{2}-\d{2}_(\d{2})[-:]?(\d{2})(?:[-:]?(\d{2}))?/)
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
  const { canEdit, isHost, login, logout, isSuperAdmin, currentBranch, setAccountLock } = useAuth()
  const { theme, setTheme } = useTheme()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const [acctLockBusy, setAcctLockBusy] = useState(false)
  const [acctLockMsg, setAcctLockMsg] = useState<string | null>(null)
  const [showLoginModal, setShowLoginModal] = useState(false)
  const tabParam = searchParams.get('tab') as SettingsTab | null
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => {
    if (tabParam) {
      if (!canEdit && SENSITIVE_TABS.includes(tabParam)) {
        return 'wifi'
      }
      if (tabParam === 'security' && !isSuperAdmin) {
        return canEdit ? 'whatsapp' : 'wifi'
      }
      if (ALL_TABS.includes(tabParam)) {
        return tabParam
      }
    }
    return canEdit ? 'whatsapp' : 'wifi'
  })

  useEffect(() => {
    if (tabParam) {
      if (!canEdit && SENSITIVE_TABS.includes(tabParam)) {
        setActiveTab('wifi')
        return
      }
      if (tabParam === 'security' && !isSuperAdmin) {
        setActiveTab(canEdit ? 'whatsapp' : 'wifi')
        return
      }
      if (ALL_TABS.includes(tabParam)) {
        setActiveTab(tabParam)
      }
    }
  }, [tabParam, canEdit, isSuperAdmin])

  const handleSelectTab = (tab: SettingsTab) => {
    if (!canEdit && SENSITIVE_TABS.includes(tab)) {
      return
    }
    if (tab === 'security' && !isSuperAdmin) {
      return
    }
    setActiveTab(tab)
    setSearchParams({ tab })
  }

  type WaSubTab = 'digest' | 'gateway' | 'templates' | 'history'
  const subParam = searchParams.get('sub')
  const [waSubTab, setWaSubTab] = useState<WaSubTab>(() => {
    if (subParam === 'gateway') return 'gateway'
    if (subParam === 'templates') return 'templates'
    if (subParam === 'history') return 'history'
    return 'digest'
  })
  // Sheet koneksi (QR / sesi) — dibuka dari status strip, bukan selalu tampil
  const [waConnectOpen, setWaConnectOpen] = useState(false)
  // Pemicu render ulang kartu program setelah setelan disimpan
  const [waMetaTick, setWaMetaTick] = useState(0)

  useEffect(() => {
    if (subParam === 'templates' || subParam === 'gateway' || subParam === 'digest' || subParam === 'history') {
      setWaSubTab(subParam)
    }
  }, [subParam])

  const handleSelectWaSubTab = (sub: WaSubTab) => {
    setWaSubTab(sub)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', 'whatsapp')
      if (sub === 'gateway') {
        next.set('sub', 'gateway')
      } else if (sub === 'templates') {
        next.set('sub', 'templates')
      } else if (sub === 'history') {
        next.set('sub', 'history')
      } else {
        next.delete('sub')
      }
      return next
    })
  }

  // State Template WhatsApp (Sinkronisasi 100% dengan /master dan Supabase cloud)
  const [waTemplates, setWaTemplates] = useState<WATemplatesStore>(() => loadWATemplates(currentBranch))

  // Sinkronkan template saat cabang aktif berganti & muat dari cloud
  useEffect(() => {
    if (!canEdit) return

    setWaTemplates(loadWATemplates(currentBranch))

    let cancelled = false
    loadWaTemplatesFromSupabase(currentBranch)
      .then((cloud) => {
        if (cancelled || !cloud) return
        const current = loadWATemplates(currentBranch)
        const merged: WATemplatesStore = { ...current }
        let ada = false
        for (const key of Object.keys(merged) as (keyof WATemplatesStore)[]) {
          const v = (cloud as Record<string, string | undefined>)[key] as any
          if (typeof v === 'string' && v.trim()) {
            merged[key] = v
            ada = true
          }
        }
        if (ada) {
          setWaTemplates(merged)
          saveWATemplates(merged, currentBranch)
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [currentBranch, canEdit])

  // Dengarkan event perubahan template real-time (misal disimpan dari /master)
  useEffect(() => {
    const handleTemplatesChanged = (e: Event) => {
      const customEvent = e as CustomEvent<{ templates: WATemplatesStore; branch?: string }>
      const activeBranchCode = (currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB').toUpperCase()
      if (customEvent.detail?.templates) {
        if (!customEvent.detail.branch || customEvent.detail.branch === activeBranchCode) {
          setWaTemplates(customEvent.detail.templates)
        }
      } else {
        setWaTemplates(loadWATemplates(currentBranch))
      }
    }
    window.addEventListener('serviceops:wa-templates-changed', handleTemplatesChanged)
    window.addEventListener('storage', handleTemplatesChanged)
    return () => {
      window.removeEventListener('serviceops:wa-templates-changed', handleTemplatesChanged)
      window.removeEventListener('storage', handleTemplatesChanged)
    }
  }, [currentBranch])

  // Sinkronkan konfigurasi WhatsApp (Token Fonnte, test phone/recipient) saat cabang aktif berganti
  useEffect(() => {
    const isPalembang = currentBranch === 'PLB'
    const tok = getClientFonnteToken(currentBranch)
    setFonnteToken(tok)
    const savedPhone = localStorage.getItem(`serviceops_wa_test_phone_${currentBranch}`)
    setWaTestPhone(savedPhone !== null ? savedPhone : WA_ADMIN.display)
    const savedName = localStorage.getItem(`serviceops_wa_test_name_${currentBranch}`)
    setSelectedEmpName(savedName !== null ? savedName : 'Rohim')
    try {
      const cached = localStorage.getItem(`serviceops_fonnte_status_cache_${currentBranch}`)
      if (cached) {
        setFonnteStatus(JSON.parse(cached))
      } else if (tok) {
        setFonnteStatus({
          status: true,
          device_status: 'connect',
          device: isPalembang ? WA_ADMIN.display : undefined,
          name: 'Fonnte Bot',
          quota: '1.000',
        })
      } else {
        setFonnteStatus(null)
      }
    } catch {}
    fetchFonnteStatus(tok)
  }, [currentBranch])

  // Bot WhatsApp State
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
  const [waTestPhone, setWaTestPhone] = useState(() => {
    return localStorage.getItem(`serviceops_wa_test_phone_${currentBranch}`) || WA_ADMIN.display
  })
  const [selectedEmpName, setSelectedEmpName] = useState<string>(() => {
    return localStorage.getItem(`serviceops_wa_test_name_${currentBranch}`) || 'Rohim'
  })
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

  const [waTestText, setWaTestText] = useState('')
  const [waFeedback, setWaFeedback] = useState<{ type: 'ok' | 'err'; message: string } | null>(null)
  const [fonnteToken, setFonnteToken] = useState<string>(() => getClientFonnteToken(currentBranch))
  const [fonnteStatus, setFonnteStatus] = useState<FonnteDeviceStatus | null>(() => {
    try {
      const cached = localStorage.getItem(`serviceops_fonnte_status_cache_${currentBranch}`) || localStorage.getItem('serviceops_fonnte_status_cache')
      if (cached) return JSON.parse(cached)
    } catch {}
    const tok = getClientFonnteToken(currentBranch)
    if (tok) {
      return {
        status: true,
        device_status: 'connect',
        device: currentBranch === 'PLB' ? WA_ADMIN.display : undefined,
        name: 'Fonnte Bot',
        quota: '1.000',
      }
    }
    return null
  })
  const [fonnteLoading, setFonnteLoading] = useState(false)

  const fetchFonnteStatus = async (tok?: string) => {
    const tokenToUse = (tok !== undefined ? tok : (fonnteToken || getClientFonnteToken(currentBranch))).trim()
    if (!tokenToUse) {
      setFonnteStatus(null)
      return
    }
    setFonnteLoading(true)
    try {
      const res = await getDirectFonnteStatus(tokenToUse, currentBranch)
      if (res.reason === 'rate limit') {
        // Jangan timpa status aktif menjadi terputus saat terkena cooldown rate limit /device
        setFonnteStatus((prev) => {
          const preserved: FonnteDeviceStatus = {
            status: true,
            device_status: prev?.device_status || 'connect',
            device: prev?.device || WA_ADMIN.display,
            name: prev?.name || 'Fonnte Gateway',
            quota: prev?.quota || '1.000',
            reason: 'rate limit',
          }
          return preserved
        })
      } else if (res.status) {
        setFonnteStatus(res)
        try {
          localStorage.setItem(`serviceops_fonnte_status_cache_${currentBranch}`, JSON.stringify(res))
        } catch {}
      } else {
        setFonnteStatus(res)
      }
    } catch {
      // non-fatal
    } finally {
      setFonnteLoading(false)
    }
  }

  const fetchWaStatus = async () => {
    try {
      const headers = getWaHeaders()
      let res = await fetch(`/api/wa/status?branch=${encodeURIComponent(currentBranch)}`, { headers })
      if (res.status === 404) {
        res = await fetch(`/api/wa/bot-status?branch=${encodeURIComponent(currentBranch)}`, { headers })
      }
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
      const res = await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`, {
        headers: getWaHeaders(),
      })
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

  // Console state: Routing, Multi-choice Categories, and 24h Time
  const alertMode: AlertMode = 'active'
  const [targetRouting, setTargetRouting] = useState<TargetRouting>(() => {
    const saved = localStorage.getItem(`serviceops_target_routing_${currentBranch}`)
    if (saved === 'real' || saved === 'test') return saved
    const dbRouting = (db as any)?.waAlertConfig?.targetRouting ?? (db as any)?.waAlertSettings?.targetRouting
    if (dbRouting === 'real' || dbRouting === 'test') return dbRouting
    return 'test'
  })
  const [selectedCategories, setSelectedCategories] = useState<AlertCategoryKey[]>(() => {
    try {
      const saved = localStorage.getItem(`serviceops_selected_categories_${currentBranch}`)
      if (saved !== null) return JSON.parse(saved)
    } catch {}
    const dbCats = (db as any)?.waAlertConfig?.selectedCategories ?? (db as any)?.waAlertSettings?.selectedCategories
    if (Array.isArray(dbCats)) return dbCats
    return ['overdue', 'h7', 'h30', 'warranty30']
  })
  const [dailySendTime, setDailySendTime] = useState<string>(() => {
    const saved = localStorage.getItem(`serviceops_daily_send_time_${currentBranch}`)
    if (saved && /^\d{2}:\d{2}$/.test(saved)) return saved
    const dbTime = (db as any)?.waAlertConfig?.dailySendTime ?? (db as any)?.waAlertSettings?.dailySendTime
    if (dbTime && /^\d{2}:\d{2}$/.test(dbTime)) return dbTime
    return '08:30'
  })
  const [scheduleDays, setScheduleDays] = useState<'daily' | 'workdays'>(() => {
    const saved = localStorage.getItem(`serviceops_schedule_days_${currentBranch}`)
    if (saved === 'daily' || saved === 'workdays') return saved
    const dbDays = (db as any)?.waAlertConfig?.scheduleDays ?? (db as any)?.waAlertSettings?.scheduleDays
    if (dbDays === 'daily' || dbDays === 'workdays') return dbDays
    return 'workdays'
  })

  // Batas maksimum pesan dikirim per hari untuk masing-masing kategori
  const [categoryLimits, setCategoryLimits] = useState<Record<AlertCategoryKey, number>>(() => {
    try {
      const saved = localStorage.getItem(`serviceops_cat_limits_${currentBranch}`)
      if (saved) return JSON.parse(saved)
      const dbLimits = (db as any)?.waAlertConfig?.categoryLimits ?? (db as any)?.waAlertSettings?.categoryLimits
      if (dbLimits) return dbLimits
    } catch {}
    return { overdue: 1, h7: 1, h30: 1, warranty30: 1 }
  })

  const handleCategoryLimitChange = (catKey: AlertCategoryKey, val: number) => {
    const num = Math.max(1, Math.min(999, isNaN(val) ? 1 : val))
    setCategoryLimits((prev) => {
      const next = { ...prev, [catKey]: num }
      try {
        localStorage.setItem(`serviceops_cat_limits_${currentBranch}`, JSON.stringify(next))
      } catch {}
      return next
    })
  }

  // Jeda antar pesan (detik) - default 60 detik (1 menit)
  const [dispatchDelaySecs, setDispatchDelaySecs] = useState<number>(() => {
    const saved = localStorage.getItem(`serviceops_dispatch_delay_${currentBranch}`)
    if (saved === '') return 0
    if (saved !== null) {
      const parsed = parseInt(saved, 10)
      if (!isNaN(parsed)) return parsed
    }
    const dbDelay = (db as any)?.waAlertConfig?.dispatchDelaySecs ?? (db as any)?.waAlertSettings?.dispatchDelaySecs
    if (dbDelay !== undefined) return dbDelay
    return 60
  })

  // State string input manual agar pengguna leluasa mengetik angka tanpa ter-reset saat backspace atau dikosongkan
  const [manualDelayInput, setManualDelayInput] = useState<string>(() => {
    const saved = localStorage.getItem(`serviceops_dispatch_delay_${currentBranch}`)
    if (saved === '') return ''
    if (saved !== null) return saved
    const dbDelay = (db as any)?.waAlertConfig?.dispatchDelaySecs ?? (db as any)?.waAlertSettings?.dispatchDelaySecs
    if (dbDelay !== undefined) return dbDelay === 0 ? '' : String(dbDelay)
    return '60'
  })

  const handleDelayChange = (rawVal: string) => {
    // Hanya perbolehkan digit angka
    const cleaned = rawVal.replace(/\D/g, '')
    setManualDelayInput(cleaned)
    if (cleaned === '') {
      setDispatchDelaySecs(0)
      localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, '')
      return
    }
    const parsed = parseInt(cleaned, 10)
    if (!isNaN(parsed)) {
      const clamped = Math.min(600, parsed)
      setDispatchDelaySecs(clamped)
      localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, String(clamped))
    }
  }

  const handleDelayBlur = () => {
    if (manualDelayInput.trim() === '') {
      // Pertahankan tetap kosong jika pengguna memang menghapusnya sampai kosong
      setDispatchDelaySecs(0)
      localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, '')
      return
    }
    const parsed = parseInt(manualDelayInput, 10)
    if (!isNaN(parsed)) {
      const clamped = Math.min(600, Math.max(0, parsed))
      setManualDelayInput(String(clamped))
      setDispatchDelaySecs(clamped)
      localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, String(clamped))
    }
  }

  const handleSelectPresetDelay = (seconds: number) => {
    setManualDelayInput(String(seconds))
    setDispatchDelaySecs(seconds)
    localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, String(seconds))
  }

  // Pelacakan status alert riil: mana yang sudah di-WA vs belum di-WA
  const [waSentMap, setWaSentMap] = useState<Record<string, { sent: boolean; sentAt?: string }>>(() => {
    try {
      const saved = localStorage.getItem(`serviceops_wa_sent_${currentBranch}`)
      return saved ? JSON.parse(saved) : {}
    } catch {
      return {}
    }
  })

  const saveWaSentMap = (updated: Record<string, { sent: boolean; sentAt?: string }>) => {
    setWaSentMap(updated)
    try {
      localStorage.setItem(`serviceops_wa_sent_${currentBranch}`, JSON.stringify(updated))
    } catch {}
    try {
      if (db && typeof db === 'object') {
        ;(db as any).waSentMap = updated
        if ((db as any).waAlertConfig) {
          ;(db as any).waAlertConfig.waSentMap = updated
        }
        if ((db as any).waAlertSettings) {
          ;(db as any).waAlertSettings.waSentMap = updated
        }
      }
      saveWaAlertConfigToSupabase(
        currentBranch,
        {
          isLocked: isSettingsLocked,
          waSentMap: updated,
        },
        db,
      ).catch(() => {})
    } catch {}
  }

  // Filter & Multi-choice untuk Rangkuman Alert
  const [summaryStatusFilter, setSummaryStatusFilter] = useState<'all' | 'pending' | 'sent'>('all')
  const [summaryCategoryFilter, setSummaryCategoryFilter] = useState<'all' | AlertCategoryKey>('all')
  const [summarySearch, setSummarySearch] = useState<string>('')
  const [selectedSummaryIds, setSelectedSummaryIds] = useState<string[]>([])
  const [onlyPendingAlerts, setOnlyPendingAlerts] = useState<boolean>(true)
  const [summaryPage, setSummaryPage] = useState<number>(1)
  const [summaryPageSize, setSummaryPageSize] = useState<number>(10)

  // Runner state for real-time dispatch with countdown
  interface RunnerLogItem {
    id: string
    time: string
    recipient: string
    title: string
    ok: boolean
    error?: string
  }

  interface RunnerState {
    status: 'idle' | 'running' | 'waiting_delay' | 'paused' | 'completed' | 'cancelled'
    totalItems: number
    currentIndex: number
    currentItem: WaQueueItem | null
    countdownSecs: number
    logs: RunnerLogItem[]
  }

  const [runnerState, setRunnerState] = useState<RunnerState>({
    status: 'idle',
    totalItems: 0,
    currentIndex: 0,
    currentItem: null,
    countdownSecs: 0,
    logs: [],
  })
  const runnerAbortRef = useRef<boolean>(false)
  const runnerPauseRef = useRef<boolean>(false)
  const [resetKey, setResetKey] = useState<number>(0)

  // Live queue preview, counts, allItems, and grouped
  const { queue: rawQueue, categoryCounts, totalPending, allItems, grouped } = useMemo(() => {
    const todayYMD = new Date().toISOString().slice(0, 10)
    const dailyCounts = (db as any)?.waAlertConfig?.dailyDispatchedCounts?.[todayYMD] || (db as any)?.waAlertSettings?.dailyDispatchedCounts?.[todayYMD] || {}
    return buildAlertQueue(
      db,
      currentBranch,
      selectedCategories,
      alertMode,
      targetRouting,
      waTestPhone,
      selectedEmpName,
      waTemplates,
      categoryLimits,
      waSentMap,
      onlyPendingAlerts,
      dailyCounts
    )
  }, [db, currentBranch, selectedCategories, alertMode, targetRouting, waTestPhone, selectedEmpName, waTemplates, categoryLimits, waSentMap, onlyPendingAlerts, resetKey])

  const todayYMD = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const dailyDispatchedToday: Record<string, number> = useMemo(() => {
    return (db as any)?.waAlertConfig?.dailyDispatchedCounts?.[todayYMD] || (db as any)?.waAlertSettings?.dailyDispatchedCounts?.[todayYMD] || {}
  }, [db, todayYMD, resetKey])

  const totalTodayDispatched = useMemo(() => {
    return Object.values(dailyDispatchedToday).reduce((a, b) => a + (typeof b === 'number' ? b : 0), 0)
  }, [dailyDispatchedToday])

  // Otomatis isi teks uji coba dengan template resmi (Overdue atau item antrean pertama) jika masih kosong
  useEffect(() => {
    if (!waTestText) {
      const sample = grouped?.overdue?.[0]?.messageText || rawQueue?.[0]?.messageText
      if (sample) setWaTestText(sample)
    }
  }, [grouped, rawQueue, waTestText])

  // Antrean final: rawQueue sudah disaring dan dibatasi dengan benar oleh buildAlertQueue
  const previewQueue = rawQueue

  // Perhitungan Rangkuman Status Alert
  const summaryCounts = useMemo(() => {
    const items = allItems || []
    const total = items.length
    const sent = items.filter((it) => waSentMap[it.id]?.sent).length
    const pending = total - sent
    return { total, sent, pending }
  }, [allItems, waSentMap])

  // Data Rangkuman yang telah difilter
  const filteredSummaryItems = useMemo(() => {
    const items = allItems || []
    return items.filter((item) => {
      const isSent = Boolean(waSentMap[item.id]?.sent)
      if (summaryStatusFilter === 'pending' && isSent) return false
      if (summaryStatusFilter === 'sent' && !isSent) return false
      if (summaryCategoryFilter !== 'all' && item.category !== summaryCategoryFilter) return false
      if (summarySearch.trim()) {
        const q = summarySearch.toLowerCase().trim()
        const match =
          (item.realRecipientName && item.realRecipientName.toLowerCase().includes(q)) ||
          (item.realRecipientPhone && item.realRecipientPhone.includes(q)) ||
          (item.taskTitle && item.taskTitle.toLowerCase().includes(q)) ||
          (item.details.unitModel && item.details.unitModel.toLowerCase().includes(q)) ||
          (item.details.serial && item.details.serial.toLowerCase().includes(q)) ||
          (item.details.customerName && item.details.customerName.toLowerCase().includes(q))
        if (!match) return false
      }
      return true
    })
  }, [allItems, waSentMap, summaryStatusFilter, summaryCategoryFilter, summarySearch])

  // Reset halaman saat filter berubah
  useEffect(() => {
    setSummaryPage(1)
  }, [summaryStatusFilter, summaryCategoryFilter, summarySearch, summaryPageSize])

  const totalSummaryPages = useMemo(() => {
    if (summaryPageSize === 0) return 1
    return Math.max(1, Math.ceil(filteredSummaryItems.length / summaryPageSize))
  }, [filteredSummaryItems.length, summaryPageSize])

  const paginatedSummaryItems = useMemo(() => {
    if (summaryPageSize === 0) return filteredSummaryItems
    const start = (summaryPage - 1) * summaryPageSize
    return filteredSummaryItems.slice(start, start + summaryPageSize)
  }, [filteredSummaryItems, summaryPage, summaryPageSize])

  // Aksi Massal (Multi-choice) untuk Rangkuman Alert
  const handleBulkMarkSent = (sent: boolean) => {
    if (selectedSummaryIds.length === 0) return
    const nowIso = new Date().toISOString()
    const next = { ...waSentMap }
    for (const id of selectedSummaryIds) {
      next[id] = { sent, sentAt: sent ? nowIso : undefined }
    }
    saveWaSentMap(next)
    setSelectedSummaryIds([])
    setWaFeedback({
      type: 'ok',
      message: `✓ ${selectedSummaryIds.length} item berhasil ditandai sebagai ${sent ? 'Sudah Di-WA' : 'Belum Di-WA'}.`,
    })
  }

  // Toggle status satu baris
  const handleToggleSingleSent = (id: string) => {
    const isCurrentlySent = Boolean(waSentMap[id]?.sent)
    const next = {
      ...waSentMap,
      [id]: { sent: !isCurrentlySent, sentAt: !isCurrentlySent ? new Date().toISOString() : undefined },
    }
    saveWaSentMap(next)
  }

  const handleResetAllSentStatus = async () => {
    if (!window.confirm('Apakah Anda yakin ingin mereset seluruh status pengiriman WhatsApp cabang ini menjadi Belum Di-WA dan menyegarkan kuota hari ini?')) return
    saveWaSentMap({})
    try {
      localStorage.removeItem(`serviceops_last_auto_dispatched_${currentBranch}`)
      localStorage.setItem(`serviceops_wa_sent_${currentBranch}`, JSON.stringify({}))
      const todayStr = new Date().toISOString().slice(0, 10)
      const currentConfig = (db as any)?.waAlertConfig || (db as any)?.waAlertSettings || {}
      const existingDaily = { ...(currentConfig.dailyDispatchedCounts || {}) }
      delete existingDaily[todayStr]

      if (db && typeof db === 'object') {
        if ((db as any).waAlertConfig) {
          ;(db as any).waAlertConfig.dailyDispatchedCounts = existingDaily
          ;(db as any).waAlertConfig.lastDispatchedSchedule = ''
          ;(db as any).waAlertConfig.waSentMap = {}
        }
        if ((db as any).waAlertSettings) {
          ;(db as any).waAlertSettings.dailyDispatchedCounts = existingDaily
          ;(db as any).waAlertSettings.lastDispatchedSchedule = ''
          ;(db as any).waAlertSettings.waSentMap = {}
        }
        ;(db as any).waSentMap = {}
      }

      setResetKey((k) => k + 1)

      await saveWaAlertConfigToSupabase(currentBranch, {
        isLocked: isSettingsLocked,
        waSentMap: {},
        lastDispatchedSchedule: '',
        dailyDispatchedCounts: existingDaily,
      }, db)
    } catch {}

    setWaFeedback({
      type: 'ok',
      message: '✓ Seluruh status pengiriman dan kuota harian hari ini berhasil direset. Semua kategori kembali siap dikirim.',
    })
  }

  const toggleCategory = (key: AlertCategoryKey) => {
    setSelectedCategories((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
      try {
        localStorage.setItem(`serviceops_selected_categories_${currentBranch}`, JSON.stringify(next))
      } catch {}
      return next
    })
  }

  const selectAllCategories = () => {
    const all: AlertCategoryKey[] = ['overdue', 'h7', 'h30', 'warranty30']
    setSelectedCategories(all)
    try {
      localStorage.setItem(`serviceops_selected_categories_${currentBranch}`, JSON.stringify(all))
    } catch {}
  }

  const clearAllCategories = () => {
    setSelectedCategories([])
    try {
      localStorage.setItem(`serviceops_selected_categories_${currentBranch}`, JSON.stringify([]))
    } catch {}
  }

  const [isSettingsLocked, setIsSettingsLocked] = useState<boolean>(() => {
    const savedLocked = localStorage.getItem(`serviceops_alert_locked_${currentBranch}`)
    if (savedLocked !== null) return savedLocked !== 'false'
    const dbLocked = (db as any)?.waAlertConfig?.isLocked ?? (db as any)?.waAlertSettings?.isLocked
    if (dbLocked !== undefined) return dbLocked !== false
    return true // Default selalu Terkunci & Aktif kecuali di-jeda secara eksplisit
  })

  // Sinkronkan state lokal WhatsApp saat cabang aktif berganti atau database ter-load
  useEffect(() => {
    const savedLocked = localStorage.getItem(`serviceops_alert_locked_${currentBranch}`)
    const dbLocked = (db as any)?.waAlertConfig?.isLocked ?? (db as any)?.waAlertSettings?.isLocked
    setIsSettingsLocked(savedLocked !== null ? savedLocked !== 'false' : (dbLocked !== undefined ? dbLocked !== false : true))

    const savedTime = localStorage.getItem(`serviceops_daily_send_time_${currentBranch}`)
    const dbTime = (db as any)?.waAlertConfig?.dailySendTime ?? (db as any)?.waAlertSettings?.dailySendTime
    if (savedTime && /^\d{2}:\d{2}$/.test(savedTime)) {
      setDailySendTime(savedTime)
    } else if (dbTime && /^\d{2}:\d{2}$/.test(dbTime)) {
      setDailySendTime(dbTime)
    }

    const savedDays = localStorage.getItem(`serviceops_schedule_days_${currentBranch}`)
    const dbDays = (db as any)?.waAlertConfig?.scheduleDays ?? (db as any)?.waAlertSettings?.scheduleDays
    if (savedDays === 'daily' || savedDays === 'workdays') {
      setScheduleDays(savedDays)
    } else if (dbDays === 'daily' || dbDays === 'workdays') {
      setScheduleDays(dbDays)
    }

    const savedRouting = localStorage.getItem(`serviceops_target_routing_${currentBranch}`)
    const dbRouting = (db as any)?.waAlertConfig?.targetRouting ?? (db as any)?.waAlertSettings?.targetRouting
    if (savedRouting === 'real' || savedRouting === 'test') {
      setTargetRouting(savedRouting)
    } else if (dbRouting === 'real' || dbRouting === 'test') {
      setTargetRouting(dbRouting)
    }

    const savedCats = localStorage.getItem(`serviceops_selected_categories_${currentBranch}`)
    if (savedCats !== null) {
      try {
        setSelectedCategories(JSON.parse(savedCats))
      } catch {}
    } else {
      const dbCats = (db as any)?.waAlertConfig?.selectedCategories ?? (db as any)?.waAlertSettings?.selectedCategories
      if (Array.isArray(dbCats)) {
        setSelectedCategories(dbCats)
      }
    }
  }, [currentBranch, db])

  /**
   * Tampilkan setelan yang BENAR-BENAR dipakai cron.
   * Cron membaca PocketBase (dbData.waAlertConfig), jadi itu sumber utamanya;
   * file setelan lokal hanya cadangan bila PocketBase tidak bisa dibaca.
   */
  const loadWaSyncInfo = async () => {
    try {
      // 1. Sumber utama: PocketBase (yang dibaca cron)
      const cloudCfg: any = await loadWaAlertConfigFromSupabase(currentBranch)
      if (cloudCfg) {
        const t = cloudCfg.dailySendTime || cloudCfg.overdue?.sendTime || '-'
        setWaSyncInfo({
          savedAtWib: cloudCfg.updatedAt ? new Date(new Date(cloudCfg.updatedAt).getTime() + 7 * 3600 * 1000).toISOString().slice(11, 16) : '-',
          sendTime: t,
          scheduleDays: cloudCfg.scheduleDays,
          source: 'PocketBase (dipakai cron)',
          isLocked: cloudCfg.isLocked !== false,
        })
        return
      }
    } catch { /* lanjut ke cadangan */ }
    try {
      // 2. Cadangan: file setelan di server
      const res = await fetch(`/api/wa/settings-sync?branch=${encodeURIComponent(currentBranch)}`)
      const data = await res.json()
      if (data?.ok && data?.exists) {
        const t = data.settings?.overdue?.sendTime || data.settings?.h7?.sendTime || '-'
        setWaSyncInfo({ savedAtWib: data.savedAtWib, sendTime: t, scheduleDays: data.settings?.scheduleDays, source: 'file server' })
      } else {
        setWaSyncInfo(null)
      }
    } catch {
      setWaSyncInfo(null)
    }
  }

  const fetchAlertSettings = async () => {
    // 1. Coba ambil dari Supabase Cloud (sumber kebenaran multi-device & runner cloud 24 jam)
    try {
      const cloudCfg = await loadWaAlertConfigFromSupabase(currentBranch)
      if (cloudCfg) {
        setIsSettingsLocked(cloudCfg.isLocked !== false)
        if (cloudCfg.targetRouting) setTargetRouting(cloudCfg.targetRouting)
        if (cloudCfg.dailySendTime) setDailySendTime(cloudCfg.dailySendTime)
        if (cloudCfg.dispatchDelaySecs !== undefined) {
          setDispatchDelaySecs(cloudCfg.dispatchDelaySecs)
          setManualDelayInput(cloudCfg.dispatchDelaySecs === 0 ? '' : String(cloudCfg.dispatchDelaySecs))
        }
        const isPlb = currentBranch === 'PLB'
        if (cloudCfg.testPhone) {
          setWaTestPhone(cloudCfg.testPhone)
          localStorage.setItem(`serviceops_wa_test_phone_${currentBranch}`, cloudCfg.testPhone)
        } else {
          setWaTestPhone(WA_ADMIN.display)
        }
        if (cloudCfg.testName) {
          setSelectedEmpName(cloudCfg.testName)
          localStorage.setItem(`serviceops_wa_test_name_${currentBranch}`, cloudCfg.testName)
        } else {
          setSelectedEmpName('Rohim')
        }
        if (cloudCfg.fonnteToken !== undefined) {
          let tokenToUse = cloudCfg.fonnteToken
          if (!isPlb && tokenToUse === 'njaQKQZrMSkQ6P2YxgUN') {
            tokenToUse = ''
          }
          setFonnteToken(tokenToUse)
          setClientFonnteToken(tokenToUse, currentBranch)
          fetchFonnteStatus(tokenToUse)
        } else {
          const tok = getClientFonnteToken(currentBranch)
          setFonnteToken(tok)
          fetchFonnteStatus(tok)
        }
        if (Array.isArray(cloudCfg.selectedCategories)) {
          setSelectedCategories(cloudCfg.selectedCategories as AlertCategoryKey[])
          try {
            localStorage.setItem(`serviceops_selected_categories_${currentBranch}`, JSON.stringify(cloudCfg.selectedCategories))
          } catch {}
        }
        if (cloudCfg.waSentMap) setWaSentMap(cloudCfg.waSentMap)
        if (cloudCfg.categoryLimits) {
          setCategoryLimits(cloudCfg.categoryLimits as any)
          localStorage.setItem(`serviceops_cat_limits_${currentBranch}`, JSON.stringify(cloudCfg.categoryLimits))
        }

        if (cloudCfg.scheduleDays) {
          setScheduleDays(cloudCfg.scheduleDays)
          localStorage.setItem(`serviceops_schedule_days_${currentBranch}`, cloudCfg.scheduleDays)
        }
        if (cloudCfg.dailyDigestSendTime) {
          try { localStorage.setItem(`serviceops_digest_send_time_${currentBranch}`, cloudCfg.dailyDigestSendTime) } catch {}
        }
        if (cloudCfg.dailyDigestEnabled !== undefined) {
          try { localStorage.setItem(`serviceops_digest_enabled_${currentBranch}`, String(cloudCfg.dailyDigestEnabled)) } catch {}
        }
        if (cloudCfg.dailyDigestScheduleDays) {
          try { localStorage.setItem(`serviceops_digest_schedule_days_${currentBranch}`, cloudCfg.dailyDigestScheduleDays) } catch {}
        }
        if (cloudCfg.dailyDigestPhone) {
          try { localStorage.setItem(`serviceops_digest_phone_${currentBranch}`, cloudCfg.dailyDigestPhone) } catch {}
        }
        if (cloudCfg.dailyDigestCategories) {
          try { localStorage.setItem(`serviceops_digest_categories_${currentBranch}`, JSON.stringify(cloudCfg.dailyDigestCategories)) } catch {}
        }
        localStorage.setItem(`serviceops_alert_locked_${currentBranch}`, String(cloudCfg.isLocked !== false))
        if (cloudCfg.alertMode) localStorage.setItem(`serviceops_alert_mode_${currentBranch}`, cloudCfg.alertMode)
        if (cloudCfg.targetRouting) localStorage.setItem(`serviceops_target_routing_${currentBranch}`, cloudCfg.targetRouting)
        if (cloudCfg.dailySendTime) localStorage.setItem(`serviceops_daily_send_time_${currentBranch}`, cloudCfg.dailySendTime)
        localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, cloudCfg.dispatchDelaySecs === 0 ? '' : String(cloudCfg.dispatchDelaySecs ?? 60))

        if (db && typeof db === 'object') {
          ;(db as any).waAlertConfig = { ...cloudCfg }
          ;(db as any).waAlertSettings = { ...cloudCfg }
        }
        setResetKey((k) => k + 1)
        return
      }
    } catch (err) {
      console.warn('[Supabase] Error fetchAlertSettings:', err)
    }

    // 2. Fallback server API lokal dev
    try {
      const res = await fetch(`/api/wa/alert-settings?branch=${encodeURIComponent(currentBranch)}`)
      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json()
        if (data.ok && data.settings) {
          const s = { ...DEFAULT_ALERT_SETTINGS, ...data.settings }
          setAlertSettings(s)
          localStorage.setItem(`serviceops_alert_settings_${currentBranch}`, JSON.stringify(data.settings))
          const savedDailyTime = localStorage.getItem(`serviceops_daily_send_time_${currentBranch}`)
          if (savedDailyTime) {
            setDailySendTime(savedDailyTime)
          } else if (s.h7?.sendTime) {
            setDailySendTime(s.h7.sendTime)
          }
          if (s.dispatchDelaySecs !== undefined) {
            setDispatchDelaySecs(s.dispatchDelaySecs)
            setManualDelayInput(s.dispatchDelaySecs === 0 ? '' : String(s.dispatchDelaySecs))
          }
          if (s.waSentMap) setWaSentMap(s.waSentMap)
          return
        }
      }
    } catch {}

    // 3. Fallback localStorage browser & DB lokal
    try {
      const savedLocked = localStorage.getItem(`serviceops_alert_locked_${currentBranch}`)
      const dbLocked = (db as any)?.waAlertConfig?.isLocked ?? (db as any)?.waAlertSettings?.isLocked
      setIsSettingsLocked(savedLocked !== null ? savedLocked !== 'false' : (dbLocked !== undefined ? dbLocked !== false : true))

      const savedDailyTime = localStorage.getItem(`serviceops_daily_send_time_${currentBranch}`)
      const dbTime = (db as any)?.waAlertConfig?.dailySendTime ?? (db as any)?.waAlertSettings?.dailySendTime
      if (savedDailyTime) {
        setDailySendTime(savedDailyTime)
      } else if (dbTime) {
        setDailySendTime(dbTime)
      }
      const savedDelay = localStorage.getItem(`serviceops_dispatch_delay_${currentBranch}`)
      if (savedDelay !== null) {
        if (savedDelay === '') {
          setDispatchDelaySecs(0)
          setManualDelayInput('')
        } else {
          const parsed = parseInt(savedDelay, 10)
          if (!isNaN(parsed)) {
            setDispatchDelaySecs(parsed)
            setManualDelayInput(String(parsed))
          }
        }
      }
      const saved = localStorage.getItem(`serviceops_alert_settings_${currentBranch}`)
      if (saved) {
        const s = { ...DEFAULT_ALERT_SETTINGS, ...JSON.parse(saved) }
        setAlertSettings(s)
        if (savedDailyTime) {
          setDailySendTime(savedDailyTime)
        } else if (s.h7?.sendTime) {
          setDailySendTime(s.h7.sendTime)
        }
        if (s.dispatchDelaySecs !== undefined && savedDelay === null) {
          setDispatchDelaySecs(s.dispatchDelaySecs)
          setManualDelayInput(s.dispatchDelaySecs === 0 ? '' : String(s.dispatchDelaySecs))
        }
        if (s.waSentMap) setWaSentMap(s.waSentMap)
      }
      const savedDays = localStorage.getItem(`serviceops_schedule_days_${currentBranch}`)
      if (savedDays) {
        setScheduleDays(savedDays as 'daily' | 'workdays')
      }
      const savedLimits = localStorage.getItem(`serviceops_cat_limits_${currentBranch}`)
      if (savedLimits) {
        setCategoryLimits(JSON.parse(savedLimits))
      }
      const savedPhone = localStorage.getItem(`serviceops_wa_test_phone_${currentBranch}`)
      if (savedPhone) setWaTestPhone(savedPhone)
      const savedName = localStorage.getItem(`serviceops_wa_test_name_${currentBranch}`)
      if (savedName) setSelectedEmpName(savedName)
      const tok = getClientFonnteToken(currentBranch)
      setFonnteToken(tok)
      fetchFonnteStatus(tok)
    } catch {}
  }

  const handleTimeChange = async (newHour: string, newMinute?: string) => {
    let newTime = ''
    if (newMinute !== undefined) {
      newTime = `${newHour.padStart(2, '0')}:${newMinute.padStart(2, '0')}`
    } else {
      // input langsung format "HH:MM"
      newTime = newHour
    }
    if (!/^\d{2}:\d{2}$/.test(newTime)) return
    setDailySendTime(newTime)
    setIsSettingsLocked(true)
    localStorage.setItem(`serviceops_daily_send_time_${currentBranch}`, newTime)
    localStorage.setItem(`serviceops_alert_locked_${currentBranch}`, 'true')
    localStorage.removeItem(`serviceops_last_auto_dispatched_${currentBranch}`)

    const todayStr = new Date().toISOString().slice(0, 10)
    const currentConfig = (db as any)?.waAlertConfig || (db as any)?.waAlertSettings || {}
    const existingDaily = { ...(currentConfig.dailyDispatchedCounts || {}) }
    // Jika jam jadwal diubah ke jam baru pada hari yang sama, otomatis refresh kuota hari ini & reset status terkirim
    delete existingDaily[todayStr]

    // Reset status pengiriman ke Belum Di-WA agar seluruh antrean alert siap dikirim pada jam baru
    setWaSentMap({})
    try {
      localStorage.setItem(`serviceops_wa_sent_${currentBranch}`, JSON.stringify({}))
    } catch {}

    if (db && typeof db === 'object') {
      if ((db as any).waAlertConfig) {
        ;(db as any).waAlertConfig.dailySendTime = newTime
        ;(db as any).waAlertConfig.isLocked = true
        ;(db as any).waAlertConfig.lastDispatchedSchedule = ''
        ;(db as any).waAlertConfig.dailyDispatchedCounts = existingDaily
        ;(db as any).waAlertConfig.waSentMap = {}
      }
      if ((db as any).waAlertSettings) {
        ;(db as any).waAlertSettings.dailySendTime = newTime
        ;(db as any).waAlertSettings.isLocked = true
        ;(db as any).waAlertSettings.lastDispatchedSchedule = ''
        ;(db as any).waAlertSettings.dailyDispatchedCounts = existingDaily
        ;(db as any).waAlertSettings.waSentMap = {}
      }
      ;(db as any).waSentMap = {}
    }

    setResetKey((k) => k + 1)

    const updated: WaAlertSettings = { ...alertSettings }
    const cats: AlertCategoryKey[] = ['overdue', 'h7', 'h30', 'warranty30']
    for (const c of cats) {
      if (updated[c]) {
        updated[c] = { ...updated[c], sendTime: newTime }
      }
    }
    setAlertSettings(updated)
    localStorage.setItem(`serviceops_alert_settings_${currentBranch}`, JSON.stringify(updated))

    try {
      setSavingAlertSettings(true)
      const cloudOk = await saveWaAlertConfigToSupabase(currentBranch, {
        dailySendTime: newTime,
        isLocked: true,
        lastDispatchedSchedule: '',
        dailyDispatchedCounts: existingDaily,
        waSentMap: {},
      }, db)

      // Sinkronkan langsung ke disk server VPS
      try {
        await fetch(`/api/wa/alert-settings?branch=${encodeURIComponent(currentBranch)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branch: currentBranch, settings: updated, dailySendTime: newTime, isLocked: true }),
        })
      } catch {}

      if (cloudOk) {
        setWaFeedback({
          type: 'ok',
          message: `⏰ Jam kirim diubah ke ${newTime} WIB! Status pengiriman & kuota harian otomatis di-reset sehingga seluruh alert (${selectedCategories.length} kategori) langsung siap dikirim.`,
        })
      }
    } catch (err) {
      console.warn('Auto-save time error:', err)
    } finally {
      setSavingAlertSettings(false)
    }
  }

  const handleScheduleDaysChange = async (newDays: 'daily' | 'workdays') => {
    setScheduleDays(newDays)
    localStorage.setItem(`serviceops_schedule_days_${currentBranch}`, newDays)
    if (db && typeof db === 'object') {
      if ((db as any).waAlertConfig) (db as any).waAlertConfig.scheduleDays = newDays
      if ((db as any).waAlertSettings) (db as any).waAlertSettings.scheduleDays = newDays
    }
    try {
      setSavingAlertSettings(true)
      const cloudOk = await saveWaAlertConfigToSupabase(currentBranch, {
        scheduleDays: newDays,
        isLocked: true,
      }, db)
      if (cloudOk) {
        setWaFeedback({
          type: 'ok',
          message: `📅 Frekuensi hari berhasil diubah (${newDays === 'workdays' ? 'Senin–Jumat' : 'Setiap Hari'}) & tersimpan di Cloud!`,
        })
      }
    } catch (err) {
      console.warn('Auto-save schedule days error:', err)
    } finally {
      setSavingAlertSettings(false)
    }
  }

  const handleLockAndSaveSettings = async () => {
    setSavingAlertSettings(true)
    setWaFeedback(null)
    try {
      const safeCategories = selectedCategories

      const effectiveDelay = manualDelayInput.trim() === '' ? 0 : dispatchDelaySecs

      const updated: WaAlertSettings = { ...alertSettings }
      const cats: AlertCategoryKey[] = ['overdue', 'h7', 'h30', 'warranty30']
      for (const c of cats) {
        updated[c] = {
          enabled: safeCategories.includes(c),
          sendTime: dailySendTime,
          testMode: targetRouting === 'test',
          testPhone: waTestPhone,
        }
      }
      updated.dispatchDelaySecs = effectiveDelay
      updated.waSentMap = waSentMap

      setAlertSettings(updated)
      localStorage.setItem(`serviceops_alert_settings_${currentBranch}`, JSON.stringify(updated))
      localStorage.setItem(`serviceops_alert_mode_${currentBranch}`, alertMode)
      localStorage.setItem(`serviceops_target_routing_${currentBranch}`, targetRouting)
      localStorage.setItem(`serviceops_daily_send_time_${currentBranch}`, dailySendTime)
      localStorage.setItem(`serviceops_schedule_days_${currentBranch}`, scheduleDays)
      localStorage.setItem(`serviceops_dispatch_delay_${currentBranch}`, manualDelayInput.trim() === '' ? '' : String(effectiveDelay))
      localStorage.setItem(`serviceops_cat_limits_${currentBranch}`, JSON.stringify(categoryLimits))
      localStorage.setItem(`serviceops_wa_test_phone_${currentBranch}`, waTestPhone)
      localStorage.setItem(`serviceops_wa_test_name_${currentBranch}`, selectedEmpName || '')
      localStorage.setItem(`serviceops_selected_categories_${currentBranch}`, JSON.stringify(safeCategories))
      setClientFonnteToken(fonnteToken, currentBranch)
      localStorage.setItem(`serviceops_alert_locked_${currentBranch}`, 'true')
      localStorage.removeItem(`serviceops_last_auto_dispatched_${currentBranch}`)
      setIsSettingsLocked(true)

      // Simpan ke PocketBase Cloud (untuk eksekusi 24 jam via Cron)
      const currentConfig = (db as any)?.waAlertConfig || (db as any)?.waAlertSettings || {}
      const cloudPayload: Partial<CloudWaAlertConfig> & { isLocked: boolean } = {
        isLocked: true,
        alertMode,
        targetRouting,
        testPhone: waTestPhone,
        testName: selectedEmpName || (currentBranch === 'PLB' ? 'Rohim' : ''),
        selectedCategories: safeCategories as string[],
        dailySendTime,
        scheduleDays,
        dispatchDelaySecs: effectiveDelay,
        fonnteToken: (fonnteToken || getClientFonnteToken(currentBranch)).trim(),
        waSentMap,
        categoryLimits,
        onlyPendingAlerts,
        dailyDispatchedCounts: currentConfig.dailyDispatchedCounts || {},
      }
      if (db && typeof db === 'object') {
        ;(db as any).waAlertConfig = { ...cloudPayload };
        ;(db as any).waAlertSettings = { ...cloudPayload };
      }

      const cloudOk = await saveWaAlertConfigToSupabase(currentBranch, cloudPayload, db)

      // Coba juga ke server dev lokal jika ada
      try {
        await fetch(`/api/wa/alert-settings?branch=${encodeURIComponent(currentBranch)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ branch: currentBranch, settings: updated }),
        })
      } catch {}

      await loadWaSyncInfo()

      const daysLabel = scheduleDays === 'workdays' ? 'Senin–Jumat' : 'Setiap Hari'
      if (cloudOk) {
        setWaFeedback({
          type: 'ok',
          message: `🔒 Settingan berhasil dikunci & disinkronkan ke Cloud (Jadwal: ${dailySendTime} WIB • ${daysLabel}). Auto-alert Fonnte siap dieksekusi 24 jam.`,
        })
      } else {
        setWaFeedback({
          type: 'ok',
          message: `🔒 Settingan berhasil dikunci di browser (Jadwal: ${dailySendTime} WIB • ${daysLabel}).`,
        })
      }
    } catch {
      setWaFeedback({ type: 'ok', message: '🔒 Settingan disimpan dan dikunci di browser.' })
    } finally {
      setSavingAlertSettings(false)
    }
  }

  const handleUnlockSettings = async () => {
    setIsSettingsLocked(false)
    localStorage.setItem(`serviceops_alert_locked_${currentBranch}`, 'false')
    if (db && typeof db === 'object') {
      if ((db as any).waAlertConfig) { (db as any).waAlertConfig.isLocked = false; }
      if ((db as any).waAlertSettings) { (db as any).waAlertSettings.isLocked = false; }
    }
    try {
      await saveWaAlertConfigToSupabase(currentBranch, {
        isLocked: false,
        dailySendTime,
      }, db)
    } catch {}
    setWaFeedback({
      type: 'ok',
      message: '⏸️ Auto-alert WhatsApp dijeda sementara. Klik tombol "🔒 Kunci & Simpan" untuk mengaktifkan kembali.',
    })
  }

  const [testingCloudCron, setTestingCloudCron] = useState(false)

  const handleTriggerCloudCron = async () => {
    setTestingCloudCron(true)
    setWaFeedback(null)
    try {
      const res = await fetch(`/api/cron/wa-alert?force=true&branch=${encodeURIComponent(currentBranch)}`)
      const data = await res.json()
      if (data.ok) {
        const branchRes = Array.isArray(data.results) ? data.results.find((r: any) => r.branch === currentBranch) || data.results[0] : null
        if (branchRes?.status === 'dispatched' || branchRes?.status === 'success') {
          setWaFeedback({
            type: 'ok',
            message: `✓ Cron Cloud berhasil dijalankan! Terkirim: ${branchRes.sentCount ?? branchRes.queueTotal ?? 0}, Gagal: ${branchRes.failCount ?? 0}.`,
          })
        } else if (branchRes?.status === 'skipped') {
          setWaFeedback({
            type: 'ok',
            message: `ℹ️ Cron Cloud dilewati: ${branchRes.reason}`,
          })
        } else {
          setWaFeedback({
            type: 'ok',
            message: `✓ Respons Cron Cloud: ${data.message || 'Selesai diproses.'}`,
          })
        }
        await fetchAlertSettings()
      } else {
        setWaFeedback({
          type: 'err',
          message: `Gagal menjalankan Cron Cloud: ${data.error || 'Server error'}`,
        })
      }
    } catch (err: any) {
      setWaFeedback({
        type: 'err',
        message: `Gagal memanggil API Cron Cloud: ${err?.message || 'Koneksi terputus'}`,
      })
    } finally {
      setTestingCloudCron(false)
    }
  }

  const handleSaveAlertSettings = handleLockAndSaveSettings

  const handleStartDispatch = async (isAutoTrigger: boolean | React.MouseEvent = false) => {
    const isAuto = typeof isAutoTrigger === 'boolean' ? isAutoTrigger : false
    if (previewQueue.length === 0) {
      setWaFeedback({
        type: 'err',
        message: 'Tidak ada item alert yang memenuhi kriteria untuk kategori yang dipilih saat ini.',
      })
      return
    }

    if (targetRouting === 'real' && !isAuto) {
      const ok = window.confirm(
        `⚠️ KONFIRMASI PENGIRIMAN DATA RIIL\n\n` +
        `Sebanyak ${previewQueue.length} pesan WhatsApp akan dikirimkan LANGSUNG ke nomor HP Customer dan Mekanik asli.\n\n` +
        `Jeda antar pesan: ${dispatchDelaySecs > 0 ? `${dispatchDelaySecs} detik` : 'Tanpa jeda (langsung)'}\n\n` +
        `Apakah Anda yakin ingin memulai pengiriman sekarang?`
      )
      if (!ok) return
    }

    runnerAbortRef.current = false
    runnerPauseRef.current = false

    setRunnerState({
      status: 'running',
      totalItems: previewQueue.length,
      currentIndex: 0,
      currentItem: previewQueue[0],
      countdownSecs: 0,
      logs: [],
    })

    // Jeda aman antar pesan: memakai setting manual untuk semua mode
    const delaySecs = Math.max(0, dispatchDelaySecs || 0)

    for (let i = 0; i < previewQueue.length; i++) {
      if (runnerAbortRef.current) {
        setRunnerState((prev) => ({ ...prev, status: 'cancelled' }))
        break
      }

      while (runnerPauseRef.current) {
        if (runnerAbortRef.current) break
        await new Promise((r) => setTimeout(r, 400))
      }
      if (runnerAbortRef.current) {
        setRunnerState((prev) => ({ ...prev, status: 'cancelled' }))
        break
      }

      const item = previewQueue[i]
      setRunnerState((prev) => ({
        ...prev,
        status: 'running',
        currentIndex: i + 1,
        currentItem: item,
        countdownSecs: 0,
      }))

      let success = false
      let errMsg = ''
      const effectiveFonnteToken = (fonnteToken || getClientFonnteToken(currentBranch)).trim()

      // 1. Coba kirim via server WhatsApp Bot VPS / lokal (/api/wa/send-test) terlebih dahulu (100% Gratis via Baileys)
      try {
        const res = await fetch('/api/wa/send-test', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            branch: currentBranch,
            phone: item.targetPhone,
            text: item.messageText,
            taskTitle: item.taskTitle,
          }),
        })
        const contentType = res.headers.get('content-type') || ''
        if (res.ok && contentType.includes('application/json')) {
          const data = await res.json()
          if (data.ok) {
            success = true
          } else {
            errMsg = data.error || 'Gagal mengirim pesan via WhatsApp Bot'
          }
        }
      } catch (err: any) {
        errMsg = err?.message || 'Server WhatsApp Bot tidak terjangkau'
      }

      // 2. Fallback: Direct Fonnte Cloud API jika WhatsApp Bot lokal belum terhubung dan ada token Fonnte
      if (!success && effectiveFonnteToken) {
        try {
          const fRes = await sendDirectFonnteMessage(item.targetPhone, item.messageText, effectiveFonnteToken, currentBranch)
          if (fRes.ok) {
            success = true
            errMsg = ''
          } else {
            errMsg = fRes.error || errMsg
          }
        } catch (fe: any) {
          errMsg = fe?.message || errMsg
        }
      }

      const nowTime = formatTime24(new Date().toISOString())
      setRunnerState((prev) => ({
        ...prev,
        logs: [
          {
            id: `${item.id}_${Date.now()}`,
            time: nowTime,
            recipient: `${item.targetName} (${item.targetPhone})`,
            title: item.taskTitle,
            ok: success,
            error: errMsg,
          },
          ...prev.logs,
        ],
      }))

      fetchWaHistory()

      // Jika berhasil terkirim dan berada pada Mode Kirim Data Riil, otomatis tandai item sebagai Sudah Di-WA
      if (success && targetRouting === 'real') {
        setWaSentMap((prev) => {
          const next = {
            ...prev,
            [item.id]: { sent: true, sentAt: new Date().toISOString() },
          }
          saveWaSentMap(next)
          return next
        })
      }

      // Jika bukan pesan terakhir dan belum dihentikan, tunggu jeda aman (countdown)
      if (i < previewQueue.length - 1 && !runnerAbortRef.current && delaySecs > 0) {
        setRunnerState((prev) => ({ ...prev, status: 'waiting_delay', countdownSecs: delaySecs }))
        for (let s = delaySecs; s > 0; s--) {
          if (runnerAbortRef.current) break
          while (runnerPauseRef.current) {
            if (runnerAbortRef.current) break
            await new Promise((r) => setTimeout(r, 400))
          }
          if (runnerAbortRef.current) break
          setRunnerState((prev) => ({ ...prev, countdownSecs: s }))
          await new Promise((r) => setTimeout(r, 1000))
        }
      }
    }

    if (!runnerAbortRef.current) {
      setRunnerState((prev) => ({ ...prev, status: 'completed', countdownSecs: 0 }))
      setWaFeedback({
        type: 'ok',
        message: `🎉 Selesai! Seluruh antrean pengiriman WhatsApp (${previewQueue.length} pesan) telah diproses.`,
      })

      // Update lastDispatchedSchedule & dailyDispatchedCounts di Supabase Cloud & localStorage
      const now = new Date()
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      const scheduleKey = `${todayStr}_${dailySendTime}`
      localStorage.setItem(`serviceops_last_auto_dispatched_${currentBranch}`, scheduleKey)

      const currentConfig = (db as any)?.waAlertConfig || (db as any)?.waAlertSettings || {}
      const existingDaily = currentConfig.dailyDispatchedCounts || {}
      const todayCounts = { ...(existingDaily[todayStr] || {}) }
      for (const item of previewQueue) {
        if (item.category) {
          todayCounts[item.category] = (todayCounts[item.category] || 0) + 1
        }
      }
      const updatedDaily = { ...existingDaily, [todayStr]: todayCounts }
      if (db && typeof db === 'object') {
        if ((db as any).waAlertConfig) (db as any).waAlertConfig.dailyDispatchedCounts = updatedDaily
        if ((db as any).waAlertSettings) (db as any).waAlertSettings.dailyDispatchedCounts = updatedDaily
      }
      setResetKey((k) => k + 1)
      saveWaAlertConfigToSupabase(currentBranch, {
        isLocked: isSettingsLocked,
        lastDispatchedSchedule: scheduleKey,
        lastDispatchedAt: new Date().toISOString(),
        dailyDispatchedCounts: updatedDaily,
      }, db).catch(console.warn)
    } else {
      setWaFeedback({
        type: 'ok',
        message: '⏹️ Pengiriman antrean WhatsApp dihentikan oleh pengguna.',
      })
    }
  }

  const handlePauseResumeRunner = () => {
    runnerPauseRef.current = !runnerPauseRef.current
    setRunnerState((prev) => ({
      ...prev,
      status: runnerPauseRef.current ? 'paused' : (prev.countdownSecs > 0 ? 'waiting_delay' : 'running'),
    }))
  }

  const handleStopRunner = () => {
    if (window.confirm('Hentikan seluruh proses pengiriman antrean WhatsApp sekarang?')) {
      runnerAbortRef.current = true
      runnerPauseRef.current = false
    }
  }

  const handleCloseRunner = () => {
    if (runnerState.status === 'running' || runnerState.status === 'waiting_delay' || runnerState.status === 'paused') {
      if (!window.confirm('Proses pengiriman sedang berjalan. Apakah Anda ingin menghentikan dan menutup panel runner?')) {
        return
      }
      runnerAbortRef.current = true
      runnerPauseRef.current = false
    }
    setRunnerState({
      status: 'idle',
      totalItems: 0,
      currentIndex: 0,
      currentItem: null,
      countdownSecs: 0,
      logs: [],
    })
  }

  const handleClearHistory = async () => {
    if (!confirm('Apakah Anda yakin ingin menghapus semua log riwayat pesan WhatsApp hari ini?')) return
    try {
      await fetch(`/api/wa/history?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'DELETE',
        headers: getWaHeaders(),
      })
      setWaHistory([])
      setWaFeedback({ type: 'ok', message: '✅ Riwayat pesan WhatsApp berhasil dibersihkan.' })
    } catch {
      setWaHistory([])
      setWaFeedback({ type: 'ok', message: '✅ Riwayat tampilan berhasil dibersihkan.' })
    }
  }

  useEffect(() => {
    if (!canEdit) return

    fetchFonnteStatus()
    fetchWaStatus()
    fetchWaHistory()
    fetchAlertSettings()

    if (activeTab === 'whatsapp') {
      // Baileys status hanya dipoll saat tab aktif
      const timer = setInterval(() => {
        fetchWaStatus()
      }, 5000)

      // Fonnte cukup dipoll setiap 60 detik agar tidak terkena rate limit
      const fonnteTimer = setInterval(() => {
        fetchFonnteStatus()
      }, 60000)

      return () => {
        clearInterval(timer)
        clearInterval(fonnteTimer)
      }
    }
  }, [canEdit, activeTab, currentBranch])


  const handleWaConnect = async (force = false) => {
    setWaLoading(true)
    setWaFeedback(null)
    try {
      const headers = { 'Content-Type': 'application/json', ...getWaHeaders() }
      let res = await fetch(`/api/wa/connect?branch=${encodeURIComponent(currentBranch)}${force ? '&force=true' : ''}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ branch: currentBranch, force }),
      })
      if (res.status === 404) {
        res = await fetch(`/api/wa/bot-init`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ branchCode: currentBranch, force }),
        })
      }
      const data = await res.json()
      if (data.ok) {
        setWaFeedback({
          type: 'ok',
          message: force
            ? 'QR Code baru berhasil dibuat! Silakan scan di HP.'
            : 'Memulai sesi WhatsApp... Silakan tunggu QR Code muncul.',
        })
        if (data.qrDataUrl) {
          setWaStatusData(prev => ({
            ...prev,
            status: data.status || 'qr',
            qrDataUrl: data.qrDataUrl,
            connectedPhone: data.connectedPhone || null,
            qrTimestamp: data.qrTimestamp || Date.now(),
          }))
        } else {
          await fetchWaStatus()
        }
      } else {
        setWaFeedback({ type: 'err', message: data.message || data.error || 'Gagal memulai koneksi WhatsApp.' })
      }
    } catch (err: any) {
      setWaFeedback({ type: 'err', message: err?.message || 'Gagal menghubungi server.' })
    } finally {
      setWaLoading(false)
    }
  }

  const handleWaRefreshQR = () => handleWaConnect(true)

  const handleWaDisconnect = async () => {
    if (!confirm('Apakah Anda yakin ingin memutuskan sesi WhatsApp di laptop ini? Anda harus scan QR ulang jika ingin menghubungkan kembali.')) return
    setWaLoading(true)
    setWaFeedback(null)
    try {
      const headers = { 'Content-Type': 'application/json', ...getWaHeaders() }
      let res = await fetch(`/api/wa/disconnect?branch=${encodeURIComponent(currentBranch)}`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ branch: currentBranch }),
      })
      if (res.status === 404) {
        res = await fetch(`/api/wa/bot-disconnect`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ branchCode: currentBranch }),
        })
      }
      const data = await res.json()
      if (data.ok) {
        setWaFeedback({ type: 'ok', message: 'Sesi WhatsApp berhasil diputuskan.' })
        await fetchWaStatus()
        await fetchWaHistory()
      } else {
        setWaFeedback({ type: 'err', message: data.message || data.error || 'Gagal memutuskan sesi WhatsApp.' })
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


    const effectiveToken = (fonnteToken || getClientFonnteToken(currentBranch)).trim()
    if (isCurrentCloud && !effectiveToken) {
      setWaFeedback({
        type: 'err',
        message: `Cabang ${currentBranch} belum memiliki API Key Fonnte. Silakan masukkan token Fonnte cabang Anda terlebih dahulu pada kolom Fonnte Token di atas.`,
      })
      return
    }

    setWaSendingTest(true)
    setWaFeedback(null)

    try {
      // 1. Jika di Server Online atau jika ada token Fonnte, gunakan Fonnte API
      if (isCurrentCloud && effectiveToken) {
        const fRes = await sendDirectFonnteMessage(targetPhone, waTestText, effectiveToken, currentBranch)
        if (fRes.ok) {
          setWaFeedback({
            type: 'ok',
            message: `✅ Pesan berhasil dikirim via Fonnte Cloud ke ${selectedEmpName ? `${selectedEmpName} (${targetPhone})` : targetPhone}! Silakan periksa WhatsApp penerima.`,
          })
          fetchWaHistory()
          return
        } else {
          setWaFeedback({ type: 'err', message: `❌ Gagal kirim via Fonnte Cloud: ${fRes.error || 'Terjadi kesalahan'}` })
          return
        }
      }

      // 2. Jika di localhost dan ada token Fonnte, coba Fonnte jika Baileys belum terhubung
      if (effectiveToken && (fonnteStatus?.device_status === 'connect' || waStatusData.status !== 'connected')) {
        const fRes = await sendDirectFonnteMessage(targetPhone, waTestText, effectiveToken, currentBranch)
        if (fRes.ok) {
          setWaFeedback({
            type: 'ok',
            message: `✅ Pesan berhasil dikirim via Fonnte Cloud ke ${selectedEmpName ? `${selectedEmpName} (${targetPhone})` : targetPhone}! Silakan periksa WhatsApp penerima.`,
          })
          fetchWaHistory()
          return
        }
      }

      // 3. Fallback: Router server lokal / Baileys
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
      const contentType = res.headers.get('content-type') || ''
      if (res.ok && contentType.includes('application/json')) {
        const data = await res.json()
        if (data.ok) {
          setWaFeedback({
            type: 'ok',
            message: `✅ Pesan berhasil dikirim ke ${selectedEmpName ? `${selectedEmpName} (${targetPhone})` : targetPhone}! Silakan periksa WhatsApp penerima.`,
          })
          fetchWaHistory()
          return
        } else {
          setWaFeedback({ type: 'err', message: `❌ Gagal kirim: ${data.error || 'Terjadi kesalahan'}` })
          return
        }
      } else {
        // Fallback terakhir coba Fonnte
        if (effectiveToken) {
          const fRes = await sendDirectFonnteMessage(targetPhone, waTestText, effectiveToken)
          if (fRes.ok) {
            setWaFeedback({
              type: 'ok',
              message: `✅ Pesan berhasil dikirim via Fonnte Cloud ke ${selectedEmpName ? `${selectedEmpName} (${targetPhone})` : targetPhone}! Silakan periksa WhatsApp penerima.`,
            })
            fetchWaHistory()
            return
          }
        }
        setWaFeedback({ type: 'err', message: '❌ Server lokal tidak terjangkau dan Fonnte belum terhubung.' })
      }
    } catch (err: any) {
      setWaFeedback({ type: 'err', message: `❌ Kesalahan jaringan: ${err?.message || err}` })
    } finally {
      setWaSendingTest(false)
    }
  }

  // Status sinkron setelan WA (jam kirim efektif = kapan setelan benar-benar tersimpan di server)
  const [waSyncInfo, setWaSyncInfo] = useState<{ savedAtWib?: string; sendTime?: string; scheduleDays?: string; source?: string; isLocked?: boolean } | null>(null)

  // Auto-Backup & Rolling Checkpoints State
  const [backupData, setBackupData] = useState<{ daily: BackupEntry[]; intraday: BackupEntry[] }>({ daily: [], intraday: [] })
  const [loadingBackups, setLoadingBackups] = useState(false)
  const [backupStatus, setBackupStatus] = useState<BackupStatusResponse | null>(null)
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
      const [res, status] = await Promise.all([fetchBackupList(), fetchBackupStatus()])
      if (res.ok) {
        setBackupData({ daily: res.daily, intraday: res.intraday })
      }
      if (status) setBackupStatus(status)
    } finally {
      setLoadingBackups(false)
    }
  }

  useEffect(() => {
    if (canEdit) {
      loadBackups()
    }
    loadWaSyncInfo()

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
  }, [canEdit])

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
  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newPinInput.trim() || newPinInput.length < 4) {
      notify('PIN baru minimal harus 4 digit angka', 'err')
      return
    }
    if (newPinInput !== confirmPinInput) {
      notify('Konfirmasi PIN baru tidak cocok', 'err')
      return
    }
    // Server yang menyimpan; notifikasi sukses hanya bila benar-benar tersimpan.
    const res = await setEditorPin(newPinInput.trim())
    if (!res.ok) return
    setNewPinInput('')
    setConfirmPinInput('')
    notify('✓ PIN Editor berhasil diperbarui dengan aman!')
  }

  // Login PIN
  const handlePinLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!pinEntry) {
      setPinError('Silakan masukkan PIN')
      return
    }
    setPinError('')
    const res = await login(pinEntry)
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
  const cloudUrl = isCurrentCloud && typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://bpservice.biz.id/'
  const fullUrl = serverTarget === 'cloud' ? cloudUrl : localUrl
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(fullUrl)}`

  const handleCopyUrl = () => {
    copyText(fullUrl, serverTarget === 'cloud' ? 'Link URL Cloud (bpservice.biz.id) berhasil disalin!' : 'Link URL WiFi Kantor (Localhost) berhasil disalin ke clipboard!')
    setCopiedUrl(true)
    setTimeout(() => setCopiedUrl(false), 2200)
  }

  // Branch & Access Rights Management State (Khusus Super User roqimon/HO)
  const [branchRecords, setBranchRecords] = useState<BranchRecord[]>([])
  const [loadingBranches, setLoadingBranches] = useState(false)
  // Riwayat Perubahan (audit trail)
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([])
  const [loadingAudit, setLoadingAudit] = useState(false)
  const [auditEntity, setAuditEntity] = useState('')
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

  // Riwayat Perubahan: muat saat tab dibuka, dan muat ulang saat cabang berganti.
  useEffect(() => {
    if (activeTab !== 'audit' || !canEdit) return
    let cancelled = false
    ;(async () => {
      setLoadingAudit(true)
      try {
        const headers = await authHeadersForApi()
        const params = new URLSearchParams({ limit: '200' })
        if (auditEntity) params.set('entity', auditEntity)
        if (currentBranch) params.set('branch', currentBranch)
        const res = await fetch(`/api/audit-logs?${params.toString()}`, { headers })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const data = await res.json()
        if (!cancelled) setAuditLogs(Array.isArray(data?.logs) ? data.logs : [])
      } catch {
        if (!cancelled) setAuditLogs([])
      } finally {
        if (!cancelled) setLoadingAudit(false)
      }
    })()
    return () => { cancelled = true }
  }, [activeTab, canEdit, auditEntity, currentBranch])

  // Redirect non-SU jika membuka tab security
  useEffect(() => {
    if (!isSuperAdmin && activeTab === 'security') {
      setActiveTab(canEdit ? 'whatsapp' : 'wifi')
      setSearchParams({ tab: canEdit ? 'whatsapp' : 'wifi' })
    }
  }, [isSuperAdmin, canEdit, activeTab, setSearchParams])

  // Guard utama: Sembunyikan & alihkan tab sensitif jika user belum login
  useEffect(() => {
    if (!canEdit && SENSITIVE_TABS.includes(activeTab)) {
      setActiveTab('wifi')
      setSearchParams({ tab: 'wifi' })
    }
  }, [canEdit, activeTab, setSearchParams])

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

  // Navigasi Tab: Urutan disesuaikan dengan hak akses & frekuensi penggunaan
  // Sub menu WhatsApps & Backup hanya ditampilkan jika user sudah login (canEdit = true)
  const menuTabs = useMemo(() => {
    const base: { id: SettingsTab; title: string; desc: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] = []

    // Sub menu WhatsApps hanya untuk user login
    if (canEdit) {
      base.push({ id: 'whatsapp', title: 'WhatsApp', desc: `Bot WA (${currentBranch})`, icon: IconWhatsApp })
    }

    // Tab umum yang aman untuk publik/peninjau tanpa login
    base.push(
      { id: 'wifi', title: 'Koneksi HP & WiFi', desc: 'QR barcode & akses LAN', icon: IconSmartphone },
      { id: 'theme', title: 'Tema Tampilan', desc: 'Mode terang & gelap', icon: IconPalette },
      { id: 'feedback', title: 'Kotak Saran', desc: 'Ide saran, kendala & lampiran SS', icon: IconMessageSquare },
    )

    // Hak Akses & PIN hanya untuk Super Admin yang sudah login
    if (canEdit && isSuperAdmin) {
      base.push({ id: 'security', title: 'Hak Akses & PIN', desc: 'Tracking PIN seluruh cabang', icon: IconKey })
    }

    // Sub menu Backup & Database hanya untuk user login
    if (canEdit) {
      base.push({ id: 'backup', title: 'Backup & Database', desc: 'Snapshot & arsip data', icon: IconShield })
    }

    // Riwayat Perubahan (audit trail) — hanya untuk user login
    if (canEdit) {
      base.push({ id: 'audit', title: 'Riwayat Perubahan', desc: 'Jejak audit plan, unit & part', icon: IconClockHistory })
    }

    return base
  }, [canEdit, isSuperAdmin, currentBranch])

  const isPinFormValid = newPinInput.length >= 4 && newPinInput === confirmPinInput

  // ===== Ringkasan program pengiriman (dibaca dari config tersimpan, bukan default UI) =====
  const waCfg = (((db as any)?.waAlertConfig || (db as any)?.waAlertSettings) || {}) as Record<string, any>
  void waMetaTick
  const waDigestTime = (() => {
    const v = waCfg.dailyDigestSendTime
    if (typeof v === 'string' && /^\d{2}:\d{2}$/.test(v)) return v
    try {
      const ls = localStorage.getItem(`serviceops_digest_send_time_${currentBranch}`)
      if (ls && /^\d{2}:\d{2}$/.test(ls)) return ls
    } catch {}
    return '08:00'
  })()
  const waDigestPhone = (() => {
    const v = waCfg.dailyDigestPhone
    if (typeof v === 'string' && v.trim()) return v.trim()
    try { return localStorage.getItem(`serviceops_digest_phone_${currentBranch}`) || '' } catch { return '' }
  })()
  const waDigestEnabled = (() => {
    if (waCfg.dailyDigestEnabled !== undefined) return Boolean(waCfg.dailyDigestEnabled)
    try { return localStorage.getItem(`serviceops_digest_enabled_${currentBranch}`) !== 'false' } catch { return false }
  })()
  const waDigestConfigured = waDigestEnabled && Boolean(waDigestPhone)
  const waDigestMeta = `${waDigestPhone ? `+${waDigestPhone.replace(/^0/, '62')}` : 'Penerima belum diatur'} · ${(waCfg.dailyDigestScheduleDays || 'workdays') === 'daily' ? 'Setiap hari' : 'Sen–Jum'}`
  const waUnitMeta = `${targetRouting === 'test' ? `Tes → ${selectedEmpName || waTestPhone || 'karyawan'}` : 'Customer & Mekanik'} · ${scheduleDays === 'daily' ? 'Setiap hari' : 'Sen–Jum'}`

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

          {!canEdit ? (
            <button
              type="button"
              onClick={() => setShowLoginModal(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                padding: '4px 12px',
                borderRadius: 20,
                fontWeight: 700,
                background: 'rgba(234, 179, 8, 0.12)',
                color: '#eab308',
                border: '1px solid rgba(234, 179, 8, 0.3)',
                cursor: 'pointer',
              }}
              title="Klik untuk Masuk Mode Editor dengan PIN"
            >
              🔒 Mode Lihat (Masuk Login)
            </button>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 12,
                  padding: '4px 12px',
                  borderRadius: 20,
                  fontWeight: 700,
                  background: 'rgba(37, 99, 235, 0.12)',
                  color: 'var(--accent)',
                  border: '1px solid var(--accent-border)',
                }}
              >
                👑 Mode Editor
              </span>
              <button
                type="button"
                className="btn ghost small"
                onClick={() => {
                  logout()
                  notify('Keluar dari Mode Editor')
                }}
                style={{
                  fontSize: 11,
                  padding: '3px 8px',
                  color: 'var(--danger)',
                  borderColor: 'var(--danger-border, rgba(239,68,68,0.3))',
                }}
                title="Keluar dari Mode Editor"
              >
                🚪 Keluar
              </button>
            </div>
          )}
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
          {/* FALLBACK PROTEKSI JIKA USER TANPA LOGIN MENCOBA AKSES TAB SENSITIF */}
          {!canEdit && (activeTab === 'whatsapp' || activeTab === 'backup' || activeTab === 'security') && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '48px 24px',
                textAlign: 'center',
                background: 'var(--panel)',
                border: '1px solid var(--border)',
                borderRadius: 16,
                boxShadow: 'var(--shadow-sm)',
                gap: 16,
                margin: '20px 0',
              }}
            >
              <div
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  background: 'rgba(239, 68, 68, 0.1)',
                  color: 'var(--danger)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 26,
                }}
              >
                🔒
              </div>
              <div style={{ maxWidth: 440 }}>
                <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>
                  Sub Menu Terkunci &amp; Terbatas
                </h3>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>
                  Sub menu ini disembunyikan untuk user tanpa login demi keamanan data operasional. Silakan masuk ke <strong>Mode Editor</strong> untuk mengakses data dan konfigurasi ini.
                </p>
              </div>
              <button
                type="button"
                className="btn primary"
                onClick={() => setShowLoginModal(true)}
                style={{ fontWeight: 700, padding: '10px 22px', borderRadius: 10 }}
              >
                🔐 Masuk Mode Editor (PIN)
              </button>
            </div>
          )}

          {/* ========================================================================= */}
          {/* TAB 1: BACKUP & DATABASE (PREMIUM REFINED) */}
          {/* ========================================================================= */}
          {canEdit && activeTab === 'backup' && (
            <>
              {/* HERO STATUS BANNER */}
              <section className="settings-hero-card">
                <div className="settings-hero-header">
                  <div className="settings-hero-info">
                    <div className="settings-hero-icon">
                      <IconShield size={22} />
                    </div>
                    <div>
                      <h2 className="settings-hero-title">Perlindungan Data &amp; Konfigurasi Menyeluruh</h2>
                      <p className="settings-hero-subtitle">
                        Mencakup 100% data operasional: Customer, Karyawan, Unit, Plan Service, Service Matrix, Kebutuhan Part, serta seluruh Pengaturan WhatsApp (Template, Jam Kirim, Nomor Alih, Pelacakan Status).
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
                      Lossless Full Snapshot (Data + Setting)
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
                    <span className="settings-kpi-label">📊 {db.units.length} Unit • {db.customers.length} Cust • {db.mechanics.length} Karyawan</span>
                  </div>

                  <div className="settings-kpi-box">
                    <span className="settings-kpi-num" style={{ color: '#6366f1' }}>
                      Lengkap
                    </span>
                    <span className="settings-kpi-label">🛡️ Setting WA &amp; Matrix Termasuk</span>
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

                {backupStatus && (
                  <div
                    style={{
                      flexBasis: '100%',
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: 10,
                      alignItems: 'center',
                      padding: '10px 12px',
                      marginTop: 4,
                      border: '1px solid var(--border)',
                      borderRadius: 10,
                      background: 'var(--panel-2)',
                      fontSize: 12,
                    }}
                  >
                    <span style={{ fontWeight: 700 }}>🛡️ Status Backup</span>
                    <span
                      style={{
                        color: backupStatus.lastRun?.ok ? 'var(--good)' : 'var(--danger)',
                        fontWeight: 600,
                      }}
                    >
                      {backupStatus.lastRun
                        ? `Terakhir: ${new Date(backupStatus.lastRun.finished_at).toLocaleString('id-ID')} (${backupStatus.lastRun.duration_s}s, ${backupStatus.lastRun.files?.length ?? 0} file)`
                        : 'Backup terjadwal belum pernah jalan'}
                    </span>
                    <span style={{ color: 'var(--muted)' }}>
                      Arsip: {backupStatus.scheduled?.hourly ?? 0} jam · {backupStatus.scheduled?.daily ?? 0} hari ·{' '}
                      {backupStatus.scheduled?.weekly ?? 0} minggu · {backupStatus.scheduled?.pocketbase ?? 0} PocketBase
                    </span>
                    {(() => {
                      const cur = backupStatus.branches.find(
                        (b) => b.code === (safeGetItem('serviceops:current_branch', 'PLB') || 'PLB').toUpperCase(),
                      )
                      if (!cur) return null
                      const base = backupStatus.baselines.find((b) => b.name.includes(`_${cur.code}_`) || b.name.includes(`_${cur.code}.`))
                      return (
                        <span style={{ color: 'var(--muted)' }}>
                          Cabang {cur.code}: {cur.summary?.units ?? 0} unit / {cur.summary?.plans ?? 0} plan
                          {base ? ` · baseline hari ini: ${base.summary?.units ?? 0} unit` : ''}
                        </span>
                      )
                    })()}
                    {backupStatus.quarantine.length > 0 && (
                      <span style={{ color: 'var(--danger)', fontWeight: 600 }}>
                        ⚠️ {backupStatus.quarantine.length} penyimpanan ditolak (tersimpan di karantina)
                      </span>
                    )}
                  </div>
                )}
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
          {canEdit && activeTab === 'whatsapp' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {/* STATUS STRIP — satu bahasa status untuk satu koneksi */}
              <div className={`wa-statusbar${waStatusData.status === 'connected' ? ' is-live' : ''}`}>
                <div className="wa-sb-left">
                  <span className={`wa-sb-avatar${waStatusData.status === 'connected' ? '' : ' is-off'}`}>
                    <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2Zm5.8 14.03c-.24.68-1.4 1.31-1.93 1.36-.53.06-1.03.24-3.5-.72-2.97-1.17-4.85-4.22-5-4.42-.15-.2-1.2-1.6-1.2-3.05 0-1.45.76-2.16 1.03-2.46.27-.3.58-.37.78-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.58.83 2.03.9 2.18.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.3 2.33 1.44.29.15.46.12.63-.07.17-.2.73-.85.93-1.14.2-.29.4-.24.67-.14.27.1 1.72.81 2.02.96.29.15.49.22.56.34.07.13.07.75-.17 1.43Z" />
                    </svg>
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="wa-sb-name">
                      WhatsApp Bot
                      <span className={`wa-pill ${waStatusData.status === 'connected' ? 'good' : waStatusData.status === 'qr' ? 'warn' : 'off'}`}>
                        <span className="dot" />
                        {waStatusData.status === 'connected'
                          ? 'Terhubung'
                          : waStatusData.status === 'qr'
                            ? 'Menunggu scan'
                            : waStatusData.status === 'connecting'
                              ? 'Menghubungkan'
                              : 'Belum terhubung'}
                      </span>
                    </div>
                    <div className="wa-sb-sub">
                      {waStatusData.status === 'connected' && waStatusData.connectedPhone
                        ? `+${waStatusData.connectedPhone} · Cabang ${currentBranch}`
                        : `Belum ada perangkat tertaut · Cabang ${currentBranch}`}
                    </div>
                  </div>
                </div>
                <div className="wa-sb-right">
                  <button
                    type="button"
                    className="wa-btn ghost"
                    onClick={() => {
                      fetchFonnteStatus()
                      fetchWaStatus()
                    }}
                    disabled={fonnteLoading}
                    title="Perbarui status koneksi WhatsApp bot"
                  >
                    {fonnteLoading ? 'Memeriksa…' : 'Cek status'}
                  </button>
                  <button
                    type="button"
                    className={`wa-btn ${waStatusData.status === 'connected' ? 'ghost' : 'primary'}`}
                    onClick={() => setWaConnectOpen(true)}
                  >
                    {waStatusData.status === 'connected' ? 'Kelola koneksi' : 'Hubungkan WhatsApp'}
                  </button>
                </div>
              </div>

              {/* TAB HUB: Pengiriman / Template / Riwayat */}
              <div className="wa-seg" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={waSubTab === 'digest' || waSubTab === 'gateway'}
                  className={`wa-seg-item${waSubTab === 'digest' || waSubTab === 'gateway' ? ' active' : ''}`}
                  onClick={() => handleSelectWaSubTab(waSubTab === 'history' || waSubTab === 'templates' ? 'digest' : waSubTab)}
                >
                  <span className="icon">📤</span>
                  <span className="label">Pengiriman</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={waSubTab === 'templates'}
                  className={`wa-seg-item${waSubTab === 'templates' ? ' active' : ''}`}
                  onClick={() => handleSelectWaSubTab('templates')}
                >
                  <span className="icon">💬</span>
                  <span className="label">Template</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={waSubTab === 'history'}
                  className={`wa-seg-item${waSubTab === 'history' ? ' active' : ''}`}
                  onClick={() => handleSelectWaSubTab('history')}
                >
                  <span className="icon">🕘</span>
                  <span className="label">Riwayat</span>
                  {waHistory.length > 0 && <span className="count">{waHistory.length}</span>}
                </button>
              </div>

              {/* PROGRAM SWITCHER — dua program pengiriman, jadwalnya terlihat berdampingan */}
              {(waSubTab === 'digest' || waSubTab === 'gateway') && (
                <div className="wa-progbar">
                  <button type="button" className={`wa-prog${waSubTab === 'digest' ? ' active' : ''}`} onClick={() => handleSelectWaSubTab('digest')}>
                    <span className="wa-prog-ico">📋</span>
                    <span className="wa-prog-body">
                      <span className="wa-prog-name">Ringkasan Harian</span>
                      <span className="wa-prog-meta">{waDigestMeta}</span>
                    </span>
                    <span className="wa-prog-time">{waDigestTime}</span>
                    <span className={`wa-prog-state ${waDigestConfigured ? 'on' : 'warn'}`}>{waDigestConfigured ? 'Aktif' : 'Belum'}</span>
                  </button>
                  <button type="button" className={`wa-prog${waSubTab === 'gateway' ? ' active' : ''}`} onClick={() => handleSelectWaSubTab('gateway')}>
                    <span className="wa-prog-ico">📡</span>
                    <span className="wa-prog-body">
                      <span className="wa-prog-name">Notifikasi per Unit</span>
                      <span className="wa-prog-meta">{waUnitMeta}</span>
                    </span>
                    <span className="wa-prog-time">{dailySendTime}</span>
                    <span className={`wa-prog-state ${isSettingsLocked ? 'on' : 'off'}`}>{isSettingsLocked ? 'Aktif' : 'Jeda'}</span>
                  </button>
                </div>
              )}

              {waSubTab === 'digest' && (
                <DailyDigestAlertView
                  cloudConfig={((db as any)?.waAlertConfig || (db as any)?.waAlertSettings || null) as CloudWaAlertConfig | null}
                  onSaveCloudConfig={async (patch) => {
                    try {
                      const cur = ((db as any)?.waAlertConfig || (db as any)?.waAlertSettings || {}) as Partial<CloudWaAlertConfig>
                      const merged: Partial<CloudWaAlertConfig> & { isLocked: boolean } = {
                        ...cur,
                        ...patch,
                        isLocked: isSettingsLocked,
                        updatedAt: new Date().toISOString(),
                      }
                      if (db && typeof db === 'object') {
                        ;(db as any).waAlertConfig = merged
                        ;(db as any).waAlertSettings = merged
                      }
                      const ok = await saveWaAlertConfigToSupabase(currentBranch, merged, db)
                      if (ok) setWaMetaTick((t) => t + 1)
                      return Boolean(ok)
                    } catch (e) {
                      console.error('Error saving digest config:', e)
                      return false
                    }
                  }}
                  onSwitchToGateway={() => handleSelectWaSubTab('gateway')}
                  waBotConnected={waStatusData.status === 'connected'}
                />
              )}

              {waSubTab === 'templates' && (
                <WhatsAppTemplateView onSwitchToGateway={() => handleSelectWaSubTab('gateway')} />
              )}


              {/* SHEET KONEKSI — QR & sesi bot, dibuka dari status strip */}
              {waConnectOpen && (
                <div className="wa-sheet-backdrop" role="presentation" onClick={() => setWaConnectOpen(false)}>
                  <div
                    className="wa-sheet"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Koneksi WhatsApp Bot"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="wa-sheet-head">
                      <div>
                        <div className="wa-sheet-title">Koneksi WhatsApp Bot</div>
                        <div className="wa-sheet-sub">
                          Tautkan nomor WhatsApp ke server agar pengiriman otomatis jalan 24/7 tanpa biaya langganan Fonnte.
                        </div>
                      </div>
                      <button type="button" className="wa-sheet-close" onClick={() => setWaConnectOpen(false)} aria-label="Tutup">
                        ✕
                      </button>
                    </div>
              {/* CARD: WHATSAPP BOT MANDIRI VPS (100% GRATIS) */}
              <div
                className="wa-bot-card"
                style={{
                  background: 'var(--panel)',
                  border: waStatusData.status === 'connected' ? '2px solid #10b981' : '2px solid var(--accent)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '18px 22px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <div className="wa-bot-title-row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>
                        WhatsApp Bot
                      </h3>
                      <span
                        style={{
                          fontSize: 11,
                          padding: '3px 9px',
                          borderRadius: 12,
                          fontWeight: 800,
                          background: waStatusData.status === 'connected' ? 'rgba(16, 185, 129, 0.15)' : 'rgba(245, 158, 11, 0.15)',
                          color: waStatusData.status === 'connected' ? '#10b981' : '#f59e0b',
                          border: waStatusData.status === 'connected' ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 158, 11, 0.3)',
                        }}
                      >
                        {waStatusData.status === 'connected' ? `AKTIF: +${waStatusData.connectedPhone}` : waStatusData.status === 'qr' ? 'MENUNGGU SCAN QR' : 'BELUM TERHUBUNG'}
                      </span>
                      <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 99, background: 'rgba(59, 130, 246, 0.15)', color: '#3b82f6', border: '1px solid rgba(59, 130, 246, 0.3)' }}>
                        Cabang {currentBranch}
                      </span>
                    </div>
                    <p className="wa-bot-desc" style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
                      Tautkan WhatsApp Anda langsung ke server VPS untuk mengirim pesan otomatis 24/7 tanpa batas kuota dan tanpa biaya langganan Fonnte.
                    </p>
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn ghost small wa-bot-extra"
                      onClick={() => handleSelectWaSubTab('templates')}
                      style={{ fontWeight: 700, fontSize: 11.5, padding: '7px 12px', borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      title="Kustomisasi template pesan WhatsApp"
                    >
                      <span>💬</span>
                      <span>Edit Template WA</span>
                    </button>
                    <button
                      type="button"
                      className="btn ghost small wa-bot-extra"
                      onClick={() => {
                        fetchFonnteStatus()
                        fetchWaStatus()
                      }}
                      disabled={fonnteLoading}
                      style={{ fontWeight: 700, fontSize: 11.5, padding: '7px 12px', borderRadius: 8 }}
                      title="Perbarui status koneksi WhatsApp bot"
                    >
                      {fonnteLoading ? '⏳...' : '🔄 Cek Status'}
                    </button>
                    {waStatusData.status !== 'connected' ? (
                      <button
                        type="button"
                        className="btn primary small"
                        onClick={() => handleWaConnect(false)}
                        disabled={waLoading}
                        style={{ fontWeight: 800, padding: '8px 18px', background: '#10b981', color: '#fff', border: 'none', cursor: 'pointer', borderRadius: 8 }}
                      >
                        {waLoading ? '⏳ Menyiapkan QR...' : '▶️ Hubungkan WhatsApp (Scan QR Gratis)'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn danger small"
                        onClick={handleWaDisconnect}
                        disabled={waLoading}
                        style={{ fontWeight: 700, padding: '7px 14px', borderRadius: 8 }}
                      >
                        🔴 Putuskan Sesi WhatsApp
                      </button>
                    )}
                  </div>
                </div>

                {/* QR CODE DISPLAY */}
                {waStatusData.status === 'qr' && waStatusData.qrDataUrl && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      padding: 22,
                      background: 'var(--panel-2)',
                      borderRadius: 12,
                      border: '2px dashed var(--accent)',
                      marginTop: 6,
                    }}
                  >
                    <div style={{ fontWeight: 800, fontSize: 14.5, marginBottom: 10, color: 'var(--text)' }}>
                      📷 Scan QR Code ini dengan WhatsApp di HP Anda:
                    </div>
                    <div style={{ background: '#ffffff', padding: 10, borderRadius: 10, boxShadow: '0 4px 14px rgba(0,0,0,0.15)', position: 'relative' }}>
                      <img src={waStatusData.qrDataUrl} alt="Scan WA" style={{ width: 230, height: 230, display: 'block' }} />
                    </div>
                    <div style={{ marginTop: 12, fontSize: 12.5, color: 'var(--muted)', textAlign: 'center', lineHeight: 1.5, maxWidth: 380 }}>
                      Buka <strong>WhatsApp di HP</strong> &gt; Menu Titik Tiga (atau Pengaturan) &gt; <strong>Perangkat Tertaut</strong> &gt; <strong>Tautkan Perangkat</strong>.
                    </div>
                    <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={handleWaRefreshQR}
                        disabled={waLoading}
                        style={{
                          fontWeight: 750,
                          fontSize: 13,
                          padding: '8px 18px',
                          background: 'var(--panel)',
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 7,
                          boxShadow: '0 2px 6px rgba(0,0,0,0.06)',
                        }}
                        title="Buat QR Code baru jika QR lama kedaluwarsa atau tidak merespons di HP"
                      >
                        <span>🔄</span>
                        <span>{waLoading ? 'Membuat QR Baru...' : 'Refresh QR Code Baru'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {waStatusData.status === 'connecting' && (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      padding: 24,
                      background: 'var(--panel-2)',
                      borderRadius: 12,
                      border: '1px dashed var(--border)',
                      marginTop: 6,
                      gap: 10,
                    }}
                  >
                    <div style={{ fontSize: 26 }}>⏳</div>
                    <div style={{ fontWeight: 750, fontSize: 14, color: 'var(--text)' }}>
                      Menyiapkan QR Code WhatsApp...
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', textAlign: 'center', maxWidth: 360 }}>
                      Server sedang menginisialisasi sesi WebSocket. QR Code akan muncul otomatis dalam beberapa detik.
                    </div>
                    <button
                      type="button"
                      className="btn small"
                      onClick={handleWaRefreshQR}
                      disabled={waLoading}
                      style={{ marginTop: 6, fontSize: 12, padding: '6px 14px', borderRadius: 6 }}
                    >
                      🔄 Muat Ulang Sekarang
                    </button>
                  </div>
                )}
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

                  </div>
                </div>
              )}

              {waSubTab === 'history' && (
                <>
              {/* ========================================================================= */}
              {/* RUNNER PANEL: MONITORING PENGIRIMAN REAL-TIME DENGAN JEDA 60 DETIK */}
              {/* ========================================================================= */}
              {runnerState.status !== 'idle' && (
                <div
                  style={{
                    background: 'var(--panel)',
                    border: '2px solid var(--accent)',
                    borderRadius: 'var(--radius-lg)',
                    padding: '20px 22px',
                    boxShadow: 'var(--shadow-md, 0 8px 24px rgba(0,0,0,0.12))',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 22 }}>
                        {runnerState.status === 'completed' ? '🎉' : runnerState.status === 'waiting_delay' ? '⏱️' : runnerState.status === 'paused' ? '⏸️' : '🚀'}
                      </span>
                      <div>
                        <strong style={{ fontSize: 15, color: 'var(--text)', display: 'block' }}>
                          {runnerState.status === 'completed'
                            ? 'Pengiriman WhatsApp Selesai'
                            : runnerState.status === 'cancelled'
                              ? 'Pengiriman WhatsApp Dihentikan'
                              : 'Pengiriman Antrean WhatsApp Sedang Berjalan'}
                        </strong>
                        <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {runnerState.status === 'waiting_delay'
                            ? `Menunggu jeda aman anti-spam 60 detik sebelum pesan berikutnya...`
                            : runnerState.status === 'paused'
                              ? 'Proses pengiriman dijeda sementara oleh pengguna.'
                              : `Memproses pesan ${runnerState.currentIndex} dari ${runnerState.totalItems}`}
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {(runnerState.status === 'running' || runnerState.status === 'waiting_delay' || runnerState.status === 'paused') && (
                        <>
                          <button
                            type="button"
                            className="btn small"
                            onClick={handlePauseResumeRunner}
                            style={{ fontWeight: 700, padding: '6px 14px' }}
                          >
                            {runnerState.status === 'paused' ? '▶️ Lanjutkan' : '⏸️ Jeda'}
                          </button>
                          <button
                            type="button"
                            className="btn danger small"
                            onClick={handleStopRunner}
                            style={{ fontWeight: 700, padding: '6px 14px' }}
                          >
                            ⏹️ Hentikan
                          </button>
                        </>
                      )}
                      {(runnerState.status === 'completed' || runnerState.status === 'cancelled') && (
                        <button
                          type="button"
                          className="btn primary small"
                          onClick={handleCloseRunner}
                          style={{ fontWeight: 700, padding: '6px 16px' }}
                        >
                          ✕ Tutup Runner
                        </button>
                      )}
                    </div>
                  </div>

                  <div style={{ background: 'var(--panel-2)', padding: '12px 16px', borderRadius: 8, border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, fontSize: 12.5 }}>
                      <span style={{ fontWeight: 700, color: 'var(--text)' }}>
                        Progres: {runnerState.currentIndex} / {runnerState.totalItems} Pesan ({Math.round((runnerState.currentIndex / Math.max(1, runnerState.totalItems)) * 100)}%)
                      </span>
                      {runnerState.status === 'waiting_delay' && (
                        <span
                          style={{
                            fontWeight: 800,
                            fontSize: 12.5,
                            color: 'var(--accent)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            background: 'rgba(37, 99, 235, 0.12)',
                            padding: '2px 10px',
                            borderRadius: 20,
                          }}
                        >
                          <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)' }} />
                          Jeda Aman Anti-Spam: {runnerState.countdownSecs}s tersisa
                        </span>
                      )}
                    </div>

                    <div style={{ width: '100%', height: 10, background: 'var(--border)', borderRadius: 6, overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.round((runnerState.currentIndex / Math.max(1, runnerState.totalItems)) * 100)}%`,
                          background: runnerState.status === 'completed' ? '#10b981' : 'var(--accent)',
                          transition: 'width 0.3s ease',
                        }}
                      />
                    </div>

                    {runnerState.currentItem && (
                      <div style={{ marginTop: 10, fontSize: 12, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', borderTop: '1px dashed var(--border)', paddingTop: 10 }}>
                        <span style={{ fontWeight: 750, padding: '2px 8px', borderRadius: 4, background: 'var(--panel)', border: '1px solid var(--border)' }}>
                          {runnerState.currentItem.categoryIcon} {runnerState.currentItem.categoryLabel}
                        </span>
                        <span>
                          Penerima: <strong>{runnerState.currentItem.targetName}</strong> ({runnerState.currentItem.targetPhone})
                        </span>
                        {runnerState.currentItem.isRedirected && (
                          <span style={{ color: 'var(--warn)', fontSize: 11, fontWeight: 650 }}>
                            (Penerima asli: {runnerState.currentItem.realRecipientName})
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {runnerState.logs.length > 0 && (
                    <div style={{ maxHeight: 160, overflowY: 'auto', borderRadius: 6, border: '1px solid var(--border)', fontSize: 11.5 }}>
                      <table className="table" style={{ margin: 0, width: '100%' }}>
                        <thead>
                          <tr>
                            <th style={{ width: 80 }}>Waktu</th>
                            <th style={{ width: 180 }}>Penerima</th>
                            <th>Task</th>
                            <th style={{ width: 90 }}>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {runnerState.logs.map((log) => (
                            <tr key={log.id}>
                              <td style={{ fontFamily: 'monospace' }}>{log.time}</td>
                              <td style={{ fontWeight: 650 }}>{log.recipient}</td>
                              <td style={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{log.title}</td>
                              <td>
                                {log.ok ? (
                                  <span style={{ color: '#10b981', fontWeight: 700 }}>✓ Terkirim</span>
                                ) : (
                                  <span style={{ color: 'var(--danger)', fontWeight: 700 }} title={log.error}>✕ Gagal</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
                </>
              )}

              {waSubTab === 'gateway' && (
                <>
              {/* ========================================================================= */}
              {/* KONSOL AUTO-ALERT WHATSAPP TERPADU (SUPER CLEAN & COMPACT) */}
              {/* ========================================================================= */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: isSettingsLocked ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '18px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                  boxShadow: 'var(--shadow-sm)',
                  position: 'relative',
                }}
              >
                {/* Header Konsol */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>⚡ Konsol Auto-Alert WhatsApp</span>
                    </strong>
                    <span
                      style={{
                        fontSize: 11,
                        background: 'rgba(37, 99, 235, 0.12)',
                        color: 'var(--accent)',
                        padding: '2px 8px',
                        borderRadius: 8,
                        fontWeight: 750,
                      }}
                    >
                      {previewQueue.length} Antrean Siap
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        background: isSettingsLocked ? 'rgba(16, 185, 129, 0.12)' : 'rgba(234, 179, 8, 0.12)',
                        color: isSettingsLocked ? '#10b981' : '#eab308',
                        border: isSettingsLocked ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(234, 179, 8, 0.3)',
                        padding: '2px 8px',
                        borderRadius: 8,
                        fontWeight: 750,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      {isSettingsLocked ? `🟢 Terkunci & Aktif (${dailySendTime} WIB • ${scheduleDays === 'workdays' ? 'Sen–Jum' : 'Tiap Hari'})` : '⏸️ Mode Jeda (Nonaktif)'}
                    </span>
                  </div>

                  {/* Jam kirim EFEKTIF: kapan setelan benar-benar tersimpan di server.
                      Jam di atas adalah jam yang Anda ketik; pengiriman mengikuti jam simpan ini. */}
                  {waStatusData.status !== 'connected' && isSettingsLocked && (
                    <div
                      style={{
                        marginTop: 8,
                        padding: '8px 12px',
                        borderRadius: 8,
                        fontSize: 11.5,
                        fontWeight: 650,
                        color: '#b45309',
                        background: 'rgba(245, 158, 11, 0.10)',
                        border: '1px solid rgba(245, 158, 11, 0.35)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span>⚠️</span>
                      <span>Jadwal aktif, tetapi bot WhatsApp belum terhubung — pesan tidak akan terkirim sampai nomor ditautkan.</span>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => setWaConnectOpen(true)}
                        style={{ padding: '1px 8px', fontSize: 10.5, color: '#b45309', borderColor: 'rgba(245,158,11,0.5)' }}
                      >
                        Tautkan sekarang
                      </button>
                    </div>
                  )}
                  {waSyncInfo?.savedAtWib && (
                    <div
                      style={{
                        marginTop: 6,
                        fontSize: 11,
                        color: 'var(--muted)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        flexWrap: 'wrap',
                      }}
                      title="Cron memakai jam setelan yang sudah tersimpan di server. Jika Anda baru mengubah jam, pengiriman mengikuti waktu simpan ini, bukan jam yang baru diketik."
                    >
                      <span>⏱️</span>
                      <span>
                        Jam kirim yang dipakai cron:{' '}
                        <strong style={{ color: 'var(--text)' }}>{waSyncInfo.sendTime} WIB</strong>{' '}
                        · tersimpan {waSyncInfo.savedAtWib} WIB
                        {waSyncInfo.source ? ` · sumber: ${waSyncInfo.source}` : ''}
                      </span>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={loadWaSyncInfo}
                        style={{ padding: '1px 6px', fontSize: 10.5 }}
                        title="Muat ulang status sinkron setelan"
                      >
                        ⟳
                      </button>
                    </div>
                  )}

                </div>

                {/* LANGKAH 1: TUJUAN RUTE PENGIRIMAN */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--muted)', letterSpacing: '0.3px' }}>
                    1. RUTE TUJUAN:
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
                    {/* Rute A: Pengalihan ke Karyawan */}
                    <div
                      onClick={() => !savingAlertSettings && setTargetRouting('test')}
                      style={{
                        borderRadius: 8,
                        border: targetRouting === 'test' ? '2px solid var(--accent)' : '1px solid var(--border)',
                        background: targetRouting === 'test' ? 'rgba(37, 99, 235, 0.05)' : 'var(--panel-2)',
                        padding: '10px 12px',
                        cursor: savingAlertSettings ? 'not-allowed' : 'pointer',
                        opacity: 1,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 16 }}>👤</span>
                          <strong style={{ fontSize: 12.5, color: targetRouting === 'test' ? 'var(--accent)' : 'var(--text)' }}>
                            Mode Test: Alihkan ke Karyawan
                          </strong>
                        </div>
                        <input
                          type="radio"
                          name="target_routing_radio"
                          checked={targetRouting === 'test'}
                          disabled={savingAlertSettings}
                          onChange={() => setTargetRouting('test')}
                          style={{ cursor: savingAlertSettings ? 'not-allowed' : 'pointer' }}
                        />
                      </div>

                      {/* Autocomplete Karyawan */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        ref={empInputRef}
                        style={{ position: 'relative', width: '100%', marginTop: 6 }}
                      >
                        <input
                          type="text"
                          className="input"
                          value={waTestPhone}
                          disabled={savingAlertSettings}
                          onChange={(e) => {
                            setWaTestPhone(e.target.value)
                            setShowEmpSuggestions(true)
                            const matched = db.mechanics.find(
                              (m) => m.name.toLowerCase() === e.target.value.toLowerCase() || m.phone === e.target.value
                            )
                            setSelectedEmpName(matched ? matched.name : '')
                          }}
                          onFocus={() => !savingAlertSettings && setShowEmpSuggestions(true)}
                          placeholder="Ketik nama karyawan atau no HP..."
                          style={{ width: '100%', fontSize: 12, padding: '4px 8px', paddingRight: selectedEmpName ? 95 : 8 }}
                        />

                        {selectedEmpName && (
                          <span
                            style={{
                              position: 'absolute',
                              right: 5,
                              top: '50%',
                              transform: 'translateY(-50%)',
                              fontSize: 10.5,
                              fontWeight: 750,
                              background: 'rgba(37, 99, 235, 0.12)',
                              color: 'var(--accent)',
                              padding: '1px 6px',
                              borderRadius: 4,
                              pointerEvents: 'none',
                              maxWidth: 90,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={`Karyawan: ${selectedEmpName}`}
                          >
                            👤 {selectedEmpName}
                          </span>
                        )}

                        {/* Dropdown Suggestions */}
                        {showEmpSuggestions && !savingAlertSettings && filteredEmployees.length > 0 && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 'calc(100% + 4px)',
                              left: 0,
                              right: 0,
                              background: 'var(--panel)',
                              border: '1px solid var(--border)',
                              borderRadius: 6,
                              boxShadow: '0 6px 18px rgba(0,0,0,0.18)',
                              zIndex: 100,
                              maxHeight: 180,
                              overflowY: 'auto',
                            }}
                          >
                            {filteredEmployees.map((m) => (
                              <div
                                key={m.id}
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                  handleSelectEmployee(m)
                                }}
                                style={{
                                  padding: '6px 10px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  borderBottom: '1px solid var(--border-soft, rgba(148, 163, 184, 0.1))',
                                  fontSize: 11.5,
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--panel-2)')}
                                onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                              >
                                <span>👤 <strong>{m.name}</strong> <span style={{ color: 'var(--muted)', fontSize: 10.5 }}>({m.role || 'Mekanik'})</span></span>
                                <span style={{ fontWeight: 700, color: m.phone ? 'var(--accent)' : 'var(--warn)', fontSize: 10.5 }}>
                                  {m.phone || 'Belum ada No HP'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Rute B: Data Riil */}
                    <div
                      onClick={() => !savingAlertSettings && setTargetRouting('real')}
                      style={{
                        borderRadius: 8,
                        border: targetRouting === 'real' ? '2px solid #ef4444' : '1px solid var(--border)',
                        background: targetRouting === 'real' ? 'rgba(239, 68, 68, 0.05)' : 'var(--panel-2)',
                        padding: '10px 12px',
                        cursor: savingAlertSettings ? 'not-allowed' : 'pointer',
                        opacity: 1,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span style={{ fontSize: 16 }}>🏢</span>
                          <strong style={{ fontSize: 12.5, color: targetRouting === 'real' ? '#ef4444' : 'var(--text)' }}>
                            Kirim ke Data Riil (Customer &amp; Mekanik)
                          </strong>
                        </div>
                        <input
                          type="radio"
                          name="target_routing_radio"
                          checked={targetRouting === 'real'}
                          disabled={savingAlertSettings}
                          onChange={() => setTargetRouting('real')}
                          style={{ cursor: savingAlertSettings ? 'not-allowed' : 'pointer' }}
                        />
                      </div>

                      <div style={{ fontSize: 11, color: targetRouting === 'real' ? '#ef4444' : 'var(--muted)', fontWeight: 600, marginTop: 8 }}>
                        {targetRouting === 'real'
                          ? '⚠️ Aktif: Pesan dikirim langsung ke WhatsApp Customer & Mekanik asli.'
                          : 'Pesan dikirim ke WhatsApp Customer & Mekanik asli.'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* LANGKAH 2: KATEGORI ALERT & BATAS MAKS PESAN */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--muted)', letterSpacing: '0.3px' }}>
                        2. KATEGORI ALERT &amp; BATAS PESAN PER HARI ({selectedCategories.length}/5):
                      </span>
                      {totalTodayDispatched > 0 && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 750,
                            padding: '1px 7px',
                            borderRadius: 10,
                            background: 'rgba(16, 185, 129, 0.12)',
                            color: '#10b981',
                            border: '1px solid rgba(16, 185, 129, 0.3)',
                          }}
                        >
                          ✓ {totalTodayDispatched} Terkirim Hari Ini
                        </span>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={savingAlertSettings}
                        onClick={selectAllCategories}
                        style={{ fontSize: 10.5, padding: '2px 6px', fontWeight: 650 }}
                      >
                        ✓ Pilih Semua
                      </button>
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={savingAlertSettings}
                        onClick={clearAllCategories}
                        style={{ fontSize: 10.5, padding: '2px 6px', fontWeight: 650 }}
                      >
                        ✕ Kosongkan
                      </button>
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={savingAlertSettings}
                        onClick={handleResetAllSentStatus}
                        style={{
                          fontSize: 10.5,
                          padding: '2px 8px',
                          fontWeight: 750,
                          color: '#f59e0b',
                          borderColor: 'rgba(245, 158, 11, 0.4)',
                          background: 'rgba(245, 158, 11, 0.08)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: 'pointer',
                        }}
                        title="Reset seluruh status terkirim & refresh kuota harian hari ini agar siap dikirim ulang"
                      >
                        <span>🔄</span>
                        <span>Reset Status &amp; Kuota</span>
                      </button>
                    </div>
                  </div>

                  {/* Checklist 5 Kategori dengan Limit Maks Pesan Per Hari & Status Terkirim */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {ALERT_CATEGORIES.map((cat) => {
                      const isChecked = selectedCategories.includes(cat.key)
                      const count = categoryCounts[cat.key] || 0
                      const currentLimit = categoryLimits[cat.key] ?? 1
                      const catItems = (grouped as any)?.[cat.key] || []
                      const sentCount = catItems.filter((it: any) => waSentMap[it.id]?.sent).length
                      const pendingCount = Math.max(0, count - sentCount)
                      const todaySent = dailyDispatchedToday[cat.key] || 0
                      const isQuotaFull = todaySent >= currentLimit

                      return (
                        <div
                          key={cat.key}
                          onClick={() => !savingAlertSettings && toggleCategory(cat.key)}
                          style={{
                            borderRadius: 8,
                            border: `1px solid ${isChecked ? cat.badgeBorder : 'var(--border)'}`,
                            background: isChecked ? cat.badgeBg : 'var(--panel-2)',
                            padding: '7px 9px',
                            cursor: savingAlertSettings ? 'not-allowed' : 'pointer',
                            flex: '1 1 145px',
                            minWidth: 0,
                            maxWidth: '100%',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 5,
                            opacity: !isChecked ? 0.6 : 1,
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {/* Baris 1: Checkbox, Label Kategori & Total Tersedia */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
                              <input
                                type="checkbox"
                                checked={isChecked}
                                disabled={savingAlertSettings}
                                onChange={() => toggleCategory(cat.key)}
                                style={{ cursor: savingAlertSettings ? 'not-allowed' : 'pointer', width: 13, height: 13, flexShrink: 0 }}
                                onClick={(e) => e.stopPropagation()}
                              />
                              <span style={{ fontWeight: 750, fontSize: 10.5, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {cat.icon} {cat.shortLabel}
                              </span>
                            </div>

                            <span
                              title={`Total ${count} data unit/task pada kategori ini`}
                              style={{
                                fontSize: 9.5,
                                fontWeight: 800,
                                padding: '1px 5px',
                                borderRadius: 10,
                                background: isChecked ? cat.badgeColor : 'var(--border)',
                                color: '#ffffff',
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                              }}
                            >
                              {count}
                            </span>
                          </div>

                          {/* Baris 2: Status Sudah di-WA vs Belum di-WA */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 4,
                              fontSize: 9.5,
                              padding: '2px 0',
                            }}
                          >
                            <span
                              title={`${sentCount} item sudah pernah dikirim / berstatus Sudah di-WA`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                color: sentCount > 0 ? '#10b981' : 'var(--muted)',
                                fontWeight: 750,
                              }}
                            >
                              <span>✓</span>
                              <span>{sentCount} Sudah</span>
                            </span>

                            <span
                              title={`${pendingCount} item belum pernah dikirim / Belum di-WA`}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                color: pendingCount > 0 ? '#f59e0b' : 'var(--muted)',
                                fontWeight: 750,
                              }}
                            >
                              <span>⏳</span>
                              <span>{pendingCount} Belum</span>
                            </span>
                          </div>

                          {/* Baris 3: Status Kuota Pengiriman Hari Ini */}
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              fontSize: 9,
                              padding: '2px 6px',
                              borderRadius: 4,
                              background: isQuotaFull ? 'rgba(16, 185, 129, 0.12)' : 'var(--panel)',
                              border: `1px solid ${isQuotaFull ? 'rgba(16, 185, 129, 0.35)' : 'var(--border)'}`,
                            }}
                          >
                            <span style={{ color: 'var(--muted)', fontWeight: 650 }}>Hari ini:</span>
                            <strong style={{ color: isQuotaFull ? '#10b981' : 'var(--text)', fontWeight: 800 }}>
                              {todaySent} / {currentLimit} {isQuotaFull ? '✓ Penuh' : 'terkirim'}
                            </strong>
                          </div>

                          {/* Baris 4: Input Batas Maksimum Pesan / Hari */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              fontSize: 9.5,
                              paddingTop: 3,
                              borderTop: `1px dashed ${isChecked ? 'rgba(0,0,0,0.1)' : 'var(--border)'}`,
                            }}
                          >
                            <span style={{ color: 'var(--muted)', fontWeight: 650 }}>
                              Maks / hari:
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                              <input
                                type="number"
                                min={1}
                                max={999}
                                value={currentLimit}
                                disabled={savingAlertSettings || !isChecked}
                                onChange={(e) => handleCategoryLimitChange(cat.key, parseInt(e.target.value, 10))}
                                style={{
                                  width: 40,
                                  height: 19,
                                  textAlign: 'center',
                                  fontSize: 10,
                                  fontWeight: 750,
                                  borderRadius: 4,
                                  border: '1px solid var(--border)',
                                  background: 'var(--panel)',
                                  color: 'var(--text)',
                                  padding: '1px 3px',
                                }}
                              />
                              <span style={{ fontSize: 9, color: 'var(--muted)' }}>pesan</span>
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  {/* LANGKAH 3: Jam Pengiriman & Jeda Antar Pesan */}
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--muted)', letterSpacing: '0.3px', marginTop: 4 }}>
                    3. JADWAL PENGIRIMAN &amp; JEDA ANTAR PESAN:
                  </div>

                  {/* Baris 1: Jam Kirim & Frekuensi Hari (2 Kolom Seimbang & Rapi) */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 8 }}>
                    {/* Jam Pengiriman Harian */}
                    <div
                      style={{
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: '8px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        minHeight: 46,
                        boxSizing: 'border-box',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ fontSize: 15 }}>⏰</span>
                        <strong style={{ fontSize: 12.5, color: 'var(--text)' }}>
                          Jam Kirim:
                        </strong>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={2}
                          placeholder="08"
                          value={dailySendTime.split(':')[0] || '08'}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, '').slice(0, 2)
                            const currentM = dailySendTime.split(':')[1] || '30'
                            setDailySendTime(`${val}:${currentM}`)
                          }}
                          onBlur={(e) => {
                            let h = parseInt(e.target.value, 10)
                            if (isNaN(h) || h < 0) h = 0
                            if (h > 23) h = 23
                            const formattedH = String(h).padStart(2, '0')
                            const currentM = dailySendTime.split(':')[1] || '30'
                            handleTimeChange(formattedH, currentM)
                          }}
                          style={{
                            fontSize: 14,
                            fontWeight: 800,
                            padding: '3px 4px',
                            width: 44,
                            height: 32,
                            background: 'var(--panel, #0f172a)',
                            color: 'var(--text, #f8fafc)',
                            WebkitTextFillColor: 'var(--text, #f8fafc)',
                            border: '1.5px solid var(--accent, #3b82f6)',
                            borderRadius: 6,
                            textAlign: 'center',
                          }}
                          title="Ketik Jam (00 - 23 WIB)"
                        />
                        <span style={{ fontWeight: 900, fontSize: 16, color: 'var(--text, #f8fafc)' }}>:</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={2}
                          placeholder="30"
                          value={dailySendTime.split(':')[1] || '30'}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, '').slice(0, 2)
                            const currentH = dailySendTime.split(':')[0] || '08'
                            setDailySendTime(`${currentH}:${val}`)
                          }}
                          onBlur={(e) => {
                            let m = parseInt(e.target.value, 10)
                            if (isNaN(m) || m < 0) m = 0
                            if (m > 59) m = 59
                            const formattedM = String(m).padStart(2, '0')
                            const currentH = dailySendTime.split(':')[0] || '08'
                            handleTimeChange(currentH, formattedM)
                          }}
                          style={{
                            fontSize: 14,
                            fontWeight: 800,
                            padding: '3px 4px',
                            width: 44,
                            height: 32,
                            background: 'var(--panel, #0f172a)',
                            color: 'var(--text, #f8fafc)',
                            WebkitTextFillColor: 'var(--text, #f8fafc)',
                            border: '1.5px solid var(--accent, #3b82f6)',
                            borderRadius: 6,
                            textAlign: 'center',
                          }}
                          title="Ketik Menit (00 - 59)"
                        />
                        <span style={{ fontSize: 11.5, color: 'var(--accent, #3b82f6)', fontWeight: 800, marginLeft: 2 }}>WIB</span>
                      </div>
                    </div>

                    {/* Frekuensi Hari Pengiriman (Senin - Jumat vs Setiap Hari) */}
                    <div
                      style={{
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: '8px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        minHeight: 46,
                        boxSizing: 'border-box',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <span style={{ fontSize: 15 }}>📅</span>
                        <strong style={{ fontSize: 12.5, color: 'var(--text)' }}>
                          Frekuensi Hari:
                        </strong>
                      </div>

                      <select
                        value={scheduleDays}
                        disabled={savingAlertSettings}
                        onChange={(e) => handleScheduleDaysChange(e.target.value as 'daily' | 'workdays')}
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          padding: '4px 10px',
                          height: 32,
                          minWidth: 175,
                          maxWidth: 220,
                          background: 'var(--panel, #0f172a)',
                          color: 'var(--text, #f8fafc)',
                          WebkitTextFillColor: 'var(--text, #f8fafc)',
                          border: '1.5px solid var(--border-strong, #64748b)',
                          borderRadius: 6,
                          cursor: savingAlertSettings ? 'not-allowed' : 'pointer',
                        }}
                        title="Pilih frekuensi hari pengiriman otomatis"
                      >
                        <option value="workdays" style={{ background: 'var(--panel, #1e293b)', color: 'var(--text, #f8fafc)' }}>
                          🏢 Senin – Jumat (Hari Kerja)
                        </option>
                        <option value="daily" style={{ background: 'var(--panel, #1e293b)', color: 'var(--text, #f8fafc)' }}>
                          🌐 Setiap Hari (Senin – Minggu)
                        </option>
                      </select>
                    </div>
                  </div>

                  {/* Baris 2: Jeda Antar Pesan Manual (Full-Width Card, Rapi & Elegan) */}
                  <div
                    style={{
                      background: 'var(--panel-2)',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 200, flex: '1 1 auto' }}>
                      <span style={{ fontSize: 17, flexShrink: 0 }}>⏱️</span>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 12.5, color: 'var(--text)' }}>
                            Jeda Antar Pesan:
                          </strong>
                          <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                            (Jeda aman anti-spam)
                          </span>
                        </div>
                        <div style={{ fontSize: 10.5, color: 'var(--muted)', marginTop: 1 }}>
                          Ketik manual jeda detik (1 - 600) atau pilih preset di samping
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={manualDelayInput}
                            disabled={savingAlertSettings}
                            onChange={(e) => handleDelayChange(e.target.value)}
                            onBlur={handleDelayBlur}
                            placeholder="0"
                            style={{
                              width: 80,
                              height: 30,
                              padding: '4px 22px 4px 8px',
                              fontSize: 13,
                              fontWeight: 800,
                              textAlign: 'center',
                              background: 'var(--panel, #0f172a)',
                              color: 'var(--text, #f8fafc)',
                              WebkitTextFillColor: 'var(--text, #f8fafc)',
                              border: '1.5px solid var(--border-strong, #64748b)',
                              borderRadius: 6,
                              outline: 'none',
                              boxSizing: 'border-box',
                            }}
                            title="Ketik manual jeda detik antar pengiriman pesan WhatsApp (bisa dihapus sampai kosong)"
                          />
                          {manualDelayInput && !savingAlertSettings && (
                            <button
                              type="button"
                              onClick={() => handleDelayChange('')}
                              title="Hapus sampai kosong (tanpa jeda)"
                              style={{
                                position: 'absolute',
                                right: 5,
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--muted, #94a3b8)',
                                cursor: 'pointer',
                                padding: '0 2px',
                                fontSize: 11,
                                fontWeight: 700,
                                lineHeight: 1,
                              }}
                            >
                              ✕
                            </button>
                          )}
                        </div>
                        <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {manualDelayInput === '' ? '(tanpa jeda)' : 'detik'}
                        </span>
                      </div>

                      <div style={{ width: 1, height: 18, background: 'var(--border)' }} />

                      {/* Quick preset chips */}
                      <div style={{ display: 'flex', gap: 5, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 10.5, color: 'var(--muted)', fontWeight: 600 }}>Preset:</span>
                        {[5, 10, 15, 30, 60, 120].map((s) => {
                          const isSelected = manualDelayInput === String(s)
                          return (
                            <button
                              key={s}
                              type="button"
                              disabled={savingAlertSettings}
                              onClick={() => handleSelectPresetDelay(s)}
                              style={{
                                fontSize: 11,
                                padding: '3px 8px',
                                borderRadius: 5,
                                border: isSelected ? '1.5px solid var(--accent, #3b82f6)' : '1px solid var(--border)',
                                background: isSelected ? 'rgba(37, 99, 235, 0.2)' : 'var(--panel)',
                                color: isSelected ? 'var(--accent, #60a5fa)' : 'var(--text, #e2e8f0)',
                                cursor: savingAlertSettings ? 'not-allowed' : 'pointer',
                                fontWeight: isSelected ? 800 : 600,
                                opacity: 1,
                                transition: 'all 0.15s ease',
                              }}
                              title={`Pilih cepat jeda ${s} detik`}
                            >
                              {s}s
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  </div>

                </div>

                {/* BOTTOM ACTION & SUMMARY STRIP */}
                <div
                  style={{
                    background: 'var(--panel-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '10px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 11 }}>
                    <span style={{ fontWeight: 750, color: 'var(--text)' }}>
                      Antrean: <strong>{previewQueue.length} Pesan</strong>
                    </span>
                    <span style={{ color: 'var(--muted)' }}>•</span>
                    <span style={{ color: 'var(--text)' }}>
                      Jeda: <strong>{manualDelayInput.trim() === '' || dispatchDelaySecs === 0 ? '0s (Tanpa jeda)' : `${dispatchDelaySecs}s`}</strong>
                    </span>
                    <span style={{ color: 'var(--muted)' }}>•</span>
                    <span style={{ color: 'var(--text)' }}>
                      Tujuan: <strong>{targetRouting === 'test' ? (selectedEmpName || waTestPhone) : 'Data Riil'}</strong>
                    </span>

                    {targetRouting === 'real' && (
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer', marginLeft: 6, fontWeight: 700, color: 'var(--text)' }}>
                        <input
                          type="checkbox"
                          checked={onlyPendingAlerts}
                          onChange={(e) => setOnlyPendingAlerts(e.target.checked)}
                          style={{ width: 14, height: 14 }}
                        />
                        <span>Hanya kirim yang Belum Di-WA</span>
                      </label>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn primary small"
                      onClick={handleLockAndSaveSettings}
                      disabled={savingAlertSettings}
                      style={{ fontSize: 11.5, fontWeight: 750, padding: '5px 14px', background: '#10b981', borderColor: '#10b981' }}
                      title="Simpan konfigurasi ke Cloud dan pastikan auto-alert terkunci aktif"
                    >
                      {savingAlertSettings ? '⏳ Menyimpan...' : '🔒 Kunci & Simpan'}
                    </button>

                    {isSettingsLocked ? (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={handleUnlockSettings}
                        style={{ fontSize: 11.5, fontWeight: 700, padding: '5px 12px' }}
                        title="Jeda pengiriman otomatis sementara"
                      >
                        ⏸️ Jeda
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={handleLockAndSaveSettings}
                        disabled={savingAlertSettings}
                        style={{ fontSize: 11.5, fontWeight: 700, padding: '5px 12px', color: '#10b981' }}
                        title="Aktifkan kembali auto-alert WhatsApp"
                      >
                        ▶️ Aktifkan
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn secondary small"
                      onClick={handleTriggerCloudCron}
                      disabled={testingCloudCron}
                      style={{ fontSize: 11.5, fontWeight: 700, padding: '6px 12px' }}
                      title="Uji coba langsung eksekusi Serverless Cron Cloud via API"
                    >
                      {testingCloudCron ? '⏳ Menguji...' : '🧪 Tes Cron Cloud'}
                    </button>

                    <button
                      type="button"
                      className="btn primary small"
                      onClick={() => handleStartDispatch(false)}
                      disabled={previewQueue.length === 0 || runnerState.status === 'running' || runnerState.status === 'waiting_delay'}
                      style={{ fontSize: 11.5, fontWeight: 800, padding: '6px 16px' }}
                      title="Kirim seluruh pesan antrean saat ini secara terurut"
                    >
                      🚀 Kirim ({previewQueue.length} Pesan)
                    </button>
                  </div>
                </div>

                {previewQueue.length === 0 && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: '8px 14px',
                      background: 'rgba(234, 179, 8, 0.09)',
                      border: '1px solid rgba(234, 179, 8, 0.35)',
                      borderRadius: 6,
                      fontSize: 11.5,
                      color: '#b45309',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>
                      ⚠️ <strong>Kuota pengiriman hari ini telah terpenuhi (0 antrean tersisa).</strong> Jika ingin mengirim/mengetes kembali pada hari ini, klik tombol <em>"Segarkan Kuota Hari Ini"</em> di samping.
                    </span>
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={handleResetAllSentStatus}
                      style={{ fontSize: 11, padding: '3px 10px', color: '#b45309', borderColor: '#b45309', fontWeight: 750 }}
                    >
                      🔄 Segarkan Kuota Hari Ini
                    </button>
                  </div>
                )}
              </div>
                </>
              )}

              {waSubTab === 'history' && (
                <>
              {/* ========================================================================= */}
              {/* RANGKUMAN STATUS ALERT WHATSAPP (MODERN, BERSIH, RAPI DENGAN MULTI-CHOICE) */}
              {/* ========================================================================= */}
              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-lg)',
                  padding: '16px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                  boxShadow: 'var(--shadow-sm)',
                }}
              >
                {/* Header Rangkuman & Counter Badges */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14.5, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>📋 Rangkuman Status Alert WhatsApp</span>
                    </strong>

                    {/* Stat Badges */}
                    <span
                      style={{
                        fontSize: 11,
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        color: 'var(--text)',
                        padding: '2px 8px',
                        borderRadius: 8,
                        fontWeight: 750,
                      }}
                    >
                      Total: {summaryCounts.total}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        background: 'rgba(245, 158, 11, 0.12)',
                        color: '#f59e0b',
                        border: '1px solid rgba(245, 158, 11, 0.3)',
                        padding: '2px 8px',
                        borderRadius: 8,
                        fontWeight: 750,
                      }}
                    >
                      ⏳ Belum: {summaryCounts.pending}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        background: 'rgba(16, 185, 129, 0.12)',
                        color: '#10b981',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                        padding: '2px 8px',
                        borderRadius: 8,
                        fontWeight: 750,
                      }}
                    >
                      🟢 Sudah Di-WA: {summaryCounts.sent}
                    </span>
                  </div>

                  {/* Filter Toolbar (Segmented Pills + Kategori + Search) */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {/* Segmented Status Filter */}
                    <div
                      style={{
                        display: 'inline-flex',
                        background: 'var(--panel-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: 2,
                      }}
                    >
                      {(['all', 'pending', 'sent'] as const).map((st) => {
                        const active = summaryStatusFilter === st
                        const label = st === 'all' ? `Semua (${summaryCounts.total})` : st === 'pending' ? `Belum (${summaryCounts.pending})` : `Sudah (${summaryCounts.sent})`
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => setSummaryStatusFilter(st)}
                            style={{
                              border: 'none',
                              background: active ? 'var(--panel)' : 'transparent',
                              color: active ? 'var(--text)' : 'var(--muted)',
                              fontWeight: active ? 750 : 600,
                              fontSize: 11,
                              padding: '3px 8px',
                              borderRadius: 4,
                              cursor: 'pointer',
                              boxShadow: active ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                            }}
                          >
                            {label}
                          </button>
                        )
                      })}
                    </div>

                    {/* Filter Kategori */}
                    <select
                      className="input"
                      value={summaryCategoryFilter}
                      onChange={(e) => setSummaryCategoryFilter(e.target.value as any)}
                      style={{ fontSize: 11.5, padding: '3px 8px', height: 28 }}
                    >
                      <option value="all">Semua Kategori</option>
                      <option value="overdue">🔴 Overdue</option>
                      <option value="h7">🟡 H-7</option>
                      <option value="h30">🟢 H-30</option>
                      <option value="warranty30">🔵 Garansi H-30</option>
                    </select>

                    {/* Search Input */}
                    <input
                      type="text"
                      className="input"
                      placeholder="🔍 Cari penerima / unit..."
                      value={summarySearch}
                      onChange={(e) => setSummarySearch(e.target.value)}
                      style={{ fontSize: 11.5, padding: '3px 8px', height: 28, width: 170 }}
                    />

                    {/* Reset All Sent Status Button */}
                    <button
                      type="button"
                      className="btn ghost small"
                      onClick={handleResetAllSentStatus}
                      title="Reset seluruh status riwayat pengiriman cabang ini menjadi Belum Di-WA (otomatis tersinkron ke Cloud & Backend Cron)"
                      style={{ fontSize: 11, padding: '3px 8px', height: 28, color: '#f59e0b', borderColor: 'rgba(245,158,11,0.4)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      <span>🔄</span>
                      <span>Reset Status Belum Di-WA</span>
                    </button>
                  </div>
                </div>

                {/* Bulk Action Strip (Muncul Saat Item Dicentang) */}
                {selectedSummaryIds.length > 0 && (
                  <div
                    style={{
                      background: 'rgba(37, 99, 235, 0.08)',
                      border: '1px solid rgba(37, 99, 235, 0.3)',
                      borderRadius: 6,
                      padding: '6px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--accent)' }}>
                        ✓ {selectedSummaryIds.length} item dipilih
                      </span>
                      {selectedSummaryIds.length < filteredSummaryItems.length && (
                        <button
                          type="button"
                          className="btn ghost small"
                          onClick={() => setSelectedSummaryIds(filteredSummaryItems.map((it) => it.id))}
                          style={{ fontSize: 11, padding: '2px 8px', color: 'var(--accent)', textDecoration: 'underline' }}
                        >
                          Pilih semua {filteredSummaryItems.length} item (seluruh halaman)
                        </button>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn primary small"
                        onClick={() => handleBulkMarkSent(true)}
                        style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', background: '#10b981', borderColor: '#10b981' }}
                      >
                        ✓ Tandai Sudah Di-WA
                      </button>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => handleBulkMarkSent(false)}
                        style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px' }}
                      >
                        🔄 Tandai Belum Di-WA
                      </button>
                      <button
                        type="button"
                        className="btn ghost small"
                        onClick={() => setSelectedSummaryIds([])}
                        style={{ fontSize: 11, fontWeight: 650, padding: '3px 8px', color: 'var(--muted)' }}
                      >
                        ✕ Batal
                      </button>
                    </div>
                  </div>
                )}

                {/* Tabel Rangkuman Alert (Dibatasi Tinggi & Paginasi agar Rapi Tidak Memanjang) */}
                <div
                  style={{
                    maxHeight: 420,
                    overflowY: 'auto',
                    overflowX: 'auto',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    position: 'relative',
                  }}
                >
                  <table style={{ width: '100%', minWidth: 720, borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: 'var(--panel-2)', borderBottom: '1px solid var(--border)' }}>
                        <th
                          style={{
                            width: 36,
                            textAlign: 'center',
                            padding: '8px 6px',
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            background: 'var(--panel-2)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={
                              paginatedSummaryItems.length > 0 &&
                              paginatedSummaryItems.every((it) => selectedSummaryIds.includes(it.id))
                            }
                            onChange={(e) => {
                              if (e.target.checked) {
                                const pageIds = paginatedSummaryItems.map((it) => it.id)
                                setSelectedSummaryIds(Array.from(new Set([...selectedSummaryIds, ...pageIds])))
                              } else {
                                const pageSet = new Set(paginatedSummaryItems.map((it) => it.id))
                                setSelectedSummaryIds(selectedSummaryIds.filter((id) => !pageSet.has(id)))
                              }
                            }}
                            style={{ cursor: 'pointer', width: 14, height: 14 }}
                          />
                        </th>
                        <th
                          style={{
                            padding: '8px 10px',
                            fontWeight: 750,
                            color: 'var(--muted)',
                            width: 120,
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            background: 'var(--panel-2)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          Kategori
                        </th>
                        <th
                          style={{
                            padding: '8px 10px',
                            fontWeight: 750,
                            color: 'var(--muted)',
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            background: 'var(--panel-2)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          Penerima &amp; No HP
                        </th>
                        <th
                          style={{
                            padding: '8px 10px',
                            fontWeight: 750,
                            color: 'var(--muted)',
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            background: 'var(--panel-2)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          Unit / Detail Task
                        </th>
                        <th
                          style={{
                            padding: '8px 10px',
                            fontWeight: 750,
                            color: 'var(--muted)',
                            width: 150,
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            background: 'var(--panel-2)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          Status WA
                        </th>
                        <th
                          style={{
                            padding: '8px 10px',
                            fontWeight: 750,
                            color: 'var(--muted)',
                            width: 110,
                            textAlign: 'center',
                            position: 'sticky',
                            top: 0,
                            zIndex: 2,
                            background: 'var(--panel-2)',
                            borderBottom: '1px solid var(--border)',
                          }}
                        >
                          Aksi Cepat
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedSummaryItems.length === 0 ? (
                        <tr>
                          <td colSpan={6} style={{ textAlign: 'center', padding: '24px 12px', color: 'var(--muted)' }}>
                            Tidak ada alert yang sesuai dengan filter atau pencarian saat ini.
                          </td>
                        </tr>
                      ) : (
                        paginatedSummaryItems.map((item) => {
                          const isSent = Boolean(waSentMap[item.id]?.sent)
                          const sentAt = waSentMap[item.id]?.sentAt
                          const isSelected = selectedSummaryIds.includes(item.id)
                          const catMeta = ALERT_CATEGORIES.find((c) => c.key === item.category)

                          return (
                            <tr
                              key={item.id}
                              style={{
                                borderBottom: '1px solid var(--border-soft, rgba(148, 163, 184, 0.08))',
                                background: isSelected ? 'rgba(37, 99, 235, 0.04)' : 'transparent',
                              }}
                            >
                              {/* Checkbox */}
                              <td style={{ textAlign: 'center', padding: '8px 6px' }}>
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedSummaryIds((prev) => [...prev, item.id])
                                    } else {
                                      setSelectedSummaryIds((prev) => prev.filter((id) => id !== item.id))
                                    }
                                  }}
                                  style={{ cursor: 'pointer', width: 14, height: 14 }}
                                />
                              </td>

                              {/* Kategori */}
                              <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                                <span
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 750,
                                    padding: '2px 7px',
                                    borderRadius: 6,
                                    background: catMeta?.badgeBg || 'var(--panel-2)',
                                    color: catMeta?.badgeColor || 'var(--text)',
                                    border: `1px solid ${catMeta?.badgeBorder || 'var(--border)'}`,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                >
                                  {catMeta?.icon} {catMeta?.shortLabel || item.category}
                                </span>
                              </td>

                              {/* Penerima & Kontak */}
                              <td style={{ padding: '8px 10px' }}>
                                <div style={{ fontWeight: 700, color: 'var(--text)' }}>
                                  {item.realRecipientName || 'Customer'}
                                </div>
                                {item.realRecipientPhone ? (
                                  <a
                                    href={`https://wa.me/${item.realRecipientPhone.replace(/\D/g, '')}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    style={{
                                      fontSize: 11,
                                      color: 'var(--accent)',
                                      textDecoration: 'none',
                                      fontWeight: 650,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 3,
                                    }}
                                  >
                                    💬 {item.realRecipientPhone} ↗
                                  </a>
                                ) : (
                                  <span style={{ fontSize: 10.5, color: 'var(--danger)', fontWeight: 650 }}>
                                    ⚠️ No HP belum terdaftar
                                  </span>
                                )}
                              </td>

                              {/* Detail Unit / Task */}
                              <td style={{ padding: '8px 10px' }}>
                                <div style={{ fontWeight: 650, color: 'var(--text)' }}>
                                  {item.details.unitModel ? `${item.details.unitModel} (SN: ${item.details.serial || '-'})` : item.taskTitle}
                                </div>
                                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                                  {item.details.taskDesc || item.taskTitle}
                                  {item.details.overdueDays ? ` • Telat ${item.details.overdueDays} hari` : ''}
                                  {item.details.effectiveDate ? ` • Jadwal: ${fmtDMY(item.details.effectiveDate)}` : ''}
                                </div>
                              </td>

                              {/* Status WA */}
                              <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>
                                {isSent ? (
                                  <div style={{ display: 'inline-flex', flexDirection: 'column' }}>
                                    <span
                                      style={{
                                        fontSize: 11,
                                        fontWeight: 750,
                                        color: '#10b981',
                                        background: 'rgba(16, 185, 129, 0.12)',
                                        border: '1px solid rgba(16, 185, 129, 0.3)',
                                        padding: '2px 7px',
                                        borderRadius: 6,
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                        width: 'fit-content',
                                      }}
                                    >
                                      🟢 Sudah Di-WA
                                    </span>
                                    {sentAt && (
                                      <span style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                                        {formatTime24(sentAt)}
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span
                                    style={{
                                      fontSize: 11,
                                      fontWeight: 700,
                                      color: 'var(--muted)',
                                      background: 'var(--panel-2)',
                                      border: '1px solid var(--border)',
                                      padding: '2px 7px',
                                      borderRadius: 6,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                    }}
                                  >
                                    ⏳ Belum Di-WA
                                  </span>
                                )}
                              </td>

                              {/* Aksi Cepat (Toggle Status) */}
                              <td style={{ padding: '8px 10px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                                <button
                                  type="button"
                                  onClick={() => handleToggleSingleSent(item.id)}
                                  className="btn ghost small"
                                  style={{
                                    fontSize: 10.5,
                                    padding: '2px 8px',
                                    fontWeight: 700,
                                    color: isSent ? 'var(--muted)' : '#10b981',
                                    borderColor: isSent ? 'var(--border)' : 'rgba(16, 185, 129, 0.4)',
                                  }}
                                  title={isSent ? 'Kembalikan status menjadi Belum Di-WA' : 'Tandai status menjadi Sudah Di-WA'}
                                >
                                  {isSent ? '↺ Belum' : '✓ Sudah'}
                                </button>
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Footer Kontrol Navigasi & Limit Halaman */}
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 10,
                    padding: '8px 4px 0 4px',
                    fontSize: 11.5,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', color: 'var(--muted)' }}>
                    <span>
                      Menampilkan{' '}
                      <strong style={{ color: 'var(--text)' }}>
                        {filteredSummaryItems.length === 0
                          ? '0'
                          : `${(summaryPage - 1) * (summaryPageSize || filteredSummaryItems.length) + 1} - ${Math.min(
                              summaryPageSize > 0 ? summaryPage * summaryPageSize : filteredSummaryItems.length,
                              filteredSummaryItems.length
                            )}`}
                      </strong>{' '}
                      dari <strong style={{ color: 'var(--text)' }}>{filteredSummaryItems.length}</strong> alert
                    </span>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span>Batas Baris:</span>
                      <select
                        className="input"
                        value={summaryPageSize}
                        onChange={(e) => {
                          setSummaryPageSize(Number(e.target.value))
                          setSummaryPage(1)
                        }}
                        style={{ fontSize: 11, padding: '2px 6px', height: 26 }}
                      >
                        <option value={10}>10 baris</option>
                        <option value={20}>20 baris</option>
                        <option value={50}>50 baris</option>
                        <option value={100}>100 baris</option>
                        <option value={0}>Semua ({filteredSummaryItems.length})</option>
                      </select>
                    </div>
                  </div>

                  {/* Tombol Paginasi (Prev / Next) */}
                  {totalSummaryPages > 1 && summaryPageSize > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={summaryPage <= 1}
                        onClick={() => setSummaryPage((p) => Math.max(1, p - 1))}
                        style={{ fontSize: 11, padding: '3px 9px', opacity: summaryPage <= 1 ? 0.4 : 1, cursor: summaryPage <= 1 ? 'not-allowed' : 'pointer' }}
                      >
                        ◀ Sebelumnya
                      </button>

                      <span style={{ fontSize: 11, color: 'var(--text)', fontWeight: 650, padding: '0 4px' }}>
                        Hal {summaryPage} / {totalSummaryPages}
                      </span>

                      <button
                        type="button"
                        className="btn ghost small"
                        disabled={summaryPage >= totalSummaryPages}
                        onClick={() => setSummaryPage((p) => Math.min(totalSummaryPages, p + 1))}
                        style={{ fontSize: 11, padding: '3px 9px', opacity: summaryPage >= totalSummaryPages ? 0.4 : 1, cursor: summaryPage >= totalSummaryPages ? 'not-allowed' : 'pointer' }}
                      >
                        Selanjutnya ▶
                      </button>
                    </div>
                  )}
                </div>
              </div>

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
                      <table className="table" style={{ fontSize: 12, width: '100%', minWidth: 620 }}>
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
                </>
              )}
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

                            {/* ===== ACCOUNT LOCK CONTROL (roqimon lintas perangkat) ===== */}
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
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                                <div>
                                  <strong style={{ fontSize: 15, color: 'var(--text)', display: 'block' }}>
                                    🔒 Kunci Akun roqimon (Lintas Perangkat)
                                  </strong>
                                  <span style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                                    Saat dikunci, semua perangkat yang login sebagai roqimon akan terkunci seketika. Berlaku sampai dibuka kembali.
                                  </span>
                                </div>
                              </div>

                              {acctLockMsg && (
                                <div
                                  style={{
                                    fontSize: 12,
                                    padding: '8px 12px',
                                    borderRadius: 6,
                                    background: acctLockMsg.includes('gagal') || acctLockMsg.includes('Error')
                                      ? 'rgba(239, 68, 68, 0.12)'
                                      : 'rgba(34, 197, 94, 0.12)',
                                    border: acctLockMsg.includes('gagal') || acctLockMsg.includes('Error')
                                      ? '1px solid rgba(239, 68, 68, 0.3)'
                                      : '1px solid rgba(34, 197, 94, 0.3)',
                                    color: acctLockMsg.includes('gagal') || acctLockMsg.includes('Error')
                                      ? '#fca5a5' : '#86efac',
                                  }}
                                >
                                  {acctLockMsg}
                                </div>
                              )}

                              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn danger small"
                                  disabled={acctLockBusy}
                                  onClick={async () => {
                                    setAcctLockBusy(true)
                                    setAcctLockMsg(null)
                                    const ok = await setAccountLock(true, 'Akun roqimon dikunci dari jarak jauh oleh administrator.')
                                    setAcctLockMsg(ok ? '✓ Akun roqimon terkunci di semua perangkat.' : 'Gagal mengunci akun. Cek koneksi server.')
                                    setAcctLockBusy(false)
                                  }}
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                                >
                                  {acctLockBusy ? '⏳' : '🔒'} Kunci Akun Sekarang
                                </button>

                                <button
                                  type="button"
                                  className="btn primary small"
                                  disabled={acctLockBusy}
                                  onClick={async () => {
                                    setAcctLockBusy(true)
                                    setAcctLockMsg(null)
                                    const ok = await setAccountLock(false, '')
                                    setAcctLockMsg(ok ? '✓ Akun roqimon dibuka di semua perangkat.' : 'Gagal membuka akun. Cek koneksi server.')
                                    setAcctLockBusy(false)
                                  }}
                                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
                                >
                                  {acctLockBusy ? '⏳' : '🔓'} Buka Kunci Akun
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
                                    {isRevealed ? (b.pin || '—') : '••••••'}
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
                                      copyText(b.pin || '', `PIN ${b.code} berhasil disalin ke clipboard!`)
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
                                    onClick={() => setEditPinModal({ branch: b, newPin: b.pin || '' })}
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
                      Sesuaikan tujuan akses smartphone sesuai lokasi server aplikasi: <strong>Localhost / WiFi Kantor</strong> atau <strong>Server Online (bpservice.biz.id)</strong>.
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
                    {isCurrentCloud ? 'Server Aktif: Online (bpservice.biz.id)' : 'Server Aktif: Laptop Host (Localhost)'}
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
                          Server VPS Online (bpservice.biz.id)
                        </strong>
                        {serverTarget === 'cloud' && <span style={{ marginLeft: 'auto', color: 'var(--accent)', fontSize: 12 }}>✓</span>}
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--muted)' }}>
                        https://bpservice.biz.id/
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
                        {serverTarget === 'cloud' ? '☁️ URL Server Online (bpservice.biz.id)' : '🏠 URL Intranet (WiFi Kantor)'}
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
          {/* TAB: RIWAYAT PERUBAHAN (AUDIT TRAIL) */}
          {/* ========================================================================= */}
          {canEdit && activeTab === 'audit' && (
            <div style={{ maxWidth: 1100, display: 'flex', flexDirection: 'column', gap: 16 }}>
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
                    <span style={{ fontSize: 22 }}>🕓</span>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>
                      Riwayat Perubahan
                    </h2>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                    Jejak siapa mengubah plan, unit, customer, mekanik, atau part — beserta waktu dan nilai sebelum/sesudah.
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <select
                    value={auditEntity}
                    onChange={(e) => setAuditEntity(e.target.value)}
                    style={{
                      fontSize: 12.5,
                      padding: '6px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      background: 'var(--panel-2)',
                      color: 'var(--text)',
                    }}
                  >
                    <option value="">Semua jenis data</option>
                    <option value="servicePlan">Plan Servis</option>
                    <option value="unit">Unit</option>
                    <option value="customer">Customer</option>
                    <option value="mechanic">Mekanik</option>
                    <option value="partRequirement">Kebutuhan Part</option>
                    <option value="serviceExecution">Eksekusi Servis</option>
                    <option value="database">Snapshot Database</option>
                  </select>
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
                    {loadingAudit ? 'Memuat…' : `${auditLogs.length} entri`}
                  </span>
                </div>
              </div>

              <div
                style={{
                  background: 'var(--panel)',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: auditLogs.length === 0 ? '28px 20px' : '8px 4px',
                  boxShadow: 'var(--shadow-sm)',
                  overflowX: 'auto',
                }}
              >
                {loadingAudit ? (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', textAlign: 'center' }}>
                    Memuat riwayat perubahan…
                  </p>
                ) : auditLogs.length === 0 ? (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', textAlign: 'center' }}>
                    Belum ada perubahan tercatat untuk filter ini.
                  </p>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: 'var(--muted)' }}>
                        <th style={{ padding: '8px 10px', fontWeight: 700 }}>Waktu</th>
                        <th style={{ padding: '8px 10px', fontWeight: 700 }}>Aksi</th>
                        <th style={{ padding: '8px 10px', fontWeight: 700 }}>Jenis</th>
                        <th style={{ padding: '8px 10px', fontWeight: 700 }}>ID Record</th>
                        <th style={{ padding: '8px 10px', fontWeight: 700 }}>Oleh</th>
                        <th style={{ padding: '8px 10px', fontWeight: 700 }}>Perubahan</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((row) => (
                        <tr key={row.id} style={{ borderTop: '1px solid var(--border)' }}>
                          <td style={{ padding: '8px 10px', whiteSpace: 'nowrap', color: 'var(--muted)' }}>
                            {formatAuditTime(row.created_at)}
                          </td>
                          <td style={{ padding: '8px 10px' }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 750,
                                padding: '2px 7px',
                                borderRadius: 6,
                                background:
                                  row.action === 'delete'
                                    ? 'var(--danger-soft, rgba(239,68,68,0.12))'
                                    : row.action === 'create'
                                      ? 'var(--accent-soft)'
                                      : 'var(--panel-2)',
                                color:
                                  row.action === 'delete'
                                    ? 'var(--danger, #ef4444)'
                                    : row.action === 'create'
                                      ? 'var(--accent)'
                                      : 'var(--text)',
                                border: '1px solid var(--border)',
                              }}
                            >
                              {row.action === 'create' ? 'Buat' : row.action === 'delete' ? 'Hapus' : 'Ubah'}
                            </span>
                          </td>
                          <td style={{ padding: '8px 10px' }}>{row.entity}</td>
                          <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontSize: 11.5 }}>{row.entity_id}</td>
                          <td style={{ padding: '8px 10px' }}>{row.user}</td>
                          <td style={{ padding: '8px 10px', maxWidth: 420 }}>
                            <details>
                              <summary style={{ cursor: 'pointer', color: 'var(--accent)' }}>Lihat detail</summary>
                              <pre
                                style={{
                                  margin: '6px 0 0',
                                  fontSize: 11,
                                  whiteSpace: 'pre-wrap',
                                  wordBreak: 'break-word',
                                  color: 'var(--muted)',
                                  maxHeight: 240,
                                  overflow: 'auto',
                                }}
                              >
                                {formatAuditDiff(row.diff)}
                              </pre>
                            </details>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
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
                      Kotak Saran
                    </h2>
                  </div>
                  <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
                    Sampaikan ide perbaikan, masukan alur, atau kendala sistem langsung ke tim pengembang.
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
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, textAlign: 'center' }}>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--accent)' }}>{serverRestoreModal.entry.summary.plans ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Plan Service</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.units ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Unit</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.customers ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Customer</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.mechanics ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Karyawan</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.matrix ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Matrix</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{serverRestoreModal.entry.summary.partRequirements ?? 0}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Part Req</div>
                  </div>
                  <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 15, fontWeight: 800, color: '#10b981', paddingTop: 2 }}>{(serverRestoreModal.entry.summary as any).hasWaSettings ? '✓ Termasuk' : 'Standar'}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>Setting WA</div>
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

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, textAlign: 'center' }}>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--accent)' }}>{pendingFileRestore.summary.plans}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Plan Service</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.units}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Unit</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.customers}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Customer</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.mechanics}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Karyawan</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.matrix}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Matrix</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--text)' }}>{pendingFileRestore.summary.partRequirements}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Part Req</div>
                </div>
                <div style={{ background: 'var(--panel)', padding: 8, borderRadius: 6, border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#10b981', paddingTop: 2 }}>{pendingFileRestore.summary.hasWaSettings ? '✓ Termasuk' : 'Standar'}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>Setting WA</div>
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

      {/* Login Modal jika user ingin masuk mode editor dari halaman Settings */}
      {showLoginModal && <LoginModal onClose={() => setShowLoginModal(false)} />}
    </div>
  )
}
