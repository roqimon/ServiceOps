import { useState } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import type { MOMAction, MOMProgressLog } from '../types'
import { newId, upsert } from '../db'
import { fmt, todayISO, addDays, currentTimeStr, fmtDateTime, getNextWorkingDay } from '../dates'
import { Modal } from './Modal'
import { Field } from './Field'
import { TimeInput24 } from './TimeInput24'
import { DatePicker } from './DatePicker'
import { notify } from '../export'

interface Props {
  action: MOMAction
  onClose: () => void
}

export function MOMFollowUpModal({ action, onClose }: Props) {
  const { db } = useApp()
  const { canEdit } = useAuth()
  const today = todayISO()
  const mom = db.moms.find((m) => m.id === action.momId)

  const [note, setNote] = useState('')
  const [nextAlertDate, setNextAlertDate] = useState(getNextWorkingDay(today))
  const [nextAlertTime, setNextAlertTime] = useState(action.alertTime || '08:00')
  const [newDueDate, setNewDueDate] = useState(action.dueDate || '')
  const [err, setErr] = useState('')

  const handleSave = () => {
    if (!canEdit) return
    if (!note.trim()) {
      setErr('Tuliskan catatan progres tindak lanjut terlebih dahulu')
      return
    }

    const newLog: MOMProgressLog = {
      id: newId(),
      date: today,
      time: currentTimeStr(),
      note: note.trim(),
      rescheduledAlert: nextAlertDate || undefined,
      rescheduledTime: nextAlertTime || undefined,
      newDueDate: newDueDate || undefined,
      createdAt: new Date().toISOString(),
    }

    const existingLogs = action.progressLogs || []

    upsert<MOMAction>('momActions', {
      ...action,
      alertDate: nextAlertDate || undefined,
      alertTime: nextAlertTime || undefined,
      alertNote: note.trim(),
      dueDate: newDueDate || action.dueDate,
      progressLogs: [...existingLogs, newLog],
    })

    notify(`Progres tersimpan. Alert pengingat dijadwalkan ulang ke ${fmtDateTime(nextAlertDate, nextAlertTime)}!`)
    onClose()
  }

  const setPresetAlert = (daysFromToday: number) => {
    setNextAlertDate(addDays(today, daysFromToday))
    setNextAlertTime(currentTimeStr())
  }

  return (
    <Modal
      title="📝 Update Progres & Jadwalkan Alert Lanjutan"
      onClose={onClose}
      width="min(680px, calc(100vw - 32px))"
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>🔒 Mode Lihat (Progres hanya bisa diupdate di Mode Editor)</span>
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>Tutup</button>
          </>
        ) : (
          <>
            <button className="btn ghost" onClick={onClose}>Batal</button>
            <button className="btn primary" onClick={handleSave}>
              ✓ Simpan Progres &amp; Jadwal Ulang Alert
            </button>
          </>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {err && <div className="badge red">{err}</div>}

        {/* Task Info Summary */}
        <div style={{ background: 'var(--panel-2)', padding: '12px 14px', borderRadius: 8 }}>
          <div style={{ fontWeight: 750, fontSize: 13.5, color: 'var(--text)' }}>
            {action.description}
          </div>
          <div className="small faint" style={{ marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <span>📋 Rapat: <b>{mom?.title || 'MOM'}</b></span>
            <span>📅 Due Date: <b>{action.dueDate ? fmt(action.dueDate) : '—'}</b></span>
            {action.pic && action.pic.length > 0 && <span>👤 PIC: <b>{action.pic.join(', ')}</b></span>}
          </div>
        </div>

        {/* Previous Progress Logs (if any) */}
        {action.progressLogs && action.progressLogs.length > 0 && (
          <div>
            <label className="label" style={{ fontWeight: 700, marginBottom: 6, display: 'block' }}>
              📜 Riwayat Update Progres Sebelumnya ({action.progressLogs.length}):
            </label>
            <div style={{ maxHeight: 120, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, padding: '8px 10px', background: 'var(--panel-2)', borderRadius: 8, border: '1px solid var(--border)' }}>
              {action.progressLogs.map((log) => (
                <div key={log.id} style={{ fontSize: 12, borderBottom: '1px dashed var(--border)', paddingBottom: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--muted)', fontWeight: 600 }}>
                    <span>🕒 {fmt(log.date)} {log.time ? `(${log.time})` : ''}</span>
                    {log.rescheduledAlert && (
                      <span>⏰ Alert: {fmtDateTime(log.rescheduledAlert, log.rescheduledTime)}</span>
                    )}
                  </div>
                  <div style={{ color: 'var(--text)', marginTop: 2 }}>{log.note}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* New Progress Note */}
        <Field label="Catatan Progres Tindak Lanjut Terkini (Wajib)">
          <textarea
            className="input"
            rows={3}
            placeholder="Contoh: 03 Sep: Sudah ditelepon ke PIC customer, dijanjikan approval keluar hari Jumat..."
            value={note}
            onChange={(e) => {
              setNote(e.target.value)
              if (err) setErr('')
            }}
            style={{ width: '100%', resize: 'vertical' }}
          />
        </Field>

        {/* Next Alert Reschedule */}
        <div>
          <label className="label" style={{ fontWeight: 700, marginBottom: 6, display: 'block' }}>
            ⏰ Pilihan Jadwal Alert Pengingat Berikutnya (Notif Hari Ini Akan Clear):
          </label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => {
                setNextAlertDate(getNextWorkingDay(today))
                setNextAlertTime('08:00')
              }}
            >
              Besok Pagi Hari Kerja ({fmt(getNextWorkingDay(today))} 08:00)
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setPresetAlert(1)}
            >
              Besok ({fmt(addDays(today, 1))})
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setPresetAlert(3)}
            >
              3 Hari Lagi ({fmt(addDays(today, 3))})
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setPresetAlert(7)}
            >
              1 Minggu Lagi ({fmt(addDays(today, 7))})
            </button>
            {action.dueDate && (
              <button
                type="button"
                className="btn small ghost"
                onClick={() => {
                  setNextAlertDate(action.dueDate!)
                  setNextAlertTime(currentTimeStr())
                }}
              >
                Saat Due Date ({fmt(action.dueDate)})
              </button>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Tanggal Alert Pengingat Baru">
              <DatePicker
                value={nextAlertDate}
                onChange={setNextAlertDate}
              />
            </Field>

            <TimeInput24
              label="Jam Pengingat (Format 24 Jam)"
              value={nextAlertTime}
              onChange={setNextAlertTime}
            />
          </div>
        </div>

        {/* Optional: Update Due Date */}
        <Field label="Perbarui Target Due Date Keseluruhan (Opsional)">
          <DatePicker
            value={newDueDate}
            onChange={setNewDueDate}
            placeholder="Pilih atau ketik target baru (dd/mm/yyyy)"
          />
        </Field>
      </div>
    </Modal>
  )
}
