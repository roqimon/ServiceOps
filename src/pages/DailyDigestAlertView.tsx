import React, { useState, useMemo, useEffect } from 'react'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { todayISO } from '../dates'
import { buildDailyDigestMessage, type DailyDigestOptions } from '../dailyDigestAlert'
import { notify, copyText } from '../export'
import { authHeadersForApi } from '../db'
import type { CloudWaAlertConfig } from '../pocketbase'
import { sendDirectFonnteMessage, getClientFonnteToken } from '../fonnteClient'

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
  const today = todayISO()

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

  // Sinkronkan state saat cloudConfig berubah dari backend
  useEffect(() => {
    if (!cloudConfig) return
    if (cloudConfig.dailyDigestEnabled !== undefined) {
      setEnabled(cloudConfig.dailyDigestEnabled)
      try { localStorage.setItem(`serviceops_digest_enabled_${currentBranch}`, String(cloudConfig.dailyDigestEnabled)) } catch {}
    }
    if (cloudConfig.dailyDigestSendTime) {
      setSendTime(cloudConfig.dailyDigestSendTime)
      try { localStorage.setItem(`serviceops_digest_send_time_${currentBranch}`, cloudConfig.dailyDigestSendTime) } catch {}
    }
    if (cloudConfig.dailyDigestScheduleDays) {
      setScheduleDays(cloudConfig.dailyDigestScheduleDays)
      try { localStorage.setItem(`serviceops_digest_schedule_days_${currentBranch}`, cloudConfig.dailyDigestScheduleDays) } catch {}
    }
    if (cloudConfig.dailyDigestPhone) {
      setTargetPhone(cloudConfig.dailyDigestPhone)
      try { localStorage.setItem(`serviceops_digest_phone_${currentBranch}`, cloudConfig.dailyDigestPhone) } catch {}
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
      try { localStorage.setItem(`serviceops_digest_categories_${currentBranch}`, JSON.stringify(cloudConfig.dailyDigestCategories)) } catch {}
    }
  }, [cloudConfig, currentBranch])

  const [saving, setSaving] = useState(false)
  const [sendingTest, setSendingTest] = useState(false)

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
          background: enabled ? 'rgba(37, 99, 235, 0.06)' : 'var(--panel-2)',
          border: `1px solid ${enabled ? 'var(--accent)' : 'var(--border)'}`,
          borderRadius: 'var(--radius-lg)',
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 42,
              height: 42,
              borderRadius: 10,
              background: enabled ? 'var(--accent)' : 'var(--muted)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 20,
            }}
          >
            📋
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
                Ringkasan Alert Servis Harian (Daily Digest)
              </h3>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 750,
                  padding: '2px 8px',
                  borderRadius: 12,
                  background: enabled ? 'rgba(16, 185, 129, 0.15)' : 'rgba(148, 163, 184, 0.2)',
                  color: enabled ? '#10b981' : 'var(--muted)',
                  border: enabled ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid var(--border)',
                }}
              >
                {enabled ? '🟢 Otomatis Aktif' : '⏸️ Nonaktif'}
              </span>
            </div>
            <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              Kirim rekap terpadu berisi seluruh unit Overdue, H-7, H-30, dan Garansi Habis dalam 1 pesan WA simpel &amp; padat.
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
        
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

          {/* 1. Jam Pengiriman */}
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 5 }}>
              ⏱️ Jam Pengiriman (WIB)
            </label>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <input
                type="time"
                value={sendTime}
                onChange={(e) => setSendTime(e.target.value)}
                style={{
                  padding: '7px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  background: 'var(--panel-2)',
                  fontSize: 13.5,
                  fontWeight: 700,
                  color: 'var(--text)',
                }}
              />
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                Rekomendasi: <strong>07:30</strong> atau <strong>08:00</strong> WIB
              </span>
            </div>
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

          {/* TAMPILAN KOTAK PESAN WA */}
          <div
            style={{
              background: '#0c1317',
              color: '#e9edef',
              padding: '16px 18px',
              borderRadius: 10,
              fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
              fontSize: 12.5,
              lineHeight: 1.5,
              whiteSpace: 'pre-wrap',
              overflowY: 'auto',
              maxHeight: 420,
              border: '1px solid rgba(255,255,255,0.08)',
              boxShadow: 'inset 0 2px 8px rgba(0,0,0,0.5)',
            }}
          >
            {digestData.messageText}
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
