import { useMemo, useState, useRef } from 'react'
import { useApp } from '../useApp'
import {
  getReminders,
  formatWhatsAppMessage,
  formatMOMWhatsAppMessage,
  formatMechanicDispatchWhatsAppMessage,
  formatWarrantyWhatsAppMessage,
  findEmployeeByPicName,
  cleanWhatsAppNumber,
  getEmployeeShortName,
  getPicDisplayName,
  type ReminderCategory,
  type ReminderItem,
  type MOMReminderItem,
  type WarrantyReminderItem,
} from '../reminders'
import { fmt, todayISO, addDays, diffDays } from '../dates'
import { newId, upsert } from '../db'
import { notify, copyText } from '../export'
import { Modal } from './Modal'
import { Badge } from './Badge'
import { IconSend, IconCheckCircle, IconWrench } from './Icons'
import { PaginationBar } from './PaginationBar'
import { useIsMobile } from '../utils/useIsMobile'
import { PlanServiceModal } from '../pages/PlansModal'
import { MOMFollowUpModal } from './MOMFollowUpModal'
import type { ServicePlan, MOMAction, Mechanic } from '../types'
import { cleanZoneName } from '../rules'

export type ReminderTab = 'mom' | 'overdue' | 'upcoming_7d' | 'upcoming_30d' | 'end_warranty'

interface Props {
  onClose: () => void
  initialCategory?: ReminderTab | ReminderCategory | 'all'
  onOpenWaBot?: () => void
}

