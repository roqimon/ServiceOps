import React, { useState, useMemo, useEffect, useRef } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { todayISO } from '../dates'
import { buildDailyDigestMessage, type DailyDigestOptions } from '../dailyDigestAlert'
import { notify, copyText } from '../export'
import { authHeadersForApi } from '../db'
import type { CloudWaAlertConfig } from '../pocketbase'
import { sendDirectFonnteMessage, getClientFonnteToken } from '../fonnteClient'

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

interface Props {
  cloudConfig: CloudWaAlertConfig | null
  onSaveCloudConfig: (patch: Partial<CloudWaAlertConfig>) => Promise<boolean>
  onSwitchToGateway?: () => void
  waBotConnected?: boolean
}

export function DailyDigestAlertView({
  cloudConfig,
  onSaveCloudConfig,
  onSwitchToGateway,
  waBotConnected = false,
}: Props) {
  const { db } = useApp()
  const { currentBranch, canEdit } = useAuth()
  // Nomor penerima dianggap terisi hanya jika benar-benar tersimpan (bukan prefill testPhone)
  const digestPhoneSaved = Boolean((cloudConfig?.dailyDigestPhone || '').trim())
  const today = todayISO()

  // Track branch changes to only re-initialize when switching branch
  const lastBranchRef = useRef<string>(currentBranch)

  // State pengaturan dengan fallback multi-tier (cloudConfig -> localStorage -> default)
  const [enabled, setEnabled] = useState<boolean>(() => {
    if (cloudConfig?.dailyDigestEnabled !== undefined) return cloudConfig.dailyDigestEnabled
    const saved = localStorage.getItem(`serviceops_digest_enabled_${currentBranch}`)
    if (saved !== null) return saved !== 'false'
    return true
  })
  const [sendTime, setSendTime] = useState<string>(() => {
    if (cloudConfig?.dailyDigestSendTime && /^\d{2}:\d{2}$/.test(cloudConfig.dailyDigestSendTime)) {
      return cloudConfig.dailyDigestSendTime
    }
    const saved = localStorage.getItem(`serviceops_digest_send_time_${currentBranch}`)
    if (saved && /^\d{2}:\d{2}$/.test(saved)) return saved
    return '08:00'
  })
  const [scheduleDays, setScheduleDays] = useState<'daily' | 'workdays'>(() => {
    if (cloudConfig?.dailyDigestScheduleDays) return cloudConfig.dailyDigestScheduleDays
    const saved = localStorage.getItem(`serviceops_digest_schedule_days_${currentBranch}`)
    if (saved === 'daily' || saved === 'workdays') return saved
    return 'workdays'
  })
  const [targetPhone, setTargetPhone] = useState<string>(() => {
    if (cloudConfig?.dailyDigestPhone) return cloudConfig.dailyDigestPhone
    if (cloudConfig?.testPhone) return cloudConfig.testPhone
    const saved = localStorage.getItem(`serviceops_digest_phone_${currentBranch}`)
    if (saved) return saved
    return ''
  })

  // Checklist Kategori
  const [categories, setCategories] = useState(() => {
    if (cloudConfig?.dailyDigestCategories) {
      return {
        overdue: cloudConfig.dailyDigestCategories.overdue ?? true,
        h7: cloudConfig.dailyDigestCategories.h7 ?? true,
        h30: cloudConfig.dailyDigestCategories.h30 ?? true,
        warranty: cloudConfig.dailyDigestCategories.warranty ?? true,
      }
    }
    const saved = localStorage.getItem(`serviceops_digest_categories_${currentBranch}`)
    if (saved) {
      try {
        const parsed = JSON.parse(saved)
        if (parsed && typeof parsed === 'object') {
          return {
            overdue: parsed.overdue ?? true,
            h7: parsed.h7 ?? true,
            h30: parsed.h30 ?? true,
            warranty: parsed.warranty ?? true,
          }
        }
      } catch {}
    }
    return { overdue: true, h7: true, h30: true, warranty: true }
  })

  // Sinkronkan state saat pergantian cabang (currentBranch) atau saat cloudConfig pertama kali termuat
  const isInitialSyncDoneRef = useRef(false)

  useEffect(() => {
    if (!cloudConfig) return
    const isBranchSwitched = lastBranchRef.current !== currentBranch
    if (isBranchSwitched) {
      lastBranchRef.current = currentBranch
      isInitialSyncDoneRef.current = false
    }

    // Hanya overwrite state lokal jika belum pernah sinkron atau jika user ganti cabang
    if (!isInitialSyncDoneRef.current) {
      isInitialSyncDoneRef.current = true
      if (cloudConfig.dailyDigestEnabled !== undefined) {
        setEnabled(cloudConfig.dailyDigestEnabled)
      }
      if (cloudConfig.dailyDigestSendTime) {
        setSendTime(cloudConfig.dailyDigestSendTime)
      }
      if (cloudConfig.dailyDigestScheduleDays) {
        setScheduleDays(cloudConfig.dailyDigestScheduleDays)
      }
      if (cloudConfig.dailyDigestPhone) {
        setTargetPhone(cloudConfig.dailyDigestPhone)
      } else if (cloudConfig.testPhone) {
        setTargetPhone(cloudConfig.testPhone)
      }
      if (cloudConfig.dailyDigestCategories) {
        setCategories({
          overdue: cloudConfig.dailyDigestCategories.overdue ?? true,
          h7: cloudConfig.dailyDigestCategories.h7 ?? true,
          h30: cloudConfig.dailyDigestCategories.h30 ?? true,
          warranty: cloudConfig.dailyDigestCategories.warranty ?? true,
        })
      }
    }
  }, [cloudConfig, currentBranch])

  const [saving, setSaving] = useState(false)
  const [sendingTest, setSendingTest] = useState(false)

  const handleSendTimeChange = (newTime: string) => {
    setSendTime(newTime)
    try {
      localStorage.setItem(`serviceops_digest_send_time_${currentBranch}`, newTime)
    } catch {}
    if (db && typeof db === 'object') {
      if ((db as any).waAlertConfig) (db as any).waAlertConfig.dailyDigestSendTime = newTime
      if ((db as any).waAlertSettings) (db as any).waAlertSettings.dailyDigestSendTime = newTime
    }
  }

  // Kalkulasi data digest secara real-time
  const digestData = useMemo(() => {
    const opts: DailyDigestOptions = {
      includeOverdue: categories.overdue,
      includeH7: categories.h7,
      includeH30: categories.h30,
      includeWarranty: categories.warranty,
    }
    return buildDailyDigestMessage(db, today, opts)
  }, [db, today, categories])

  // Simpan Pengaturan
  const handleSaveSettings = async () => {
    if (!canEdit) {
      notify('Anda berada dalam mode peninjau (Read-Only)', 'err')
      return
    }
    setSaving(true)
    try {
      try {
        localStorage.setItem(`serviceops_digest_enabled_${currentBranch}`, String(enabled))
        localStorage.setItem(`serviceops_digest_send_time_${currentBranch}`, sendTime)
        localStorage.setItem(`serviceops_digest_schedule_days_${currentBranch}`, scheduleDays)
        localStorage.setItem(`serviceops_digest_phone_${currentBranch}`, targetPhone)
        localStorage.setItem(`serviceops_digest_categories_${currentBranch}`, JSON.stringify(categories))
      } catch {}

      const ok = await onSaveCloudConfig({
        dailyDigestEnabled: enabled,
        dailyDigestSendTime: sendTime,
        dailyDigestScheduleDays: scheduleDays,
        dailyDigestPhone: targetPhone,
        dailyDigestCategories: categories,
      })
      if (ok) {
        notify('Pengaturan Alert Harian WhatsApp berhasil disimpan!')
      } else {
        notify('Gagal menyimpan ke cloud/server', 'err')
      }
    } catch (err: any) {
      notify(`Error: ${err?.message || err}`, 'err')
    } finally {
      setSaving(false)
    }
  }

  // Kirim WhatsApp Sekarang (Manual / Test)
  const handleSendNow = async () => {
    const phone = targetPhone.trim()
    if (!phone) {
      notify('Harap masukkan nomor WhatsApp penerima terlebih dahulu!', 'err')
      return
    }

    setSendingTest(true)
    try {
      // 1. Coba kirim via server WhatsApp Bot / Baileys terlebih dahulu
      let sentSuccess = false
      try {
        const apiHeaders = await authHeadersForApi()
        const res = await fetch('/api/wa/send-test', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-branch-code': currentBranch || 'PLB',
            ...apiHeaders,
          },
          body: JSON.stringify({
            phone,
            text: digestData.messageText,
            branchCode: currentBranch || 'PLB',
          }),
        })

        if (res.ok) {
          const data = await res.json()
          if (data.ok || data.status === 'sent' || data.status === 'enqueued') {
            sentSuccess = true
            notify(`Berhasil dikirim via WhatsApp Bot ke ${phone}!`)
          }
        }
      } catch {
        // Fallback ke langkah 2 jika endpoint lokal gagal
      }

      // 2. Jika bot VPS belum tersambung / endpoint lokal gagal, kirim langsung via Fonnte Gateway
      if (!sentSuccess) {
        const fonnteToken = cloudConfig?.fonnteToken || getClientFonnteToken(currentBranch)
        if (fonnteToken) {
          const fRes = await sendDirectFonnteMessage(phone, digestData.messageText, fonnteToken, currentBranch)
          if (fRes.ok) {
            sentSuccess = true
            notify(`Berhasil dikirim via Gateway Fonnte ke ${phone}!`)
          } else {
            notify(`Gagal mengirim via Fonnte: ${fRes.error || 'Periksa koneksi gateway'}`, 'err')
          }
        } else {
          // 3. Fallback terakhir ke antrean /api/wa/send
          try {
            const apiHeaders = await authHeadersForApi()
            const res = await fetch('/api/wa/send', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-branch-code': currentBranch || 'PLB',
                ...apiHeaders,
              },
              body: JSON.stringify({
                phone,
                text: digestData.messageText,
                immediate: true,
              }),
            })
            const data = await res.json()
            if (res.ok && (data.ok || data.queued)) {
              sentSuccess = true
              notify(`Pesan masuk antrean gateway ke ${phone}!`)
            } else {
              notify(`Gagal mengirim: ${data?.error || 'Koneksi gateway gagal'}`, 'err')
            }
          } catch (err: any) {
            notify(`Gagal mengirim: ${err?.message || err}`, 'err')
          }
        }
      }
    } catch (err: any) {
      notify(`Gagal mengirim: ${err?.message || err}`, 'err')
    } finally {
      setSendingTest(false)
    }
  }

  const handleCopyMessage = () => {
    copyText(digestData.messageText)
    notify('Pesan WhatsApp berhasil disalin ke clipboard!')
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* BANNER STATUS ATAS */}
      <div
        style={{
          background: enabled ? 'rgba(37, 99, 235, 0.05)' : 'var(--panel-2)',
          border: `1px solid ${enabled ? 'var(--accent-border)' : 'var(--border)'}`,
          borderRadius: 'var(--radius-lg)',
          padding: '12px 16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 13.5, fontWeight: 800 }}>
                Jadwal &amp; Penerima
              </h3>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 750,
                  padding: '2px 8px',
                  borderRadius: 12,
                  background: enabled && digestPhoneSaved ? 'rgba(16, 185, 129, 0.15)' : enabled ? 'rgba(245, 158, 11, 0.15)' : 'rgba(148, 163, 184, 0.2)',
                  color: enabled && digestPhoneSaved ? '#10b981' : enabled ? '#b45309' : 'var(--muted)',
                  border: enabled && digestPhoneSaved ? '1px solid rgba(16, 185, 129, 0.3)' : enabled ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid var(--border)',
                }}
                title={enabled && !digestPhoneSaved ? 'Nomor penerima belum disimpan — cron tidak akan mengirim apa pun' : undefined}
              >
                {enabled && digestPhoneSaved ? '🟢 Aktif' : enabled ? '⚠️ Penerima belum diisi' : '⏸️ Nonaktif'}
              </span>
            </div>
            <p style={{ margin: '2px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>
              1 pesan rekap per hari: Overdue, H-7, H-30, dan Garansi Habis.
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              style={{ width: 17, height: 17, cursor: 'pointer' }}
            />
            <span>Aktifkan Jadwal Otomatis</span>
          </label>
        </div>
      </div>

      {/* DUA KOLOM: FORM PENGATURAN (KIRI) & LIVE PREVIEW PESAN (KANAN) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: 16, alignItems: 'start' }}>
        
        {/* KOLOM KIRI: SETTING JADWAL & TUJUAN */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <strong style={{ fontSize: 14, color: 'var(--text)', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
            ⚙️ Parameter Pengiriman Otomatis
          </strong>

          {/* 1. Jam Pengiriman (Format 24 Jam: 00:00 - 23:59) */}
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>
              ⏱️ Jam Pengiriman (Format 24 Jam WIB)
            </label>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  padding: '5px 10px',
                  background: 'var(--panel-2)',
                  border: '1.5px solid var(--accent, #3b82f6)',
                  borderRadius: 8,
                }}
              >
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={2}
                  placeholder="08"
                  value={(sendTime || '08:00').split(':')[0] || '08'}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, '').slice(0, 2)
                    const currentM = (sendTime || '08:00').split(':')[1] || '00'
                    setSendTime(`${val}:${currentM}`)
                  }}
                  onBlur={(e) => {
                    let h = parseInt(e.target.value, 10)
                    if (isNaN(h) || h < 0) h = 0
                    if (h > 23) h = 23
                    const formattedH = String(h).padStart(2, '0')
                    const currentM = (sendTime || '08:00').split(':')[1] || '00'
                    handleSendTimeChange(`${formattedH}:${currentM}`)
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
                    border: '1px solid var(--border)',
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
                  placeholder="00"
                  value={(sendTime || '08:00').split(':')[1] || '00'}
                  onChange={(e) => {
                    const val = e.target.value.replace(/\D/g, '').slice(0, 2)
                    const currentH = (sendTime || '08:00').split(':')[0] || '08'
                    setSendTime(`${currentH}:${val}`)
                  }}
                  onBlur={(e) => {
                    let m = parseInt(e.target.value, 10)
                    if (isNaN(m) || m < 0) m = 0
                    if (m > 59) m = 59
                    const formattedM = String(m).padStart(2, '0')
                    const currentH = (sendTime || '08:00').split(':')[0] || '08'
                    handleSendTimeChange(`${currentH}:${formattedM}`)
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
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    textAlign: 'center',
                  }}
                  title="Ketik Menit (00 - 59)"
                />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent, #3b82f6)', marginLeft: 4 }}>
                  WIB
                </span>
              </div>

              {/* Quick Preset Buttons */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}>
                {['06:00', '07:30', '08:00', '09:00', '10:00', '12:00', '14:00', '17:00'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handleSendTimeChange(preset)}
                    style={{
                      fontSize: 11,
                      fontWeight: sendTime === preset ? 800 : 600,
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: sendTime === preset ? '1px solid var(--accent)' : '1px solid var(--border)',
                      background: sendTime === preset ? 'var(--accent)' : 'var(--panel-2)',
                      color: sendTime === preset ? '#ffffff' : 'var(--muted)',
                      cursor: 'pointer',
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
            <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '6px 0 0' }}>
              Dapat disetel jam berapa pun (00:00 s.d. 23:59). Cron server berjalan tiap menit untuk mengecek jadwal ini.
            </p>
          </div>

          {/* 2. Hari Operasional */}
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>
              📅 Hari Operasional
            </label>
            <div style={{ display: 'flex', gap: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="scheduleDays"
                  checked={scheduleDays === 'workdays'}
                  onChange={() => setScheduleDays('workdays')}
                />
                <span>Senin – Jumat (Hari Kerja)</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="radio"
                  name="scheduleDays"
                  checked={scheduleDays === 'daily'}
                  onChange={() => setScheduleDays('daily')}
                />
                <span>Setiap Hari (Termasuk Sabtu/Minggu)</span>
              </label>
            </div>
          </div>

          {/* 3. Nomor Tujuan WhatsApp */}
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>
              📱 Nomor WhatsApp Penerima (SPV / Service Head / Admin)
            </label>
            <input
              type="text"
              placeholder="Contoh: 08123456789 atau 628123456789"
              value={targetPhone}
              onChange={(e) => setTargetPhone(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: 6,
                border: '1px solid var(--border)',
                background: 'var(--panel-2)',
                fontSize: 13,
                fontWeight: 600,
                color: 'var(--text)',
              }}
            />
            <span style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4, display: 'block' }}>
              Bisa diisi nomor pribadi penanggung jawab, grup WA, atau nomor admin cabang ({currentBranch || 'PLB'}).
            </span>
          </div>

          {/* 4. Filter Kategori List */}
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
              🔍 Kategori yang Disertakan dalam List:
            </label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--panel-2)', padding: '10px 12px', borderRadius: 8 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={categories.overdue}
                  onChange={(e) => setCategories((p) => ({ ...p, overdue: e.target.checked }))}
                />
                <span>🔴 <strong>Overdue</strong> — Pekerjaan yang sudah lewat target plan (+Xh)</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={categories.h7}
                  onChange={(e) => setCategories((p) => ({ ...p, h7: e.target.checked }))}
                />
                <span>🟡 <strong>H-7</strong> — Target servis dalam 7 hari ke depan (-Xh)</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={categories.h30}
                  onChange={(e) => setCategories((p) => ({ ...p, h30: e.target.checked }))}
                />
                <span>🟢 <strong>H-30</strong> — Target servis dalam 8 s/d 30 hari ke depan (-Xh)</span>
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={categories.warranty}
                  onChange={(e) => setCategories((p) => ({ ...p, warranty: e.target.checked }))}
                />
                <span>🔵 <strong>Garansi Habis H-30</strong> — Unit yang masa garansi selesai dalam 30 hari</span>
              </label>
            </div>
          </div>

          {/* TOMBOL SIMPAN PENGATURAN */}
          <div style={{ display: 'flex', gap: 10, marginTop: 'auto', paddingTop: 10 }}>
            <button
              type="button"
              className="btn primary"
              onClick={handleSaveSettings}
              disabled={saving}
              style={{ flex: 1, padding: '10px 16px', fontWeight: 800 }}
            >
              {saving ? 'Menyimpan...' : '💾 Simpan Setelan Alert Harian'}
            </button>
          </div>
        </div>

        {/* KOLOM KANAN: LIVE PREVIEW & AKSI CEPAT */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-lg)',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: 8 }}>
            <strong style={{ fontSize: 14, color: 'var(--text)' }}>
              💬 Preview Pesan WhatsApp (Live dari Data Cabang)
            </strong>
            <span style={{ fontSize: 11, background: 'var(--panel-2)', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
              {digestData.totalItems} Unit Terdeteksi
            </span>
          </div>

          {/* TAMPILAN PHONE MOCKUP / CHAT WHATSAPP ASLI */}
          <div
            style={{
              background: '#0b141a',
              borderRadius: 12,
              border: '1px solid rgba(255, 255, 255, 0.12)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.35)',
            }}
          >
            {/* Header WhatsApp Bar */}
            <div
              style={{
                background: '#1f2c34',
                padding: '10px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              {/* Avatar Bot */}
              <div
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: '50%',
                  background: '#25d366',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 16,
                  fontWeight: 800,
                  flexShrink: 0,
                  boxShadow: '0 2px 6px rgba(37, 211, 102, 0.35)',
                }}
              >
                BP
              </div>

              {/* Info Kontak Penerima */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: '#e9edef', fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <span>ServiceOps Alert Bot</span>
                  <span style={{ fontSize: 10, background: 'rgba(37, 211, 102, 0.2)', color: '#25d366', padding: '1px 6px', borderRadius: 10, fontWeight: 700 }}>
                    Official
                  </span>
                </div>
                <div style={{ color: '#8696a0', fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {targetPhone ? `Kepada: ${targetPhone} • Cabang ${currentBranch}` : `Cabang ${currentBranch} • Auto Alert`}
                </div>
              </div>

              {/* Indikator Online */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: '#25d366',
                    boxShadow: '0 0 6px #25d366',
                  }}
                  title="Bot Active"
                />
                <span style={{ fontSize: 11, color: '#8696a0', fontWeight: 600 }}>online</span>
              </div>
            </div>

            {/* Chat Body dengan Wallpaper WhatsApp Asli */}
            <div
              style={{
                flex: 1,
                padding: '16px 14px',
                background: '#0b141a',
                backgroundColor: '#0b141a',
                backgroundImage: `radial-gradient(rgba(37, 211, 102, 0.05) 1px, transparent 1px), radial-gradient(rgba(255, 255, 255, 0.03) 1px, #0b141a 1px)`,
                backgroundSize: '24px 24px',
                backgroundPosition: '0 0, 12px 12px',
                overflowY: 'auto',
                maxHeight: 440,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              {/* Badge Tanggal */}
              <div style={{ textAlign: 'center', margin: '2px 0 6px 0' }}>
                <span
                  style={{
                    background: '#182229',
                    color: '#8696a0',
                    fontSize: 10.5,
                    padding: '3px 12px',
                    borderRadius: 6,
                    fontWeight: 700,
                    letterSpacing: 0.3,
                    boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                  }}
                >
                  HARI INI
                </span>
              </div>

              {/* Chat Bubble Hijau WhatsApp (#005c4b) */}
              <div
                style={{
                  background: '#005c4b',
                  color: '#e9edef',
                  padding: '11px 14px 8px 14px',
                  borderRadius: '12px 12px 2px 12px',
                  maxWidth: '92%',
                  alignSelf: 'flex-end',
                  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
                  fontSize: 12.5,
                  lineHeight: 1.55,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.4)',
                  position: 'relative',
                }}
              >
                {digestData.messageText}

                {/* Bubble Footer: Waktu & Double Centang Biru */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: 4,
                    marginTop: 6,
                    fontSize: 10.5,
                    color: 'rgba(233, 237, 239, 0.65)',
                  }}
                >
                  <span>{sendTime || '08:00'}</span>
                  <span style={{ color: '#53bdeb', fontWeight: 800, fontSize: 12 }}>✓✓</span>
                </div>
              </div>
            </div>

            {/* WhatsApp Chat Input Bar Footer */}
            <div
              style={{
                background: '#1f2c34',
                padding: '8px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <span style={{ fontSize: 18, cursor: 'default', opacity: 0.7 }}>😊</span>
              <span style={{ fontSize: 18, cursor: 'default', opacity: 0.7 }}>📎</span>
              <div
                style={{
                  flex: 1,
                  background: '#2a3942',
                  color: '#8696a0',
                  padding: '7px 14px',
                  borderRadius: 8,
                  fontSize: 12,
                  userSelect: 'none',
                }}
              >
                Pesan WhatsApp otomatis terjadwal...
              </div>
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: '50%',
                  background: '#00a884',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
                onClick={handleSendNow}
                title="Kirim pesan ini sekarang"
              >
                ➤
              </div>
            </div>
          </div>

          {/* AKSI CEPAT PREVIEW */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
            <button
              type="button"
              className="btn"
              onClick={handleSendNow}
              disabled={sendingTest}
              style={{
                flex: 1,
                minWidth: 160,
                background: '#10b981',
                color: '#fff',
                borderColor: '#059669',
                fontWeight: 800,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <span>{sendingTest ? 'Mengirim...' : '🚀 Kirim Sekarang / Test'}</span>
            </button>

            <button
              type="button"
              className="btn ghost"
              onClick={handleCopyMessage}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
              title="Salin isi pesan untuk ditempel manual ke WhatsApp"
            >
              <span>📋 Salin Pesan</span>
            </button>
          </div>

          {!waBotConnected && (
            <div
              style={{
                fontSize: 11.5,
                color: 'var(--warn)',
                background: 'rgba(234, 179, 8, 0.1)',
                padding: '8px 12px',
                borderRadius: 6,
                border: '1px solid rgba(234, 179, 8, 0.25)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>⚠️ WhatsApp Bot server belum tersambung (QR scan belum aktif).</span>
              {onSwitchToGateway && (
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={onSwitchToGateway}
                  style={{ fontSize: 11, padding: '2px 8px' }}
                >
                  Hubungkan Bot →
                </button>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
