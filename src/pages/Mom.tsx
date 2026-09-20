import { useMemo, useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { MOMAction, MOMRecord, MOMAttendanceItem, Mechanic, Customer } from '../types'
import { newId, upsert, remove, removeFromTwoTables, ensureMomDummyData } from '../db'
import { fmt, todayISO, addDays, currentTimeStr, fmtDateTime, getNextWorkingDay } from '../dates'
import { Badge } from '../ui/Badge'
import { Modal, Field, DatePicker } from '../ui'
import { LoginModal } from '../ui/LoginModal'
import { MOMFollowUpModal } from '../ui/MOMFollowUpModal'
import { TimeInput24 } from '../ui/TimeInput24'
import { notify, copyTsv, copyText } from '../export'
import {
  findEmployeeByPicName,
  cleanWhatsAppNumber,
  getEmployeeShortName,
  getPicDisplayName,
} from '../reminders'
import { formatSafeWhatsAppText } from '../waTemplates'
import { useIsMobile } from '../utils/useIsMobile'
import XLSX from 'xlsx-js-style'

// Tema selang-seling (alternating) yang bersih, rapi, dan profesional antar customer
const ALT_THEME = {
  even: {
    bg: 'var(--panel)',
    headerBg: 'var(--panel-2)',
    border: 'var(--border)',
    accent: 'var(--accent)',
    tagBg: 'var(--panel-2)',
    tagColor: 'var(--muted)',
  },
  odd: {
    bg: 'var(--panel-2)',
    headerBg: 'var(--panel-elevated, var(--panel))',
    border: 'var(--border)',
    accent: 'var(--border-strong, #64748b)',
    tagBg: 'var(--panel)',
    tagColor: 'var(--muted)',
  },
}

export default function Mom() {
  const isMobile = useIsMobile(768)
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false)
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()
  const nowTime = currentTimeStr()

  // -------------------------------- State Tampilan & Filter --------------------------------
  // Mode Tampilan: 'cards' (Story/Card View - Ideal untuk audiens/manajemen) atau 'table' (Grid Spreadsheet Dense ala Excel)
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards')
  const [searchQuery, setSearchQuery] = useState('')
  const [filterMomId, setFilterMomId] = useState<string>('all')
  const [filterCustomer, setFilterCustomer] = useState<string>('all')
  const [filterPic, setFilterPic] = useState<string>('all')
  const [filterSection, setFilterSection] = useState<string>('all')
  const [filterStatus, setFilterStatus] = useState<'all' | 'hold' | 'open' | 'done' | 'overdue'>('all')

  // Default showDone = false sehingga ketika dicentang langsung autohide
  const [showDone, setShowDone] = useState<boolean>(false)

  // Expanded customers state (default all expanded)
  const [collapsedCusts, setCollapsedCusts] = useState<Set<string>>(new Set())

  // Customer yang dipilih untuk tambah task baru jika belum memiliki task aktif
  const [quickAddCustId, setQuickAddCustId] = useState<string>('')

  // -------------------------------- State Modals --------------------------------
  const [showMomModal, setShowMomModal] = useState(false)
  const [editMom, setEditMom] = useState<MOMRecord | null>(null)
  const [alertAction, setAlertAction] = useState<MOMAction | null>(null)
  const [followUpAction, setFollowUpAction] = useState<MOMAction | null>(null)
  const [shareMom, setShareMom] = useState<MOMRecord | null>(null)
  const [showLoginModal, setShowLoginModal] = useState(false)
  const [showAttendanceModal, setShowAttendanceModal] = useState(false)
  const [actionModalData, setActionModalData] = useState<{
    action: MOMAction | null
    defaultMomId?: string
    defaultCustomerId?: string
    defaultSection?: string
    defaultTopic?: string
  } | null>(null)

  // Lookup maps
  const customerMap = useMemo(() => new Map((db.customers || []).map((c) => [c.id, c])), [db.customers])
  const momMap = useMemo(() => new Map((db.moms || []).map((m) => [m.id, m])), [db.moms])

  // Daftar PIC unik
  const allPics = useMemo(() => {
    const s = new Set<string>()
    ;(db.momActions || []).forEach((a) => {
      ;(a.pic || []).forEach((p) => {
        const clean = p.trim()
        if (clean) s.add(clean)
      })
    })
    return Array.from(s).sort()
  }, [db.momActions])

  // Daftar Seksi unik (misal: PSED, MMM, PSE, SCM)
  const allSections = useMemo(() => {
    const s = new Set<string>()
    ;(db.momActions || []).forEach((a) => {
      if (a.section && a.section.trim()) {
        s.add(a.section.trim())
      }
    })
    return Array.from(s).sort()
  }, [db.momActions])

  // Helper cek alert & overdue
  const isAlertTriggered = (a: MOMAction) => {
    if (!a.alertDate) return false
    const rawAlertDate = a.alertDate.split('T')[0]
    const alertTime = a.alertTime || (a.alertDate.includes('T') ? a.alertDate.split('T')[1]?.slice(0, 5) : '')
    return rawAlertDate < today || (rawAlertDate === today && (!alertTime || alertTime <= nowTime))
  }

  const isOverdue = (a: MOMAction) => {
    return (a.status === 'open' || a.status === 'hold') && !!a.dueDate && a.dueDate < today
  }

  // Auto-migrasi data lama agar menggunakan nama customer riil & data karyawan riil
  useEffect(() => {
    if (!canEdit || (db.customers || []).length === 0 || (db.mechanics || []).length === 0) return
    let changed = false
    ;(db.momActions || []).forEach((a) => {
      const patch: Partial<MOMAction> = {}
      if (a.customerId && a.customerId.startsWith('c') && a.customerId.length <= 4) {
        const idx = parseInt(a.customerId.replace('c', ''), 10) - 1
        const targetCust = db.customers[idx >= 0 && idx < db.customers.length ? idx : 0]
        if (targetCust && a.customerId !== targetCust.id) {
          patch.customerId = targetCust.id
        }
      }
      if (a.pic && a.pic.length > 0) {
        const realPics = a.pic.map((p) => {
          const emp = findEmployeeByPicName(p, db.mechanics)
          return emp ? emp.name : p
        })
        if (JSON.stringify(realPics) !== JSON.stringify(a.pic)) {
          patch.pic = realPics
        }
      }
      if (!a.createdAt) {
        const mom = momMap.get(a.momId)
        patch.createdAt = mom?.date || today
      }
      if (Object.keys(patch).length > 0) {
        changed = true
        upsert<MOMAction>('momActions', { ...a, ...patch })
      }
    })
  }, [canEdit, db.customers, db.mechanics, db.momActions, momMap, today])

  // -------------------------------- Grouping Action Items by Customer --------------------------------
  const customerGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()

    // Map: customerId (atau 'general') -> list of actions
    const groupMap = new Map<string, MOMAction[]>()

    // Inisialisasi list actions yang tidak hidden
    db.momActions
      .filter((a) => !a.hidden)
      .forEach((a) => {
        // Filter Sesi Rapat
        if (filterMomId !== 'all' && a.momId !== filterMomId) return

        // Filter PIC
        if (filterPic !== 'all' && !(a.pic || []).some((p) => p.toLowerCase().includes(filterPic.toLowerCase())))
          return

        // Filter Customer global dropdown
        if (filterCustomer !== 'all' && (a.customerId || 'general') !== filterCustomer) return

        // Filter Seksi (Section)
        if (filterSection !== 'all' && (a.section || '').toLowerCase() !== filterSection.toLowerCase()) {
          return
        }

        // Search Query
        if (q) {
          const mom = momMap.get(a.momId)
          const cust = a.customerId ? customerMap.get(a.customerId) : null
          const inDesc = a.description.toLowerCase().includes(q)
          const inMom = mom ? mom.title.toLowerCase().includes(q) || mom.date.includes(q) : false
          const inPic = (a.pic || []).some((p) => p.toLowerCase().includes(q))
          const inCust = cust ? cust.name.toLowerCase().includes(q) : false
          const inLogs = (a.progressLogs || []).some((l) => l.note.toLowerCase().includes(q))
          const inTopic = (a.topic || '').toLowerCase().includes(q)
          const inHold = (a.holdReason || '').toLowerCase().includes(q)
          const inSec = (a.section || '').toLowerCase().includes(q)
          if (!inDesc && !inMom && !inPic && !inCust && !inLogs && !inTopic && !inHold && !inSec) return false
        }

        const cid = a.customerId || 'general'
        const cur = groupMap.get(cid) || []
        cur.push(a)
        groupMap.set(cid, cur)
      })

    // Jika user memilih customer spesifik dari dropdown filter dan customer tersebut belum punya action, tambahkan grup kosongnya
    if (filterCustomer !== 'all' && !groupMap.has(filterCustomer)) {
      groupMap.set(filterCustomer, [])
    }

    // Jika user memilih quickAddCustId dan belum ada di groupMap, tambahkan
    if (quickAddCustId && !groupMap.has(quickAddCustId)) {
      groupMap.set(quickAddCustId, [])
    }

    // Jika user memilih sesi rapat tertentu dan belum ada action item pada sesi tersebut,
    // tampilkan grup customer (atau Umum) agar tabel dan baris input langsung muncul untuk sesi ini
    if (filterMomId !== 'all' && groupMap.size === 0) {
      const activeMom = momMap.get(filterMomId)
      const matchedCust = db.customers.find(
        (c) =>
          (c.name && activeMom?.title.toLowerCase().includes(c.name.toLowerCase())) ||
          (c.code && activeMom?.title.toLowerCase().includes(c.code.toLowerCase()))
      )
      const targetCid = matchedCust ? matchedCust.id : (db.customers[0]?.id || 'general')
      groupMap.set(targetCid, [])
    }

    // Susun array grup customer
    const groups: {
      id: string
      name: string
      code?: string
      customer?: Customer
      allActions: MOMAction[]
      visibleActions: MOMAction[]
      holdCount: number
      openCount: number
      doneCount: number
      overdueCount: number
    }[] = []

    groupMap.forEach((acts, cid) => {
      const cust = cid !== 'general' ? customerMap.get(cid) : undefined
      const name = cid === 'general' ? '🏢 Umum / Internal (Non-Customer)' : cust ? cust.name : (db.customers[0]?.name || 'PT HINDOLI')
      const code = cust ? cust.code : undefined

      const holdCount = acts.filter((a) => a.status === 'hold').length
      const openCount = acts.filter((a) => a.status === 'open').length
      const doneCount = acts.filter((a) => a.status === 'done').length
      const overdueCount = acts.filter((a) => isOverdue(a)).length

      // Filter visible actions berdasarkan status filter & showDone
      const visible = acts
        .filter((a) => {
          if (filterStatus === 'hold') return a.status === 'hold'
          if (filterStatus === 'open') return a.status === 'open'
          if (filterStatus === 'done') return a.status === 'done'
          if (filterStatus === 'overdue') return isOverdue(a)
          // filterStatus === 'all'
          if (!showDone && a.status === 'done') return false
          return true
        })
        .sort((a, b) => {
          // Priority status: hold (-2), open (-1), done (1)
          const statusOrder = (s: string) => (s === 'hold' ? 0 : s === 'open' ? 1 : 2)
          if (statusOrder(a.status) !== statusOrder(b.status)) {
            return statusOrder(a.status) - statusOrder(b.status)
          }
          const aOver = isOverdue(a) || isAlertTriggered(a)
          const bOver = isOverdue(b) || isAlertTriggered(b)
          if (aOver && !bOver) return -1
          if (!aOver && bOver) return 1
          return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
        })

      groups.push({
        id: cid,
        name,
        code,
        customer: cust,
        allActions: acts,
        visibleActions: visible,
        holdCount,
        openCount,
        doneCount,
        overdueCount,
      })
    })

    // Urutkan grup: yang punya task hold/open terbanyak di atas, grup umum di bawah
    return groups.sort((a, b) => {
      if (a.id === 'general') return 1
      if (b.id === 'general') return -1
      const activeA = a.openCount + a.holdCount
      const activeB = b.openCount + b.holdCount
      if (activeB !== activeA) return activeB - activeA
      return a.name.localeCompare(b.name)
    })
  }, [db.momActions, filterMomId, filterPic, filterCustomer, filterSection, filterStatus, showDone, searchQuery, customerMap, momMap, quickAddCustId, today, nowTime])

  // Metrik Ringkas Keseluruhan
  const totalHoldAll = useMemo(() => customerGroups.reduce((acc, g) => acc + g.holdCount, 0), [customerGroups])
  const totalOpenAll = useMemo(() => customerGroups.reduce((acc, g) => acc + g.openCount, 0), [customerGroups])
  const totalDoneAll = useMemo(() => customerGroups.reduce((acc, g) => acc + g.doneCount, 0), [customerGroups])
  const totalOverdueAll = useMemo(() => customerGroups.reduce((acc, g) => acc + g.overdueCount, 0), [customerGroups])

  // Toggle Collapse Grup
  const toggleCustCollapse = (id: string) => {
    setCollapsedCusts((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Update aksi langsung
  function upd(a: MOMAction, patch: Partial<MOMAction>) {
    if (!canEdit) return

    // Jika menandai selesai dan showDone = false, beri notifikasi autohide yang jelas
    if (patch.status === 'done' && !showDone) {
      notify(`Task "${a.description}" selesai & disembunyikan. Klik "Tampilkan Selesai" untuk melihat kembali.`)
    }

    upsert<MOMAction>('momActions', { ...a, ...patch })
  }

  function del(a: MOMAction) {
    if (!canEdit) return
    remove('momActions', a.id)
    notify('Baris action item berhasil dihapus')
  }

  // Quick WA ke PIC
  const handleQuickWA = (a: MOMAction, emp?: Mechanic) => {
    const targetEmp = emp || (a.pic && a.pic[0] ? findEmployeeByPicName(a.pic[0], db.mechanics) : undefined)
    const shortName = targetEmp
      ? getEmployeeShortName(targetEmp.name)
      : a.pic && a.pic[0]
      ? getPicDisplayName(a.pic[0], db.mechanics)
      : 'Rekan'
    const greeting = `Halo Mas ${shortName}`
    const cust = a.customerId ? customerMap.get(a.customerId) : null
    const custStr = cust ? `\n• *Customer:* ${cust.name}` : ''
    const targetStr = a.dueDate ? `\n• *Target Due Date:* ${fmt(a.dueDate)}` : ''
    const noteStr = a.alertNote ? `\n• *Catatan:* ${a.alertNote}` : ''
    const closing = 'Gimana progresnya, aman? Mohon update-nya ya Mas, terima kasih!'

    const text = formatSafeWhatsAppText(
      `${greeting},\n\nMau follow up action item rapat:\n` +
        `• *Task:* ${a.description || 'Task MOM'}` +
        custStr +
        targetStr +
        noteStr +
        `\n\n${closing}`
    )

    copyText(text)
    const phone = targetEmp?.phone
    const cleanPhone = cleanWhatsAppNumber(phone)
    if (cleanPhone) {
      window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank')
      notify(`Membuka WhatsApp ke ${shortName} (${phone}). Pesan disalin!`)
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')
      notify(`Membuka WhatsApp (pilih kontak). Pesan disalin ke clipboard!`)
    }
  }

  // Salin seluruh tabel format TSV (Siap Paste ke Excel / Google Sheets)
  function handleCopyExcelTsv() {
    const headers = [
      'Customer',
      'No',
      'Seksi (S)',
      'Topik / No. PO',
      'Action Item / Deskripsi Pekerjaan',
      'Status',
      'Alasan Hold / Blocker Kendala',
      'PIC (Karyawan)',
      'Due Date',
      'Tanggal Dibuat',
      'Sesi Rapat',
      'Catatan Progres Terakhir',
    ]

    const rows: string[][] = []

    customerGroups.forEach((group) => {
      const acts = showDone ? group.allActions : group.visibleActions
      acts.forEach((a, idx) => {
        const mom = momMap.get(a.momId)
        const pics = (a.pic || []).join(', ') || '—'
        const lastLog = a.progressLogs && a.progressLogs.length > 0 ? a.progressLogs[a.progressLogs.length - 1] : null
        const logStr = lastLog ? `${fmt(lastLog.date)}: ${lastLog.note}` : '—'
        const taskDate = a.createdAt ? fmt(a.createdAt) : mom ? fmt(mom.date) : fmt(today)
        const statusStr = a.status === 'done' ? 'Selesai' : a.status === 'hold' ? 'On Hold' : isOverdue(a) ? 'Overdue' : 'Open'

        rows.push([
          group.name,
          String(idx + 1),
          a.section || '—',
          a.topic || '—',
          a.description,
          statusStr,
          a.holdReason || '—',
          pics,
          a.dueDate ? fmt(a.dueDate) : '—',
          taskDate,
          mom ? mom.title : '—',
          logStr,
        ])
      })
    })

    copyTsv(headers, rows, `Berhasil menyalin ${rows.length} baris! Silakan paste (Ctrl+V) langsung ke Microsoft Excel.`)
  }

  // Download File Excel Asli (.xlsx)
  function handleDownloadXlsx() {
    try {
      const headers = [
        'Customer',
        'No',
        'Seksi (S)',
        'Topik / No. PO',
        'Action Item / Deskripsi Pekerjaan',
        'Status',
        'Alasan Hold / Blocker Kendala',
        'PIC (Karyawan)',
        'Due Date',
        'Tanggal Dibuat',
        'Sesi Rapat',
        'Catatan Progres Terakhir',
      ]

      const data: any[][] = []

      customerGroups.forEach((group) => {
        const acts = showDone ? group.allActions : group.visibleActions
        acts.forEach((a, idx) => {
          const mom = momMap.get(a.momId)
          const pics = (a.pic || []).join(', ') || '—'
          const lastLog = a.progressLogs && a.progressLogs.length > 0 ? a.progressLogs[a.progressLogs.length - 1] : null
          const logStr = lastLog ? `${fmt(lastLog.date)}: ${lastLog.note}` : '—'
          const taskDate = a.createdAt ? fmt(a.createdAt) : mom ? fmt(mom.date) : fmt(today)
          const statusStr = a.status === 'done' ? 'Selesai' : a.status === 'hold' ? 'On Hold' : isOverdue(a) ? 'Overdue' : 'Open'

          data.push([
            group.name,
            idx + 1,
            a.section || '—',
            a.topic || '—',
            a.description,
            statusStr,
            a.holdReason || '—',
            pics,
            a.dueDate ? fmt(a.dueDate) : '—',
            taskDate,
            mom ? mom.title : '—',
            logStr,
          ])
        })
      })

      const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
      ws['!cols'] = [
        { wch: 24 }, // Customer
        { wch: 6 },  // No
        { wch: 14 }, // Seksi
        { wch: 24 }, // Topik / PO
        { wch: 42 }, // Action Item
        { wch: 12 }, // Status
        { wch: 32 }, // Alasan Hold
        { wch: 20 }, // PIC
        { wch: 14 }, // Due Date
        { wch: 14 }, // Tanggal
        { wch: 28 }, // Sesi Rapat
        { wch: 35 }, // Progres
      ]

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'MOM_Production')
      XLSX.writeFile(wb, `MOM_Produksi_PSED_SCM_${today}.xlsx`)
      notify('File Excel (.xlsx) berhasil diunduh!')
    } catch (e) {
      console.error(e)
      notify('Gagal mengunduh Excel, gunakan fitur "Salin ke Excel"', 'err')
    }
  }

  // Rapat terpilih: jika difilter spesifik gunakan itu, jika 'all' utamakan sesi rapat simulasi dummy atau sesi terbaru
  const activeSelectedMom = filterMomId !== 'all'
    ? momMap.get(filterMomId)
    : (db.moms.find((m) => m.id === 'mom-dummy-2026-09-19') || (db.moms.length > 0 ? db.moms[0] : null))

  return (
    <div style={{ padding: '8px 16px 40px', maxWidth: '100%', overflowX: 'hidden' }}>
      {/* ----------------- TOPBAR ALA EXCEL (DESKTOP ONLY) ----------------- */}
      {!isMobile && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '10px 14px',
            marginBottom: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 22 }}>🏢</span>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>Notulen &amp; Action Items (MOM)</span>
                <span style={{ fontSize: 11, padding: '1px 7px', background: 'var(--accent-soft)', color: 'var(--accent)', borderRadius: 4, fontWeight: 750 }}>
                  Grouped by Customer
                </span>
              </div>
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                Tabel dikelompokkan per Customer · Ceklis untuk autohide · Tambah PIC langsung dari data karyawan
              </div>
            </div>
          </div>

          {/* Tombol Aksi Excel & Rapat */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                ensureMomDummyData(db)
                setFilterMomId('mom-dummy-2026-09-19')
                notify('Sesi MOM simulasi dummy berhasil dimuat!')
              }}
              title="Muat atau tampilkan sesi rapat simulasi dummy (W3 September 2026)"
              style={{ fontSize: 11, height: 30, background: '#fef3c7', color: '#854d0e', border: '1px solid #fde047', fontWeight: 750 }}
            >
              ⚡ Muat Contoh MOM
            </button>

            <button
              type="button"
              className="btn small"
              onClick={handleCopyExcelTsv}
              title="Salin seluruh tabel agar bisa langsung di-paste (Ctrl+V) ke Microsoft Excel"
              style={{ fontSize: 11, height: 30, background: 'var(--panel-2)' }}
            >
              📋 Salin ke Excel (TSV)
            </button>

            <button
              type="button"
              className="btn small"
              onClick={handleDownloadXlsx}
              title="Download file spreadsheet Excel .xlsx"
              style={{ fontSize: 11, height: 30, background: '#10b981', color: '#fff', border: 'none', fontWeight: 700 }}
            >
              📊 Download .xlsx
            </button>

            {canEdit && (
              <>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setActionModalData({
                      action: null,
                      defaultMomId: filterMomId !== 'all' ? filterMomId : undefined,
                      defaultCustomerId: filterCustomer !== 'all' ? filterCustomer : undefined,
                    })
                  }}
                  style={{ fontSize: 11, height: 30, fontWeight: 750, background: 'var(--accent)', color: '#fff', border: 'none' }}
                  title="Tambah catatan atau action item baru"
                >
                  ＋ Catatan Baru
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => {
                    setEditMom(null)
                    setShowMomModal(true)
                  }}
                  style={{ fontSize: 11, height: 30, fontWeight: 700 }}
                  title="Catat sesi rapat / notulen baru"
                >
                  ＋ Catat Sesi Rapat Baru
                </button>
                {((db.moms && db.moms.length > 0) || (db.momActions && db.momActions.length > 0)) && (
                  <button
                    type="button"
                    className="btn small danger ghost"
                    onClick={() => {
                      if (confirm('Apakah Anda yakin ingin menghapus SELURUH sesi rapat dan seluruh task MOM? Aksi ini akan menghapus semua data MOM secara permanen.')) {
                        const momIds = (db.moms || []).map((m) => m.id)
                        const actionIds = (db.momActions || []).map((a) => a.id)
                        removeFromTwoTables('moms', momIds, 'momActions', actionIds)
                        setFilterMomId('all')
                        notify('Seluruh sesi rapat dan task MOM berhasil dihapus!')
                      }
                    }}
                    style={{ fontSize: 11, height: 30, color: '#ef4444', borderColor: '#fca5a5', fontWeight: 650 }}
                    title="Hapus seluruh data rapat dan task MOM secara permanen"
                  >
                    🗑️ Hapus Semua Rapat
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ----------------- EXECUTIVE QUICK HIGHLIGHTS BAR ----------------- */}
      <div className="mom-kpi-grid" style={{ marginBottom: 12 }}>
        {/* Card 1: On Hold */}
        <div
          className={`mom-kpi-card ${filterStatus === 'hold' ? 'active' : ''}`}
          onClick={() => setFilterStatus((prev) => (prev === 'hold' ? 'all' : 'hold'))}
          style={{
            borderLeft: '4px solid #eab308',
            background: filterStatus === 'hold' ? 'rgba(234, 179, 8, 0.15)' : 'var(--panel)',
          }}
          title="Klik untuk memfilter pekerjaan yang di-HOLD / tertunda"
        >
          <div className="mom-kpi-icon" style={{ background: '#fef9c3', color: '#ca8a04' }}>
            🟡
          </div>
          <div>
            <div className="mom-kpi-val" style={{ color: '#ca8a04' }}>
              {totalHoldAll}
            </div>
            <div className="mom-kpi-label">Tertunda / On Hold</div>
            <div className="mom-kpi-sub">Menunggu PO / Part / Blocker</div>
          </div>
        </div>

        {/* Card 2: Overdue */}
        <div
          className={`mom-kpi-card ${filterStatus === 'overdue' ? 'active' : ''}`}
          onClick={() => setFilterStatus((prev) => (prev === 'overdue' ? 'all' : 'overdue'))}
          style={{
            borderLeft: '4px solid #ef4444',
            background: filterStatus === 'overdue' ? 'rgba(239, 68, 68, 0.12)' : 'var(--panel)',
          }}
          title="Klik untuk memfilter pekerjaan yang melewati target due date"
        >
          <div className="mom-kpi-icon" style={{ background: 'var(--danger-soft)', color: '#ef4444' }}>
            🚨
          </div>
          <div>
            <div className="mom-kpi-val" style={{ color: '#ef4444' }}>
              {totalOverdueAll}
            </div>
            <div className="mom-kpi-label">Lewat Target (Overdue)</div>
            <div className="mom-kpi-sub">Perlu percepatan &amp; follow-up</div>
          </div>
        </div>

        {/* Card 3: Open */}
        <div
          className={`mom-kpi-card ${filterStatus === 'open' ? 'active' : ''}`}
          onClick={() => setFilterStatus((prev) => (prev === 'open' ? 'all' : 'open'))}
          style={{
            borderLeft: '4px solid var(--accent)',
            background: filterStatus === 'open' ? 'var(--accent-soft)' : 'var(--panel)',
          }}
          title="Klik untuk memfilter pekerjaan aktif yang sedang berjalan"
        >
          <div className="mom-kpi-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
            ⚡
          </div>
          <div>
            <div className="mom-kpi-val" style={{ color: 'var(--accent)' }}>
              {totalOpenAll}
            </div>
            <div className="mom-kpi-label">Sedang Berjalan (Open)</div>
            <div className="mom-kpi-sub">Backlog &amp; progres aktif</div>
          </div>
        </div>

        {/* Card 4: Done */}
        <div
          className={`mom-kpi-card ${filterStatus === 'done' || (showDone && filterStatus === 'all') ? 'active' : ''}`}
          onClick={() => {
            if (filterStatus === 'done') {
              setFilterStatus('all')
            } else {
              setShowDone(true)
              setFilterStatus('done')
            }
          }}
          style={{
            borderLeft: '4px solid #10b981',
            background: filterStatus === 'done' ? 'var(--good-soft)' : 'var(--panel)',
          }}
          title="Klik untuk menampilkan pekerjaan yang telah selesai"
        >
          <div className="mom-kpi-icon" style={{ background: 'var(--good-soft)', color: '#10b981' }}>
            ✅
          </div>
          <div>
            <div className="mom-kpi-val" style={{ color: '#10b981' }}>
              {totalDoneAll}
            </div>
            <div className="mom-kpi-label">Selesai (Done)</div>
            <div className="mom-kpi-sub">{showDone ? 'Ditampilkan' : 'Auto-Hide aktif'}</div>
          </div>
        </div>
      </div>

      {/* ----------------- BARIS FILTER & PENCARIAN ----------------- */}
      {isMobile ? (
        <div style={{ width: '100%', marginBottom: 10 }}>
          <div className="mobile-filter-bar" style={{ gap: 6 }}>
            <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
              <input
                type="text"
                className="input small"
                placeholder="🔍 Cari task, customer, PIC..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{ width: '100%', height: 34, paddingLeft: 26, fontSize: 12 }}
              />
              <span style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 11, opacity: 0.5 }}>
                🔍
              </span>
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  style={{
                    position: 'absolute',
                    right: 6,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--muted)',
                    fontSize: 11,
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            {/* Toggle View Mode Mobile */}
            <div className="mom-view-toggle" style={{ height: 34 }}>
              <button
                type="button"
                className={`mom-view-btn ${viewMode === 'cards' ? 'active' : ''}`}
                onClick={() => setViewMode('cards')}
                title="Mode Kartu"
                style={{ padding: '4px 8px', fontSize: 11 }}
              >
                🗂️
              </button>
              <button
                type="button"
                className={`mom-view-btn ${viewMode === 'table' ? 'active' : ''}`}
                onClick={() => setViewMode('table')}
                title="Mode Tabel"
                style={{ padding: '4px 8px', fontSize: 11 }}
              >
                📊
              </button>
            </div>

            <button
              type="button"
              className={`mobile-filter-toggle ${mobileFilterOpen || (filterCustomer !== 'all' || filterMomId !== 'all' || filterPic !== 'all' || filterSection !== 'all' || filterStatus !== 'all') ? 'active' : ''}`}
              onClick={() => setMobileFilterOpen((o) => !o)}
              style={{ height: 34 }}
            >
              <span>🌪️ Filter</span>
              {(filterCustomer !== 'all' || filterMomId !== 'all' || filterPic !== 'all' || filterSection !== 'all' || filterStatus !== 'all') && (
                <span style={{ background: 'var(--accent)', color: '#fff', padding: '1px 5px', borderRadius: 10, fontSize: 10, fontWeight: 800 }}>
                  !
                </span>
              )}
            </button>

            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                padding: '0 8px',
                height: 34,
                borderRadius: 8,
                border: '1px solid var(--border)',
                background: showDone ? 'var(--good-soft)' : 'var(--panel)',
                flexShrink: 0,
              }}
            >
              <input
                type="checkbox"
                checked={showDone}
                onChange={(e) => setShowDone(e.target.checked)}
                style={{ width: 14, height: 14, accentColor: 'var(--good)' }}
              />
              <span>Done</span>
            </label>

            {canEdit && (
              <>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setActionModalData({
                      action: null,
                      defaultMomId: filterMomId !== 'all' ? filterMomId : undefined,
                      defaultCustomerId: filterCustomer !== 'all' ? filterCustomer : undefined,
                    })
                  }}
                  style={{ height: 34, padding: '0 8px', fontSize: 11, fontWeight: 750, whiteSpace: 'nowrap', flexShrink: 0, background: 'var(--accent)', color: '#fff', border: 'none' }}
                  title="Tambah catatan / task baru"
                >
                  ＋ Catatan
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => {
                    setEditMom(null)
                    setShowMomModal(true)
                  }}
                  style={{ height: 34, padding: '0 8px', fontSize: 11, fontWeight: 750, whiteSpace: 'nowrap', flexShrink: 0 }}
                  title="Catat sesi rapat baru"
                >
                  ＋ Rapat
                </button>
              </>
            )}
          </div>

          {mobileFilterOpen && (
            <div className="mobile-filter-drawer">
              <select
                className="select small mom-dropdown-blue"
                style={{ width: '100%', height: 34 }}
                value={filterCustomer}
                onChange={(e) => setFilterCustomer(e.target.value)}
              >
                <option value="all">🏢 Semua Customer</option>
                {db.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="general">🏢 Umum / Internal (Non-Customer)</option>
              </select>

              <select
                className="select small mom-dropdown-blue"
                style={{ width: '100%', height: 34 }}
                value={filterMomId}
                onChange={(e) => setFilterMomId(e.target.value)}
              >
                <option value="all">📑 Semua Sesi Rapat</option>
                {db.moms.map((m) => (
                  <option key={m.id} value={m.id}>
                    {fmt(m.date)} · {m.title}
                  </option>
                ))}
              </select>

              {/* Filter Seksi Mobile */}
              <select
                className="select small mom-dropdown-blue"
                style={{ width: '100%', height: 34 }}
                value={filterSection}
                onChange={(e) => setFilterSection(e.target.value)}
              >
                <option value="all">📂 Semua Seksi</option>
                {allSections.map((sec) => (
                  <option key={sec} value={sec}>
                    📂 Seksi: {sec}
                  </option>
                ))}
              </select>

              {/* Filter Status Mobile */}
              <select
                className="select small mom-dropdown-blue"
                style={{ width: '100%', height: 34 }}
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as any)}
              >
                <option value="all">🎯 Semua Status ({customerGroups.reduce((a, g) => a + g.allActions.length, 0)})</option>
                <option value="hold">🟡 On Hold / Tertunda ({totalHoldAll})</option>
                <option value="open">⚡ Sedang Berjalan ({totalOpenAll})</option>
                <option value="overdue">🚨 Overdue ({totalOverdueAll})</option>
                <option value="done">✅ Selesai ({totalDoneAll})</option>
              </select>

              <select
                className="select small mom-dropdown-blue"
                style={{ width: '100%', height: 34 }}
                value={filterPic}
                onChange={(e) => setFilterPic(e.target.value)}
              >
                <option value="all">👤 Semua PIC</option>
                {allPics.map((p) => {
                  const emp = findEmployeeByPicName(p, db.mechanics)
                  const label = emp ? emp.name : p
                  return (
                    <option key={p} value={p}>
                      👤 {label}
                    </option>
                  )
                })}
              </select>

              {canEdit && (
                <select
                  className="select small mom-dropdown-blue"
                  style={{ width: '100%', height: 34, fontWeight: 750 }}
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      setQuickAddCustId(e.target.value)
                      setCollapsedCusts((prev) => {
                        const next = new Set(prev)
                        next.delete(e.target.value)
                        return next
                      })
                      setMobileFilterOpen(false)
                    }
                  }}
                >
                  <option value="">＋ Tambah Task untuk Customer...</option>
                  {db.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      🏢 {c.name}
                    </option>
                  ))}
                </select>
              )}

              {(searchQuery.trim().length > 0 || filterCustomer !== 'all' || filterMomId !== 'all' || filterPic !== 'all' || filterSection !== 'all' || filterStatus !== 'all') && (
                <button
                  type="button"
                  className="btn small ghost"
                  style={{ color: 'var(--danger)', height: 34 }}
                  onClick={() => {
                    setSearchQuery('')
                    setFilterCustomer('all')
                    setFilterMomId('all')
                    setFilterPic('all')
                    setFilterSection('all')
                    setFilterStatus('all')
                  }}
                >
                  ↺ Reset Filter
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '8px 12px',
            marginBottom: 10,
          }}
        >
          {/* Search Box */}
          <div style={{ position: 'relative', flex: '1 1 180px', minWidth: 160 }}>
            <input
              type="text"
              className="input small"
              placeholder="🔍 Cari task, PO, customer, PIC..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ width: '100%', height: 30, paddingLeft: 26, fontSize: 11.5 }}
            />
            <span style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 11, opacity: 0.5 }}>
              🔍
            </span>
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  position: 'absolute',
                  right: 6,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--muted)',
                  fontSize: 11,
                }}
              >
                ✕
              </button>
            )}
          </div>

          {/* Filter Customer */}
          <select
            className="select small mom-dropdown-blue"
            style={{ maxWidth: 190, height: 32, fontSize: 11.5, fontWeight: 650 }}
            value={filterCustomer}
            onChange={(e) => setFilterCustomer(e.target.value)}
          >
            <option value="all">🏢 Semua Customer</option>
            {db.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="general">🏢 Umum / Internal (Non-Customer)</option>
          </select>

          {/* Filter Sesi Rapat */}
          <select
            className="select small mom-dropdown-blue"
            style={{ maxWidth: 200, height: 32, fontSize: 11.5, fontWeight: 650 }}
            value={filterMomId}
            onChange={(e) => setFilterMomId(e.target.value)}
          >
            <option value="all">📑 Semua Sesi Rapat</option>
            {db.moms.map((m) => (
              <option key={m.id} value={m.id}>
                {fmt(m.date)} · {m.title}
              </option>
            ))}
          </select>

          {/* Filter Seksi */}
          {allSections.length > 0 && (
            <select
              className="select small mom-dropdown-blue"
              style={{ maxWidth: 135, height: 32, fontSize: 11.5, fontWeight: 650 }}
              value={filterSection}
              onChange={(e) => setFilterSection(e.target.value)}
            >
              <option value="all">📂 Semua Seksi</option>
              {allSections.map((sec) => (
                <option key={sec} value={sec}>
                  {sec}
                </option>
              ))}
            </select>
          )}

          {/* Filter Status */}
          <select
            className="select small mom-dropdown-blue"
            style={{ maxWidth: 155, height: 32, fontSize: 11.5, fontWeight: 700 }}
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as any)}
          >
            <option value="all">🎯 Semua Status</option>
            <option value="hold">🟡 On Hold ({totalHoldAll})</option>
            <option value="open">⚡ Berjalan ({totalOpenAll})</option>
            <option value="overdue">🚨 Overdue ({totalOverdueAll})</option>
            <option value="done">✅ Selesai ({totalDoneAll})</option>
          </select>

          {/* Filter PIC Karyawan */}
          <select
            className="select small mom-dropdown-blue"
            style={{ maxWidth: 150, height: 32, fontSize: 11.5, fontWeight: 650 }}
            value={filterPic}
            onChange={(e) => setFilterPic(e.target.value)}
          >
            <option value="all">👤 Semua PIC</option>
            {allPics.map((p) => {
              const emp = findEmployeeByPicName(p, db.mechanics)
              const label = emp ? emp.name : p
              return (
                <option key={p} value={p}>
                  👤 {label}
                </option>
              )
            })}
          </select>

          {/* Tambah Task untuk Customer Baru Dropdown */}
          {canEdit && (
            <select
              className="select small mom-dropdown-blue"
              style={{ maxWidth: 195, height: 32, fontSize: 11.5, fontWeight: 750 }}
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  setQuickAddCustId(e.target.value)
                  setCollapsedCusts((prev) => {
                    const next = new Set(prev)
                    next.delete(e.target.value)
                    return next
                  })
                }
              }}
            >
              <option value="">＋ Tambah Task Customer...</option>
              {db.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  🏢 {c.name}
                </option>
              ))}
            </select>
          )}

          {/* TOGGLE VIEW MODE (KARTU / TABEL) */}
          <div className="mom-view-toggle" style={{ marginLeft: 'auto' }}>
            <button
              type="button"
              className={`mom-view-btn ${viewMode === 'cards' ? 'active' : ''}`}
              onClick={() => setViewMode('cards')}
              title="Mode Kartu / Story: Tampilan terstruktur per Topik/PO dengan alasan kendala jelas (sangat ramah audiens)"
            >
              <span>🗂️</span>
              <span>Kartu</span>
            </button>
            <button
              type="button"
              className={`mom-view-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title="Mode Tabel: Format spreadsheet padat ala Excel"
            >
              <span>📊</span>
              <span>Tabel</span>
            </button>
          </div>

          {/* TOMBOL BUKA & TUTUP SEMUA CUSTOMER */}
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              const allCollapsed = customerGroups.length > 0 && customerGroups.every((g) => collapsedCusts.has(g.id))
              if (allCollapsed) {
                setCollapsedCusts(new Set())
              } else {
                setCollapsedCusts(new Set(customerGroups.map((g) => g.id)))
              }
            }}
            style={{
              height: 30,
              fontSize: 11.5,
              padding: '2px 8px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
            }}
            title={
              customerGroups.length > 0 && customerGroups.every((g) => collapsedCusts.has(g.id))
                ? 'Buka seluruh tabel customer'
                : 'Tutup seluruh tabel customer'
            }
          >
            <span>
              {customerGroups.length > 0 && customerGroups.every((g) => collapsedCusts.has(g.id))
                ? '📂 Buka'
                : '📁 Tutup'}
            </span>
          </button>

          {/* TOMBOL TOGGLE AUTOHIDE / TAMPILKAN SELESAI */}
          <button
            type="button"
            className={`btn small ${showDone ? 'amber' : 'ghost'}`}
            onClick={() => setShowDone((prev) => !prev)}
            style={{
              height: 30,
              fontSize: 11.5,
              padding: '2px 8px',
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
            title={
              showDone
                ? 'Klik untuk menyembunyikan kembali task yang sudah selesai (Auto-Hide aktif)'
                : 'Klik untuk memunculkan kembali task yang telah dicentang selesai'
            }
          >
            <span>{showDone ? '👁️ Sembunyikan' : '👁️ Selesai'}</span>
            <Badge tone={showDone ? 'amber' : 'green'}>{totalDoneAll}</Badge>
          </button>
        </div>
      )}

      {/* ----------------- BANNER MODE PENINJAU (JIKA READ-ONLY) ----------------- */}
      {!canEdit && (
        <div
          style={{
            background: 'rgba(234, 179, 8, 0.12)',
            border: '1px solid rgba(234, 179, 8, 0.35)',
            borderRadius: 8,
            padding: '8px 14px',
            marginBottom: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            fontSize: 12,
            color: 'var(--text)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 16 }}>🔒</span>
            <span>
              <strong>Mode Peninjau (Read-Only)</strong>: Anda saat ini dalam mode lihat sehingga tidak dapat menambah atau mengedit sesi rapat &amp; catatan.
            </span>
          </div>
          <button
            type="button"
            className="btn small primary"
            onClick={() => setShowLoginModal(true)}
            style={{ height: 28, fontSize: 11.5, fontWeight: 700 }}
          >
            🔓 Buka Akses Editor (PIN)
          </button>
        </div>
      )}

      {/* ----------------- INFORMASI RAPAT TERPILIH ----------------- */}
      {activeSelectedMom && (
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '12px 16px',
            marginBottom: 12,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 260 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--text)' }}>
                📌 {activeSelectedMom.title}
              </span>
              {activeSelectedMom.organizer && (
                <span style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 4, background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 750 }}>
                  🏢 Penyelenggara: {activeSelectedMom.organizer}
                </span>
              )}
              {activeSelectedMom.venue && (
                <span style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 4, background: 'var(--panel-2)', border: '1px solid var(--border)', color: 'var(--text)', fontWeight: 650 }}>
                  📍 {activeSelectedMom.venue}
                </span>
              )}
              {activeSelectedMom.agendaPeriod && (
                <span style={{ fontSize: 10.5, padding: '2px 8px', borderRadius: 4, background: 'var(--panel-2)', border: '1px solid var(--border)', color: 'var(--muted)', fontWeight: 650 }}>
                  📅 {activeSelectedMom.agendaPeriod}
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
              <span>
                🕒 Waktu: <strong>{activeSelectedMom.time || '13:30 WIB'}</strong> · {fmt(activeSelectedMom.date)}
              </span>

              {/* Ringkasan Presensi */}
              {activeSelectedMom.attendance && activeSelectedMom.attendance.length > 0 ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span>👥 Presensi:</span>
                  <strong style={{ color: 'var(--text)' }}>
                    {activeSelectedMom.attendance.length} Personel
                  </strong>
                  <span style={{ color: 'var(--good)', fontWeight: 650 }}>
                    ({activeSelectedMom.attendance.filter(a => a.status === 'present').length} Hadir
                  </span>
                  {activeSelectedMom.attendance.some(a => a.status === 'online') && (
                    <span style={{ color: 'var(--accent)' }}>
                      · {activeSelectedMom.attendance.filter(a => a.status === 'online').length} Online
                    </span>
                  )}
                  {activeSelectedMom.attendance.some(a => a.status === 'out_office' || a.status === 'absent') && (
                    <span style={{ color: '#ca8a04' }}>
                      · {activeSelectedMom.attendance.filter(a => a.status === 'out_office' || a.status === 'absent').length} Izin/Dinas
                    </span>
                  )}
                  <span>)</span>
                </span>
              ) : activeSelectedMom.participants ? (
                <span>👥 Peserta: {activeSelectedMom.participants}</span>
              ) : null}
            </div>

            {activeSelectedMom.discussion && (
              <div style={{ color: 'var(--muted)', fontSize: 11.5, marginTop: 4, fontStyle: 'italic', background: 'var(--panel-2)', padding: '4px 10px', borderRadius: 6, borderLeft: '3px solid var(--accent)' }}>
                Pembahasan: {activeSelectedMom.discussion}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', flexShrink: 0 }}>
            {/* Tombol Presensi Tim */}
            <button
              type="button"
              className="btn small"
              onClick={() => setShowAttendanceModal(true)}
              style={{ fontSize: 11, height: 28, background: 'var(--panel-2)', border: '1px solid var(--border)', fontWeight: 700 }}
              title="Lihat & update presensi kehadiran peserta rapat"
            >
              👥 Presensi Tim
            </button>

            {canEdit && (
              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  setActionModalData({
                    action: null,
                    defaultMomId: activeSelectedMom.id,
                    defaultCustomerId: filterCustomer !== 'all' ? filterCustomer : undefined,
                  })
                }}
                style={{ fontSize: 11, height: 28, fontWeight: 700 }}
                title="Tambah catatan atau action item untuk sesi rapat ini"
              >
                ＋ Tambah Catatan
              </button>
            )}
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setShareMom(activeSelectedMom)}
              style={{ fontSize: 11, height: 28 }}
              title="Salin ringkasan notulen ke format WhatsApp"
            >
              💬 Salin WA
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => {
                    setEditMom(activeSelectedMom)
                    setShowMomModal(true)
                  }}
                  style={{ fontSize: 11, height: 28 }}
                  title="Edit judul, penyelenggara, dan notulen rapat"
                >
                  ✎ Edit Notulen
                </button>
                <button
                  type="button"
                  className="btn small danger ghost"
                  onClick={() => {
                    if (confirm(`Yakin ingin menghapus sesi rapat "${activeSelectedMom.title}" beserta seluruh tasknya?`)) {
                      const actionIds = (db.momActions || []).filter((a) => a.momId === activeSelectedMom.id).map((a) => a.id)
                      removeFromTwoTables('moms', [activeSelectedMom.id], 'momActions', actionIds)
                      setFilterMomId('all')
                      notify('Sesi rapat berhasil dihapus!')
                    }
                  }}
                  style={{ fontSize: 11, height: 28, color: '#ef4444', borderColor: '#fca5a5' }}
                  title="Hapus sesi rapat ini beserta tasknya"
                >
                  🗑️ Hapus Rapat
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* ----------------- DAFTAR TABEL GRUP BY CUSTOMER ----------------- */}
      {customerGroups.length === 0 ? (
        <div
          style={{
            background: 'var(--panel)',
            border: '1px dashed var(--border)',
            borderRadius: 10,
            padding: '36px 20px',
            textAlign: 'center',
            color: 'var(--muted)',
            marginTop: 10,
          }}
        >
          <div style={{ fontSize: 36, marginBottom: 8 }}>📑</div>
          <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text)' }}>
            {filterMomId !== 'all'
              ? `Belum ada action item untuk sesi rapat "${activeSelectedMom?.title || 'terpilih'}"`
              : 'Tidak ada action item atau catatan yang sesuai filter'}
          </div>
          <div style={{ fontSize: 12, marginTop: 4, maxWidth: 460, margin: '6px auto 16px', lineHeight: 1.5 }}>
            {filterMomId !== 'all'
              ? 'Tambahkan action item/catatan tugas pertama untuk sesi rapat ini agar tindak lanjut dan PIC terpantau.'
              : 'Anda dapat mencatat sesi rapat baru atau langsung menambahkan catatan/task action item ke customer.'}
          </div>

          {canEdit && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  setActionModalData({
                    action: null,
                    defaultMomId: filterMomId !== 'all' ? filterMomId : undefined,
                    defaultCustomerId: filterCustomer !== 'all' ? filterCustomer : undefined,
                  })
                }}
                style={{ height: 32, fontSize: 11.5, fontWeight: 750, background: 'var(--accent)', color: '#fff', border: 'none', padding: '0 14px' }}
              >
                ＋ Tambah Catatan / Action Item
              </button>

              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  setEditMom(null)
                  setShowMomModal(true)
                }}
                style={{ height: 32, fontSize: 11.5, fontWeight: 750, padding: '0 14px' }}
              >
                ＋ Catat Sesi Rapat Baru
              </button>
            </div>
          )}

          {totalDoneAll > 0 && !showDone && (
            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setShowDone(true)}
                style={{ fontSize: 11 }}
              >
                👁️ Tampilkan {totalDoneAll} Task yang Sudah Selesai
              </button>
            </div>
          )}
        </div>
      ) : (
        customerGroups.map((group, groupIdx) => {
          const isCollapsed = collapsedCusts.has(group.id)
          const hasHiddenDone = !showDone && group.doneCount > 0
          const theme = groupIdx % 2 === 1 ? ALT_THEME.odd : ALT_THEME.even

          return (
            <div
              key={group.id}
              className="mom-cust-block"
              style={{
                background: theme.bg,
                borderColor: theme.border,
                borderLeft: `4px solid ${theme.accent}`,
              }}
            >
              {/* HEADER GRUP CUSTOMER */}
              <div
                className="mom-cust-header"
                style={{
                  background: theme.headerBg,
                  borderBottomColor: theme.border,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }} onClick={() => toggleCustCollapse(group.id)}>
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '2px 8px',
                      borderRadius: 6,
                      fontSize: 11,
                      fontWeight: 700,
                      background: isCollapsed ? '#e0f2fe' : 'var(--panel)',
                      border: `1px solid ${isCollapsed ? '#93c5fd' : 'var(--border)'}`,
                      color: isCollapsed ? '#0369a1' : 'var(--text)',
                      transition: 'all 0.15s ease',
                      userSelect: 'none',
                    }}
                    title={isCollapsed ? 'Klik untuk membuka task' : 'Klik untuk menutup task'}
                  >
                    <span>{isCollapsed ? '📁' : '📂'}</span>
                    <span>{isCollapsed ? 'Buka' : 'Tutup'}</span>
                    <span style={{ fontSize: 9, opacity: 0.7 }}>{isCollapsed ? '▶' : '▼'}</span>
                  </span>
                  <span className="mom-cust-title">
                    <span style={{ fontSize: 13, marginRight: 4 }}>🏢</span>
                    <span>{group.name}</span>
                    {group.code && (
                      <span
                        style={{
                          fontSize: 10.5,
                          padding: '1px 6px',
                          borderRadius: 4,
                          background: theme.tagBg,
                          border: `1px solid ${theme.border}`,
                          color: theme.tagColor,
                          fontWeight: 700,
                        }}
                      >
                        {group.code}
                      </span>
                    )}
                  </span>
                </div>

                {/* Badges Jumlah Task per Customer */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {group.holdCount > 0 && (
                    <span
                      style={{
                        fontSize: 10.5,
                        padding: '1px 8px',
                        borderRadius: 12,
                        background: '#fef9c3',
                        color: '#854d0e',
                        border: '1px solid #fde047',
                        fontWeight: 800,
                      }}
                      title={`${group.holdCount} pekerjaan di-HOLD / tertunda kendala`}
                    >
                      🟡 {group.holdCount} Hold
                    </span>
                  )}

                  <Badge tone={group.openCount > 0 ? 'blue' : 'green'}>
                    {group.openCount > 0 ? `${group.openCount} Open` : '✓ Semua Selesai'}
                  </Badge>

                  {group.overdueCount > 0 && (
                    <Badge tone="red">{group.overdueCount} Overdue</Badge>
                  )}

                  {/* Tombol Tampilkan X Selesai khusus untuk grup ini jika sedang autohide */}
                  {hasHiddenDone && (
                    <button
                      type="button"
                      className="btn small ghost"
                      onClick={() => setShowDone(true)}
                      style={{ fontSize: 10.5, padding: '1px 6px', height: 22, color: 'var(--muted)' }}
                      title="Tampilkan task yang sudah diselesaikan pada customer ini"
                    >
                      👁️ {group.doneCount} selesai disembunyikan
                    </button>
                  )}
                  {showDone && group.doneCount > 0 && (
                    <Badge tone="green">{group.doneCount} Selesai</Badge>
                  )}

                  {canEdit && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={(e) => {
                        e.stopPropagation()
                        setActionModalData({
                          action: null,
                          defaultMomId: filterMomId !== 'all' ? filterMomId : undefined,
                          defaultCustomerId: group.id === 'general' ? undefined : group.id,
                        })
                      }}
                      style={{ fontSize: 10.5, padding: '1px 8px', height: 22, background: 'var(--panel)', border: '1px solid var(--border)', fontWeight: 700 }}
                      title={`Tambah task langsung untuk ${group.name}`}
                    >
                      ＋ Task
                    </button>
                  )}

                  {canEdit && group.allActions.length > 0 && (
                    <button
                      type="button"
                      className="btn small danger ghost"
                      onClick={() => {
                        group.allActions.forEach((a) => remove('momActions', a.id))
                        notify(`Seluruh ${group.allActions.length} task untuk ${group.name} berhasil dihapus!`)
                      }}
                      style={{ fontSize: 10.5, padding: '1px 8px', height: 22, color: '#ef4444', borderColor: '#fca5a5' }}
                      title={`Hapus seluruh task untuk ${group.name}`}
                    >
                      🗑️ Hapus Task Customer
                    </button>
                  )}
                </div>
              </div>

              {/* KONTEN ACTION ITEMS: DUAL MODE (CARD VIEW ATAU TABLE VIEW) */}
              {!isCollapsed && (
                viewMode === 'cards' || isMobile ? (
                  /* =======================================================
                     MODE KARTU / STORY VIEW (TERSTRUKTUR PER TOPIK & BLOKIR)
                     ======================================================= */
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '10px 12px' }}>
                    {group.visibleActions.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '20px', color: 'var(--muted)', fontSize: 12 }}>
                        {group.doneCount > 0 && !showDone ? (
                          <span>
                            ✨ Seluruh <strong>{group.doneCount} task</strong> telah selesai (otomatis disembunyikan).{' '}
                            <button
                              type="button"
                              className="btn small ghost"
                              onClick={() => setShowDone(true)}
                              style={{ fontSize: 11, padding: '1px 6px' }}
                            >
                              Tampilkan
                            </button>
                          </span>
                        ) : (
                          <span>Belum ada action item untuk customer ini.</span>
                        )}
                      </div>
                    ) : (
                      (() => {
                        // Kelompokkan per Topik / PO Reference
                        const topicMap = new Map<string, MOMAction[]>()
                        group.visibleActions.forEach((a) => {
                          const t = a.topic ? a.topic.trim() : 'Pekerjaan / Tindak Lanjut Umum'
                          const list = topicMap.get(t) || []
                          list.push(a)
                          topicMap.set(t, list)
                        })

                        return Array.from(topicMap.entries()).map(([topicName, topicActions]) => {
                          const firstAct = topicActions[0]
                          const hasHoldInTopic = topicActions.some((a) => a.status === 'hold')

                          return (
                            <div key={topicName} className="mom-topic-group">
                              {/* Header Topik / PO */}
                              <div className="mom-topic-head">
                                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: 14 }}>📦</span>
                                  <span style={{ fontWeight: 800, fontSize: 13, color: 'var(--text)' }}>
                                    {topicName}
                                  </span>
                                  {firstAct?.section && (
                                    <span
                                      style={{
                                        fontSize: 10,
                                        padding: '2px 7px',
                                        borderRadius: 4,
                                        background: 'var(--accent-soft)',
                                        color: 'var(--accent)',
                                        fontWeight: 800,
                                      }}
                                    >
                                      Seksi: {firstAct.section}
                                    </span>
                                  )}
                                  {firstAct?.category && (
                                    <span
                                      style={{
                                        fontSize: 10,
                                        padding: '2px 7px',
                                        borderRadius: 4,
                                        background: 'var(--panel)',
                                        border: '1px solid var(--border)',
                                        color: 'var(--muted)',
                                        fontWeight: 650,
                                      }}
                                    >
                                      {firstAct.category}
                                    </span>
                                  )}
                                </div>

                                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                  {hasHoldInTopic && (
                                    <span
                                      style={{
                                        fontSize: 10.5,
                                        padding: '2px 8px',
                                        borderRadius: 12,
                                        background: '#fef9c3',
                                        color: '#854d0e',
                                        border: '1px solid #fde047',
                                        fontWeight: 800,
                                      }}
                                    >
                                      🟡 Ada Item On Hold
                                    </span>
                                  )}
                                  <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 650 }}>
                                    {topicActions.length} item
                                  </span>
                                  {canEdit && (
                                    <button
                                      type="button"
                                      className="btn small ghost"
                                      onClick={() => {
                                        setActionModalData({
                                          action: null,
                                          defaultMomId: filterMomId !== 'all' ? filterMomId : undefined,
                                          defaultCustomerId: group.id === 'general' ? undefined : group.id,
                                          defaultSection: firstAct?.section,
                                          defaultTopic: topicName !== 'Pekerjaan / Tindak Lanjut Umum' ? topicName : undefined,
                                        })
                                      }}
                                      style={{ fontSize: 10.5, padding: '2px 8px', height: 22 }}
                                      title={`Tambah item untuk topik ${topicName}`}
                                    >
                                      ＋ Item
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* List Action Item dalam Topik Ini */}
                              <div style={{ padding: '8px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                                {topicActions.map((a, actIdx) => {
                                  const isDone = a.status === 'done'
                                  const isHold = a.status === 'hold'
                                  const isOver = isOverdue(a)
                                  const isAlert = isAlertTriggered(a)
                                  const lastLog =
                                    a.progressLogs && a.progressLogs.length > 0
                                      ? a.progressLogs[a.progressLogs.length - 1]
                                      : null

                                  return (
                                    <div
                                      key={a.id}
                                      className={`mom-task-item ${isDone ? 'is-done' : ''}`}
                                      style={{
                                        background: isHold ? 'rgba(254, 249, 195, 0.45)' : isDone ? 'transparent' : 'var(--panel-2)',
                                        borderColor: isHold ? '#fde047' : isOver ? '#fca5a5' : 'var(--border)',
                                        flexDirection: 'column',
                                        alignItems: 'stretch',
                                        gap: 6,
                                      }}
                                    >
                                      {/* Baris Atas: Checkbox, Status Pill, Deskripsi */}
                                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                                        <input
                                          type="checkbox"
                                          checked={isDone}
                                          disabled={!canEdit}
                                          onChange={(e) => {
                                            const nextStatus = e.target.checked ? 'done' : 'open'
                                            upd(a, { status: nextStatus })
                                          }}
                                          style={{
                                            width: 17,
                                            height: 17,
                                            marginTop: 3,
                                            accentColor: 'var(--good, #10b981)',
                                            cursor: canEdit ? 'pointer' : 'default',
                                            flexShrink: 0,
                                          }}
                                          title={isDone ? 'Buka kembali task' : 'Tandai selesai (auto-hide)'}
                                        />

                                        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, marginTop: 1 }}>
                                          {isHold && (
                                            <span
                                              style={{
                                                fontSize: 10,
                                                padding: '1px 6px',
                                                borderRadius: 4,
                                                background: '#fef08a',
                                                color: '#854d0e',
                                                fontWeight: 800,
                                                border: '1px solid #fde047',
                                              }}
                                            >
                                              🟡 HOLD
                                            </span>
                                          )}
                                          {isOver && (
                                            <span
                                              style={{
                                                fontSize: 10,
                                                padding: '1px 6px',
                                                borderRadius: 4,
                                                background: 'var(--danger-soft)',
                                                color: 'var(--danger)',
                                                fontWeight: 750,
                                              }}
                                            >
                                              🚨 Overdue
                                            </span>
                                          )}
                                          {!isHold && !isDone && !isOver && (
                                            <span
                                              style={{
                                                fontSize: 10,
                                                padding: '1px 6px',
                                                borderRadius: 4,
                                                background: 'var(--accent-soft)',
                                                color: 'var(--accent)',
                                                fontWeight: 700,
                                              }}
                                            >
                                              ⚡ Open
                                            </span>
                                          )}
                                          {isDone && (
                                            <span
                                              style={{
                                                fontSize: 10,
                                                padding: '1px 6px',
                                                borderRadius: 4,
                                                background: 'var(--good-soft)',
                                                color: 'var(--good)',
                                                fontWeight: 700,
                                              }}
                                            >
                                              ✓ Selesai
                                            </span>
                                          )}
                                        </div>

                                        <div style={{ flex: 1, minWidth: 0 }}>
                                          <input
                                            type="text"
                                            className="mom-excel-input"
                                            value={a.description}
                                            readOnly={!canEdit}
                                            onChange={(e) => upd(a, { description: e.target.value })}
                                            style={{
                                              textDecoration: isDone ? 'line-through' : 'none',
                                              color: isDone ? 'var(--muted)' : 'var(--text)',
                                              fontWeight: isDone ? 400 : 650,
                                              fontSize: 12.5,
                                              width: '100%',
                                            }}
                                            placeholder="Tuliskan action item..."
                                          />
                                        </div>
                                      </div>

                                      {/* Banner Alasan Hold (Jika Ada atau jika status hold) */}
                                      {(isHold || a.holdReason) && (
                                        <div className="mom-hold-banner" style={{ marginLeft: 25 }}>
                                          <span style={{ fontSize: 13 }}>⚠️</span>
                                          <div style={{ flex: 1 }}>
                                            <strong style={{ marginRight: 6 }}>Alasan Hold / Kendala:</strong>
                                            {canEdit ? (
                                              <input
                                                type="text"
                                                value={a.holdReason || ''}
                                                onChange={(e) => upd(a, { holdReason: e.target.value })}
                                                placeholder="Ketik kendala / alasan hold (mis. Waiting part, utilisasi rendah)..."
                                                style={{
                                                  background: 'transparent',
                                                  border: 'none',
                                                  borderBottom: '1px dashed #ca8a04',
                                                  color: 'inherit',
                                                  fontSize: 11.5,
                                                  fontWeight: 650,
                                                  width: '80%',
                                                  outline: 'none',
                                                }}
                                              />
                                            ) : (
                                              <span>{a.holdReason || 'Pekerjaan ditunda sementara'}</span>
                                            )}
                                          </div>
                                        </div>
                                      )}

                                      {/* Catatan progres log terakhir (jika ada) */}
                                      {lastLog && (
                                        <div
                                          style={{
                                            fontSize: 11,
                                            color: 'var(--muted)',
                                            marginLeft: 25,
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: 4,
                                          }}
                                        >
                                          <span>📜</span>
                                          <span>
                                            <strong>{fmt(lastLog.date)}:</strong> {lastLog.note}
                                          </span>
                                        </div>
                                      )}

                                      {/* Baris Bawah: PIC, Due Date, Alert, Tombol Aksi */}
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'space-between',
                                          flexWrap: 'wrap',
                                          gap: 8,
                                          marginLeft: 25,
                                          paddingTop: 4,
                                          borderTop: '1px dashed var(--border)',
                                          fontSize: 11,
                                        }}
                                      >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                            <span style={{ color: 'var(--muted)' }}>PIC:</span>
                                            <MomExcelPicCell
                                              pics={a.pic || []}
                                              onChange={(nextPics) => upd(a, { pic: nextPics })}
                                              employees={db.mechanics}
                                              canEdit={canEdit}
                                              onSendWA={(emp) => handleQuickWA(a, emp)}
                                            />
                                          </div>

                                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                            <span style={{ color: 'var(--muted)' }}>Target:</span>
                                            {canEdit ? (
                                              <input
                                                type="date"
                                                className="mom-excel-input"
                                                value={a.dueDate || ''}
                                                onChange={(e) => upd(a, { dueDate: e.target.value || undefined })}
                                                style={{
                                                  fontSize: 11,
                                                  color: isDone ? 'var(--muted)' : isOver ? '#ef4444' : 'var(--text)',
                                                  fontWeight: isOver ? 750 : 500,
                                                  width: 110,
                                                }}
                                              />
                                            ) : (
                                              <span
                                                style={{
                                                  color: isOver ? '#ef4444' : 'var(--text)',
                                                  fontWeight: isOver ? 700 : 500,
                                                }}
                                              >
                                                {a.dueDate ? fmt(a.dueDate) : '—'}
                                              </span>
                                            )}
                                          </div>

                                          {a.createdAt && (
                                            <span style={{ color: 'var(--muted)', fontSize: 10.5 }}>
                                              📅 {fmt(a.createdAt)}
                                            </span>
                                          )}
                                        </div>

                                        {/* Tombol Aksi Cepat */}
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                          <button
                                            type="button"
                                            className={`btn small ${isAlert ? 'danger' : a.alertDate ? 'amber' : 'ghost'}`}
                                            disabled={!canEdit}
                                            onClick={() => {
                                              if (canEdit) setAlertAction(a)
                                            }}
                                            style={{ fontSize: 10, padding: '2px 6px', height: 22 }}
                                          >
                                            <span>⏰</span>
                                            <span>{isAlert ? 'Alert!' : a.alertTime || (a.alertDate ? 'Aktif' : 'Alert')}</span>
                                          </button>

                                          {canEdit && (
                                            <>
                                              <button
                                                type="button"
                                                className="btn small ghost"
                                                onClick={() => setFollowUpAction(a)}
                                                style={{ fontSize: 10, padding: '2px 6px', height: 22 }}
                                                title="Catat progres tindak lanjut"
                                              >
                                                📝 Progres
                                              </button>

                                              <button
                                                type="button"
                                                className="btn small ghost"
                                                onClick={() => {
                                                  setActionModalData({
                                                    action: a,
                                                    defaultMomId: a.momId,
                                                    defaultCustomerId: a.customerId,
                                                    defaultSection: a.section,
                                                    defaultTopic: a.topic,
                                                  })
                                                }}
                                                style={{ fontSize: 10, padding: '2px 6px', height: 22 }}
                                                title="Edit item lengkap"
                                              >
                                                ✎ Edit
                                              </button>

                                              <button
                                                type="button"
                                                className="btn small ghost"
                                                onClick={() => {
                                                  const newActId = newId()
                                                  const nextDue = a.dueDate ? addDays(a.dueDate, 7) : addDays(today, 7)
                                                  upsert<MOMAction>('momActions', {
                                                    id: newActId,
                                                    momId: a.momId,
                                                    customerId: a.customerId,
                                                    section: a.section,
                                                    topic: a.topic,
                                                    category: a.category,
                                                    description: `[Lanjutan] ${a.description}`,
                                                    pic: a.pic,
                                                    dueDate: nextDue,
                                                    createdAt: today,
                                                    alertDate: getNextWorkingDay(today),
                                                    alertTime: a.alertTime || '08:00',
                                                    status: 'open',
                                                    hidden: false,
                                                  })
                                                  upsert<MOMAction>('momActions', { ...a, status: 'done' })
                                                  notify('Task lanjutan fase berikutnya berhasil dibuat!')
                                                }}
                                                style={{ fontSize: 10, padding: '2px 6px', height: 22 }}
                                                title="Tandai selesai & buat fase lanjutan"
                                              >
                                                ➕ Lanjut
                                              </button>

                                              <button
                                                type="button"
                                                className="btn small ghost"
                                                onClick={() => del(a)}
                                                style={{ fontSize: 10, padding: '2px 5px', height: 22, color: 'var(--danger)' }}
                                                title="Hapus task ini"
                                              >
                                                🗑️
                                              </button>
                                            </>
                                          )}
                                        </div>
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })
                      })()
                    )}

                    {/* Baris Tambah Cepat untuk Customer Ini di Card View */}
                    {canEdit && (
                      <div
                        style={{
                          background: 'var(--panel-2)',
                          padding: '8px 12px',
                          borderRadius: 8,
                          border: '1px dashed var(--border)',
                          marginTop: 4,
                        }}
                      >
                        <MomMobileQuickAdd
                          customerId={group.id === 'general' ? undefined : group.id}
                          moms={db.moms}
                          activeMomId={filterMomId !== 'all' ? filterMomId : undefined}
                          today={today}
                          onAdd={(newAct) => {
                            upsert<MOMAction>('momActions', newAct)
                            notify(`Task baru untuk ${group.name} berhasil ditambahkan!`)
                          }}
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  /* =======================================================
                     MODE TABEL / SPREADSHEET GRID DENSE (10 KOLOM OPERASIONAL)
                     ======================================================= */
                  <div className="mom-excel-table-container">
                    <table className="mom-excel-table">
                      <thead>
                        <tr>
                          <th style={{ width: 36, textAlign: 'center' }}>No</th>
                          <th style={{ width: 38, textAlign: 'center' }}>Cek</th>
                          <th style={{ width: 85, textAlign: 'center' }}>Seksi (S)</th>
                          <th style={{ width: 140 }}>Topik / No. PO</th>
                          <th style={{ minWidth: 240 }}>Action Item / Deskripsi Pekerjaan</th>
                          <th style={{ width: 180 }}>Status &amp; Alasan Hold</th>
                          <th style={{ width: 125 }}>PIC</th>
                          <th style={{ width: 105 }}>Due Date</th>
                          <th style={{ width: 65, textAlign: 'center' }}>Alert</th>
                          {canEdit && <th style={{ width: 85, textAlign: 'center' }}>Aksi</th>}
                        </tr>
                      </thead>

                      <tbody>
                        {group.visibleActions.length === 0 ? (
                          <tr>
                            <td colSpan={canEdit ? 10 : 9} style={{ padding: '18px 10px', textAlign: 'center', color: 'var(--muted)', fontSize: 11.5 }}>
                              {group.doneCount > 0 && !showDone ? (
                                <span>
                                  ✨ Seluruh <strong>{group.doneCount} action item</strong> untuk customer ini telah selesai (otomatis disembunyikan).{' '}
                                  <button
                                    type="button"
                                    className="btn small ghost"
                                    onClick={() => setShowDone(true)}
                                    style={{ fontSize: 11, padding: '1px 6px' }}
                                  >
                                    Tampilkan
                                  </button>
                                </span>
                              ) : (
                                <span>Belum ada action item untuk customer ini. Ketik di baris bawah untuk menambah task.</span>
                              )}
                            </td>
                          </tr>
                        ) : (
                          group.visibleActions.map((a, idx) => {
                            const isDone = a.status === 'done'
                            const isHold = a.status === 'hold'
                            const isOver = isOverdue(a)
                            const isAlert = isAlertTriggered(a)
                            const mom = momMap.get(a.momId)
                            const lastLog = a.progressLogs && a.progressLogs.length > 0 ? a.progressLogs[a.progressLogs.length - 1] : null

                            return (
                              <tr
                                key={a.id}
                                className={`${isDone ? 'is-done' : ''} ${isHold ? 'is-hold' : ''} ${isOver ? 'is-overdue' : ''}`}
                              >
                                {/* 1. NO */}
                                <td className="mom-excel-col-num">{idx + 1}</td>

                                {/* 2. CEKLIS */}
                                <td style={{ textAlign: 'center' }}>
                                  <input
                                    type="checkbox"
                                    checked={isDone}
                                    disabled={!canEdit}
                                    onChange={(e) => {
                                      const nextStatus = e.target.checked ? 'done' : 'open'
                                      upd(a, { status: nextStatus })
                                    }}
                                    style={{
                                      width: 16,
                                      height: 16,
                                      accentColor: 'var(--good, #10b981)',
                                      cursor: canEdit ? 'pointer' : 'default',
                                    }}
                                    title={
                                      isDone
                                        ? 'Tandai belum selesai (Buka kembali)'
                                        : 'Centang untuk tandai Selesai (Otomatis tersembunyi / Auto-Hide)'
                                    }
                                  />
                                </td>

                                {/* 3. SEKSI (S) */}
                                <td style={{ textAlign: 'center', width: 85 }}>
                                  {canEdit ? (
                                    <input
                                      type="text"
                                      className="mom-excel-input"
                                      value={a.section || ''}
                                      onChange={(e) => upd(a, { section: e.target.value })}
                                      placeholder="Seksi..."
                                      style={{
                                        fontSize: 10.5,
                                        textAlign: 'center',
                                        fontWeight: 750,
                                        color: 'var(--accent)',
                                        padding: '1px 2px',
                                      }}
                                    />
                                  ) : (
                                    <span style={{ fontSize: 10, fontWeight: 750, color: 'var(--accent)' }}>
                                      {a.section || '—'}
                                    </span>
                                  )}
                                </td>

                                {/* 4. TOPIK / NO. PO */}
                                <td style={{ width: 140 }}>
                                  {canEdit ? (
                                    <input
                                      type="text"
                                      className="mom-excel-input"
                                      value={a.topic || ''}
                                      onChange={(e) => upd(a, { topic: e.target.value })}
                                      placeholder="Topik / No. PO..."
                                      style={{ fontSize: 11, fontWeight: 650 }}
                                    />
                                  ) : (
                                    <span style={{ fontSize: 11, fontWeight: 650 }}>
                                      {a.topic || '—'}
                                    </span>
                                  )}
                                </td>

                                {/* 5. DESKRIPSI ACTION ITEM */}
                                <td>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                    <input
                                      type="text"
                                      className="mom-excel-input"
                                      value={a.description}
                                      readOnly={!canEdit}
                                      onChange={(e) => upd(a, { description: e.target.value })}
                                      style={{
                                        textDecoration: isDone ? 'line-through' : 'none',
                                        color: isDone ? 'var(--muted)' : 'var(--text)',
                                        fontWeight: isDone ? 400 : 650,
                                      }}
                                      placeholder="Tuliskan action item..."
                                    />
                                    {lastLog && (
                                      <span style={{ fontSize: 10, color: 'var(--muted)', paddingLeft: 6 }}>
                                        📜 <strong>{fmt(lastLog.date)}:</strong> {lastLog.note}
                                      </span>
                                    )}
                                  </div>
                                </td>

                                {/* 6. STATUS & ALASAN HOLD */}
                                <td style={{ width: 180 }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                      {canEdit ? (
                                        <select
                                          value={a.status}
                                          onChange={(e) => upd(a, { status: e.target.value as any })}
                                          className="select small"
                                          style={{
                                            fontSize: 10,
                                            height: 22,
                                            padding: '1px 4px',
                                            fontWeight: 750,
                                            background: a.status === 'hold' ? '#fef08a' : a.status === 'done' ? 'var(--good-soft)' : 'var(--accent-soft)',
                                            color: a.status === 'hold' ? '#854d0e' : a.status === 'done' ? 'var(--good)' : 'var(--accent)',
                                            border: a.status === 'hold' ? '1px solid #fde047' : '1px solid var(--border)',
                                          }}
                                        >
                                          <option value="open">⚡ Open</option>
                                          <option value="hold">🟡 HOLD</option>
                                          <option value="done">✓ Done</option>
                                        </select>
                                      ) : (
                                        <span
                                          style={{
                                            fontSize: 10,
                                            padding: '1px 6px',
                                            borderRadius: 4,
                                            fontWeight: 750,
                                            background: a.status === 'hold' ? '#fef08a' : a.status === 'done' ? 'var(--good-soft)' : 'var(--accent-soft)',
                                            color: a.status === 'hold' ? '#854d0e' : a.status === 'done' ? 'var(--good)' : 'var(--accent)',
                                          }}
                                        >
                                          {a.status === 'hold' ? '🟡 HOLD' : a.status === 'done' ? '✓ Selesai' : '⚡ Open'}
                                        </span>
                                      )}
                                    </div>

                                    {(a.status === 'hold' || a.holdReason) && (
                                      canEdit ? (
                                        <input
                                          type="text"
                                          className="mom-excel-input"
                                          value={a.holdReason || ''}
                                          onChange={(e) => upd(a, { holdReason: e.target.value })}
                                          placeholder="Alasan hold..."
                                          style={{ fontSize: 10.5, color: '#854d0e', fontWeight: 650, background: 'transparent' }}
                                          title="Alasan pekerjaan di-HOLD / kendala blocker"
                                        />
                                      ) : (
                                        <span style={{ fontSize: 10, color: '#854d0e', fontWeight: 600 }}>
                                          {a.holdReason}
                                        </span>
                                      )
                                    )}
                                  </div>
                                </td>

                                {/* 7. PIC (DATA KARYAWAN) */}
                                <td style={{ width: 125, whiteSpace: 'nowrap' }}>
                                  <MomExcelPicCell
                                    pics={a.pic || []}
                                    onChange={(nextPics) => upd(a, { pic: nextPics })}
                                    employees={db.mechanics}
                                    canEdit={canEdit}
                                    onSendWA={(emp) => handleQuickWA(a, emp)}
                                  />
                                </td>

                                {/* 8. TARGET DUE DATE */}
                                <td style={{ width: 105, whiteSpace: 'nowrap' }}>
                                  {canEdit ? (
                                    <input
                                      type="date"
                                      className="mom-excel-input"
                                      value={a.dueDate || ''}
                                      onChange={(e) => upd(a, { dueDate: e.target.value || undefined })}
                                      style={{
                                        fontSize: 11,
                                        color: isDone ? 'var(--muted)' : isOver ? '#ef4444' : 'var(--text)',
                                        fontWeight: isOver ? 750 : 500,
                                        width: 105,
                                      }}
                                    />
                                  ) : (
                                    <span style={{ fontSize: 11, color: isOver ? '#ef4444' : 'var(--text)', fontWeight: isOver ? 700 : 500 }}>
                                      {a.dueDate ? fmt(a.dueDate) : '—'}
                                    </span>
                                  )}
                                </td>

                                {/* 9. ALERT PENGINGAT */}
                                <td style={{ textAlign: 'center', width: 65, whiteSpace: 'nowrap' }}>
                                  <button
                                    type="button"
                                    className={`btn small ${isAlert ? 'danger' : a.alertDate ? 'amber' : 'ghost'}`}
                                    disabled={!canEdit}
                                    onClick={() => {
                                      if (canEdit) setAlertAction(a)
                                    }}
                                    style={{ fontSize: 10, padding: '2px 5px', height: 22 }}
                                    title={
                                      a.alertDate
                                        ? `Alert: ${fmt(a.alertDate.split('T')[0])} ${a.alertTime || ''}`
                                        : 'Atur pengingat alert'
                                    }
                                  >
                                    <span>⏰</span>
                                    <span>{isAlert ? 'Alert!' : a.alertTime ? a.alertTime : a.alertDate ? 'Aktif' : '—'}</span>
                                  </button>
                                </td>

                                {/* 10. AKSI CEPAT */}
                                {canEdit && (
                                  <td style={{ textAlign: 'center', width: 85, whiteSpace: 'nowrap' }}>
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                      <button
                                        type="button"
                                        className="btn small ghost"
                                        onClick={() => setFollowUpAction(a)}
                                        title="Update progres tindak lanjut & reschedule alert"
                                        style={{ fontSize: 10, padding: '2px 4px', height: 22 }}
                                      >
                                        📝
                                      </button>

                                      <button
                                        type="button"
                                        className="icon-btn"
                                        onClick={() => {
                                          const newActId = newId()
                                          const nextDue = a.dueDate ? addDays(a.dueDate, 7) : addDays(today, 7)
                                          upsert<MOMAction>('momActions', {
                                            id: newActId,
                                            momId: a.momId,
                                            customerId: a.customerId,
                                            section: a.section,
                                            topic: a.topic,
                                            category: a.category,
                                            description: `[Lanjutan] ${a.description}`,
                                            pic: a.pic,
                                            dueDate: nextDue,
                                            createdAt: today,
                                            alertDate: getNextWorkingDay(today),
                                            alertTime: a.alertTime || '08:00',
                                            status: 'open',
                                            hidden: false,
                                          })
                                          upsert<MOMAction>('momActions', { ...a, status: 'done' })
                                          notify('Task lanjutan fase berikutnya berhasil dibuat!')
                                        }}
                                        title="Tandai selesai & buat fase lanjutan"
                                        style={{ width: 22, height: 22, fontSize: 10 }}
                                      >
                                        ➕
                                      </button>

                                      <button
                                        type="button"
                                        className="icon-btn"
                                        onClick={() => del(a)}
                                        title="Hapus task ini"
                                        style={{ width: 22, height: 22, fontSize: 11, color: 'var(--danger, #ef4444)' }}
                                      >
                                        🗑️
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            )
                          })
                        )}

                        {/* BARIS INLINE ADD TASK UNTUK CUSTOMER INI */}
                        {canEdit && (
                          <MomInlineAddRow
                            customerId={group.id === 'general' ? undefined : group.id}
                            customerName={group.name}
                            moms={db.moms}
                            activeMomId={filterMomId !== 'all' ? filterMomId : undefined}
                            employees={db.mechanics}
                            today={today}
                            themeAccent={theme.accent}
                            themeHeaderBg={theme.headerBg}
                            onAdd={(newAct) => {
                              upsert<MOMAction>('momActions', newAct)
                              notify(`Task baru untuk ${group.name} berhasil ditambahkan!`)
                            }}
                          />
                        )}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          )
        })
      )}

      {/* ----------------- STATUS BAR GLOBAL ----------------- */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 14px',
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 8,
          fontSize: 11.5,
          color: 'var(--muted)',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span>
            Total Customer Aktif: <strong>{customerGroups.length}</strong>
          </span>
          <span>
            ⚡ Open (Aktif): <strong>{totalOpenAll}</strong>
          </span>
          {totalOverdueAll > 0 && (
            <span style={{ color: '#ef4444', fontWeight: 700 }}>
              🚨 Overdue: {totalOverdueAll}
            </span>
          )}
          <span>
            ✅ Selesai: <strong>{totalDoneAll}</strong> {showDone ? '(Ditampilkan)' : '(Auto-Hide aktif)'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>🟢 Auto-save aktif · Terintegrasi data karyawan</span>
        </div>
      </div>

      {/* ----------------- MODALS ----------------- */}
      {showMomModal && (
        <MomRecordModal
          mom={editMom}
          onClose={() => {
            setShowMomModal(false)
            setEditMom(null)
          }}
          onCreated={(newMomId, custId) => {
            setFilterMomId(newMomId)
            if (custId) {
              setQuickAddCustId(custId)
              setCollapsedCusts((prev) => {
                const next = new Set(prev)
                next.delete(custId)
                return next
              })
            }
          }}
        />
      )}

      {actionModalData && (
        <MomActionModal
          action={actionModalData.action}
          defaultMomId={actionModalData.defaultMomId}
          defaultCustomerId={actionModalData.defaultCustomerId}
          moms={db.moms}
          customers={db.customers}
          employees={db.mechanics}
          today={today}
          onClose={() => setActionModalData(null)}
          onOpenNewMom={() => {
            setActionModalData(null)
            setEditMom(null)
            setShowMomModal(true)
          }}
          onSaved={(act) => {
            if (act.customerId) {
              setCollapsedCusts((prev) => {
                const next = new Set(prev)
                next.delete(act.customerId!)
                return next
              })
            }
          }}
        />
      )}

      {alertAction && (
        <MomAlertModal
          action={alertAction}
          onClose={() => setAlertAction(null)}
        />
      )}

      {followUpAction && (
        <MOMFollowUpModal
          action={followUpAction}
          onClose={() => setFollowUpAction(null)}
        />
      )}

      {shareMom && (
        <MomShareModal
          mom={shareMom}
          actions={db.momActions.filter((a) => a.momId === shareMom.id && !a.hidden)}
          onClose={() => setShareMom(null)}
        />
      )}

      {showLoginModal && (
        <LoginModal onClose={() => setShowLoginModal(false)} />
      )}

      {showAttendanceModal && activeSelectedMom && (
        <MomAttendanceModal
          mom={activeSelectedMom}
          employees={db.mechanics}
          onClose={() => setShowAttendanceModal(false)}
          onUpdateAttendance={(newAttendance) => {
            upsert<MOMRecord>('moms', {
              ...activeSelectedMom,
              attendance: newAttendance,
              participants: newAttendance.map((a) => a.name).join(', '),
            })
            notify('Presensi kehadiran tim berhasil diperbarui!')
          }}
        />
      )}
    </div>
  )
}

// =========================================================================================
// MODAL: PRESENSI KEHADIRAN TIM RAPAT
// =========================================================================================
function MomAttendanceModal({
  mom,
  employees,
  onClose,
  onUpdateAttendance,
}: {
  mom: MOMRecord
  employees: Mechanic[]
  onClose: () => void
  onUpdateAttendance: (newAttendance: MOMAttendanceItem[]) => void
}) {
  const { canEdit } = useAuth()
  const [list, setList] = useState<MOMAttendanceItem[]>(() => {
    if (mom.attendance && mom.attendance.length > 0) {
      return mom.attendance.map((a) => ({ ...a }))
    }
    if (mom.participants) {
      const names = mom.participants.split(',').map((s) => s.trim()).filter(Boolean)
      if (names.length > 0) {
        return names.map((name) => ({ name, status: 'present' as const }))
      }
    }
    return []
  })

  const [customName, setCustomName] = useState('')

  // Metrik kehadiran
  const presentCount = list.filter((a) => a.status === 'present').length
  const onlineCount = list.filter((a) => a.status === 'online').length
  const outOfficeCount = list.filter((a) => a.status === 'out_office').length
  const absentCount = list.filter((a) => a.status === 'absent').length

  const setAllStatus = (st: 'present' | 'online' | 'out_office' | 'absent') => {
    if (!canEdit) return
    setList((prev) => prev.map((item) => ({ ...item, status: st })))
  }

  const updateItem = (index: number, patch: Partial<MOMAttendanceItem>) => {
    if (!canEdit) return
    setList((prev) => {
      const next = [...prev]
      next[index] = { ...next[index], ...patch }
      return next
    })
  }

  const removeItem = (index: number) => {
    if (!canEdit) return
    setList((prev) => prev.filter((_, i) => i !== index))
  }

  const addAttendee = (name: string) => {
    if (!canEdit) return
    const clean = name.trim()
    if (!clean) return
    if (list.some((a) => a.name.toLowerCase() === clean.toLowerCase())) {
      notify(`"${clean}" sudah ada dalam daftar presensi`, 'err')
      return
    }
    setList((prev) => [...prev, { name: clean, status: 'present' }])
    setCustomName('')
  }

  const handlePopulateTeamPalembang = () => {
    if (!canEdit) return
    const teamPLB = [
      'Aris',
      'Sugi',
      'Dimas',
      'Trio',
      'Alam',
      'Budi',
      'Rohim',
      'Reza',
      'Wira',
      'Ikhsan',
      'Ari',
      'Andre',
    ]
    const currentSet = new Set(list.map((a) => a.name.toLowerCase()))
    const newItems: MOMAttendanceItem[] = [...list]
    teamPLB.forEach((name) => {
      if (!currentSet.has(name.toLowerCase())) {
        newItems.push({ name, status: 'present' })
      }
    })
    setList(newItems)
    notify('Daftar tim Palembang berhasil dimuat!')
  }

  const handleSave = () => {
    if (!canEdit) return
    onUpdateAttendance(list)
    onClose()
  }

  return (
    <Modal
      title="👥 Presensi Kehadiran Tim Rapat"
      onClose={onClose}
      width={680}
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat (Read-Only)</span>
            <span className="grow" />
            <button type="button" className="btn ghost" onClick={onClose}>
              Tutup
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setAllStatus('present')}
              title="Tandai seluruh personel hadir"
              style={{ fontSize: 11.5 }}
            >
              ✓ Semua Hadir
            </button>
            <span className="grow" />
            <button type="button" className="btn ghost" onClick={onClose}>
              Batal
            </button>
            <button type="button" className="btn primary" onClick={handleSave}>
              Simpan Presensi ({list.length} Personel)
            </button>
          </>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {/* Banner Info Rapat */}
        <div
          style={{
            padding: '10px 14px',
            background: 'var(--panel-2)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--text)' }}>
            📌 {mom.title}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 11, color: 'var(--muted)' }}>
            <span>📅 {fmt(mom.date)}</span>
            <span>🕒 {mom.time || '13:30 WIB'}</span>
            <span>📍 {mom.venue || 'BP Palembang'}</span>
            {mom.organizer && <span>🏢 Seksi: {mom.organizer}</span>}
          </div>
        </div>

        {/* Ringkasan Status Presensi (KPI Pills) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ padding: '4px 10px', borderRadius: 20, background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 11, fontWeight: 700 }}>
            Total: {list.length} Personel
          </div>
          <div style={{ padding: '4px 10px', borderRadius: 20, background: 'var(--good-soft)', color: 'var(--good)', border: '1px solid var(--good)', fontSize: 11, fontWeight: 750 }}>
            ✔ {presentCount} Hadir
          </div>
          <div style={{ padding: '4px 10px', borderRadius: 20, background: 'var(--accent-soft)', color: 'var(--accent)', border: '1px solid var(--accent)', fontSize: 11, fontWeight: 750 }}>
            💻 {onlineCount} Online
          </div>
          <div style={{ padding: '4px 10px', borderRadius: 20, background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', fontSize: 11, fontWeight: 750 }}>
            🚗 {outOfficeCount} Dinas Luar
          </div>
          <div style={{ padding: '4px 10px', borderRadius: 20, background: 'var(--panel-2)', color: 'var(--muted)', border: '1px solid var(--border)', fontSize: 11, fontWeight: 750 }}>
            ✖ {absentCount} Izin / Absen
          </div>
        </div>

        {/* Form Tambah Peserta Baru */}
        {canEdit && (
          <div
            style={{
              padding: '10px 12px',
              background: 'var(--panel-2)',
              borderRadius: 8,
              border: '1px dashed var(--border)',
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 200px' }}>
              <input
                className="input small"
                placeholder="＋ Ketik nama personel atau tamu..."
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addAttendee(customName)
                  }
                }}
                style={{ height: 30, fontSize: 11.5 }}
              />
            </div>
            <button
              type="button"
              className="btn small primary"
              onClick={() => addAttendee(customName)}
              disabled={!customName.trim()}
              style={{ height: 30, fontSize: 11, padding: '0 10px' }}
            >
              ＋ Tambah
            </button>

            {/* Quick dropdown dari master karyawan */}
            <select
              className="select small mom-dropdown-blue"
              style={{ height: 30, fontSize: 11, maxWidth: 190 }}
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  addAttendee(e.target.value)
                }
              }}
            >
              <option value="">👤 Tambah dari Karyawan...</option>
              {employees
                .filter((e) => !list.some((a) => a.name.toLowerCase() === e.name.toLowerCase()))
                .map((emp) => (
                  <option key={emp.id} value={emp.name}>
                    {emp.name} {emp.role ? `(${emp.role})` : ''}
                  </option>
                ))}
            </select>

            {list.length === 0 && (
              <button
                type="button"
                className="btn small ghost"
                onClick={handlePopulateTeamPalembang}
                style={{ height: 30, fontSize: 11, padding: '0 8px' }}
              >
                ⚡ Muat 12 Tim Palembang
              </button>
            )}
          </div>
        )}

        {/* Tabel / Daftar Peserta */}
        <div style={{ maxHeight: 360, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 10px', color: 'var(--muted)', fontSize: 12 }}>
              <div>👥 Belum ada data presensi peserta rapat.</div>
              {canEdit && (
                <button
                  type="button"
                  className="btn small primary"
                  onClick={handlePopulateTeamPalembang}
                  style={{ marginTop: 10, fontSize: 11.5 }}
                >
                  ⚡ Muat Otomatis 12 Tim Rapat Palembang
                </button>
              )}
            </div>
          ) : (
            list.map((item, idx) => {
              const statusPills: { key: MOMAttendanceItem['status']; label: string; icon: string; activeBg: string; activeColor: string; activeBorder: string }[] = [
                { key: 'present', label: 'Hadir', icon: '✔', activeBg: 'var(--good)', activeColor: '#ffffff', activeBorder: 'var(--good)' },
                { key: 'online', label: 'Online', icon: '💻', activeBg: 'var(--accent)', activeColor: '#ffffff', activeBorder: 'var(--accent)' },
                { key: 'out_office', label: 'Dinas Luar', icon: '🚗', activeBg: '#d97706', activeColor: '#ffffff', activeBorder: '#d97706' },
                { key: 'absent', label: 'Izin', icon: '✖', activeBg: '#64748b', activeColor: '#ffffff', activeBorder: '#64748b' },
              ]

              return (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    gap: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  {/* Nama Personel */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 140, flex: '1 1 140px' }}>
                    <span style={{ fontSize: 11, color: 'var(--muted)', width: 18, textAlign: 'center' }}>
                      #{idx + 1}
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text)' }}>
                      👤 {item.name}
                    </span>
                  </div>

                  {/* 4 Status Toggle Pills */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {statusPills.map((pill) => {
                      const isActive = item.status === pill.key
                      return (
                        <button
                          key={pill.key}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => updateItem(idx, { status: pill.key })}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            padding: '3px 7px',
                            borderRadius: 14,
                            fontSize: 10.5,
                            fontWeight: isActive ? 750 : 500,
                            cursor: canEdit ? 'pointer' : 'default',
                            background: isActive ? pill.activeBg : 'transparent',
                            color: isActive ? pill.activeColor : 'var(--muted)',
                            border: isActive ? `1px solid ${pill.activeBorder}` : '1px solid var(--border)',
                            transition: 'all 0.12s ease',
                          }}
                          title={`Ubah status menjadi ${pill.label}`}
                        >
                          <span>{pill.icon}</span>
                          <span>{pill.label}</span>
                        </button>
                      )
                    })}
                  </div>

                  {/* Catatan Presensi (e.g. Lokasi Dinas / Alasan) */}
                  <div style={{ flex: '1 1 120px', minWidth: 100 }}>
                    {canEdit ? (
                      <input
                        type="text"
                        className="input small"
                        value={item.note || ''}
                        onChange={(e) => updateItem(idx, { note: e.target.value || undefined })}
                        placeholder="Keterangan..."
                        style={{ height: 26, fontSize: 11, padding: '0 6px' }}
                      />
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--muted)', fontStyle: 'italic' }}>
                        {item.note || '—'}
                      </span>
                    )}
                  </div>

                  {/* Tombol Hapus */}
                  {canEdit && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeItem(idx)}
                      title="Hapus personel dari presensi"
                      style={{ color: 'var(--danger)', width: 22, height: 22, fontSize: 11 }}
                    >
                      🗑️
                    </button>
                  )}
                </div>
              )
            })
          )}
        </div>
      </div>
    </Modal>
  )
}

// =========================================================================================
// KOMPONEN INLINE ADD ROW UNTUK SETIAP CUSTOMER (10 KOLOM OPERASIONAL)
// =========================================================================================
function MomInlineAddRow({
  customerId,
  customerName,
  moms,
  activeMomId,
  employees,
  today,
  themeAccent,
  themeHeaderBg,
  onAdd,
}: {
  customerId?: string
  customerName: string
  moms: MOMRecord[]
  activeMomId?: string
  employees: Mechanic[]
  today: string
  themeAccent?: string
  themeHeaderBg?: string
  onAdd: (action: MOMAction) => void
}) {
  const [desc, setDesc] = useState('')
  const [section, setSection] = useState('')
  const [topic, setTopic] = useState('')
  const [status, setStatus] = useState<'open' | 'hold'>('open')
  const [holdReason, setHoldReason] = useState('')
  const [momId, setMomId] = useState<string>(() => activeMomId || (moms.length > 0 ? moms[0].id : ''))
  const [pic, setPic] = useState<string[]>([])
  const [dueDate, setDueDate] = useState(addDays(today, 7))

  useEffect(() => {
    if (activeMomId) {
      setMomId(activeMomId)
    } else if (!momId && moms.length > 0) {
      setMomId(moms[0].id)
    }
  }, [activeMomId, moms, momId])

  function submit() {
    if (!desc.trim()) {
      notify('Ketik deskripsi action item terlebih dahulu!', 'err')
      return
    }

    let targetMomId = activeMomId || momId
    if (!targetMomId && moms.length > 0) targetMomId = moms[0].id

    // Fallback: Jika belum ada sesi rapat sama sekali di database, otomatis buatkan sesi rapat default
    if (!targetMomId) {
      const defaultMom: MOMRecord = {
        id: newId(),
        date: today,
        title: `Notulen ${customerName || 'Internal'} - ${fmt(today)}`,
        participants: '',
        discussion: 'Sesi rapat otomatis dibuat saat menambah catatan pertama.',
      }
      upsert<MOMRecord>('moms', defaultMom)
      targetMomId = defaultMom.id
    }

    onAdd({
      id: newId(),
      momId: targetMomId,
      customerId,
      section: section.trim() || undefined,
      topic: topic.trim() || undefined,
      description: desc.trim(),
      status: status,
      holdReason: status === 'hold' ? holdReason.trim() || undefined : undefined,
      pic: pic.length > 0 ? pic : undefined,
      dueDate: dueDate || undefined,
      createdAt: today,
      hidden: false,
    })

    setDesc('')
    setTopic('')
    setHoldReason('')
    setPic([])
  }

  return (
    <tr style={{ background: themeHeaderBg || 'var(--panel-2)', borderTop: `1.5px dashed ${themeAccent || 'var(--accent)'}` }}>
      {/* 1. NO */}
      <td className="mom-excel-col-num" style={{ fontWeight: 800, color: themeAccent || 'var(--accent)' }}>
        ＋
      </td>

      {/* 2. CEK */}
      <td style={{ textAlign: 'center', color: 'var(--muted)' }}>
        —
      </td>

      {/* 3. SEKSI (S) */}
      <td style={{ textAlign: 'center', width: 85 }}>
        <input
          type="text"
          className="mom-excel-input"
          placeholder="Seksi..."
          value={section}
          onChange={(e) => setSection(e.target.value)}
          style={{
            fontSize: 10.5,
            textAlign: 'center',
            fontWeight: 750,
            color: 'var(--accent)',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 4,
            padding: '2px 4px',
          }}
          title="Divisi / Seksi (misal: PSED, MMM, PSE, SCM)"
        />
      </td>

      {/* 4. TOPIK / NO. PO */}
      <td style={{ width: 140 }}>
        <input
          type="text"
          className="mom-excel-input"
          placeholder="Topik / No. PO..."
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          style={{
            fontSize: 11,
            fontWeight: 650,
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 4,
            padding: '2px 6px',
          }}
          title="Topik pekerjaan / No. PO"
        />
      </td>

      {/* 5. ACTION ITEM / DESKRIPSI */}
      <td>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="text"
            className="mom-excel-input"
            placeholder={`＋ Tambah action item untuk ${customerName}... (Enter untuk simpan)`}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }}
            style={{ flex: 1, background: 'var(--panel)', border: '1px solid var(--border)' }}
          />
          {moms.length > 1 && !activeMomId && (
            <select
              className="select small mom-dropdown-blue"
              value={momId}
              onChange={(e) => setMomId(e.target.value)}
              title="Tautkan ke sesi rapat"
              style={{ maxWidth: 130, height: 26, fontSize: 10, padding: '1px 4px' }}
            >
              {moms.map((m) => (
                <option key={m.id} value={m.id}>
                  📑 {m.title}
                </option>
              ))}
            </select>
          )}
        </div>
      </td>

      {/* 6. STATUS & ALASAN HOLD */}
      <td style={{ width: 180 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as any)}
            className="select small"
            style={{
              fontSize: 10,
              height: 22,
              padding: '1px 4px',
              fontWeight: 750,
              background: status === 'hold' ? '#fef08a' : 'var(--accent-soft)',
              color: status === 'hold' ? '#854d0e' : 'var(--accent)',
              border: status === 'hold' ? '1px solid #fde047' : '1px solid var(--border)',
            }}
          >
            <option value="open">⚡ Open</option>
            <option value="hold">🟡 HOLD</option>
          </select>
          {status === 'hold' && (
            <input
              type="text"
              className="mom-excel-input"
              placeholder="Alasan hold..."
              value={holdReason}
              onChange={(e) => setHoldReason(e.target.value)}
              style={{
                fontSize: 10,
                color: '#854d0e',
                fontWeight: 650,
                background: '#fefce8',
                border: '1px solid #fde047',
                borderRadius: 4,
                padding: '2px 4px',
              }}
              title="Alasan pekerjaan ditunda / kendala blocker"
            />
          )}
        </div>
      </td>

      {/* 7. PIC */}
      <td style={{ width: 125, whiteSpace: 'nowrap' }}>
        <MomExcelPicCell
          pics={pic}
          onChange={setPic}
          employees={employees}
          canEdit={true}
        />
      </td>

      {/* 8. DUE DATE */}
      <td style={{ width: 105, whiteSpace: 'nowrap' }}>
        <input
          type="date"
          className="mom-excel-input"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          style={{ background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 11, width: 105 }}
        />
      </td>

      {/* 9. ALERT */}
      <td style={{ textAlign: 'center', width: 65, color: 'var(--muted)', fontSize: 10.5 }}>
        —
      </td>

      {/* 10. AKSI */}
      <td style={{ textAlign: 'center', width: 85, whiteSpace: 'nowrap' }}>
        <button
          type="button"
          className="btn small primary"
          onClick={submit}
          style={{ fontSize: 10.5, height: 24, padding: '2px 8px', fontWeight: 750 }}
        >
          ＋ Simpan
        </button>
      </td>
    </tr>
  )
}

function MomMobileQuickAdd({
  customerId,
  moms,
  activeMomId,
  today,
  onAdd,
}: {
  customerId?: string
  moms: MOMRecord[]
  activeMomId?: string
  today: string
  onAdd: (action: MOMAction) => void
}) {
  const [desc, setDesc] = useState('')
  const [dueDate, setDueDate] = useState(addDays(today, 7))

  function submit() {
    if (!desc.trim()) {
      notify('Ketik deskripsi action item terlebih dahulu!', 'err')
      return
    }
    let targetMomId = activeMomId || (moms.length > 0 ? moms[0].id : '')
    if (!targetMomId) {
      const defaultMom: MOMRecord = {
        id: newId(),
        date: today,
        title: `Notulen Mobile - ${fmt(today)}`,
        participants: '',
        discussion: 'Sesi rapat otomatis dibuat saat menambah catatan pertama.',
      }
      upsert<MOMRecord>('moms', defaultMom)
      targetMomId = defaultMom.id
    }

    onAdd({
      id: newId(),
      momId: targetMomId,
      customerId,
      description: desc.trim(),
      dueDate: dueDate || undefined,
      createdAt: today,
      status: 'open',
      hidden: false,
    })
    setDesc('')
  }

  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <input
        type="text"
        className="input small"
        placeholder="＋ Tambah task baru..."
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            submit()
          }
        }}
        style={{ flex: 1, height: 32, fontSize: 12 }}
      />
      <input
        type="date"
        value={dueDate}
        onChange={(e) => setDueDate(e.target.value)}
        style={{
          width: 110,
          height: 32,
          fontSize: 11,
          borderRadius: 6,
          border: '1px solid var(--border)',
          background: 'var(--panel)',
          color: 'var(--text)',
        }}
      />
      <button
        type="button"
        className="btn small primary"
        onClick={submit}
        disabled={!desc.trim()}
        style={{ height: 32, padding: '0 10px', fontSize: 11.5, fontWeight: 700 }}
      >
        Simpan
      </button>
    </div>
  )
}

// =========================================================================================
// KOMPONEN CELL TANGGAL SPREADSHEET (FIX TEXT, KLIK UNTUK EDIT)
// =========================================================================================
function MomExcelDateCell({
  value,
  canEdit,
  onChange,
  title = 'Tanggal task dibuat. Klik untuk mengubah tanggal.',
}: {
  value: string
  canEdit: boolean
  onChange: (newDate: string) => void
  title?: string
}) {
  const [editing, setEditing] = useState(false)
  const dateStr = value ? fmt(value) : '—'

  if (editing && canEdit) {
    return (
      <input
        type="date"
        autoFocus
        value={value || todayISO()}
        onBlur={() => setEditing(false)}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value)
          }
          setEditing(false)
        }}
        className="mom-dropdown-blue"
        style={{
          textAlign: 'center',
          fontSize: 11,
          padding: '2px 4px',
          background: 'var(--panel-2)',
          color: 'var(--text)',
          border: '1px solid var(--border-strong)',
          borderRadius: 4,
          width: '100%',
          cursor: 'pointer',
          fontWeight: 650,
          outline: 'none',
        }}
      />
    )
  }

  return (
    <div
      onClick={() => canEdit && setEditing(true)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        padding: '2px 6px',
        borderRadius: 4,
        fontSize: 11.5,
        fontWeight: 650,
        fontVariantNumeric: 'tabular-nums',
        color: 'var(--text)',
        cursor: canEdit ? 'pointer' : 'default',
        background: 'transparent',
        transition: 'all 0.12s ease',
        userSelect: 'none',
        width: '100%',
      }}
      className={canEdit ? 'mom-excel-date-fix' : undefined}
      title={canEdit ? title : undefined}
    >
      <span style={{ fontSize: 11, opacity: 0.75 }}>📅</span>
      <span>{dateStr}</span>
    </div>
  )
}

// =========================================================================================
// KOMPONEN PIC SPREADSHEET CELL DENGAN SELECTOR DATA KARYAWAN
// =========================================================================================
function MomExcelPicCell({
  pics,
  onChange,
  employees,
  canEdit,
  onSendWA,
}: {
  pics: string[]
  onChange: (pics: string[]) => void
  employees: Mechanic[]
  canEdit: boolean
  onSendWA?: (emp: Mechanic) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 })

  const updateCoords = () => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const popoverHeight = 310
    const popoverWidth = 295
    const spaceBelow = window.innerHeight - rect.bottom
    const top =
      spaceBelow < popoverHeight && rect.top > popoverHeight
        ? Math.max(8, rect.top - popoverHeight - 4)
        : Math.min(window.innerHeight - popoverHeight - 8, rect.bottom + 4)
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - popoverWidth - 8)
    setCoords({ top, left })
  }

  useEffect(() => {
    if (open) {
      updateCoords()
      const onScroll = () => updateCoords()
      const onResize = () => updateCoords()
      window.addEventListener('scroll', onScroll, true)
      window.addEventListener('resize', onResize)
      return () => {
        window.removeEventListener('scroll', onScroll, true)
        window.removeEventListener('resize', onResize)
      }
    }
  }, [open])

  useEffect(() => {
    function handleDocClick(e: MouseEvent) {
      const target = e.target as Node
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        popoverRef.current &&
        !popoverRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleDocClick)
    return () => document.removeEventListener('mousedown', handleDocClick)
  }, [])

  // Daftar karyawan aktif diurutkan A-Z
  const activeEmployees = useMemo(() => {
    return [...employees]
      .filter((e) => e.active !== false)
      .sort((a, b) => {
        const nameA = getEmployeeShortName(a.name)
        const nameB = getEmployeeShortName(b.name)
        return nameA.localeCompare(nameB, 'id', { sensitivity: 'base' })
      })
  }, [employees])

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return activeEmployees
    return activeEmployees.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        (e.role && e.role.toLowerCase().includes(q)) ||
        (e.branch && e.branch.toLowerCase().includes(q))
    )
  }, [activeEmployees, search])

  const isSelected = (emp: Mechanic) => {
    const short = getEmployeeShortName(emp.name).toLowerCase()
    const full = emp.name.toLowerCase()
    return pics.some((p) => {
      const low = p.toLowerCase()
      return low === short || low === full
    })
  }

  const toggleEmp = (emp: Mechanic) => {
    if (isSelected(emp)) {
      const next = pics.filter((p) => {
        const low = p.toLowerCase()
        return low !== getEmployeeShortName(emp.name).toLowerCase() && low !== emp.name.toLowerCase()
      })
      onChange(next)
    } else {
      onChange([...pics, emp.name])
    }
  }

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      {/* Tampilan Cell di Tabel */}
      <div
        onClick={() => {
          if (canEdit) {
            setOpen(!open)
            if (!open) updateCoords()
          }
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 3,
          flexWrap: 'wrap',
          minHeight: 26,
          padding: '2px 4px',
          borderRadius: 4,
          cursor: canEdit ? 'pointer' : 'default',
          background: open ? 'var(--panel-2)' : 'transparent',
        }}
        title={canEdit ? 'Klik untuk memilih PIC dari data karyawan' : undefined}
      >
        {pics.length === 0 ? (
          <span style={{ fontSize: 11, color: 'var(--muted)', fontStyle: 'italic' }}>
            {canEdit ? '＋ Pilih PIC...' : '—'}
          </span>
        ) : (
          pics.map((p, idx) => {
            const emp = findEmployeeByPicName(p, employees)
            const displayName = emp ? emp.name : p
            return (
              <span
                key={idx}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 10.5,
                  padding: '1px 6px',
                  borderRadius: 4,
                  background: 'var(--panel-2)',
                  border: '1px solid var(--border)',
                  color: 'var(--text)',
                  fontWeight: 650,
                  whiteSpace: 'nowrap',
                }}
              >
                <span>👤 {displayName}</span>
                {emp?.phone && onSendWA && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onSendWA(emp)
                    }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontSize: 10 }}
                    title={`Kirim WA ke ${displayName} (${emp.phone})`}
                  >
                    📱
                  </button>
                )}
                {canEdit && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      onChange(pics.filter((_, i) => i !== idx))
                    }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--muted)', fontSize: 11 }}
                  >
                    ×
                  </button>
                )}
              </span>
            )
          })
        )}
      </div>

      {/* POPOVER DAFTAR KARYAWAN (WARNA BIRU MUDA ELEGAN, FLOAT DI DEPAN KONTEN) */}
      {open &&
        canEdit &&
        createPortal(
          <div
            ref={popoverRef}
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              zIndex: 999999,
              width: 320,
              background: 'var(--panel-elevated)',
              border: '1px solid var(--border-strong)',
              borderRadius: 10,
              boxShadow: '0 16px 40px -6px rgba(0,0,0,0.35), 0 8px 20px rgba(0,0,0,0.2)',
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              color: 'var(--text)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--accent)' }}>
                👥 Pilih PIC dari Data Karyawan:
              </span>
              <span style={{ fontSize: 10.5, color: 'var(--accent)', background: 'var(--accent-soft)', border: '1px solid var(--accent-border)', borderRadius: 12, padding: '1px 7px', fontWeight: 750 }}>
                {pics.length} terpilih
              </span>
            </div>

            <input
              type="text"
              className="input small"
              autoFocus
              placeholder="🔍 Cari nama karyawan..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                height: 28,
                fontSize: 11.5,
                background: 'var(--panel-2)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
                borderRadius: 6,
                padding: '0 8px',
                outline: 'none',
              }}
            />

            <div style={{ maxHeight: 200, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, paddingRight: 2 }}>
              {filteredEmployees.length === 0 ? (
                <div style={{ fontSize: 11, color: 'var(--muted)', textAlign: 'center', padding: 8 }}>
                  Karyawan tidak ditemukan
                </div>
              ) : (
                filteredEmployees.map((emp) => {
                  const selected = isSelected(emp)
                  return (
                    <div
                      key={emp.id}
                      onClick={() => toggleEmp(emp)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '5px 8px',
                        borderRadius: 6,
                        fontSize: 11,
                        cursor: 'pointer',
                        background: selected ? 'var(--accent-soft)' : 'var(--panel-2)',
                        border: selected ? '1px solid var(--accent)' : '1px solid var(--border)',
                        color: selected ? 'var(--accent)' : 'var(--text)',
                        fontWeight: selected ? 750 : 500,
                        transition: 'all 0.12s ease',
                      }}
                      onMouseEnter={(e) => {
                        if (!selected) (e.currentTarget as HTMLElement).style.background = 'var(--panel)'
                      }}
                      onMouseLeave={(e) => {
                        if (!selected) (e.currentTarget as HTMLElement).style.background = 'var(--panel-2)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 11 }}>👤</span>
                        <div>
                          <span style={{ fontWeight: 650 }}>{emp.name}</span>
                          {emp.role && (
                            <span style={{ fontSize: 9.5, color: 'var(--muted)', marginLeft: 6 }}>
                              ({emp.role})
                            </span>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {emp.branch && (
                          <span style={{ fontSize: 9, padding: '1px 5px', borderRadius: 4, background: 'var(--panel)', color: 'var(--muted)', border: '1px solid var(--border)', fontWeight: 600 }}>
                            {emp.branch}
                          </span>
                        )}
                        <span style={{ fontSize: 12, color: selected ? 'var(--accent)' : 'var(--faint)', fontWeight: 800 }}>
                          {selected ? '✓' : '＋'}
                        </span>
                      </div>
                    </div>
                  )
                })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 2 }}>
              {pics.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: 11,
                    color: 'var(--danger)',
                    fontWeight: 650,
                    padding: '2px 6px',
                  }}
                >
                  🗑️ Kosongkan
                </button>
              ) : <span />}
              <button
                type="button"
                onClick={() => setOpen(false)}
                style={{
                  background: 'var(--accent)',
                  border: 'none',
                  color: '#ffffff',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '4px 12px',
                  boxShadow: '0 2px 6px var(--accent-glow)',
                }}
              >
                ✓ Selesai
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}

// =========================================================================================
// MODAL: BUAT / EDIT SESI RAPAT
// =========================================================================================
function MomRecordModal({
  mom,
  onClose,
  onCreated,
}: {
  mom: MOMRecord | null
  onClose: () => void
  onCreated?: (momId: string, customerId?: string) => void
}) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()

  const [date, setDate] = useState(mom?.date ?? today)
  const [title, setTitle] = useState(mom?.title ?? '')
  const [organizer, setOrganizer] = useState(mom?.organizer ?? 'PSED')
  const [venue, setVenue] = useState(mom?.venue ?? 'BP Palembang')
  const [time, setTime] = useState(mom?.time ?? '13:30 WIB')
  const [agendaPeriod, setAgendaPeriod] = useState(mom?.agendaPeriod ?? 'Agenda W2 - September 2026')
  const [participants, setParticipants] = useState(mom?.participants ?? '')
  const [discussion, setDiscussion] = useState(mom?.discussion ?? '')
  const [customerId, setCustomerId] = useState<string>(() => {
    if (!mom) return db.customers[0]?.id || 'general'
    const found = db.customers.find((c) => mom.title.toLowerCase().includes(c.name.toLowerCase()))
    return found ? found.id : 'general'
  })
  const [err, setErr] = useState('')

  // Catatan / action items awal saat membuat sesi rapat baru
  const [initialActions, setInitialActions] = useState<
    { id: string; description: string; pic: string[]; dueDate: string }[]
  >(() => (!mom ? [{ id: newId(), description: '', pic: [], dueDate: addDays(today, 7) }] : []))

  function addActionRow() {
    setInitialActions((prev) => [
      ...prev,
      { id: newId(), description: '', pic: [], dueDate: addDays(today, 7) },
    ])
  }

  function updateActionRow(id: string, patch: Partial<{ description: string; pic: string[]; dueDate: string }>) {
    setInitialActions((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)))
  }

  function removeActionRow(id: string) {
    setInitialActions((prev) => prev.filter((a) => a.id !== id))
  }

  function save() {
    if (!canEdit) return
    const cleanTitle = title.trim()
    if (!cleanTitle) return setErr('Judul sesi rapat wajib diisi')
    if (!date) return setErr('Tanggal rapat wajib diisi')

    const targetId = mom?.id ?? newId()

    upsert<MOMRecord>('moms', {
      id: targetId,
      date,
      title: cleanTitle,
      organizer: organizer.trim() || undefined,
      venue: venue.trim() || undefined,
      time: time.trim() || undefined,
      agendaPeriod: agendaPeriod.trim() || undefined,
      participants: participants.trim(),
      discussion: discussion.trim(),
      attendance: mom?.attendance,
    })

    // Simpan action item awal jika ada yang diisi
    let actionsCreatedCount = 0
    if (!mom && initialActions.length > 0) {
      const validActions = initialActions.filter((a) => a.description.trim().length > 0)
      validActions.forEach((a) => {
        upsert<MOMAction>('momActions', {
          id: newId(),
          momId: targetId,
          customerId: customerId === 'general' ? undefined : customerId,
          description: a.description.trim(),
          pic: a.pic.length > 0 ? a.pic : undefined,
          dueDate: a.dueDate || undefined,
          createdAt: date || today,
          status: 'open',
          hidden: false,
        })
        actionsCreatedCount++
      })
    }

    notify(
      mom
        ? 'Catatan rapat berhasil diperbarui!'
        : actionsCreatedCount > 0
        ? `Sesi rapat baru & ${actionsCreatedCount} catatan berhasil dibuat!`
        : 'Sesi rapat baru berhasil dibuat!'
    )

    onCreated?.(targetId, customerId === 'general' ? undefined : customerId)
    onClose()
  }

  function delMom() {
    if (!canEdit || !mom) return
    const actionIds = db.momActions.filter((a) => a.momId === mom.id).map((a) => a.id)
    removeFromTwoTables('moms', [mom.id], 'momActions', actionIds)
    notify('Sesi rapat berhasil dihapus')
    onClose()
  }

  return (
    <Modal
      title={mom ? '✎ Edit Sesi Rapat' : '＋ Catat Sesi Rapat Baru'}
      onClose={onClose}
      width={680}
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat</span>
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>
              Tutup
            </button>
          </>
        ) : (
          <>
            {mom && (
              <button
                type="button"
                className="btn danger"
                onClick={delMom}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 750 }}
              >
                🗑️ Hapus Sesi Rapat
              </button>
            )}
            <span className="grow" />
            <button type="button" className="btn ghost" onClick={onClose}>
              Batal
            </button>
            <button type="button" className="btn primary" onClick={save}>
              Simpan Rapat
            </button>
          </>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {err && <div className="badge red">{err}</div>}

        <div className="field-row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 55%' }}>
            <Field label="Judul Sesi Rapat">
              <input
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="mis. Meeting Produksi PSED - SCM (PLB)..."
                autoFocus
              />
            </Field>
          </div>

          <div style={{ flex: '1 1 45%' }}>
            <Field label="Customer Terkait">
              <select
                className="select"
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value)
                  if (!title.trim() && e.target.value !== 'general') {
                    const custObj = db.customers.find((c) => c.id === e.target.value)
                    if (custObj) setTitle(`Rapat Koordinasi ${custObj.name}`)
                  }
                }}
              >
                {db.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    🏢 {c.name}
                  </option>
                ))}
                <option value="general">🏢 Umum / Internal (Non-Customer)</option>
              </select>
            </Field>
          </div>
        </div>

        {/* Metadata Kantor: Penyelenggara, Venue, Waktu, Periode */}
        <div className="field-row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: '1 1 25%' }}>
            <Field label="Penyelenggara">
              <input
                className="input"
                value={organizer}
                onChange={(e) => setOrganizer(e.target.value)}
                placeholder="mis. PSED / MMM..."
              />
            </Field>
          </div>
          <div style={{ flex: '1 1 25%' }}>
            <Field label="Lokasi / Venue">
              <input
                className="input"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                placeholder="mis. BP Palembang..."
              />
            </Field>
          </div>
          <div style={{ flex: '1 1 25%' }}>
            <Field label="Waktu Rapat">
              <input
                className="input"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                placeholder="mis. 13:30 WIB..."
              />
            </Field>
          </div>
          <div style={{ flex: '1 1 25%' }}>
            <Field label="Periode Agenda">
              <input
                className="input"
                value={agendaPeriod}
                onChange={(e) => setAgendaPeriod(e.target.value)}
                placeholder="mis. Agenda W2 - Sept..."
              />
            </Field>
          </div>
        </div>

        <div className="field-row" style={{ alignItems: 'flex-start' }}>
          <div style={{ flex: '0 0 170px' }}>
            <Field label="Tanggal Rapat">
              <DatePicker value={date} onChange={setDate} required />
            </Field>
          </div>

          <div style={{ flex: '1 1 auto' }}>
            <Field label="Peserta Rapat (Opsional)">
              <input
                className="input"
                value={participants}
                onChange={(e) => setParticipants(e.target.value)}
                placeholder="mis. Service, Logistik, User Site, Bpk. Hendra..."
              />
            </Field>
          </div>
        </div>

        <Field label="Ringkasan Notulen / Pembahasan">
          <textarea
            className="textarea"
            rows={3}
            value={discussion}
            onChange={(e) => setDiscussion(e.target.value)}
            placeholder="Catat poin penting pembahasan, kesepakatan, atau kendala lapangan..."
          />
        </Field>

        {/* Section: Action Items Awal jika membuat rapat baru */}
        {!mom && (
          <div
            style={{
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: '10px 12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div>
                <span style={{ fontSize: 12, fontWeight: 750, color: 'var(--text)' }}>
                  ⚡ Action Items / Catatan Rapat
                </span>
                <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 6 }}>
                  (Bisa langsung dicatat atau ditambahkan nanti di tabel)
                </span>
              </div>
              <button
                type="button"
                className="btn small ghost"
                onClick={addActionRow}
                style={{ fontSize: 11, height: 24, padding: '2px 8px' }}
              >
                ＋ Tambah Baris
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {initialActions.map((act, actIdx) => (
                <div
                  key={act.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    background: 'var(--panel)',
                    padding: '6px 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border)',
                  }}
                >
                  <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700, width: 18, textAlign: 'center' }}>
                    #{actIdx + 1}
                  </span>
                  <input
                    type="text"
                    className="input small"
                    placeholder="Deskripsi tugas / follow up..."
                    value={act.description}
                    onChange={(e) => updateActionRow(act.id, { description: e.target.value })}
                    style={{ flex: 1, height: 28, fontSize: 11.5 }}
                  />
                  <div style={{ width: 140 }}>
                    <MomExcelPicCell
                      pics={act.pic}
                      onChange={(nextPics) => updateActionRow(act.id, { pic: nextPics })}
                      employees={db.mechanics}
                      canEdit={true}
                    />
                  </div>
                  <input
                    type="date"
                    value={act.dueDate}
                    onChange={(e) => updateActionRow(act.id, { dueDate: e.target.value })}
                    style={{
                      width: 105,
                      height: 26,
                      fontSize: 11,
                      borderRadius: 4,
                      border: '1px solid var(--border)',
                      background: 'var(--panel-2)',
                      color: 'var(--text)',
                      padding: '1px 4px',
                    }}
                  />
                  {initialActions.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => removeActionRow(act.id)}
                      style={{ width: 22, height: 22, fontSize: 11, color: 'var(--danger)' }}
                      title="Hapus baris ini"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

// =========================================================================================
// MODAL: TAMBAH / EDIT CATATAN / ACTION ITEM
// =========================================================================================
function MomActionModal({
  action,
  defaultMomId,
  defaultCustomerId,
  defaultSection,
  defaultTopic,
  moms,
  customers,
  employees,
  today,
  onClose,
  onOpenNewMom,
  onSaved,
}: {
  action: MOMAction | null
  defaultMomId?: string
  defaultCustomerId?: string
  defaultSection?: string
  defaultTopic?: string
  moms: MOMRecord[]
  customers: Customer[]
  employees: Mechanic[]
  today: string
  onClose: () => void
  onOpenNewMom: () => void
  onSaved?: (action: MOMAction) => void
}) {
  const { canEdit } = useAuth()
  const [momId, setMomId] = useState<string>(() => action?.momId || defaultMomId || (moms.length > 0 ? moms[0].id : ''))
  const [customerId, setCustomerId] = useState<string>(() => action?.customerId || defaultCustomerId || (customers[0]?.id || 'general'))
  const [section, setSection] = useState<string>(() => action?.section || defaultSection || '')
  const [topic, setTopic] = useState<string>(() => action?.topic || defaultTopic || '')
  const [category, setCategory] = useState<string>(() => action?.category || '')
  const [status, setStatus] = useState<'open' | 'hold' | 'done'>(() => action?.status || 'open')
  const [holdReason, setHoldReason] = useState<string>(() => action?.holdReason || '')
  const [description, setDescription] = useState(action?.description || '')
  const [pic, setPic] = useState<string[]>(action?.pic || [])
  const [dueDate, setDueDate] = useState(action?.dueDate || addDays(today, 7))
  const [createdAt, setCreatedAt] = useState(action?.createdAt || today)
  const [alertDate, setAlertDate] = useState(action?.alertDate ? action.alertDate.split('T')[0] : '')
  const [alertTime, setAlertTime] = useState(action?.alertTime || '08:00')
  const [alertNote, setAlertNote] = useState(action?.alertNote || '')
  const [err, setErr] = useState('')

  function save() {
    if (!canEdit) return
    if (!description.trim()) {
      setErr('Deskripsi catatan / action item wajib diisi')
      return
    }

    if (status === 'hold' && !holdReason.trim()) {
      setErr('Alasan pekerjaan di-HOLD wajib diisi agar audiens/manajemen langsung memahami kendala')
      return
    }

    let targetMomId = momId
    if (!targetMomId && moms.length > 0) targetMomId = moms[0].id

    // Fallback jika belum ada sesi rapat sama sekali
    if (!targetMomId) {
      const custObj = customers.find((c) => c.id === customerId)
      const defaultMom: MOMRecord = {
        id: newId(),
        date: today,
        title: `Notulen ${custObj?.name || 'Internal'} - ${fmt(today)}`,
        participants: '',
        discussion: 'Sesi rapat otomatis dibuat saat menambah catatan baru.',
      }
      upsert<MOMRecord>('moms', defaultMom)
      targetMomId = defaultMom.id
    }

    const savedItem: MOMAction = {
      id: action?.id || newId(),
      momId: targetMomId,
      customerId: customerId === 'general' ? undefined : customerId,
      section: section.trim() || undefined,
      topic: topic.trim() || undefined,
      category: category.trim() || undefined,
      description: description.trim(),
      pic: pic.length > 0 ? pic : undefined,
      dueDate: dueDate || undefined,
      createdAt: createdAt || today,
      alertDate: alertDate || undefined,
      alertTime: alertTime || undefined,
      alertNote: alertNote.trim() || undefined,
      status,
      holdReason: status === 'hold' ? holdReason.trim() || undefined : undefined,
      hidden: false,
    }

    upsert<MOMAction>('momActions', savedItem)
    notify(action ? 'Catatan berhasil diperbarui!' : 'Catatan baru berhasil ditambahkan!')
    onSaved?.(savedItem)
    onClose()
  }

  return (
    <Modal
      title={action ? '✎ Edit Catatan / Action Item' : '＋ Tambah Catatan / Action Item Baru'}
      onClose={onClose}
      width={600}
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat</span>
            <span className="grow" />
            <button type="button" className="btn ghost" onClick={onClose}>
              Tutup
            </button>
          </>
        ) : (
          <>
            <span className="grow" />
            <button type="button" className="btn ghost" onClick={onClose}>
              Batal
            </button>
            <button type="button" className="btn primary" onClick={save}>
              Simpan Catatan
            </button>
          </>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {err && <div className="badge red">{err}</div>}

        <div className="field-row">
          <div style={{ flex: '1 1 50%' }}>
            <Field label="Customer Terkait">
              <select
                className="select"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    🏢 {c.name}
                  </option>
                ))}
                <option value="general">🏢 Umum / Internal (Non-Customer)</option>
              </select>
            </Field>
          </div>

          <div style={{ flex: '1 1 50%' }}>
            <Field label="Tautkan ke Sesi Rapat (MOM)">
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  className="select"
                  style={{ flex: 1 }}
                  value={momId}
                  onChange={(e) => setMomId(e.target.value)}
                >
                  {moms.map((m) => (
                    <option key={m.id} value={m.id}>
                      📑 {fmt(m.date)} · {m.title}
                    </option>
                  ))}
                  {moms.length === 0 && (
                    <option value="">(Otomatis Buat Sesi Baru)</option>
                  )}
                </select>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={onOpenNewMom}
                  title="Buat sesi rapat baru"
                  style={{ fontSize: 11, padding: '0 8px', whiteSpace: 'nowrap' }}
                >
                  ＋ Rapat
                </button>
              </div>
            </Field>
          </div>
        </div>

        {/* Seksi, Topik/PO, dan Status */}
        <div className="field-row">
          <div style={{ flex: '1 1 30%' }}>
            <Field label="Seksi / Divisi">
              <input
                className="input"
                value={section}
                onChange={(e) => setSection(e.target.value)}
                placeholder="mis. PSED, MMM..."
                list="mom-modal-sections-list"
              />
              <datalist id="mom-modal-sections-list">
                <option value="PSED" />
                <option value="MMM" />
                <option value="PSE" />
                <option value="SCM" />
                <option value="PSED, MMM" />
              </datalist>
            </Field>
          </div>

          <div style={{ flex: '1 1 40%' }}>
            <Field label="Topik / No. PO / Unit">
              <input
                className="input"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="mis. PO Vendor 5400021192..."
              />
            </Field>
          </div>

          <div style={{ flex: '1 1 30%' }}>
            <Field label="Status Pekerjaan">
              <select
                className="select"
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                style={{
                  fontWeight: 750,
                  background: status === 'hold' ? '#fef08a' : status === 'done' ? 'var(--good-soft)' : 'var(--accent-soft)',
                  color: status === 'hold' ? '#854d0e' : status === 'done' ? 'var(--good)' : 'var(--accent)',
                  border: status === 'hold' ? '1px solid #fde047' : '1px solid var(--border)',
                }}
              >
                <option value="open">⚡ Open (Sedang Berjalan)</option>
                <option value="hold">🟡 HOLD (Tertunda)</option>
                <option value="done">✅ Done (Selesai)</option>
              </select>
            </Field>
          </div>
        </div>

        {/* Kotak Alasan Hold Jika Status Hold */}
        {status === 'hold' && (
          <div
            style={{
              background: '#fefce8',
              border: '1.5px solid #eab308',
              borderRadius: 8,
              padding: '10px 12px',
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 750, color: '#854d0e', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>⚠️</span>
              <span>Alasan Di-HOLD / Kendala Blocker:</span>
            </div>
            <input
              className="input"
              value={holdReason}
              onChange={(e) => setHoldReason(e.target.value)}
              placeholder="Jelaskan alasan hold (mis. Utilisasi rendah reschedule 2027, Waiting PO Oli, Part delay SBY)..."
              style={{
                width: '100%',
                background: '#ffffff',
                border: '1px solid #ca8a04',
                color: '#854d0e',
                fontWeight: 650,
              }}
              autoFocus
            />
            <div style={{ fontSize: 10.5, color: '#a16207', marginTop: 4 }}>
              * Alasan hold akan ditampilkan jelas dengan badge kuning agar audiens langsung memahami kendala tanpa perlu bertanya.
            </div>
          </div>
        )}

        <Field label="Deskripsi Catatan / Action Item">
          <textarea
            className="textarea"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Tuliskan pekerjaan, penugasan, instruksi, atau kendala lapangan..."
            autoFocus
          />
        </Field>

        <div className="field-row">
          <div style={{ flex: '1 1 50%' }}>
            <Field label="PIC (Penanggung Jawab Karyawan)">
              <MomExcelPicCell
                pics={pic}
                onChange={setPic}
                employees={employees}
                canEdit={true}
              />
            </Field>
          </div>

          <div style={{ flex: '0 0 150px' }}>
            <Field label="Target Due Date">
              <DatePicker value={dueDate} onChange={setDueDate} />
            </Field>
          </div>

          <div style={{ flex: '0 0 140px' }}>
            <Field label="Tanggal Task">
              <DatePicker value={createdAt} onChange={setCreatedAt} />
            </Field>
          </div>
        </div>

        {/* Pengingat Alert Opsional */}
        <div style={{ background: 'var(--panel-2)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border)' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 8, color: 'var(--text)' }}>
            ⏰ Pengingat Alert (Opsional)
          </div>
          <div className="field-row" style={{ gap: 8 }}>
            <div style={{ flex: '1 1 140px' }}>
              <DatePicker value={alertDate} onChange={setAlertDate} />
            </div>
            <div style={{ flex: '0 0 95px' }}>
              <TimeInput24 value={alertTime} onChange={setAlertTime} />
            </div>
            <div style={{ flex: '2 1 180px' }}>
              <input
                className="input"
                value={alertNote}
                onChange={(e) => setAlertNote(e.target.value)}
                placeholder="Catatan alert (mis. Telepon customer)..."
                style={{ height: 32 }}
              />
            </div>
          </div>
        </div>
      </div>
    </Modal>
  )
}

// =========================================================================================
// MODAL: ATUR ALERT PENGINGAT
// =========================================================================================
function MomAlertModal({ action, onClose }: { action: MOMAction; onClose: () => void }) {
  const { canEdit } = useAuth()
  const today = todayISO()

  const defaultNextWorkday = getNextWorkingDay(today)
  const [alertDate, setAlertDate] = useState(action.alertDate ? action.alertDate.split('T')[0] : defaultNextWorkday)
  const [alertTime, setAlertTime] = useState(action.alertTime || '08:00')
  const [alertNote, setAlertNote] = useState(action.alertNote || '')
  const [err, setErr] = useState('')

  const handleSave = () => {
    if (!canEdit) return
    if (!alertDate) return setErr('Pilih tanggal pengingat alert')
    upsert<MOMAction>('momActions', {
      ...action,
      alertDate: alertDate || undefined,
      alertTime: alertTime || undefined,
      alertNote: alertNote.trim() || undefined,
    })
    notify(`Alert disimpan untuk ${fmtDateTime(alertDate, alertTime)}!`)
    onClose()
  }

  const handleRemove = () => {
    if (!canEdit) return
    upsert<MOMAction>('momActions', {
      ...action,
      alertDate: undefined,
      alertTime: undefined,
      alertNote: undefined,
    })
    notify('Alert pengingat telah dinonaktifkan')
    onClose()
  }

  return (
    <Modal
      title="⏰ Atur Pengingat Alert Action Item"
      onClose={onClose}
      footer={
        <>
          {action.alertDate && (
            <button type="button" className="btn danger ghost" onClick={handleRemove}>
              Hapus Alert
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={onClose}>
            Batal
          </button>
          <button type="button" className="btn primary" onClick={handleSave}>
            Simpan Alert
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {err && <div className="badge red">{err}</div>}

        <div style={{ padding: '8px 12px', background: 'var(--panel-2)', borderRadius: 6, fontSize: 12 }}>
          <strong>Task:</strong> {action.description}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <Field label="Tanggal Alert">
            <DatePicker value={alertDate} onChange={setAlertDate} />
          </Field>
          <TimeInput24 label="Jam Alert (24 Jam)" value={alertTime} onChange={setAlertTime} />
        </div>

        <Field label="Catatan Alert (Opsional)">
          <input
            className="input"
            value={alertNote}
            onChange={(e) => setAlertNote(e.target.value)}
            placeholder="mis. Telepon PIC untuk verifikasi approval..."
          />
        </Field>
      </div>
    </Modal>
  )
}

// =========================================================================================
// MODAL: SALIN FORMAT WHATSAPP
// =========================================================================================
function MomShareModal({
  mom,
  actions,
  onClose,
}: {
  mom: MOMRecord
  actions: MOMAction[]
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)

  const text = useMemo(() => {
    const lines: string[] = []
    lines.push(`*NOTULEN RAPAT (MOM)*`)
    lines.push(`📌 *${mom.title}*`)
    lines.push(`📅 Tanggal: ${fmt(mom.date)}`)
    if (mom.participants) lines.push(`👥 Peserta: ${mom.participants}`)
    lines.push('')

    if (mom.discussion) {
      lines.push(`📝 *Poin Pembahasan:*`)
      lines.push(mom.discussion)
      lines.push('')
    }

    if (actions.length > 0) {
      lines.push(`⚡ *Action Items:*`)
      actions.forEach((a, idx) => {
        const check = a.status === 'done' ? '✅' : '⏳'
        const picStr = a.pic && a.pic.length > 0 ? ` (PIC: ${a.pic.join(', ')})` : ''
        const dueStr = a.dueDate ? ` - Target: ${fmt(a.dueDate)}` : ''
        lines.push(`${idx + 1}. ${check} ${a.description}${picStr}${dueStr}`)
      })
      lines.push('')
    }

    lines.push(`_Dicatat melalui ServiceOps MOM_`)
    return lines.join('\n')
  }, [mom, actions])

  const copy = () => {
    copyText(text, 'Notulen rapat berhasil disalin ke clipboard!')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Modal
      title="💬 Salin Notulen Format WhatsApp"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            Tutup
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank')}
            style={{ color: '#16a34a', borderColor: '#16a34a' }}
          >
            📱 Buka WhatsApp Web
          </button>
          <button type="button" className="btn primary" onClick={copy}>
            {copied ? '✓ Berhasil Disalin!' : '📋 Salin Teks'}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
          Teks notulen yang sudah diformat rapi untuk dibagikan ke grup WhatsApp:
        </div>
        <textarea
          readOnly
          value={text}
          rows={12}
          style={{
            width: '100%',
            fontSize: 12,
            lineHeight: 1.5,
            padding: '8px 10px',
            borderRadius: 6,
            border: '1px solid var(--border)',
            background: 'var(--panel-2)',
            color: 'var(--text)',
            fontFamily: 'monospace',
          }}
        />
      </div>
    </Modal>
  )
}