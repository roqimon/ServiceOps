import { useMemo, useState, useRef, useEffect } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { MOMAction, MOMRecord, Mechanic } from '../types'
import { newId, upsert, remove } from '../db'
import { fmt, todayISO, addDays, currentTimeStr, fmtDateTime, getNextWorkingDay } from '../dates'
import { Badge } from '../ui/Badge'
import { Modal, Field, DatePicker } from '../ui'
import { MOMFollowUpModal } from '../ui/MOMFollowUpModal'
import { TimeInput24 } from '../ui/TimeInput24'
import { notify } from '../export'
import {
  findEmployeeByPicName,
  cleanWhatsAppNumber,
  getEmployeeShortName,
  getPicDisplayName,
} from '../reminders'
import { formatSafeWhatsAppText } from '../waTemplates'

export default function Mom() {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()
  const nowTime = currentTimeStr()
  // Default showDone = false sehingga ketika dicentang otomatis autohide
  const [showDone, setShowDone] = useState(false)
  const [filterCustomer, setFilterCustomer] = useState('all')
  const [filterPic, setFilterPic] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('pic') || 'all'
    }
    return 'all'
  })

  const allPics = useMemo(() => {
    const s = new Set<string>()
    db.momActions.forEach((a) => {
      (a.pic || []).forEach((p) => {
        const clean = p.trim()
        if (clean) s.add(clean)
      })
    })
    return Array.from(s).sort()
  }, [db.momActions])
  const [editMom, setEditMom] = useState<MOMRecord | null>(null)
  const [showMomModal, setShowMomModal] = useState(false)
  const [alertAction, setAlertAction] = useState<MOMAction | null>(null)
  const [followUpAction, setFollowUpAction] = useState<MOMAction | null>(null)

  // Card per meeting, action items menempel di meeting-nya
  const meetings = useMemo(
    () =>
      [...db.moms]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((mom) => {
          const allMomActions = db.momActions.filter(
            (a) =>
              a.momId === mom.id &&
              !a.hidden &&
              (filterCustomer === 'all' ? true : a.customerId === filterCustomer) &&
              (filterPic === 'all' ? true : (a.pic || []).some((p) => p.toLowerCase().includes(filterPic.toLowerCase())))
          )
          const visibleActions = allMomActions
            .filter((a) => showDone || a.status === 'open')
            .sort((a, b) => {
              if (a.status === b.status) return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
              return a.status === 'open' ? -1 : 1
            })
          const openCount = allMomActions.filter((a) => a.status === 'open').length
          const doneCount = allMomActions.filter((a) => a.status === 'done').length

          return {
            mom,
            actions: visibleActions,
            totalActions: allMomActions.length,
            openCount,
            doneCount,
          }
        }),
    [db.moms, db.momActions, showDone, filterCustomer, filterPic],
  )

  const totalOpenCount = db.momActions.filter((a) => !a.hidden && a.status === 'open').length
  const totalDoneCount = db.momActions.filter((a) => !a.hidden && a.status === 'done').length

  /** Update field action langsung dari input inline */
  function upd(a: MOMAction, patch: Partial<MOMAction>) {
    if (!canEdit) return
    upsert<MOMAction>('momActions', { ...a, ...patch })
  }

  function delAct(a: MOMAction) {
    if (!canEdit) return
    if (confirm('Hapus action item ini?')) remove('momActions', a.id)
  }

  function startMeeting() {
    if (!canEdit) return
    setEditMom(null)
    setShowMomModal(true)
  }

  function editMeeting(m: MOMRecord) {
    if (!canEdit) return
    setEditMom(m)
    setShowMomModal(true)
  }

  const handleQuickWhatsAppPIC = (a: MOMAction, emp?: Mechanic) => {
    const targetEmp = emp || (a.pic && a.pic[0] ? findEmployeeByPicName(a.pic[0], db.mechanics) : undefined)
    const shortName = targetEmp
      ? getEmployeeShortName(targetEmp.name)
      : (a.pic && a.pic[0] ? getPicDisplayName(a.pic[0], db.mechanics) : '')
    const greeting = targetEmp
      ? `Halo ${shortName}`
      : 'Halo'
    const targetStr = a.dueDate ? `\n• Target: ${fmt(a.dueDate)}` : ''
    const noteStr = a.alertNote ? `\n• Catatan: ${a.alertNote}` : ''
    const closing = targetEmp
      ? 'Gimana progresnya, aman? Info ya Mas, makasih!'
      : 'Gimana progresnya, aman? Info ya, makasih!'

    const text = formatSafeWhatsAppText(
      `${greeting}\n\n` +
      `Mau follow up task:\n` +
      `• ${a.description || 'Task MOM'}` +
      targetStr +
      noteStr +
      `\n\n${closing}`
    )

    navigator.clipboard?.writeText(text).catch(() => {})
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

  return (
    <div>
      <header className="topbar">
        <h1>MOM <span className="small faint">· continuous meeting log</span></h1>
        <div className="flex">
          {canEdit && <button className="btn primary" onClick={startMeeting}>＋ Continue MOM</button>}
        </div>
      </header>

      <div className="content">
        <div className="toolbar">
          <select className="select" style={{ maxWidth: 260 }} value={filterCustomer} onChange={(e) => setFilterCustomer(e.target.value)}>
            <option value="all">Semua customer</option>
            {db.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="select" style={{ maxWidth: 180 }} value={filterPic} onChange={(e) => setFilterPic(e.target.value)}>
            <option value="all">Semua PIC</option>
            {allPics.map((p) => <option key={p} value={p}>👤 {p}</option>)}
          </select>
          {filterPic !== 'all' && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '2px 8px', background: 'rgba(59, 130, 246, 0.12)', border: '1px solid var(--accent)', borderRadius: 6, fontSize: 11, color: 'var(--accent)', fontWeight: 700 }}>
              <span>PIC: <strong>{filterPic}</strong></span>
              <button type="button" onClick={() => setFilterPic('all')} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--accent)', fontWeight: 900, padding: 0 }} title="Reset filter PIC">✕</button>
            </div>
          )}
          <span className="grow" />
          <span className="muted small">
            <Badge tone="amber">{totalOpenCount} open</Badge>{' '}
            <Badge tone="green">{totalDoneCount} done</Badge>
          </span>
          <label className="flex small" style={{ cursor: 'pointer', userSelect: 'none', gap: '6px' }}>
            <input
              type="checkbox"
              checked={showDone}
              onChange={(e) => setShowDone(e.target.checked)}
              style={{ cursor: 'pointer' }}
            />
            <span>Tampilkan yang sudah selesai ({totalDoneCount})</span>
          </label>
        </div>

        <div className="card panel">
          <div className="mom-card-head">
            <div>
              <div className="mom-card-title">MOM · Continuous Meeting Log</div>
              <div className="mom-card-sub">Meeting baru meneruskan meeting sebelumnya · Checklist action item dengan autohide &amp; alert setting</div>
            </div>
            {canEdit && <button className="btn primary" onClick={startMeeting}>＋ Continue MOM</button>}
          </div>

          <div className="mom-tl">
            {meetings.map(({ mom, actions, openCount, doneCount }) => {
              return (
                <div key={mom.id} className="mom-item panel">
                  <div className="mom-head">
                    <div>
                      <div className="mom-title">{mom.title}</div>
                      <div className="mom-meta">
                        <span>📅 {fmt(mom.date)}</span>
                        <span>👥 {mom.participants}</span>
                        <span>
                          <Badge tone={openCount > 0 ? 'amber' : 'neutral'}>{openCount} open</Badge>
                          {' · '}
                          <Badge tone="green">{doneCount} selesai</Badge>
                        </span>
                      </div>
                    </div>
                    {canEdit && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <button className="icon-btn" title="Edit meeting" onClick={() => editMeeting(mom)}>✎</button>
                        <button
                          className="icon-btn"
                          title="Hapus meeting"
                          style={{ color: 'var(--danger)' }}
                          onClick={() => {
                            if (confirm(`Hapus catatan meeting "${mom.title}" dan seluruh action item di dalamnya?`)) {
                              db.momActions.filter((a) => a.momId === mom.id).forEach((a) => remove('momActions', a.id))
                              remove('moms', mom.id)
                            }
                          }}
                        >
                          🗑️
                        </button>
                      </div>
                    )}
                  </div>

                  {mom.discussion && <div className="mom-desc">{mom.discussion}</div>}

                  <div style={{ marginTop: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                      <div className="small muted font-bold" style={{ fontWeight: 700 }}>
                        Action items ({openCount} aktif)
                      </div>
                      {!showDone && doneCount > 0 && (
                        <button
                          type="button"
                          className="btn small ghost"
                          style={{ fontSize: '10.5px', padding: '1px 6px', height: '22px' }}
                          onClick={() => setShowDone(true)}
                          title="Tampilkan task yang sudah dicentang selesai"
                        >
                          👁️ Lihat {doneCount} task selesai
                        </button>
                      )}
                    </div>

                    {actions.length === 0 && openCount === 0 && doneCount > 0 && !showDone ? (
                      <div style={{ padding: '8px 12px', background: 'var(--panel-2)', borderRadius: '6px', fontSize: '11.5px', color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span>✨ Semua action item pada rapat ini telah selesai ({doneCount} task disembunyikan).</span>
                        <button
                          type="button"
                          className="btn small ghost"
                          style={{ fontSize: '10.5px', padding: '1px 6px' }}
                          onClick={() => setShowDone(true)}
                        >
                          Tampilkan
                        </button>
                      </div>
                    ) : actions.length === 0 && openCount === 0 && doneCount === 0 ? (
                      <div style={{ padding: '6px', fontSize: '11.5px', color: 'var(--muted)' }}>
                        Belum ada action item. Klik "＋ Add action" di bawah untuk menambahkan.
                      </div>
                    ) : null}

                    {actions.map((a) => {
                      const hasAlert = !!a.alertDate
                      const rawAlertDate = a.alertDate ? a.alertDate.split('T')[0] : ''
                      const alertTime = a.alertTime || (a.alertDate && a.alertDate.includes('T') ? a.alertDate.split('T')[1]?.slice(0, 5) : '')
                      const isAlertTriggered =
                        hasAlert &&
                        (rawAlertDate < today || (rawAlertDate === today && (!alertTime || alertTime <= nowTime)))
                      const logs = a.progressLogs || []
                      const lastLog = logs.length > 0 ? logs[logs.length - 1] : null

                      return (
                        <div
                          key={a.id}
                          className="actions-row"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: canEdit ? '26px 1fr 160px 95px 95px 75px 28px 28px' : '26px 1fr 160px 95px 95px',
                            gap: '5px',
                            alignItems: 'center',
                            marginBottom: '6px',
                            opacity: a.status === 'done' ? 0.6 : 1,
                            transition: 'all 0.2s ease',
                          }}
                        >
                          {/* 1. CHECKBOX CEKLIS DENGAN AUTOHIDE */}
                          <label
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: canEdit ? 'pointer' : 'default',
                              width: '26px',
                              height: '26px',
                            }}
                            title={
                              !canEdit
                                ? (a.status === 'done' ? 'Selesai' : 'Open')
                                : (a.status === 'done'
                                    ? 'Status Selesai (Klik untuk kembalikan ke Open)'
                                    : 'Centang untuk tandai Selesai & Autohide')
                            }
                          >
                            <input
                              type="checkbox"
                              className="act-check"
                              checked={a.status === 'done'}
                              disabled={!canEdit}
                              onChange={(e) => {
                                if (!canEdit) return
                                const isDone = e.target.checked
                                upd(a, { status: isDone ? 'done' : 'open' })
                              }}
                              style={{
                                width: '18px',
                                height: '18px',
                                accentColor: 'var(--good)',
                                cursor: canEdit ? 'pointer' : 'default',
                              }}
                            />
                          </label>

                          {/* 2. DESKRIPSI ACTION ITEM & LATEST LOG PREVIEW */}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                            <input
                              className="input wm small"
                              value={a.description}
                              readOnly={!canEdit}
                              onChange={(e) => upd(a, { description: e.target.value })}
                              placeholder="Deskripsi action item..."
                              style={{
                                textDecoration: a.status === 'done' ? 'line-through' : 'none',
                                color: a.status === 'done' ? 'var(--muted)' : 'var(--text)',
                                cursor: canEdit ? 'text' : 'default',
                              }}
                            />
                            {lastLog && (
                              <span className="small faint" style={{ fontSize: 10.5, color: 'var(--muted)', paddingLeft: 4 }}>
                                📜 {fmt(lastLog.date)} {lastLog.time ? `(${lastLog.time})` : ''}: {lastLog.note}
                              </span>
                            )}
                          </div>

                          {/* 3. MULTI PIC SELECT */}
                          <MomMultiPicSelect
                            value={a.pic ?? []}
                            onChange={(pic) => upd(a, { pic })}
                            employees={db.mechanics}
                            canEdit={canEdit}
                            onSendWA={(emp) => handleQuickWhatsAppPIC(a, emp)}
                          />

                          {/* 4. DUE DATE */}
                          <div style={{ pointerEvents: canEdit ? 'auto' : 'none' }}>
                            <DatePicker
                              className="small"
                              inputStyle={{ height: 28, fontSize: 12 }}
                              value={a.dueDate ?? ''}
                              onChange={(val) => upd(a, { dueDate: val || undefined })}
                              title="Target tanggal jatuh tempo (Due Date)"
                              showShortcuts={false}
                            />
                          </div>

                          {/* 5. ALERT SETTING BUTTON (WITH DATE & TIME) */}
                          <button
                            type="button"
                            className={`btn small ${isAlertTriggered ? 'danger' : hasAlert ? 'amber' : 'ghost'}`}
                            disabled={!canEdit}
                            onClick={() => { if (canEdit) setAlertAction(a) }}
                            title={
                              hasAlert
                                ? `Pengingat alert dijadwalkan: ${fmtDateTime(rawAlertDate, alertTime)}${a.alertNote ? ` (${a.alertNote})` : ''}.${canEdit ? ' Klik untuk ubah.' : ''}`
                                : (canEdit ? 'Klik untuk atur tanggal & jam alert pengingat manual' : 'Belum ada alert')
                            }
                            style={{
                              fontSize: 10.5,
                              padding: '2px 4px',
                              height: 28,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                              cursor: canEdit ? 'pointer' : 'default',
                            }}
                          >
                            <span>⏰</span>
                            <span>{hasAlert ? (isAlertTriggered ? `Alert!` : fmtDateTime(rawAlertDate, alertTime)) : (canEdit ? '+ Alert' : '—')}</span>
                          </button>

                          {/* 6, 7, 8: EDIT / UPDATE / DELETE (HANYA UNTUK EDITOR) */}
                          {canEdit && (
                            <>
                              {/* 6. UPDATE PROGRESS BUTTON */}
                              <button
                                type="button"
                                className="btn small ghost"
                                onClick={() => setFollowUpAction(a)}
                                title="Catat progres terkini & jadwalkan ulang alert lanjutan"
                                style={{
                                  fontSize: 10.5,
                                  padding: '2px 4px',
                                  height: 28,
                                  whiteSpace: 'nowrap',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 2,
                                }}
                              >
                                <span>📝</span>
                                <span>Update</span>
                              </button>

                              {/* 7. CREATE FOLLOW-UP ACTION BUTTON */}
                              <button
                                type="button"
                                className="icon-btn"
                                style={{
                                  width: 28,
                                  height: 28,
                                  display: 'grid',
                                  placeItems: 'center',
                                  border: '1px solid var(--border)',
                                  borderRadius: 6,
                                }}
                                title="Selesaikan item ini dan buat action item lanjutan fase berikutnya"
                                onClick={() => {
                                  const newActId = newId()
                                  const nextAlert = addDays(today, 3)
                                  const nextDue = a.dueDate ? addDays(a.dueDate, 7) : addDays(today, 7)
                                  upsert<MOMAction>('momActions', {
                                    id: newActId,
                                    momId: a.momId,
                                    customerId: a.customerId,
                                    job: a.job,
                                    description: `[Lanjutan] ${a.description}`,
                                    pic: a.pic,
                                    dueDate: nextDue,
                                    alertDate: nextAlert,
                                    alertTime: a.alertTime || currentTimeStr(),
                                    status: 'open',
                                    hidden: false,
                                  })
                                  upsert<MOMAction>('momActions', { ...a, status: 'done' })
                                  notify(`Action item lanjutan baru berhasil dibuat!`)
                                }}
                              >
                                ➕
                              </button>

                              {/* 8. DELETE BUTTON */}
                              <button
                                className="icon-btn"
                                style={{
                                  width: 28,
                                  height: 28,
                                  display: 'grid',
                                  placeItems: 'center',
                                  border: '1px solid var(--border)',
                                  borderRadius: 6,
                                }}
                                title="Hapus action item"
                                onClick={() => delAct(a)}
                              >
                                ×
                              </button>
                            </>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {canEdit && <button className="btn small mt" onClick={() => addAction(mom.id)}>＋ Add action</button>}
                </div>
              )
            })}
            {meetings.length === 0 && <div className="empty">Belum ada meeting. Buat MOM pertama lewat ＋ Continue MOM.</div>}
          </div>
        </div>
      </div>

      {showMomModal && <MomRecordModal mom={editMom} onClose={() => setShowMomModal(false)} />}
      {alertAction && <MomAlertModal action={alertAction} onClose={() => setAlertAction(null)} />}
      {followUpAction && <MOMFollowUpModal action={followUpAction} onClose={() => setFollowUpAction(null)} />}
    </div>
  )

  function addAction(momId: string) {
    if (!canEdit) return
    const m = db.moms.find((x) => x.id === momId)
    if (!m) return
    const defaultAlertDate = getNextWorkingDay(today)
    upsert<MOMAction>('momActions', {
      id: newId(),
      momId,
      description: 'Action item baru',
      pic: ['Rohim'],
      alertDate: defaultAlertDate,
      alertTime: '08:00',
      status: 'open',
      hidden: false,
    })
  }
}

// ---------------------------------------------------------------- Modal Setting Alert MOM
function MomAlertModal({
  action,
  onClose,
}: {
  action: MOMAction
  onClose: () => void
}) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()
  const mom = db.moms.find((m) => m.id === action.momId)

  // Default: hari kerja berikutnya (Senin-Jumat) jam 08:00 jika belum diset
  const defaultNextWorkday = getNextWorkingDay(today)
  const [alertDate, setAlertDate] = useState(action.alertDate ? action.alertDate.split('T')[0] : defaultNextWorkday)
  const [alertTime, setAlertTime] = useState(
    action.alertTime || (action.alertDate && action.alertDate.includes('T') ? action.alertDate.split('T')[1]?.slice(0, 5) : '08:00')
  )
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

  const handleRemoveAlert = () => {
    if (!canEdit) return
    upsert<MOMAction>('momActions', {
      ...action,
      alertDate: undefined,
      alertTime: undefined,
      alertNote: undefined,
    })
    onClose()
  }

  const setPreset = (daysBeforeDue: number) => {
    if (action.dueDate) {
      setAlertDate(addDays(action.dueDate, -daysBeforeDue))
    } else {
      setAlertDate(today)
    }
    // Pertahankan jam sekarang
    setAlertTime(currentTimeStr())
  }

  return (
    <Modal
      title="⏰ Atur Pengingat Alert Action Item"
      onClose={onClose}
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat (Pengingat alert hanya bisa diubah di Mode Editor)</span>
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>Tutup</button>
          </>
        ) : (
          <>
            {action.alertDate && (
              <button className="btn danger ghost" onClick={handleRemoveAlert}>
                Hapus Alert
              </button>
            )}
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>Batal</button>
            <button className="btn primary" onClick={handleSave}>Simpan Pengingat</button>
          </>
        )
      }
    >
      {err && <div className="badge red mb">{err}</div>}

      <div style={{ background: 'var(--panel-2)', padding: '12px 14px', borderRadius: 8, marginBottom: 14 }}>
        <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text)' }}>
          {action.description || 'Action Item'}
        </div>
        <div className="small faint" style={{ marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <span>📋 Rapat: {mom?.title || 'MOM'}</span>
          <span>📅 Due Date: {action.dueDate ? fmt(action.dueDate) : 'Belum ditentukan'}</span>
          {action.pic && action.pic.length > 0 && (
            <span>
              👤 PIC:{' '}
              {action.pic.map((p, idx) => {
                const emp = findEmployeeByPicName(p, db.mechanics)
                return (
                  <span key={idx} style={{ marginRight: 6 }}>
                    <b>{emp ? emp.name : p}</b>
                    {emp?.role && <span className="muted"> ({emp.role})</span>}
                    {emp?.phone && (
                      <a
                        href={`https://wa.me/${cleanWhatsAppNumber(emp.phone)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ marginLeft: 4, color: '#16a34a', textDecoration: 'none', fontWeight: 700 }}
                        title={`Hubungi WhatsApp PIC: ${emp.phone}`}
                      >
                        📱 {emp.phone}
                      </a>
                    )}
                  </span>
                )
              })}
            </span>
          )}
        </div>
      </div>

      <div style={{ marginBottom: 14 }}>
        <label className="label" style={{ fontWeight: 700, marginBottom: 6, display: 'block' }}>
          Pilihan Cepat Waktu Pengingat:
        </label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              setAlertDate(getNextWorkingDay(today))
              setAlertTime('08:00')
            }}
          >
            Besok Pagi Hari Kerja ({fmt(getNextWorkingDay(today))} 08:00)
          </button>
          <button
            type="button"
            className="btn small ghost"
            onClick={() => {
              setAlertDate(today)
              setAlertTime(currentTimeStr())
            }}
          >
            Hari Ini Jam Sekarang ({fmt(today)} {currentTimeStr()})
          </button>
          {action.dueDate && (
            <>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setPreset(1)}
              >
                1 Hari Sebelum Due ({fmt(addDays(action.dueDate, -1))})
              </button>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => setPreset(3)}
              >
                3 Hari Sebelum Due ({fmt(addDays(action.dueDate, -3))})
              </button>
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  setAlertDate(action.dueDate!)
                  setAlertTime(currentTimeStr())
                }}
              >
                Saat Due Date ({fmt(action.dueDate)})
              </button>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <Field label="Tanggal Alert Pengingat">
          <DatePicker
            value={alertDate}
            onChange={setAlertDate}
          />
        </Field>

        <TimeInput24
          label="Jam Pengingat (Format 24 Jam)"
          value={alertTime}
          onChange={setAlertTime}
        />
      </div>

      <Field label="Catatan Khusus Pengingat (Opsional)">
        <input
          className="input"
          placeholder="mis. Follow up ke PIC atau siapkan dokumen pendukung..."
          value={alertNote}
          onChange={(e) => setAlertNote(e.target.value)}
        />
      </Field>
    </Modal>
  )
}

function MomRecordModal({ mom, onClose }: { mom: MOMRecord | null; onClose: () => void }) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const [date, setDate] = useState(mom?.date ?? todayISO())
  const [title, setTitle] = useState(mom?.title ?? `Rapat Service #${db.moms.length + 14}`)
  const [participants, setParticipants] = useState(mom?.participants ?? '')
  const [discussion, setDiscussion] = useState(mom?.discussion ?? '')
  const [err, setErr] = useState('')

  function save() {
    if (!canEdit) return
    if (!title.trim()) return setErr('Judul meeting wajib diisi')
    if (!date) return setErr('Tanggal meeting wajib diisi')
    upsert<MOMRecord>('moms', {
      id: mom?.id ?? newId(),
      date,
      title: title.trim(),
      participants: participants.trim(),
      discussion: discussion.trim(),
    })
    onClose()
  }

  function deleteMom() {
    if (!canEdit) return
    if (!mom) return
    if (confirm(`Hapus catatan meeting "${mom.title}" dan seluruh action item di dalamnya?`)) {
      const related = db.momActions.filter((a) => a.momId === mom.id)
      related.forEach((a) => remove('momActions', a.id))
      remove('moms', mom.id)
      onClose()
    }
  }

  return (
    <Modal
      title={mom ? 'Edit Meeting' : 'Meeting Baru'}
      onClose={onClose}
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat (Catatan meeting hanya bisa diedit di Mode Editor)</span>
            <span className="grow" />
            <button className="btn" onClick={onClose}>Tutup</button>
          </>
        ) : (
          <>
            {mom && (
              <button
                type="button"
                className="btn"
                style={{
                  color: 'var(--danger)',
                  borderColor: 'var(--danger-border)',
                  background: 'var(--danger-soft)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
                onClick={deleteMom}
                title="Hapus meeting ini secara permanen"
              >
                <span>🗑️</span> Hapus Meeting
              </button>
            )}
            <span className="grow" />
            <button className="btn" onClick={onClose}>Batal</button>
            <button className="btn primary" onClick={save}>Simpan</button>
          </>
        )
      }
    >
      {err && <div className="badge red mb">{err}</div>}
      <div className="field-row">
        <Field label="Tanggal">
          <DatePicker value={date} onChange={setDate} required />
        </Field>
        <Field label="Judul">
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="cth: Rapat Mingguan Service" />
        </Field>
      </div>
      <Field label="Partisipan">
        <input
          className="input"
          list="mom-participants-datalist"
          value={participants}
          onChange={(e) => setParticipants(e.target.value)}
          placeholder="cth: Wira, Rohim, Budi (atau klik nama karyawan di bawah)"
        />
        <datalist id="mom-participants-datalist">
          {[...db.mechanics]
            .sort((a, b) =>
              getEmployeeShortName(a.name).localeCompare(getEmployeeShortName(b.name), 'id', { sensitivity: 'base' })
            )
            .map((m) => (
              <option key={m.id} value={getEmployeeShortName(m.name)} />
            ))}
        </datalist>
      </Field>

      {/* Quick Select & Toggle Employee Badges (A-Z, Nama saja) */}
      <div style={{ marginTop: -6, marginBottom: 12 }}>
        <div className="small faint" style={{ marginBottom: 5, fontSize: 11, fontWeight: 650 }}>
          👥 Klik nama karyawan untuk tambah / hapus dari partisipan (A–Z):
        </div>
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 4,
            maxHeight: 110,
            overflowY: 'auto',
            padding: '6px 8px',
            background: 'var(--panel-2)',
            borderRadius: 6,
            border: '1px solid var(--border)',
          }}
        >
          {[...db.mechanics]
            .sort((a, b) =>
              getEmployeeShortName(a.name).localeCompare(getEmployeeShortName(b.name), 'id', { sensitivity: 'base' })
            )
            .map((emp) => {
              const shortName = getEmployeeShortName(emp.name)
              const isSelected =
                participants.toLowerCase().includes(shortName.toLowerCase()) ||
                participants.toLowerCase().includes(emp.name.toLowerCase())
              return (
                <button
                  key={emp.id}
                  type="button"
                  className="btn small"
                  onClick={() => {
                    if (isSelected) {
                      const regex = new RegExp(`(^|[,·]\\s*)(${shortName}|${emp.name})([,·]\\s*|$)`, 'gi')
                      const cleaned = participants.replace(regex, '$1').replace(/^[,·\s]+|[,·\s]+$/g, '').trim()
                      setParticipants(cleaned)
                    } else {
                      setParticipants((prev) => (prev.trim() ? `${prev.trim()}, ${shortName}` : shortName))
                    }
                  }}
                  style={{
                    fontSize: 11,
                    padding: '2px 8px',
                    borderRadius: 14,
                    background: isSelected ? 'var(--brand)' : 'var(--panel)',
                    color: isSelected ? '#fff' : 'var(--text)',
                    border: isSelected ? '1px solid var(--brand)' : '1px solid var(--border)',
                    cursor: 'pointer',
                    fontWeight: isSelected ? 750 : 500,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    transition: 'all 0.12s ease',
                  }}
                  title={`${emp.name}${emp.role ? ` (${emp.role})` : ''}${emp.phone ? ` · 📱 ${emp.phone}` : ''}`}
                >
                  <span>{isSelected ? '✓' : '＋'}</span>
                  <span>{shortName}</span>
                </button>
              )
            })}
        </div>
      </div>

      <Field label="Ringkasan / Kendala">
        <textarea className="textarea" rows={4} value={discussion} onChange={(e) => setDiscussion(e.target.value)} placeholder="Poin meeting, kendala, atau pekerjaan yang akan dilakukan…" />
      </Field>
      <div className="small faint">Task yang dibuat akan diasosiasikan ke meeting ini (atau meeting terakhir).</div>
    </Modal>
  )
}

// ---------------------------------------------------------------- Multi PIC Selector (Clean Nama Depan)
function MomMultiPicSelect({
  value,
  onChange,
  employees,
  canEdit,
  onSendWA,
}: {
  value: string[]
  onChange: (pics: string[]) => void
  employees: Mechanic[]
  canEdit: boolean
  onSendWA?: (emp: Mechanic) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [showWaPicker, setShowWaPicker] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Tutup dropdown saat klik di luar
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
        setShowWaPicker(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  // Fokus input saat popover dibuka
  useEffect(() => {
    if (open) {
      setQuery('')
      setTimeout(() => inputRef.current?.focus(), 50)
    }
  }, [open])

  // Normalisasi list PIC yang terpilih ke nama depan & link ke data karyawan
  const selectedPics = useMemo(() => {
    return (value || []).map((p) => {
      const emp = findEmployeeByPicName(p, employees)
      const short = emp ? getEmployeeShortName(emp.name) : getPicDisplayName(p, employees)
      return {
        raw: p,
        short,
        emp,
      }
    })
  }, [value, employees])

  // Cek apakah karyawan sudah terpilih
  const isEmployeeSelected = (emp: Mechanic) => {
    const short = getEmployeeShortName(emp.name).toLowerCase()
    const full = emp.name.toLowerCase()
    return selectedPics.some(
      (sp) =>
        sp.emp?.id === emp.id ||
        sp.short.toLowerCase() === short ||
        sp.raw.toLowerCase() === full ||
        sp.raw.toLowerCase() === short
    )
  }

  // Toggle karyawan (tambah / hapus dengan nama depan)
  const toggleEmployee = (emp: Mechanic) => {
    const shortName = getEmployeeShortName(emp.name)
    if (isEmployeeSelected(emp)) {
      const next = selectedPics
        .filter((sp) => sp.emp?.id !== emp.id && sp.short.toLowerCase() !== shortName.toLowerCase())
        .map((sp) => sp.short)
      onChange(next)
    } else {
      const current = selectedPics.map((sp) => sp.short)
      onChange([...current, shortName])
    }
  }

  // Hapus PIC tertentu
  const removePic = (indexToRemove: number) => {
    const next = selectedPics.filter((_, idx) => idx !== indexToRemove).map((sp) => sp.short)
    onChange(next)
  }

  // Tambah custom PIC dari input
  const addCustomPic = (nameToAdd: string) => {
    const trimmed = nameToAdd.trim()
    if (!trimmed) return
    const matched = findEmployeeByPicName(trimmed, employees)
    const finalName = matched ? getEmployeeShortName(matched.name) : trimmed
    const current = selectedPics.map((sp) => sp.short)
    if (!current.some((c) => c.toLowerCase() === finalName.toLowerCase())) {
      onChange([...current, finalName])
    }
    setQuery('')
  }

  // Filter karyawan berdasarkan query pencarian dan urutkan A-Z (Nama saja)
  const filteredEmployees = useMemo(() => {
    const q = query.trim().toLowerCase()
    const active = employees.filter((e) => e.active !== false)
    const list = !q
      ? active
      : active.filter((e) => {
          const short = getEmployeeShortName(e.name).toLowerCase()
          const full = e.name.toLowerCase()
          return short.includes(q) || full.includes(q)
        })

    return [...list].sort((a, b) => {
      const nameA = getEmployeeShortName(a.name)
      const nameB = getEmployeeShortName(b.name)
      return nameA.localeCompare(nameB, 'id', { sensitivity: 'base' })
    })
  }, [employees, query])

  // Karyawan terpilih yang memiliki nomor WhatsApp
  const picsWithPhone = useMemo(() => {
    return selectedPics.filter((sp) => sp.emp?.phone)
  }, [selectedPics])

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      {/* TAMPILAN COMPACT CELL (PILLS NAMA DEPAN) */}
      <div
        onClick={() => {
          if (canEdit) setOpen((prev) => !prev)
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 3,
          flexWrap: 'wrap',
          minHeight: 28,
          padding: '2px 4px',
          background: 'var(--panel)',
          border: open ? '1px solid var(--brand)' : '1px solid var(--border)',
          borderRadius: 6,
          cursor: canEdit ? 'pointer' : 'default',
          transition: 'all 0.15s ease',
          boxShadow: open ? '0 0 0 2px rgba(59, 130, 246, 0.2)' : 'none',
        }}
        title={canEdit ? 'Klik untuk tambah / ubah PIC (Multi-Select)' : 'PIC'}
      >
        {selectedPics.length === 0 ? (
          <span style={{ fontSize: 11, color: 'var(--muted)', fontStyle: 'italic', padding: '1px 4px' }}>
            {canEdit ? '＋ Pilih PIC' : '—'}
          </span>
        ) : (
          selectedPics.map((sp, idx) => (
            <span
              key={idx}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
                padding: '1px 5px',
                borderRadius: 4,
                background: 'var(--panel-2)',
                border: '1px solid var(--border)',
                fontSize: 11,
                fontWeight: 700,
                color: 'var(--text)',
                lineHeight: 1.2,
              }}
              title={
                sp.emp
                  ? `${sp.emp.name} (${sp.emp.role || 'Karyawan'})${sp.emp.phone ? ` · 📱 ${sp.emp.phone}` : ''}`
                  : sp.raw
              }
            >
              <span>{sp.short}</span>
              {canEdit && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    removePic(idx)
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                    fontSize: 11,
                    lineHeight: 1,
                    color: 'var(--muted)',
                  }}
                  title={`Hapus ${sp.short}`}
                >
                  ×
                </button>
              )}
            </span>
          ))
        )}

        {/* Tombol kecil tambah PIC jika ada yang terpilih */}
        {canEdit && selectedPics.length > 0 && (
          <span
            style={{
              fontSize: 10.5,
              color: 'var(--brand)',
              fontWeight: 800,
              padding: '0 2px',
            }}
            title="Tambah PIC lagi"
          >
            ＋
          </span>
        )}

        {/* Tombol icon WhatsApp jika ada kontak */}
        {picsWithPhone.length > 0 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              if (picsWithPhone.length === 1 && onSendWA && picsWithPhone[0].emp) {
                onSendWA(picsWithPhone[0].emp)
              } else {
                setShowWaPicker((prev) => !prev)
              }
            }}
            style={{
              marginLeft: 'auto',
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: '0 2px',
              fontSize: 11.5,
              lineHeight: 1,
              display: 'flex',
              alignItems: 'center',
            }}
            title={
              picsWithPhone.length === 1
                ? `Kirim WA ke ${picsWithPhone[0].short} (${picsWithPhone[0].emp?.phone})`
                : `Kirim WA ke PIC (${picsWithPhone.length} nomor tersedia)`
            }
          >
            📱
          </button>
        )}
      </div>

      {/* WHATSAPP CONTACT PICKER (JIKA MULTI PIC MEMILIKI NOMOR HP) */}
      {showWaPicker && picsWithPhone.length > 1 && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            zIndex: 10000,
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 6,
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
            minWidth: 170,
            marginTop: 3,
            padding: '4px',
          }}
        >
          <div style={{ fontSize: 10, fontWeight: 750, color: 'var(--muted)', padding: '3px 6px', borderBottom: '1px solid var(--border)' }}>
            KIRIM WA KE PIC:
          </div>
          {picsWithPhone.map((sp, idx) => (
            <button
              key={idx}
              type="button"
              className="btn small ghost"
              onClick={(e) => {
                e.stopPropagation()
                setShowWaPicker(false)
                if (onSendWA && sp.emp) onSendWA(sp.emp)
              }}
              style={{
                width: '100%',
                justifyContent: 'flex-start',
                fontSize: 11,
                padding: '4px 6px',
                gap: 5,
                color: '#16a34a',
                fontWeight: 700,
              }}
            >
              <span>📱</span>
              <span>{sp.short}</span>
              <span style={{ fontSize: 9.5, color: 'var(--muted)', marginLeft: 'auto' }}>
                {sp.emp?.role}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* MULTI PIC POPOVER DROPDOWN */}
      {open && canEdit && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            zIndex: 9999,
            background: 'var(--panel, #1e222b)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            boxShadow: '0 10px 30px rgba(0,0,0,0.4)',
            width: 'max(280px, 100%)',
            maxHeight: 340,
            display: 'flex',
            flexDirection: 'column',
            marginTop: 4,
            padding: 8,
            gap: 8,
          }}
        >
          {/* Header Popover */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Pilih PIC (Multi-Select)
            </span>
            <span style={{ fontSize: 10.5, color: 'var(--brand)', fontWeight: 700 }}>
              {selectedPics.length} dipilih
            </span>
          </div>

          {/* Search / Input Field */}
          <div style={{ position: 'relative' }}>
            <input
              ref={inputRef}
              className="input small"
              list="pic-names-az-datalist"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (filteredEmployees.length > 0) {
                    toggleEmployee(filteredEmployees[0])
                    setQuery('')
                  } else if (query.trim()) {
                    addCustomPic(query.trim())
                  }
                } else if (e.key === 'Escape') {
                  setOpen(false)
                }
              }}
              placeholder="Cari atau ketik nama PIC..."
              style={{ width: '100%', height: 28, fontSize: 11.5 }}
            />
            <datalist id="pic-names-az-datalist">
              {filteredEmployees.map((e) => (
                <option key={e.id} value={getEmployeeShortName(e.name)} />
              ))}
            </datalist>
            {query.trim() && (
              <button
                type="button"
                onClick={() => addCustomPic(query.trim())}
                style={{
                  position: 'absolute',
                  right: 4,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: 10,
                  padding: '2px 5px',
                  borderRadius: 4,
                  background: 'var(--brand)',
                  color: '#fff',
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 700,
                }}
                title="Tambah sebagai custom PIC"
              >
                ＋ Tambah
              </button>
            )}
          </div>

          {/* Active Selected Badges in Popover */}
          {selectedPics.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '4px 6px', background: 'var(--panel-2)', borderRadius: 6, border: '1px solid var(--border)' }}>
              <span style={{ fontSize: 10, color: 'var(--muted)', alignSelf: 'center', marginRight: 2 }}>Aktif:</span>
              {selectedPics.map((sp, idx) => (
                <span
                  key={idx}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    padding: '1px 6px',
                    borderRadius: 4,
                    background: 'var(--brand)',
                    color: '#fff',
                    fontSize: 10.5,
                    fontWeight: 700,
                  }}
                >
                  <span>{sp.short}</span>
                  <button
                    type="button"
                    onClick={() => removePic(idx)}
                    style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0, fontSize: 11, lineHeight: 1 }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Quick Toggle Employee Chips (Nama Depan saja, Urut A-Z) */}
          <div style={{ maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--muted)', marginBottom: 2 }}>
              Daftar Nama Karyawan (A–Z):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {filteredEmployees.map((emp) => {
                const selected = isEmployeeSelected(emp)
                const shortName = getEmployeeShortName(emp.name)
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => toggleEmployee(emp)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      padding: '3px 8px',
                      borderRadius: 14,
                      fontSize: 11,
                      fontWeight: selected ? 800 : 500,
                      background: selected ? 'var(--brand)' : 'var(--panel-2)',
                      color: selected ? '#fff' : 'var(--text)',
                      border: selected ? '1px solid var(--brand)' : '1px solid var(--border)',
                      cursor: 'pointer',
                      transition: 'all 0.12s ease',
                    }}
                    title={`${emp.name}${emp.role ? ` (${emp.role})` : ''}${emp.phone ? ` · 📱 ${emp.phone}` : ''}`}
                  >
                    <span>{selected ? '✓' : '＋'}</span>
                    <span>{shortName}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Footer Close Button */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', borderTop: '1px solid var(--border)', paddingTop: 6 }}>
            <button
              type="button"
              className="btn small primary"
              onClick={() => setOpen(false)}
              style={{ fontSize: 11, padding: '2px 10px' }}
            >
              ✓ Selesai
            </button>
          </div>
        </div>
      )}
    </div>
  )
}