export function ReminderModal({ onClose, initialCategory = 'all', onOpenWaBot }: Props) {
  const isMobile = useIsMobile(768)
  const { db } = useApp()
  const today = todayISO()
  const reminders = useMemo(() => getReminders(db, today), [db, today])

  const [activeTab, setActiveTab] = useState<ReminderTab>(() => {
    if (initialCategory && initialCategory !== 'all' && (initialCategory as string) !== 'today') {
      return initialCategory as ReminderTab
    }
    if (reminders.overdue.length > 0) return 'overdue'
    if (reminders.upcoming7d.length > 0) return 'upcoming_7d'
    if (reminders.upcoming30d.length > 0) return 'upcoming_30d'
    if (reminders.endWarrantyCount > 0) return 'end_warranty'
    if (reminders.momCount > 0) return 'mom'
    return 'overdue'
  })

  const [search, setSearch] = useState('')
  const [editPlan, setEditPlan] = useState<ServicePlan | null>(null)
  const [newPlanUnitId, setNewPlanUnitId] = useState<string | null>(null)
  const [followUpAction, setFollowUpAction] = useState<MOMAction | null>(null)

  // Filtered list (Plan Service + MOM Action Items + End Warranty)
  const q = search.trim().toLowerCase()
  const list = useMemo(() => {
    let base: (ReminderItem | MOMReminderItem | WarrantyReminderItem)[] = []

    if (activeTab === 'mom') {
      base = reminders.momAlerts
    } else if (activeTab === 'overdue') {
      base = reminders.overdue
    } else if (activeTab === 'upcoming_7d') {
      base = reminders.upcoming7d
    } else if (activeTab === 'upcoming_30d') {
      base = reminders.upcoming30d
    } else if (activeTab === 'end_warranty') {
      base = reminders.endWarrantyAlerts
    } else {
      base = reminders.momAlerts
    }

    if (!q) return base

    return base.filter((item) => {
      if (item.type === 'mom') {
        const desc = item.action.description.toLowerCase()
        const momTitle = item.mom?.title?.toLowerCase() ?? ''
        const pics = (item.action.pic ?? []).join(' ').toLowerCase()
        const note = item.alertNote?.toLowerCase() ?? ''
        return desc.includes(q) || momTitle.includes(q) || pics.includes(q) || note.includes(q)
      } else if (item.type === 'warranty') {
        const cust = item.customer?.name.toLowerCase() ?? ''
        const model = item.unit.model.toLowerCase()
        const serial = item.unit.serial.toLowerCase()
        const loc = (item.unit.location ?? '').toLowerCase()
        return cust.includes(q) || model.includes(q) || serial.includes(q) || loc.includes(q)
      } else {
        const cust = item.customer?.name.toLowerCase() ?? ''
        const model = item.unit?.model.toLowerCase() ?? ''
        const serial = item.unit?.serial.toLowerCase() ?? ''
        const job = item.plan.job.toLowerCase()
        const loc = item.unit?.location?.toLowerCase() ?? ''
        const mechs = item.mechanics.map((m) => m.name.toLowerCase()).join(' ')
        const planDateFmt = item.plan.plannedDate ? fmt(item.plan.plannedDate).toLowerCase() : ''
        return (
          cust.includes(q) ||
          model.includes(q) ||
          serial.includes(q) ||
          job.includes(q) ||
          loc.includes(q) ||
          mechs.includes(q) ||
          planDateFmt.includes(q) ||
          (item.plan.plannedDate && item.plan.plannedDate.includes(q))
        )
      }
    })
  }, [reminders, activeTab, q])

  // Pagination & Display limit to prevent UI hanging when there are many alerts
  const [page, setPage] = useState<number>(1)
  const [pageSize, setPageSize] = useState<number | 'all'>(15)
  const listContainerRef = useRef<HTMLDivElement>(null)

  const totalPages = pageSize === 'all' ? 1 : Math.max(1, Math.ceil(list.length / pageSize))
  const validPage = Math.min(page, totalPages)

  const displayedList = useMemo(() => {
    if (pageSize === 'all' || isMobile) return list
    const start = (validPage - 1) * pageSize
    return list.slice(start, start + pageSize)
  }, [list, validPage, pageSize, isMobile])

  const handleTabChange = (tab: ReminderTab) => {
    setActiveTab(tab)
    setPage(1)
    listContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleSearchChange = (val: string) => {
    setSearch(val)
    setPage(1)
    listContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handlePageChange = (newPage: number) => {
    setPage(newPage)
    listContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handlePageSizeChange = (newSize: number | 'all') => {
    setPageSize(newSize)
    setPage(1)
    listContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Kirim WhatsApp pengingat End Warranty H-30 ke Customer
  const handleSendWarrantyWhatsApp = (item: WarrantyReminderItem) => {
    const text = formatWarrantyWhatsAppMessage(item, today)
    copyText(text)

    const phone = item.customer?.phone
    const cleanPhone = cleanWhatsAppNumber(phone)

    if (cleanPhone) {
      const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      window.open(waUrl, '_blank')
      notify(`Membuka WhatsApp reminder End Warranty ke ${item.customer?.name ?? 'Customer'} (${phone}). Pesan juga disalin!`)
    } else {
      const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`
      window.open(waUrl, '_blank')
      notify(
        `No HP ${item.customer?.name ?? 'Customer'} belum ada di Master Customer. Membuka WhatsApp (pilih kontak) & teks disalin!`
      )
    }
  }

  // Salin pesan WhatsApp End Warranty
  const handleCopyWarrantyWhatsApp = (item: WarrantyReminderItem) => {
    const text = formatWarrantyWhatsAppMessage(item, today)
    copyText(text, `Pesan reminder End Warranty untuk ${item.unit.model} (SN: ${item.unit.serial}) berhasil disalin!`)
  }

  // Kirim WhatsApp langsung ke nomor Customer dari Master Data
  const handleSendWhatsApp = (item: ReminderItem) => {
    const text = formatWhatsAppMessage(item, today)
    // Selalu salin ke clipboard sebagai backup
    copyText(text)

    const phone = item.customer?.phone
    const cleanPhone = cleanWhatsAppNumber(phone)

    if (cleanPhone) {
      const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      window.open(waUrl, '_blank')
      notify(`Membuka WhatsApp ke ${item.customer?.name ?? 'Customer'} (${phone}). Pesan juga disalin ke clipboard!`)
    } else {
      const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`
      window.open(waUrl, '_blank')
      notify(
        `No HP ${item.customer?.name ?? 'Customer'} belum diisi di Master Customer. Membuka WhatsApp (pilih kontak) & teks disalin!`
      )
    }
  }

  // Kirim WhatsApp untuk follow-up MOM Action Item (ke PIC Karyawan atau Customer)
  const handleSendMOMWhatsApp = (item: MOMReminderItem, targetEmp?: Mechanic) => {
    const emp = targetEmp || (item.picEmployees && item.picEmployees[0]) || (item.action.pic && item.action.pic[0] ? findEmployeeByPicName(item.action.pic[0], db.mechanics) : undefined)
    const phone = emp?.phone || item.customer?.phone
    const cleanPhone = cleanWhatsAppNumber(phone)

    if (!cleanPhone) {
      notify(`Nomor WhatsApp PIC ${emp ? emp.name : (item.action.pic?.[0] || 'Karyawan')} belum terdaftar di Data Karyawan. Pengiriman di-skip!`, 'err')
      return
    }

    const text = formatMOMWhatsAppMessage(item, emp)
    copyText(text)

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
    window.open(waUrl, '_blank')
    notify(`Membuka WhatsApp ke PIC ${emp ? emp.name : 'PIC'} (${phone}). Pesan juga disalin!`)
  }

  // Kirim WhatsApp briefing penugasan servis ke Mekanik / Karyawan
  const handleSendMechanicWhatsApp = (item: ReminderItem, mechanic: Mechanic) => {
    const text = formatMechanicDispatchWhatsAppMessage(item, mechanic, today)
    copyText(text)

    const cleanPhone = cleanWhatsAppNumber(mechanic.phone)

    if (cleanPhone) {
      const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`
      window.open(waUrl, '_blank')
      notify(`Membuka WhatsApp penugasan ke ${mechanic.name} (${mechanic.phone}). Pesan disalin ke clipboard!`)
    } else {
      const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`
      window.open(waUrl, '_blank')
      notify(`No HP ${mechanic.name} belum terdaftar di Data Karyawan. Membuka WhatsApp (pilih kontak)...`)
    }
  }

  // Single item WhatsApp copy only
  const handleCopyWhatsApp = (item: ReminderItem) => {
    const text = formatWhatsAppMessage(item, today)
    copyText(text, `Pesan reminder WhatsApp untuk ${item.unit?.model ?? 'unit'} berhasil disalin!`)
  }

  // Broadcast all filtered plan items
  const handleBroadcastAll = () => {
    const planItems = list.filter((it): it is ReminderItem => it.type === 'plan')
    if (planItems.length === 0) {
      notify('Tidak ada jadwal servis untuk disalin ke WhatsApp', 'err')
      return
    }
    const fullText = planItems.map((item, idx) => `=== REMINDER #${idx + 1} ===\n` + formatWhatsAppMessage(item, today)).join('\n\n' + '─'.repeat(30) + '\n\n')
    copyText(fullText, `Semua ${planItems.length} pesan reminder WhatsApp berhasil disalin!`)
  }

  // Mark plan done directly with checkmark (otomatis hilang dari alert)
  const handleMarkPlanDone = (item: ReminderItem) => {
    if (confirm(`Tandai pekerjaan ${item.plan.job} unit ${item.unit?.model ?? ''} (SN: ${item.unit?.serial ?? ''}) sebagai SELESAI (Done)?`)) {
      upsert<ServicePlan>('servicePlans', {
        ...item.plan,
        status: 'done',
        updatedAt: new Date().toISOString(),
      })
      notify(`Pekerjaan ${item.plan.job} berhasil ditandai selesai!`)
    }
  }

  // Mark MOM Action item done directly with checkmark (otomatis hilang dari alert)
  const handleMarkMomDone = (item: MOMReminderItem) => {
    upsert<MOMAction>('momActions', {
      ...item.action,
      status: 'done',
    })
    notify(`Action item "${item.action.description}" berhasil diselesaikan &amp; dihapus dari alert!`)
  }

  // Instant create follow-up sub-action
  const handleCreateSubAction = (action: MOMAction) => {
    const newActId = newId()
    const nextAlert = addDays(today, 3)
    const nextDue = action.dueDate ? addDays(action.dueDate, 7) : addDays(today, 7)

    upsert<MOMAction>('momActions', {
      id: newActId,
      momId: action.momId,
      customerId: action.customerId,
      job: action.job,
      description: `[Lanjutan] ${action.description}`,
      pic: action.pic,
      dueDate: nextDue,
      alertDate: nextAlert,
      status: 'open',
      hidden: false,
    })

    // Mark current action as done
    upsert<MOMAction>('momActions', {
      ...action,
      status: 'done',
    })

    notify(`Action item lanjutan baru berhasil dibuat! Alert diset ke ${fmt(nextAlert)}.`)
  }

  return (
    <>
      <Modal
        title={isMobile ? `🔔 Pusat Alert & Pengingat (${reminders.totalCount})` : `🔔 Pusat Alert & Pengingat Due Date (${reminders.totalCount} Pendingan)`}
        onClose={onClose}
        width="min(940px, calc(100vw - 32px))"
        height="min(880px, calc(100vh - 40px))"
        footer={
          <>
            {!isMobile && (
              <button
                className="btn small ghost desktop-only"
                onClick={handleBroadcastAll}
                title={activeTab === 'end_warranty' ? 'Salin seluruh reminder masa garansi ke WhatsApp broadcast' : 'Salin seluruh reminder servis ke WhatsApp broadcast'}
              >
                <IconSend size={15} />
                <span>{activeTab === 'end_warranty' ? 'Salin Reminder Garansi WA' : 'Salin Reminder Servis WA'}</span>
              </button>
            )}
            <span className="grow" />
            <button
              className={`btn primary ${isMobile ? 'small' : ''}`}
              onClick={onClose}
              style={isMobile ? { padding: '4px 14px', fontSize: 12, height: 30 } : undefined}
            >
              Tutup
            </button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, height: '100%' }}>

          {/* Categorized Tabs */}
          <div className="seg" style={{ display: 'flex', gap: 4, flexWrap: 'wrap', flexShrink: 0 }}>
            <button
              className={activeTab === 'overdue' ? 'on' : ''}
              onClick={() => handleTabChange('overdue')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: isMobile ? 4 : 6, padding: isMobile ? '6px 8px' : undefined }}
              title="Service Overdue"
            >
              <span>🚨</span>
              {!isMobile && <span>Service Overdue</span>}
              <span className="count-pill" style={{ background: activeTab === 'overdue' ? 'rgba(255,255,255,0.3)' : 'var(--danger-soft)', color: activeTab === 'overdue' ? '#fff' : 'var(--danger)' }}>
                {reminders.overdue.length}
              </span>
            </button>

            <button
              className={activeTab === 'upcoming_7d' ? 'on' : ''}
              onClick={() => handleTabChange('upcoming_7d')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: isMobile ? 4 : 6, padding: isMobile ? '6px 8px' : undefined }}
              title="Service H-7"
            >
              <span>⏰</span>
              {!isMobile && <span>Service H-7</span>}
              <span className="count-pill" style={{ background: activeTab === 'upcoming_7d' ? 'rgba(255,255,255,0.3)' : 'var(--warn-soft)', color: activeTab === 'upcoming_7d' ? '#fff' : 'var(--warn)' }}>
                {reminders.upcoming7d.length}
              </span>
            </button>

            <button
              className={activeTab === 'upcoming_30d' ? 'on' : ''}
              onClick={() => handleTabChange('upcoming_30d')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: isMobile ? 4 : 6, padding: isMobile ? '6px 8px' : undefined }}
              title="Service H-30"
            >
              <span>📅</span>
              {!isMobile && <span>Service H-30</span>}
              <span className="count-pill" style={{ background: activeTab === 'upcoming_30d' ? 'rgba(255,255,255,0.3)' : 'var(--info-soft, rgba(6, 182, 212, 0.15))', color: activeTab === 'upcoming_30d' ? '#fff' : 'var(--info, #0891b2)' }}>
                {reminders.upcoming30d.length}
              </span>
            </button>

            <button
              className={activeTab === 'end_warranty' ? 'on' : ''}
              onClick={() => handleTabChange('end_warranty')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: isMobile ? 4 : 6, padding: isMobile ? '6px 8px' : undefined }}
              title="End Warranty"
            >
              <span>🛡️</span>
              {!isMobile && <span>End Warranty</span>}
              <span
                className="count-pill"
                style={{
                  background: activeTab === 'end_warranty' ? 'rgba(255,255,255,0.3)' : 'rgba(234, 88, 12, 0.15)',
                  color: activeTab === 'end_warranty' ? '#fff' : '#ea580c',
                }}
              >
                {reminders.endWarrantyCount}
              </span>
            </button>

            <button
              className={activeTab === 'mom' ? 'on' : ''}
              onClick={() => handleTabChange('mom')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: isMobile ? 4 : 6, padding: isMobile ? '6px 8px' : undefined }}
              title="Follow up MOM"
            >
              <span>📋</span>
              {!isMobile && <span>Follow up MOM</span>}
              <span className="count-pill" style={{ background: activeTab === 'mom' ? 'rgba(255,255,255,0.3)' : 'var(--accent-soft)', color: activeTab === 'mom' ? '#fff' : 'var(--accent)' }}>
                {reminders.momCount}
              </span>
            </button>
          </div>

          {/* Quick Search */}
          <div className="search" style={{ width: '100%', flexShrink: 0 }}>
            <span className="mag">🔍</span>
            <input
              className="input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari deskripsi task MOM, PIC, customer, model unit, SN, job, atau mekanik..."
            />
          </div>

          {/* List of Reminder & Alert Cards */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 4 }}>
            {list.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 16px', background: 'var(--panel-2)', borderRadius: 12 }}>
                <div style={{ fontSize: 36, marginBottom: 8 }}>🎉</div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Tidak ada alert atau pendingan dalam kategori ini.</div>
                <div className="small faint" style={{ marginTop: 4 }}>Semua pekerjaan telah selesai dicentang atau telah dijadwalkan ulang.</div>
              </div>
            ) : (
              list.map((item) => {
                // TAMPILAN 1: MOM ACTION ITEM ALERT
                if (item.type === 'mom') {
                  const toneColor = item.urgencyTone === 'red' ? 'var(--danger, #ef4444)' : item.urgencyTone === 'blue' ? 'var(--accent, #2563eb)' : 'var(--amber, #f59e0b)'
                  const bgTone = item.urgencyTone === 'red' ? 'var(--danger-soft, rgba(239, 68, 68, 0.12))' : item.urgencyTone === 'blue' ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'var(--amber-soft, rgba(245, 158, 11, 0.12))'
                  const logs = item.action.progressLogs || []
                  const lastLog = logs.length > 0 ? logs[logs.length - 1] : null

                  return (
                    <div
                      key={`mom_${item.id}`}
                      className="reminder-card"
                      style={{
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                        borderLeft: `4px solid ${toneColor}`,
                        borderRadius: 10,
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        boxShadow: 'var(--shadow)',
                      }}
                    >
                      {/* Header bar */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: bgTone,
                              color: toneColor,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <span>⏰</span>
                            <span>{item.urgencyLabel}</span>
                          </span>
                          <span className="badge slate" style={{ fontWeight: 700, fontSize: 11 }}>
                            📋 MOM Action Item
                          </span>
                        </div>

                        {item.dueDate && (
                          <span className="small faint" style={{ fontWeight: 600 }}>
                            Due: <b>{fmt(item.dueDate)}</b>
                          </span>
                        )}
                      </div>

                      {/* Content & Details */}
                      <div>
                        <div style={{ fontWeight: 750, fontSize: 13.5, color: 'var(--text)', marginBottom: 4 }}>
                          {item.action.description}
                        </div>
                        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12 }} className="faint">
                          <span>📋 Rapat: <b>{item.mom?.title ?? 'MOM'}</b></span>
                          {item.customer && (
                            <span>
                              🏢 Customer: <b>{item.customer.name}</b>
                              {item.customer.phone && (
                                <span style={{ marginLeft: 6, fontSize: 11.5, color: '#16a34a', fontWeight: 650 }}>
                                  📱 {item.customer.phone}
                                </span>
                              )}
                            </span>
                          )}
                          {item.action.pic && item.action.pic.length > 0 && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>👤 PIC:</span>
                              {item.action.pic.map((pName) => {
                                const emp = findEmployeeByPicName(pName, db.mechanics)
                                return (
                                  <span
                                    key={pName}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 3,
                                      background: 'var(--panel-2, rgba(255,255,255,0.06))',
                                      padding: '1px 6px',
                                      borderRadius: 4,
                                      border: '1px solid var(--border)',
                                    }}
                                  >
                                    <b>{emp ? getEmployeeShortName(emp.name) : pName}</b>
                                    {emp?.role && <span style={{ color: 'var(--muted)', fontSize: 10.5 }}>({emp.role})</span>}
                                    {emp?.phone && (
                                      <a
                                        href={`https://wa.me/${cleanWhatsAppNumber(emp.phone)}?text=${encodeURIComponent(formatMOMWhatsAppMessage(item, emp))}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        title={`WhatsApp PIC ${emp.name}: ${emp.phone}`}
                                        style={{ color: '#16a34a', textDecoration: 'none', marginLeft: 2, display: 'inline-flex', alignItems: 'center', gap: 2 }}
                                      >
                                        <span>📱</span>
                                        <span style={{ fontSize: 11, fontWeight: 700 }}>{emp.phone}</span>
                                      </a>
                                    )}
                                  </span>
                                )
                              })}
                            </span>
                          )}
                          {item.alertDate && (
                            <span>⏰ Setting Alert: <b>{fmt(item.alertDate)}</b></span>
                          )}
                        </div>

                        {/* Preview Latest Progress Update (if any) */}
                        {lastLog && (
                          <div style={{ marginTop: 6, padding: '6px 10px', background: 'var(--panel-2)', borderRadius: 6, fontSize: 11.5, border: '1px solid var(--border)' }}>
                            <span className="muted" style={{ fontWeight: 700 }}>📜 Update Terkini ({fmt(lastLog.date)}): </span>
                            <span style={{ color: 'var(--text)' }}>{lastLog.note}</span>
                          </div>
                        )}
                      </div>

                      {/* Action buttons */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingTop: 6, borderTop: '1px dashed var(--border)', marginTop: 2, flexWrap: 'wrap' }}>
                        {(() => {
                          const empsWithPhone = (item.action.pic || [])
                            .map((p) => findEmployeeByPicName(p, db.mechanics))
                            .filter((e): e is Mechanic => !!e && !!e.phone)

                          if (empsWithPhone.length > 1) {
                            return (
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                {empsWithPhone.map((emp) => (
                                  <button
                                    key={emp.id}
                                    className="btn small"
                                    onClick={() => handleSendMOMWhatsApp(item, emp)}
                                    title={`Kirim reminder WhatsApp ke PIC ${emp.name} (${emp.phone})`}
                                    style={{
                                      fontSize: 11.5,
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      padding: '3px 8px',
                                      background: 'rgba(37, 211, 102, 0.14)',
                                      color: '#16a34a',
                                      border: '1px solid rgba(22, 163, 74, 0.35)',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <IconSend size={12} />
                                    <span>WA {getEmployeeShortName(emp.name)}</span>
                                  </button>
                                ))}
                              </div>
                            )
                          }

                          const singleEmp = empsWithPhone[0] || (item.action.pic && item.action.pic[0] ? findEmployeeByPicName(item.action.pic[0], db.mechanics) : undefined)

                          return (
                            <button
                              className="btn small"
                              onClick={() => handleSendMOMWhatsApp(item, singleEmp)}
                              title={
                                singleEmp?.phone
                                  ? `Kirim reminder WhatsApp ke PIC ${singleEmp.name} (${singleEmp.phone})`
                                  : item.customer?.phone
                                    ? `Kirim reminder WhatsApp ke Customer ${item.customer.name} (${item.customer.phone})`
                                    : `Buka WhatsApp follow-up MOM`
                              }
                              style={{
                                fontSize: 11.5,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                padding: '3px 9px',
                                background: 'rgba(37, 211, 102, 0.14)',
                                color: '#16a34a',
                                border: '1px solid rgba(22, 163, 74, 0.35)',
                                fontWeight: 700,
                                cursor: 'pointer',
                              }}
                            >
                              <IconSend size={13} />
                              <span>Kirim WA {singleEmp ? getEmployeeShortName(singleEmp.name) : 'PIC'}</span>
                            </button>
                          )
                        })()}

                        <button
                          className="btn small ghost"
                          onClick={() => setFollowUpAction(item.action)}
                          title="Tulis catatan progres terkini & jadwalkan tanggal alert pengingat berikutnya (notif hari ini akan clear)"
                          style={{
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '3px 8px',
                          }}
                        >
                          <span>📝 Update &amp; Lanjutan</span>
                        </button>

                        <button
                          className="btn small ghost"
                          onClick={() => handleCreateSubAction(item.action)}
                          title="Selesaikan item ini dan buat action item lanjutan fase baru secara instan"
                          style={{
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '3px 8px',
                          }}
                        >
                          <span>➕ Buat Lanjutan</span>
                        </button>

                        <button
                          className="btn small"
                          onClick={() => handleMarkMomDone(item)}
                          title="Centang dan tandai action item ini selesai dikerjakan (otomatis hilang dari alert)"
                          style={{
                            background: 'var(--good-soft, rgba(22, 163, 74, 0.15))',
                            color: 'var(--good, #16a34a)',
                            fontWeight: 750,
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '3px 10px',
                          }}
                        >
                          <IconCheckCircle size={13} />
                          <span>✓ Centang Selesai</span>
                        </button>
                      </div>
                    </div>
                  )
                }

                // TAMPILAN 3: END WARRANTY (H-30 Sebelum Masa Garansi Habis)
                if (item.type === 'warranty') {
                  const toneColor =
                    item.urgencyTone === 'red'
                      ? 'var(--danger, #ef4444)'
                      : item.urgencyTone === 'amber'
                        ? 'var(--amber, #f59e0b)'
                        : 'var(--accent, #2563eb)'
                  const bgTone =
                    item.urgencyTone === 'red'
                      ? 'var(--danger-soft, rgba(239, 68, 68, 0.12))'
                      : item.urgencyTone === 'amber'
                        ? 'var(--amber-soft, rgba(245, 158, 11, 0.12))'
                        : 'var(--accent-soft, rgba(37, 99, 235, 0.12))'

                  const hasOpenPlans = item.openPlans && item.openPlans.length > 0
                  const isExceeded = Boolean(item.isExceededWarrantyWindow)
                  const isExpired = item.diffDays < 0

                  return (
                    <div
                      key={`warranty_${item.id}`}
                      className="reminder-card"
                      style={{
                        background: 'var(--panel)',
                        border: '1px solid var(--border)',
                        borderLeft: `4px solid ${toneColor}`,
                        borderRadius: 10,
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        boxShadow: 'var(--shadow)',
                      }}
                    >
                      {/* Header bar */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 6,
                              background: bgTone,
                              color: toneColor,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <span>{isExceeded ? '⚠️' : isExpired ? '🚨' : '🛡️'}</span>
                            <span>{item.urgencyLabel}</span>
                          </span>
                          <span
                            className={`badge ${isExceeded || isExpired ? 'red' : 'amber'}`}
                            style={{ fontWeight: 700, fontSize: 11 }}
                          >
                            {isExceeded
                              ? '⚠️ Plan > End Warranty'
                              : isExpired
                                ? '🚨 Garansi Kadaluarsa'
                                : '🛡️ End Warranty H-30'}
                          </span>
                        </div>

                        <span className="small faint" style={{ fontWeight: 600 }}>
                          Batas Akhir Garansi: <b style={{ color: toneColor }}>{fmt(item.warrantyEndDate)}</b>
                        </span>
                      </div>

                      {/* Content & Unit / Customer details */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '4px 12px', fontSize: 12.5 }}>
                        <div>
                          <span className="muted">Customer: </span>
                          <b style={{ color: 'var(--text)' }}>{item.customer?.name ?? '—'}</b>
                          {item.customer?.contact && (
                            <span style={{ marginLeft: 6, color: 'var(--muted)', fontSize: 11.5 }}>
                              (PIC: <strong style={{ color: 'var(--text)' }}>{item.customer.contact}</strong>)
                            </span>
                          )}
                          {item.customer?.phone ? (
                            <a
                              href={`https://wa.me/${cleanWhatsAppNumber(item.customer.phone)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                marginLeft: 6,
                                fontSize: 11.5,
                                color: '#16a34a',
                                fontWeight: 700,
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 2,
                              }}
                              title={`Chat WhatsApp Customer: ${item.customer.phone}`}
                            >
                              <span>📱</span>
                              <span>{item.customer.phone}</span>
                            </a>
                          ) : (
                            <span style={{ marginLeft: 6, fontSize: 11, color: 'var(--faint)' }}>(No HP: —)</span>
                          )}
                        </div>

                        <div>
                          <span className="muted">Unit: </span>
                          <b style={{ color: 'var(--text)' }}>{item.unit.model}</b>
                          <span className="faint" style={{ fontFamily: 'var(--mono, monospace)', marginLeft: 6 }}>
                            (SN: {item.unit.serial})
                          </span>
                        </div>

                        {item.unit.deliveryDate && (
                          <div>
                            <span className="muted">Delivery Unit: </span>
                            <b style={{ color: 'var(--text)' }}>{fmt(item.unit.deliveryDate)}</b>
                          </div>
                        )}

                        {(() => {
                          const displayLoc = item.customer?.location || cleanZoneName(item.customer?.areaZone || item.unit.areaZone)
                          if (!displayLoc) return null
                          return (
                            <div>
                              <span className="muted">Lokasi: </span>
                              <span className="faint">{displayLoc}</span>
                            </div>
                          )
                        })()}

                        {item.unit.hm != null && (
                          <div>
                            <span className="muted">Hour Meter (HM): </span>
                            <b style={{ color: 'var(--text)' }}>{item.unit.hm.toLocaleString()} hrs</b>
                          </div>
                        )}

                        <div style={{ gridColumn: '1 / -1' }}>
                          <span className="muted">Status Servis: </span>
                          {isExceeded && item.exceededPlans && item.exceededPlans.length > 0 ? (
                            <div
                              style={{
                                marginTop: 6,
                                padding: '8px 12px',
                                borderRadius: 8,
                                background: 'rgba(239, 68, 68, 0.08)',
                                border: '1px solid rgba(239, 68, 68, 0.25)',
                                color: '#b91c1c',
                                fontSize: 12,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 4,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 750 }}>
                                <span>⚠️</span>
                                <span>PERINGATAN KRITIS: Jadwal Servis Melampaui Batas Garansi Prinsipal ({fmt(item.warrantyEndDate)})</span>
                              </div>
                              <div style={{ color: 'var(--text)', fontSize: 11.5, lineHeight: 1.4 }}>
                                Rencana servis berikut berisiko ditolak klaim gratisnya jika tidak segera dimajukan sebelum tanggal akhir garansi:
                              </div>
                              <ul style={{ margin: '3px 0 0 16px', padding: 0, fontSize: 11.5 }}>
                                {item.exceededPlans.map((p) => {
                                  const overDays = p.plannedDate ? diffDays(item.warrantyEndDate, p.plannedDate) : 0
                                  return (
                                    <li key={p.id} style={{ marginBottom: 2 }}>
                                      <b>{p.job}</b>: Rencana <b>{fmt(p.plannedDate)}</b>{' '}
                                      <span style={{ color: '#ef4444', fontWeight: 700 }}>
                                        ({overDays > 0 ? `Lewat ${overDays} hari dari batas garansi` : 'Melebihi batas garansi'})
                                      </span>
                                    </li>
                                  )
                                })}
                              </ul>
                            </div>
                          ) : isExpired ? (
                            <div
                              style={{
                                marginTop: 6,
                                padding: '6px 10px',
                                borderRadius: 8,
                                background: 'rgba(239, 68, 68, 0.08)',
                                border: '1px solid rgba(239, 68, 68, 0.25)',
                                color: '#b91c1c',
                                fontSize: 12,
                                fontWeight: 650,
                              }}
                            >
                              🚨 Masa garansi unit telah berakhir pada <b>{fmt(item.warrantyEndDate)}</b>, namun masih terdapat {item.openPlans.length} pekerjaan belum selesai ({item.openPlans.map((p) => `${p.job} - ${fmt(p.plannedDate)}`).join(', ')}).
                            </div>
                          ) : hasOpenPlans ? (
                            <span style={{ color: 'var(--warn)', fontWeight: 650, fontSize: 12 }}>
                              ⚠️ Terdapat {item.openPlans.length} plan servis berjalan ({item.openPlans.map((p) => `${p.job} - ${fmt(p.plannedDate)}`).join(', ')})
                            </span>
                          ) : (
                            <span style={{ color: 'var(--accent)', fontWeight: 650, fontSize: 12 }}>
                              💡 Belum ada jadwal servis terdaftar. Disarankan jadwalkan servis free/garansi sebelum masa garansi habis!
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Action buttons */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingTop: 6, borderTop: '1px dashed var(--border)', marginTop: 2, flexWrap: 'wrap' }}>
                        <button
                          className="btn small"
                          onClick={() => handleSendWarrantyWhatsApp(item)}
                          title={`Kirim notifikasi pengingat garansi ke Customer: ${item.customer?.name ?? 'Customer'}`}
                          style={{
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '3px 9px',
                            background: 'rgba(37, 211, 102, 0.14)',
                            color: '#16a34a',
                            border: '1px solid rgba(22, 163, 74, 0.35)',
                            fontWeight: 750,
                            cursor: 'pointer',
                          }}
                        >
                          <IconSend size={13} />
                          <span>WA Customer</span>
                        </button>

                        <button
                          className="btn small ghost"
                          onClick={() => handleCopyWarrantyWhatsApp(item)}
                          title="Salin pesan pengingat garansi ke clipboard"
                          style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 7px' }}
                        >
                          <span>📋 Salin</span>
                        </button>

                        <button
                          className="btn small"
                          onClick={() => setNewPlanUnitId(item.unit.id)}
                          title="Jadwalkan servis baru untuk unit ini sebelum masa garansi habis"
                          style={{
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '3px 9px',
                            background: 'rgba(59, 130, 246, 0.12)',
                            color: 'var(--brand)',
                            border: '1px solid rgba(59, 130, 246, 0.35)',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <IconWrench size={13} />
                          <span>+ Buat Plan Servis</span>
                        </button>
                      </div>
                    </div>
                  )
                }

                // TAMPILAN 2: PLAN SERVICE REMINDER
                const isOverdue = item.category === 'overdue'
                const isToday = item.diffDays === 0
                const isH7 = item.diffDays > 0 && item.diffDays <= 7
                const isH30 = item.category === 'upcoming_30d' || item.diffDays > 7

                const borderTone = isOverdue
                  ? 'var(--danger)'
                  : isToday
                    ? 'var(--accent)'
                    : isH7
                      ? 'var(--warn)'
                      : 'var(--info, #06b6d4)'

                const bgTone = isOverdue
                  ? 'var(--danger-soft)'
                  : isToday
                    ? 'var(--accent-soft)'
                    : isH7
                      ? 'var(--warn-soft)'
                      : 'var(--info-soft, rgba(6, 182, 212, 0.12))'

                return (
                  <div
                    key={`plan_${item.id}`}
                    className="reminder-card"
                    style={{
                      background: 'var(--panel)',
                      border: '1px solid var(--border)',
                      borderLeft: `4px solid ${borderTone}`,
                      borderRadius: 10,
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      boxShadow: 'var(--shadow)',
                      transition: 'transform 0.12s ease',
                    }}
                  >
                    {/* Header bar of reminder item */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 800,
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: bgTone,
                            color: borderTone,
                            letterSpacing: '0.02em',
                          }}
                          title={item.plan.plannedDate ? `Tanggal Rencana: ${fmt(item.plan.plannedDate)}` : undefined}
                        >
                          {item.urgencyLabel}
                          {item.plan.plannedDate ? ` (${fmt(item.plan.plannedDate)})` : ''}
                        </span>
                        <span style={{ fontWeight: 750, fontSize: 13.5, color: 'var(--text)' }}>
                          🚜 {item.plan.job}
                        </span>
                      </div>

                      {/* Part Status Badge */}
                      <Badge
                        tone={
                          item.plan.partStatus === 'ready'
                            ? 'green'
                            : item.plan.partStatus === 'partial'
                              ? 'amber'
                              : item.plan.partStatus === 'by-customer'
                                ? 'blue'
                                : 'red'
                        }
                        dot
                      >
                        {item.plan.partStatus === 'ready'
                          ? 'Part Ready'
                          : item.plan.partStatus === 'partial'
                            ? 'Part Sebagian'
                            : item.plan.partStatus === 'by-customer'
                              ? 'By Customer'
                              : 'Part Belum Ready'}
                      </Badge>
                    </div>

                    {/* Unit & Customer Info */}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '4px 12px', fontSize: 12.5 }}>
                      <div>
                        <span className="muted">Customer: </span>
                        <b style={{ color: 'var(--text)' }}>{item.customer?.name ?? '—'}</b>
                        {item.customer?.contact && (
                          <span style={{ marginLeft: 6, color: 'var(--muted)', fontSize: 11.5 }}>
                            (PIC: <strong style={{ color: 'var(--text)' }}>{item.customer.contact}</strong>)
                          </span>
                        )}
                        {item.customer?.phone ? (
                          <a
                            href={`https://wa.me/${cleanWhatsAppNumber(item.customer.phone)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              marginLeft: 6,
                              fontSize: 11.5,
                              color: '#16a34a',
                              fontWeight: 700,
                              textDecoration: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                            }}
                            title={`No HP dari Data Master Customer: ${item.customer.phone} (klik untuk chat WhatsApp)`}
                          >
                            <span>📱</span>
                            <span>{item.customer.phone}</span>
                          </a>
                        ) : (
                          <span
                            style={{ marginLeft: 6, fontSize: 11, color: 'var(--faint)' }}
                            title="No HP customer belum diisi di Data Master (http://127.0.0.1:5174/master)"
                          >
                            (No HP: —)
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="muted">Unit: </span>
                        <b style={{ color: 'var(--text)' }}>{item.unit?.model ?? '—'}</b>
                        <span className="faint" style={{ fontFamily: 'var(--mono, monospace)', marginLeft: 6 }}>
                          (SN: {item.unit?.serial ?? '—'})
                        </span>
                      </div>
                      {(() => {
                        const displayLoc = item.customer?.location || cleanZoneName(item.customer?.areaZone || item.plan.areaZone || item.unit?.areaZone)
                        if (!displayLoc) return null
                        return (
                          <div style={{ gridColumn: '1 / -1' }}>
                            <span className="muted">Lokasi: </span>
                            <span className="faint">{displayLoc}</span>
                          </div>
                        )
                      })()}
                      <div>
                        <span className="muted">Mekanik / Teknisi: </span>
                        <span>
                          {item.mechanics.length > 0 ? (
                            item.mechanics.map((m, idx) => (
                              <span key={m.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginRight: 8 }}>
                                <b style={{ color: 'var(--text)' }}>{m.name}</b>
                                {m.phone ? (
                                  <a
                                    href={`https://wa.me/${cleanWhatsAppNumber(m.phone)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      fontSize: 11,
                                      color: '#16a34a',
                                      fontWeight: 700,
                                      textDecoration: 'none',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 2,
                                    }}
                                    title={`No HP Karyawan/Mekanik: ${m.phone} (klik untuk chat WA)`}
                                  >
                                    <span>📱</span>
                                    <span>{m.phone}</span>
                                  </a>
                                ) : (
                                  <span style={{ fontSize: 11, color: 'var(--faint)' }}>(No HP: —)</span>
                                )}
                                {idx < item.mechanics.length - 1 && <span className="muted">,</span>}
                              </span>
                            ))
                          ) : (
                            <em className="faint">Belum di-assign</em>
                          )}
                        </span>
                      </div>
                      <div>
                        <span className="muted">Kebutuhan Part: </span>
                        <span>
                          {item.parts.length > 0
                            ? `${item.parts.length} line (${item.parts.reduce((acc, p) => acc + p.qty, 0)} pcs)`
                            : <span className="faint">Standar Kit</span>}
                        </span>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, paddingTop: 6, borderTop: '1px dashed var(--border)', marginTop: 2, flexWrap: 'wrap' }}>
                      {/* WA Customer Button */}
                      <button
                        className="btn small"
                        onClick={() => handleSendWhatsApp(item)}
                        title={
                          item.customer?.phone
                            ? `Kirim reminder WhatsApp langsung ke Customer: ${item.customer.name} (${item.customer.phone})`
                            : `Buka WhatsApp (No HP ${item.customer?.name ?? 'Customer'} belum ada di Master) & salin teks`
                        }
                        style={{
                          fontSize: 11.5,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          padding: '3px 9px',
                          background: 'rgba(37, 211, 102, 0.14)',
                          color: '#16a34a',
                          border: '1px solid rgba(22, 163, 74, 0.35)',
                          fontWeight: 750,
                          cursor: 'pointer',
                        }}
                      >
                        <IconSend size={13} />
                        <span>WA Customer</span>
                      </button>

                      {/* WA Mekanik Button(s) */}
                      {item.mechanics.map((m) => (
                        <button
                          key={m.id}
                          className="btn small"
                          onClick={() => handleSendMechanicWhatsApp(item, m)}
                          title={`Kirim briefing penugasan servis ke ${m.name}${m.phone ? ` (${m.phone})` : ''}`}
                          style={{
                            fontSize: 11.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '3px 9px',
                            background: 'rgba(59, 130, 246, 0.12)',
                            color: 'var(--brand)',
                            border: '1px solid rgba(59, 130, 246, 0.35)',
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <IconSend size={13} />
                          <span>WA {getEmployeeShortName(m.name)}</span>
                        </button>
                      ))}

                      <button
                        className="btn small ghost"
                        onClick={() => handleCopyWhatsApp(item)}
                        title="Salin pesan reminder WhatsApp ke clipboard"
                        style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 7px' }}
                      >
                        <span>📋 Salin</span>
                      </button>

                      <button
                        className="btn small ghost"
                        onClick={() => setEditPlan(item.plan)}
                        title="Buka form edit jadwal plan service"
                        style={{ fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px' }}
                      >
                        <IconWrench size={13} />
                        <span>Detail Plan</span>
                      </button>

                      <button
                        className="btn small"
                        onClick={() => handleMarkPlanDone(item)}
                        title="Centang dan tandai jadwal servis ini telah selesai dikerjakan (otomatis hilang dari alert)"
                        style={{
                          background: 'var(--good-soft, rgba(22, 163, 74, 0.15))',
                          color: 'var(--good, #16a34a)',
                          fontWeight: 750,
                          fontSize: 11.5,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '3px 10px',
                        }}
                      >
                        <IconCheckCircle size={13} />
                        <span>✓ Centang Selesai</span>
                      </button>
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {/* Pagination bar to limit display on desktop, hidden on mobile */}
          {list.length > 0 && !isMobile && (
            <div className="desktop-only" style={{ flexShrink: 0 }}>
              <PaginationBar
                page={validPage}
                pageSize={pageSize}
                totalCount={list.length}
                itemLabel="pendingan"
                subLabel={q ? `(filter: "${search.trim()}")` : ''}
                pageSizeOptions={[10, 15, 25, 50, 'all']}
                onPageChange={handlePageChange}
                onPageSizeChange={handlePageSizeChange}
              />
            </div>
          )}
        </div>
      </Modal>

      {/* Plan Edit Modal */}
      {editPlan && (
        <PlanServiceModal plan={editPlan} onClose={() => setEditPlan(null)} />
      )}

      {/* Create New Plan for Unit Modal (dari End Warranty) */}
      {newPlanUnitId && (
        <PlanServiceModal initialUnitId={newPlanUnitId} onClose={() => setNewPlanUnitId(null)} />
      )}

      {/* MOM Progress & Follow-up Update Modal */}
      {followUpAction && (
        <MOMFollowUpModal action={followUpAction} onClose={() => setFollowUpAction(null)} />
      )}
    </>
  )
}