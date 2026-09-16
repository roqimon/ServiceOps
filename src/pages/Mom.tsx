import { useMemo, useState, useRef, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { MOMAction, MOMRecord, Mechanic, Customer } from '../types'
import { newId, upsert, remove, removeFromTwoTables } from '../db'
import { fmt, todayISO, addDays, currentTimeStr, fmtDateTime, getNextWorkingDay } from '../dates'
import { Badge } from '../ui/Badge'
import { Modal, Field, DatePicker } from '../ui'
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

  // -------------------------------- State Filter & Search --------------------------------
  const [searchQuery, setSearchQuery] = useState('')
  const [filterMomId, setFilterMomId] = useState<string>('all')
  const [filterCustomer, setFilterCustomer] = useState<string>('all')
  const [filterPic, setFilterPic] = useState<string>('all')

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

  // Helper cek alert & overdue
  const isAlertTriggered = (a: MOMAction) => {
    if (!a.alertDate) return false
    const rawAlertDate = a.alertDate.split('T')[0]
    const alertTime = a.alertTime || (a.alertDate.includes('T') ? a.alertDate.split('T')[1]?.slice(0, 5) : '')
    return rawAlertDate < today || (rawAlertDate === today && (!alertTime || alertTime <= nowTime))
  }

  const isOverdue = (a: MOMAction) => {
    return a.status === 'open' && !!a.dueDate && a.dueDate < today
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

        // Search Query
        if (q) {
          const mom = momMap.get(a.momId)
          const cust = a.customerId ? customerMap.get(a.customerId) : null
          const inDesc = a.description.toLowerCase().includes(q)
          const inMom = mom ? mom.title.toLowerCase().includes(q) || mom.date.includes(q) : false
          const inPic = (a.pic || []).some((p) => p.toLowerCase().includes(q))
          const inCust = cust ? cust.name.toLowerCase().includes(q) : false
          const inLogs = (a.progressLogs || []).some((l) => l.note.toLowerCase().includes(q))
          if (!inDesc && !inMom && !inPic && !inCust && !inLogs) return false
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

    // Susun array grup customer
    const groups: {
      id: string
      name: string
      code?: string
      customer?: Customer
      allActions: MOMAction[]
      visibleActions: MOMAction[]
      openCount: number
      doneCount: number
      overdueCount: number
    }[] = []

    groupMap.forEach((acts, cid) => {
      const cust = cid !== 'general' ? customerMap.get(cid) : undefined
      const name = cid === 'general' ? '🏢 Umum / Internal (Non-Customer)' : cust ? cust.name : (db.customers[0]?.name || 'PT HINDOLI')
      const code = cust ? cust.code : undefined

      const openCount = acts.filter((a) => a.status === 'open').length
      const doneCount = acts.filter((a) => a.status === 'done').length
      const overdueCount = acts.filter((a) => isOverdue(a)).length

      // Filter visible actions berdasarkan status autohide (showDone)
      const visible = acts
        .filter((a) => showDone || a.status === 'open')
        .sort((a, b) => {
          if (a.status !== b.status) return a.status === 'open' ? -1 : 1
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
        openCount,
        doneCount,
        overdueCount,
      })
    })

    // Urutkan grup: yang punya task open terbanyak di atas, grup umum di bawah
    return groups.sort((a, b) => {
      if (a.id === 'general') return 1
      if (b.id === 'general') return -1
      if (b.openCount !== a.openCount) return b.openCount - a.openCount
      return a.name.localeCompare(b.name)
    })
  }, [db.momActions, filterMomId, filterPic, filterCustomer, showDone, searchQuery, customerMap, momMap, quickAddCustId, today, nowTime])

  // Metrik Ringkas Keseluruhan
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
      'Tanggal Dibuat',
      'Sesi Rapat',
      'Action Item / Deskripsi',
      'PIC (Karyawan)',
      'Due Date',
      'Alert Pengingat',
      'Status',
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

        rows.push([
          group.name,
          String(idx + 1),
          taskDate,
          mom ? mom.title : '—',
          a.description,
          pics,
          a.dueDate ? fmt(a.dueDate) : '—',
          a.alertDate ? `${fmt(a.alertDate)} ${a.alertTime || ''}` : '—',
          a.status === 'done' ? 'Selesai' : isOverdue(a) ? 'Overdue' : 'Open',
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
        'Tanggal Dibuat',
        'Sesi Rapat',
        'Action Item / Deskripsi',
        'PIC (Karyawan)',
        'Due Date',
        'Alert Pengingat',
        'Status',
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

          data.push([
            group.name,
            idx + 1,
            taskDate,
            mom ? mom.title : '—',
            a.description,
            pics,
            a.dueDate ? fmt(a.dueDate) : '—',
            a.alertDate ? `${fmt(a.alertDate)} ${a.alertTime || ''}` : '—',
            a.status === 'done' ? 'Selesai' : isOverdue(a) ? 'Overdue' : 'Open',
            logStr,
          ])
        })
      })

      const ws = XLSX.utils.aoa_to_sheet([headers, ...data])
      ws['!cols'] = [
        { wch: 26 },
        { wch: 6 },
        { wch: 14 },
        { wch: 28 },
        { wch: 45 },
        { wch: 22 },
        { wch: 14 },
        { wch: 18 },
        { wch: 12 },
        { wch: 35 },
      ]

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'MOM_By_Customer')
      XLSX.writeFile(wb, `MOM_Action_Items_By_Customer_${today}.xlsx`)
      notify('File Excel (.xlsx) berhasil diunduh!')
    } catch (e) {
      console.error(e)
      notify('Gagal mengunduh Excel, gunakan fitur "Salin ke Excel"', 'err')
    }
  }

  // Rapat terpilih jika difilter spesifik
  const activeSelectedMom = filterMomId !== 'all' ? momMap.get(filterMomId) : null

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
              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  setEditMom(null)
                  setShowMomModal(true)
                }}
                style={{ fontSize: 11, height: 30, fontWeight: 700 }}
              >
                ＋ Catat Sesi Rapat Baru
              </button>
            )}
          </div>
        </div>
      )}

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

            <button
              type="button"
              className={`mobile-filter-toggle ${mobileFilterOpen || (filterCustomer !== 'all' || filterMomId !== 'all' || filterPic !== 'all') ? 'active' : ''}`}
              onClick={() => setMobileFilterOpen((o) => !o)}
              style={{ height: 34 }}
            >
              <span>🌪️ Filter</span>
              {(filterCustomer !== 'all' || filterMomId !== 'all' || filterPic !== 'all') && (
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
              <button
                type="button"
                className="btn small primary"
                onClick={() => {
                  setEditMom(null)
                  setShowMomModal(true)
                }}
                style={{ height: 34, padding: '0 10px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}
                title="Catat sesi rapat baru"
              >
                ＋ Rapat
              </button>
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

              {(searchQuery.trim().length > 0 || filterCustomer !== 'all' || filterMomId !== 'all' || filterPic !== 'all') && (
                <button
                  type="button"
                  className="btn small ghost"
                  style={{ color: 'var(--danger)', height: 34 }}
                  onClick={() => {
                    setSearchQuery('')
                    setFilterCustomer('all')
                    setFilterMomId('all')
                    setFilterPic('all')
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
          <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 180 }}>
            <input
              type="text"
              className="input small"
              placeholder="🔍 Cari task, customer, PIC, topik..."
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
            style={{ maxWidth: 205, height: 32, fontSize: 11.5, fontWeight: 650 }}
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
            style={{ maxWidth: 225, height: 32, fontSize: 11.5, fontWeight: 650 }}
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

          {/* Filter PIC Karyawan */}
          <select
            className="select small mom-dropdown-blue"
            style={{ maxWidth: 175, height: 32, fontSize: 11.5, fontWeight: 650 }}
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
              style={{ maxWidth: 215, height: 32, fontSize: 11.5, fontWeight: 750 }}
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
              <option value="">＋ Tambah Task untuk Customer...</option>
              {db.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  🏢 {c.name}
                </option>
              ))}
            </select>
          )}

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
              padding: '2px 10px',
              marginLeft: 'auto',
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
                ? '📂 Buka Semua'
                : '📁 Tutup Semua'}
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
              padding: '2px 10px',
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
            <span>{showDone ? '👁️ Sembunyikan Selesai' : '👁️ Tampilkan yang Selesai'}</span>
            <Badge tone={showDone ? 'amber' : 'green'}>{totalDoneAll}</Badge>
          </button>
        </div>
      )}

      {/* ----------------- INFORMASI RAPAT TERPILIH (JIKA DIFILTER PER RAPAT) ----------------- */}
      {activeSelectedMom && (
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '8px 14px',
            marginBottom: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            fontSize: 12,
          }}
        >
          <div>
            <span style={{ fontWeight: 750, color: 'var(--text)' }}>
              📌 {activeSelectedMom.title} ({fmt(activeSelectedMom.date)})
            </span>
            {activeSelectedMom.participants && (
              <span style={{ color: 'var(--muted)', marginLeft: 10 }}>
                👥 Peserta: {activeSelectedMom.participants}
              </span>
            )}
            {activeSelectedMom.discussion && (
              <div style={{ color: 'var(--muted)', fontSize: 11.5, marginTop: 2, fontStyle: 'italic' }}>
                Pembahasan: {activeSelectedMom.discussion}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setShareMom(activeSelectedMom)}
              style={{ fontSize: 11, height: 26 }}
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
                  style={{ fontSize: 11, height: 26 }}
                >
                  ✎ Edit Notulen
                </button>
                <button
                  type="button"
                  className="btn small danger ghost"
                  onClick={() => {
                    db.momActions.filter((a) => a.momId === activeSelectedMom.id).forEach((a) => remove('momActions', a.id))
                    remove('moms', activeSelectedMom.id)
                    setFilterMomId('all')
                    notify('Sesi rapat berhasil dihapus!')
                  }}
                  style={{ fontSize: 11, height: 26, color: '#ef4444', borderColor: '#fca5a5' }}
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
            padding: '40px 20px',
            textAlign: 'center',
            color: 'var(--muted)',
            marginTop: 10,
          }}
        >
          <div style={{ fontSize: 32, marginBottom: 8 }}>🏢</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
            Tidak ada action item yang sesuai filter
          </div>
          <div style={{ fontSize: 12, marginTop: 4 }}>
            Semua task mungkin sudah tuntas atau filter di atas tidak menemukan hasil.
          </div>
          {totalDoneAll > 0 && !showDone && (
            <button
              type="button"
              className="btn small primary mt"
              onClick={() => setShowDone(true)}
              style={{ marginTop: 12 }}
            >
              👁️ Tampilkan {totalDoneAll} Task yang Sudah Selesai
            </button>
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

              {/* TABEL EXCEL ACTION ITEMS PER CUSTOMER */}
              {!isCollapsed && (
                isMobile ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 10px' }}>
                    {group.visibleActions.length === 0 ? (
                      <div style={{ textAlign: 'center', padding: '16px', color: 'var(--muted)', fontSize: 11.5 }}>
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
                      group.visibleActions.map((a, idx) => {
                        const isDone = a.status === 'done'
                        const isOver = isOverdue(a)
                        const isAlert = isAlertTriggered(a)
                        const lastLog = a.progressLogs && a.progressLogs.length > 0 ? a.progressLogs[a.progressLogs.length - 1] : null

                        return (
                          <div
                            key={a.id}
                            className={`mobile-mom-card ${isDone ? 'is-done' : ''} ${isOver ? 'is-overdue' : ''}`}
                          >
                            {/* Top row: Checkbox, Number, Status badges & Alert button */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                                <input
                                  type="checkbox"
                                  checked={isDone}
                                  disabled={!canEdit}
                                  onChange={(e) => {
                                    const nextStatus = e.target.checked ? 'done' : 'open'
                                    upd(a, { status: nextStatus })
                                  }}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    accentColor: 'var(--good, #10b981)',
                                    cursor: canEdit ? 'pointer' : 'default',
                                    flexShrink: 0,
                                  }}
                                />
                                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>#{idx + 1}</span>
                                {isOver && (
                                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--danger)', background: 'var(--danger-soft)', padding: '1px 6px', borderRadius: 4 }}>
                                    Overdue
                                  </span>
                                )}
                                {isDone && (
                                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--good)', background: 'var(--good-soft)', padding: '1px 6px', borderRadius: 4 }}>
                                    Selesai
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                className={`btn small ${isAlert ? 'danger' : a.alertDate ? 'amber' : 'ghost'}`}
                                disabled={!canEdit}
                                onClick={() => {
                                  if (canEdit) setAlertAction(a)
                                }}
                                style={{ fontSize: 10, padding: '2px 6px', height: 24 }}
                              >
                                <span>⏰</span>
                                <span>{isAlert ? 'Alert!' : a.alertTime || (a.alertDate ? 'Aktif' : 'Alert')}</span>
                              </button>
                            </div>

                            {/* Description */}
                            <div>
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
                              {lastLog && (
                                <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>
                                  📜 <strong>{fmt(lastLog.date)}:</strong> {lastLog.note}
                                </div>
                              )}
                            </div>

                            {/* PIC & Due Date Row */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, fontSize: 11 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, flex: 1 }}>
                                <span style={{ color: 'var(--muted)' }}>PIC:</span>
                                <MomExcelPicCell
                                  pics={a.pic || []}
                                  onChange={(nextPics) => upd(a, { pic: nextPics })}
                                  employees={db.mechanics}
                                  canEdit={canEdit}
                                  onSendWA={(emp) => handleQuickWA(a, emp)}
                                />
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                                <span style={{ color: 'var(--muted)' }}>Due:</span>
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
                                  <span style={{ fontSize: 11, color: isOver ? '#ef4444' : 'var(--text)', fontWeight: isOver ? 700 : 500 }}>
                                    {a.dueDate ? fmt(a.dueDate) : '—'}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Actions on Mobile */}
                            {canEdit && (
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingTop: 4, borderTop: '1px dashed var(--border)' }}>
                                <button
                                  type="button"
                                  className="btn small ghost"
                                  onClick={() => setFollowUpAction(a)}
                                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                                >
                                  📝 Progres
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
                                  style={{ fontSize: 10.5, padding: '2px 7px' }}
                                >
                                  ➕ Lanjut
                                </button>
                                <button
                                  type="button"
                                  className="btn small ghost"
                                  onClick={() => del(a)}
                                  style={{ fontSize: 10.5, padding: '2px 6px', color: 'var(--danger)' }}
                                >
                                  🗑️
                                </button>
                              </div>
                            )}
                          </div>
                        )
                      })
                    )}

                    {/* Quick add row on Mobile */}
                    {canEdit && (
                      <div style={{ background: 'var(--panel-2)', padding: '8px 10px', borderRadius: 8, border: '1px dashed var(--border)' }}>
                        <MomMobileQuickAdd
                          customerId={group.id === 'general' ? undefined : group.id}
                          moms={db.moms}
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
                <div className="mom-excel-table-container">
                  <table className="mom-excel-table">
                    <thead>
                      <tr>
                        <th style={{ width: 38, textAlign: 'center' }}>No</th>
                        <th style={{ width: 42, textAlign: 'center' }}>Cek</th>
                        <th style={{ width: 95, textAlign: 'center', whiteSpace: 'nowrap' }}>Tanggal</th>
                        <th style={{ minWidth: 280 }}>Action Item / Deskripsi Pekerjaan</th>
                        <th style={{ width: '1%', whiteSpace: 'nowrap', minWidth: 120 }}>PIC (Data Karyawan)</th>
                        <th style={{ width: 110, whiteSpace: 'nowrap' }}>Due Date</th>
                        <th style={{ width: 80, textAlign: 'center', whiteSpace: 'nowrap' }}>Alert</th>
                        {canEdit && <th style={{ width: 80, textAlign: 'center', whiteSpace: 'nowrap' }}>Aksi</th>}
                      </tr>
                    </thead>

                    <tbody>
                      {group.visibleActions.length === 0 ? (
                        <tr>
                          <td colSpan={canEdit ? 8 : 7} style={{ padding: '18px 10px', textAlign: 'center', color: 'var(--muted)', fontSize: 11.5 }}>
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
                          const isOver = isOverdue(a)
                          const isAlert = isAlertTriggered(a)
                          const mom = momMap.get(a.momId)
                          const lastLog = a.progressLogs && a.progressLogs.length > 0 ? a.progressLogs[a.progressLogs.length - 1] : null

                          return (
                            <tr
                              key={a.id}
                              className={`${isDone ? 'is-done' : ''} ${isOver ? 'is-overdue' : ''}`}
                            >
                              {/* 1. NO */}
                              <td className="mom-excel-col-num">{idx + 1}</td>

                              {/* 2. CEKLIS DENGAN AUTOHIDE */}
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

                              {/* 3. TANGGAL TASK DIBUAT (OTOMATIS HARI INI, FIX & BISA DIEDIT) */}
                              <td style={{ textAlign: 'center', width: 95 }}>
                                <MomExcelDateCell
                                  value={a.createdAt || (mom ? mom.date : today)}
                                  canEdit={canEdit}
                                  onChange={(newDate) => upd(a, { createdAt: newDate })}
                                  title="Tanggal task dibuat. Klik untuk mengubah tanggal."
                                />
                              </td>

                              {/* 4. DESKRIPSI ACTION ITEM */}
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

                              {/* 5. PIC (DATA KARYAWAN) - AUTOFIT KE DUE DATE */}
                              <td style={{ width: '1%', whiteSpace: 'nowrap' }}>
                                <MomExcelPicCell
                                  pics={a.pic || []}
                                  onChange={(nextPics) => upd(a, { pic: nextPics })}
                                  employees={db.mechanics}
                                  canEdit={canEdit}
                                  onSendWA={(emp) => handleQuickWA(a, emp)}
                                />
                              </td>

                              {/* 6. TARGET DUE DATE */}
                              <td style={{ width: 110, whiteSpace: 'nowrap' }}>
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
                                    }}
                                  />
                                ) : (
                                  <span style={{ fontSize: 11, color: isOver ? '#ef4444' : 'var(--text)', fontWeight: isOver ? 700 : 500 }}>
                                    {a.dueDate ? fmt(a.dueDate) : '—'}
                                  </span>
                                )}
                              </td>

                              {/* 7. ALERT PENGINGAT */}
                              <td style={{ textAlign: 'center', width: 80, whiteSpace: 'nowrap' }}>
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

                              {/* 8. AKSI CEPAT */}
                              {canEdit && (
                                <td style={{ textAlign: 'center', width: 80, whiteSpace: 'nowrap' }}>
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
    </div>
  )
}

// =========================================================================================
// KOMPONEN INLINE ADD ROW UNTUK SETIAP CUSTOMER
// =========================================================================================
function MomInlineAddRow({
  customerId,
  customerName,
  moms,
  employees,
  today,
  themeAccent,
  themeHeaderBg,
  onAdd,
}: {
  customerId?: string
  customerName: string
  moms: MOMRecord[]
  employees: Mechanic[]
  today: string
  themeAccent?: string
  themeHeaderBg?: string
  onAdd: (action: MOMAction) => void
}) {
  const [desc, setDesc] = useState('')
  const [momId, setMomId] = useState<string>(() => (moms.length > 0 ? moms[0].id : ''))
  const [createdAt, setCreatedAt] = useState<string>(today)
  const [pic, setPic] = useState<string[]>([])
  const [dueDate, setDueDate] = useState(addDays(today, 7))

  useEffect(() => {
    if (!momId && moms.length > 0) setMomId(moms[0].id)
  }, [moms, momId])

  function submit() {
    if (!desc.trim()) {
      notify('Ketik deskripsi action item terlebih dahulu!', 'err')
      return
    }

    let targetMomId = momId
    if (!targetMomId && moms.length > 0) targetMomId = moms[0].id

    onAdd({
      id: newId(),
      momId: targetMomId,
      customerId,
      description: desc.trim(),
      pic: pic.length > 0 ? pic : undefined,
      dueDate: dueDate || undefined,
      createdAt: createdAt || today,
      status: 'open',
      hidden: false,
    })

    setDesc('')
    setPic([])
  }

  return (
    <tr style={{ background: themeHeaderBg || 'var(--panel-2)', borderTop: `1.5px dashed ${themeAccent || 'var(--accent)'}` }}>
      <td className="mom-excel-col-num" style={{ fontWeight: 800, color: themeAccent || 'var(--accent)' }}>
        ＋
      </td>
      <td style={{ textAlign: 'center', color: 'var(--muted)' }}>
        —
      </td>
      <td style={{ width: 95, textAlign: 'center' }}>
        <MomExcelDateCell
          value={createdAt}
          canEdit={true}
          onChange={setCreatedAt}
          title="Tanggal task dibuat (otomatis hari ini). Klik untuk mengubah."
        />
      </td>
      <td>
        <input
          type="text"
          className="mom-excel-input"
          placeholder={`＋ Tambah action item baru untuk ${customerName}... (Tekan Enter untuk simpan)`}
          value={desc}
          onChange={(e) => setDesc(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              submit()
            }
          }}
          style={{ background: 'var(--panel)', border: '1px solid var(--border)' }}
        />
      </td>
      <td style={{ width: '1%', whiteSpace: 'nowrap' }}>
        <MomExcelPicCell
          pics={pic}
          onChange={setPic}
          employees={employees}
          canEdit={true}
        />
      </td>
      <td style={{ width: 110, whiteSpace: 'nowrap' }}>
        <input
          type="date"
          className="mom-excel-input"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          style={{ background: 'var(--panel)', border: '1px solid var(--border)', fontSize: 11 }}
        />
      </td>
      <td style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 10.5, width: 80, whiteSpace: 'nowrap' }}>
        Otomatis
      </td>
      <td style={{ textAlign: 'center', width: 80, whiteSpace: 'nowrap' }}>
        <button
          type="button"
          className="btn small primary"
          onClick={submit}
          style={{ fontSize: 10.5, height: 24, padding: '2px 8px' }}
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
  today,
  onAdd,
}: {
  customerId?: string
  moms: MOMRecord[]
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
    const targetMomId = moms.length > 0 ? moms[0].id : newId()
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
function MomRecordModal({ mom, onClose }: { mom: MOMRecord | null; onClose: () => void }) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()

  const [date, setDate] = useState(mom?.date ?? today)
  const [title, setTitle] = useState(mom?.title ?? '')
  const [discussion, setDiscussion] = useState(mom?.discussion ?? '')
  const [err, setErr] = useState('')

  function save() {
    if (!canEdit) return
    if (!title.trim()) return setErr('Judul sesi rapat / nama customer wajib diisi')
    if (!date) return setErr('Tanggal rapat wajib diisi')

    const targetId = mom?.id ?? newId()

    upsert<MOMRecord>('moms', {
      id: targetId,
      date,
      title: title.trim(),
      participants: mom?.participants ?? '',
      discussion: discussion.trim(),
    })

    notify(mom ? 'Catatan rapat berhasil diperbarui!' : 'Sesi rapat baru berhasil dibuat!')
    onClose()
  }

  function delMom() {
    if (!canEdit || !mom) return
    // Hapus MOM + seluruh action item-nya dalam SATU persist atomik.
    // Kalau dipanggil terpisah, dua push cloud async berjalan bersamaan dan snapshot
    // yang menang bisa masih berisi MOM lama -> MOM muncul kembali setelah sync.
    const actionIds = db.momActions.filter((a) => a.momId === mom.id).map((a) => a.id)
    removeFromTwoTables('moms', [mom.id], 'momActions', actionIds)
    notify('Sesi rapat berhasil dihapus')
    onClose()
  }

  return (
    <Modal
      title={mom ? '✎ Edit Sesi Rapat' : '＋ Catat Sesi Rapat Baru'}
      onClose={onClose}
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
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700 }}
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
          <div style={{ flex: '1 1 65%' }}>
            <Field label="Judul Sesi Rapat / Customer">
              <input
                className="input"
                list="mom-customer-datalist"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Pilih atau ketik Nama Customer / Judul Rapat..."
                autoFocus
              />
              <datalist id="mom-customer-datalist">
                {db.customers.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.code ? `[${c.code}] ${c.name}` : c.name}
                  </option>
                ))}
              </datalist>
            </Field>
          </div>

          <div style={{ flex: '0 0 170px' }}>
            <Field label="Tanggal Rapat">
              <DatePicker value={date} onChange={setDate} required />
            </Field>
          </div>
        </div>

        <Field label="Ringkasan Notulen / Pembahasan">
          <textarea
            className="textarea"
            rows={4}
            value={discussion}
            onChange={(e) => setDiscussion(e.target.value)}
            placeholder="Catat poin penting, kesepakatan, kendala lapangan..."
          />
        </Field>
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