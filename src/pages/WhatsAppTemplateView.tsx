import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useApp } from '../useApp'
import { useAuth } from '../auth'
import { ServicePlan } from '../types'
import {
  WA_TOKENS,
  WATokenDefinition,
  WATemplatesStore,
  DEFAULT_WA_TEMPLATES,
  loadWATemplates,
  saveWATemplates,
  resetWATemplates,
  applyWATokens,
  WATokenData,
} from '../waTemplates'
import { notify, copyText } from '../export'
import { loadWaTemplatesFromSupabase, saveWaTemplatesToSupabase } from '../supabase'
import { fmt, todayISO } from '../dates'
import { cleanModel, cleanZoneName, BRANCH_HUB_MAP, getMatrixPartsForPlan, formatMatrixPartsForWhatsApp } from '../rules'
import { isMechanic } from '../selectors'
import { formatCustomerSalutation, getEmployeeShortName } from '../reminders'

type TemplateKey = keyof WATemplatesStore

interface TemplateMeta {
  key: TemplateKey
  alertNumber: number | string
  label: string
  shortLabel: string
  badgeLabel: string
  icon: string
  color: string
  bgColor: string
  borderColor: string
  desc: string
  targetRecipient: string
  triggerCondition: string
}

const TEMPLATE_METAS: TemplateMeta[] = [
  {
    key: 'serviceOverdue',
    alertNumber: 1,
    label: '1. Servis Overdue (Terlambat)',
    shortLabel: 'Service Overdue',
    badgeLabel: '🚨 Overdue',
    icon: '🚨',
    color: '#ef4444',
    bgColor: 'rgba(239, 68, 68, 0.12)',
    borderColor: 'rgba(239, 68, 68, 0.35)',
    desc: 'Dikirim ke kontak PIC Customer saat unit telah melewati batas jadwal servis berkala.',
    targetRecipient: 'PIC Customer',
    triggerCondition: 'Rencana servis melewati batas jatuh tempo (Overdue)',
  },
  {
    key: 'serviceUpcoming',
    alertNumber: 2,
    label: '2. Servis H-7 (Mendekati Servis)',
    shortLabel: 'Service H-7',
    badgeLabel: '⏰ H-7 s/d Hari H',
    icon: '⏰',
    color: '#f59e0b',
    bgColor: 'rgba(245, 158, 11, 0.12)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
    desc: 'Pengingat H-7 s/d Hari H ke Customer untuk koordinasi kesiapan waktu dan standby unit.',
    targetRecipient: 'PIC Customer',
    triggerCondition: '7 hari sebelum s/d hari H jadwal servis',
  },
  {
    key: 'serviceUpcoming30d',
    alertNumber: 3,
    label: '3. Servis -30 (Bulan Depan & Part/Oli)',
    shortLabel: 'Service -30',
    badgeLabel: '📅 H-30 Bulan Depan',
    icon: '📅',
    color: '#06b6d4',
    bgColor: 'rgba(6, 182, 212, 0.12)',
    borderColor: 'rgba(6, 182, 212, 0.35)',
    desc: 'Konfirmasi awal kebutuhan spare part & penawaran paket part dan oli resmi 30 hari sebelum servis.',
    targetRecipient: 'PIC Customer',
    triggerCondition: '30 hari sebelum jadwal servis berkala (H-30)',
  },
  {
    key: 'warrantyReminder',
    alertNumber: 4,
    label: '4. End Warranty H-30 (Garansi)',
    shortLabel: 'End Warranty',
    badgeLabel: '🛡️ Garansi H-30',
    icon: '🛡️',
    color: '#ea580c',
    bgColor: 'rgba(234, 88, 12, 0.12)',
    borderColor: 'rgba(234, 88, 12, 0.35)',
    desc: 'Pemberitahuan kepada customer bahwa masa garansi resmi unit akan berakhir dalam 30 hari.',
    targetRecipient: 'PIC Customer',
    triggerCondition: '30 hari sebelum tanggal expired garansi unit resmi',
  },
  {
    key: 'momFollowup',
    alertNumber: 5,
    label: '5. Follow up MOM (Action Item)',
    shortLabel: 'Follow up MOM',
    badgeLabel: '📋 Task MOM',
    icon: '📋',
    color: '#8b5cf6',
    bgColor: 'rgba(139, 92, 246, 0.12)',
    borderColor: 'rgba(139, 92, 246, 0.35)',
    desc: 'Follow up komitmen tindakan & progress action item dari notulen rapat operasional (MOM).',
    targetRecipient: 'PIC Karyawan / Customer',
    triggerCondition: 'MOM action item berstatus open mendekati/lewat target due date',
  },
  {
    key: 'mechanicDispatch',
    alertNumber: 'Extra',
    label: '6. Penugasan Teknisi (Dispatch)',
    shortLabel: 'Penugasan Teknisi',
    badgeLabel: '🔧 Briefing Teknisi',
    icon: '🔧',
    color: '#10b981',
    bgColor: 'rgba(16, 185, 129, 0.12)',
    borderColor: 'rgba(16, 185, 129, 0.35)',
    desc: 'Briefing instruksi pengerjaan servis, unit, lokasi site, dan spare part kepada mekanik.',
    targetRecipient: 'Teknisi / Mekanik Lapangan',
    triggerCondition: 'Planner menugaskan teknisi untuk pekerjaan servis',
  },
]

interface WhatsAppTemplateViewProps {
  onSwitchToGateway?: () => void
}

export function WhatsAppTemplateView({ onSwitchToGateway }: WhatsAppTemplateViewProps = {}) {
  const navigate = useNavigate()
  const { db } = useApp()
  const { canEdit, currentBranch } = useAuth()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const [templates, setTemplates] = useState<WATemplatesStore>(() => loadWATemplates(currentBranch))
  const [activeKey, setActiveKey] = useState<TemplateKey>('serviceOverdue')
  const [selectedTokenCategory, setSelectedTokenCategory] = useState<string>('all')
  const [showCheatSheet, setShowCheatSheet] = useState(false)
  const [cheatSearch, setCheatSearch] = useState('')
  const [isSaved, setIsSaved] = useState(true)
  const [copiedPreview, setCopiedPreview] = useState(false)

  // Sample data selector
  const [sampleIndex, setSampleIndex] = useState(0)

  // Sample dataset derived from database or clean fallbacks (nama customer, unit, lokasi & cabang 100% akurat dan sesuai)
  const sampleDataList = useMemo<WATokenData[]>(() => {
    const today = todayISO()
    const branchCode = currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'
    const defaultBranchText = `Cabang ${branchCode}`

    const mechanics = Array.isArray(db?.mechanics) ? db.mechanics : []
    const customers = Array.isArray(db?.customers) ? db.customers : []
    const units = Array.isArray(db?.units) ? db.units : []
    const servicePlans = Array.isArray(db?.servicePlans) ? db.servicePlans : []

    // SYARAT MUTLAK: Hanya personil dengan bagian/role MEKANIK yang dijadikan contoh penugasan teknisi.
    const activeMechsOnly = mechanics.filter((m) => m && m.active && isMechanic(m))
    const branchMechs = activeMechsOnly.filter((m) => !m.branch || m.branch === branchCode)
    const mechPool = branchMechs.length > 0 ? branchMechs : activeMechsOnly

    // Filter customer yang sesuai dengan cabang aktif
    const branchCustomers = customers.filter((c) => {
      if (!c) return false
      if (c.branch && c.branch === branchCode) return true
      return units.some((u) => u && u.customerId === c.id && u.branch === branchCode)
    })

    const candidateCustomers = branchCustomers.length > 0 ? branchCustomers : customers

    if (candidateCustomers.length > 0) {
      // Prioritaskan customer yang memiliki unit resmi di database
      const withUnits = candidateCustomers.filter((c) => c && units.some((u) => u && u.customerId === c.id))
      const listToMap = withUnits.length > 0 ? withUnits.slice(0, 8) : candidateCustomers.slice(0, 8)

      return listToMap.map((c, i) => {
        const custUnits = units.filter((u) => u && u.customerId === c.id)
        const unit = custUnits.find((u) => u.branch === branchCode) || custUnits[0]
        const plan = servicePlans.find((p) => p && ((unit?.id && p.unitId === unit.id) || (unit?.serial && p.serial === unit.serial) || p.customerName === c.name))
        const mech = mechPool.length > 0 ? mechPool[i % mechPool.length] : undefined
        const model = cleanModel(unit?.model || plan?.unitModel) || 'MX5100'
        const sn = unit?.serial || plan?.serial || (i === 0 ? '61555' : 'KBUL7BDRAN8G73499')

        // Cabang unit / customer yang sesungguhnya (tidak asal)
        const custBranch = unit?.branch || c.branch || branchCode
        const unitBranchText = `Cabang ${custBranch}`

        // PIC: format sopan dan tidak mengarang nama asal
        let pic = formatCustomerSalutation(c.contact)
        if (!c.contact || c.contact === '-' || c.contact === '—') {
          pic = custBranch === 'PLB' ? 'Pak Rohim' : 'Bapak/Ibu'
        }

        // Lokasi site riil sesuai data master customer / area operasional
        const loc =
          c.location?.trim() ||
          cleanZoneName(c.areaZone) ||
          plan?.areaZone ||
          (BRANCH_HUB_MAP[custBranch]?.city || 'Palembang')

        const job = plan?.job || (i % 3 === 0 ? 'PS1' : i % 3 === 1 ? 'PS2' : 'PS3')
        const matrixParts = getMatrixPartsForPlan(
          db,
          plan || ({ job, unitModel: model, serial: sn } as ServicePlan),
          unit
        )
        const part = formatMatrixPartsForWhatsApp(matrixParts, undefined, job)

        const sisaHari =
          i === 0
            ? 'Lewat 3 hari'
            : i === 1
              ? 'H-3 hari lagi'
              : 'Bulan depan (H-28)'

        return {
          salam: 'Selamat pagi',
          pic,
          customer: c.name,
          model,
          sn,
          job,
          tanggal: plan?.plannedDate ? fmt(plan.plannedDate) : fmt(today),
          sisaHari,
          lokasi: loc,
          hm: plan?.hmInterval ? `${plan.hmInterval} HM` : (unit?.hm ? `${unit.hm} HM` : (i % 3 === 0 ? '250 HM' : i % 3 === 1 ? '500 HM' : '1000 HM')),
          teknisi: mech ? (getEmployeeShortName(mech.name) || mech.name) : 'Mekanik',
          part,
          cabang: unitBranchText,
          garansi: '20/12/2026',
          tugas: `Follow up persiapan servis ${job} dan kebutuhan oli`,
          catatan: 'Customer bersedia dijadwalkan, konfirmasi standby unit',
          rapat: 'Weekly Operation Review',
        }
      })
    }

    // Fallback data yang realistis dan 100% sesuai cabang aktif (tidak asal)
    if (branchCode === 'PLB') {
      return [
        {
                  salam: 'Selamat siang',
                  pic: 'Pak Rohim',
                  customer: 'PT WIRA WISESA PRATAMA INDONESIA',
          model: 'MX5100',
          sn: 'KBUL7BDRAN8G73499',
          job: 'PS2',
          tanggal: fmt(today),
          sisaHari: 'H-4 hari lagi',
          lokasi: 'Palembang',
          hm: '500 HM',
          teknisi: 'Wira Admajaya',
          part: '- Cartridge Oil Filter (1 pcs) (Free)\n- Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
          cabang: 'Cabang PLB',
          garansi: '30/10/2026',
          tugas: 'Koordinasi standby unit di workshop operasional',
          catatan: 'Operator konfirmasi unit siap hari Kamis',
          rapat: 'Weekly Operation Review',
        },
        {
          salam: 'Selamat sore',
          pic: 'Pak Rohim',
          customer: 'PT HINDOLI',
          model: 'L3800',
          sn: 'KBUL6BDRAN8J82656',
          job: 'PS3',
          tanggal: fmt(today),
          sisaHari: 'Bulan depan (H-25)',
          lokasi: 'Sungai Lilin',
          hm: '1000 HM',
          teknisi: 'Reza',
          part: '- Cartridge Oil Filter (1 pcs) (Free)\n- Filter Hydraulic (1 pcs) (Free)\n- Cartridge Fuel (1 pcs) (Free)\n- Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)\n- Kubota Oil UDT13 (18 L) (1 pcs) (Disediakan user)',
          cabang: 'Cabang PLB',
          garansi: '15/12/2026',
          tugas: 'Pengecekan kesiapan spare part & oli Kubota Genuine',
          catatan: 'Part sudah dialokasikan di warehouse',
          rapat: 'Review Kesiapan Suku Cadang',
        },
        {
          salam: 'Selamat pagi',
          pic: 'Pak Rohim',
          customer: 'PT PUTRA PERKASA ABADI',
          model: 'EGS380-6',
          sn: '61530',
          job: 'PS1',
          tanggal: fmt(today),
          sisaHari: 'H-2 hari lagi',
          lokasi: 'Muara Enim',
          hm: '250 HM',
          teknisi: 'Rohim',
          part: '- Oil Filter (1 pcs) (Free)\n- Fuel Filter (1 pcs) (Disediakan user)',
          cabang: 'Cabang PLB',
          garansi: '10/01/2027',
          tugas: 'Briefing teknisi sebelum keberangkatan site',
          catatan: 'Site pass & induksi safety sudah lengkap',
          rapat: 'Safety & Dispatch Briefing',
        },
        {
          salam: 'Selamat pagi',
          pic: 'Pak Rohim',
          customer: 'PT SELUMA SAWIT LESTARI',
          model: 'EGS380-6',
          sn: '61535',
          job: 'PS2',
          tanggal: fmt(today),
          sisaHari: 'Bulan depan (H-28)',
          lokasi: 'Bengkulu',
          hm: '500 HM',
          teknisi: 'Wira Admajaya',
          part: '- Oil Filter (1 pcs) (Free)\n- Fuel Filter (1 pcs) (Disediakan user)',
          cabang: 'Cabang PLB',
          garansi: '28/02/2027',
          tugas: 'Pengiriman penawaran oli warranty ke customer',
          catatan: 'Menunggu Purchase Order customer',
          rapat: 'Commercial & Service Sync',
        },
      ]
    }

    // Cabang selain PLB
    const city = BRANCH_HUB_MAP[branchCode]?.city || branchCode
    return [
      {
        salam: 'Selamat pagi',
        pic: 'Bapak/Ibu',
        customer: `PT ${city.toUpperCase()} AGRO PERSADA`,
        model: 'M8540',
        sn: '52410',
        job: 'PS1',
        tanggal: fmt(today),
        sisaHari: 'Lewat 3 hari',
        lokasi: city,
        hm: '250 HM',
        teknisi: 'Mekanik',
        part: '- Cartridge Oil Filter (1 pcs) (Free)\n- Filter Hydraulic (1 pcs) (Free)\n- Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
        cabang: defaultBranchText,
        garansi: '18/11/2026',
        tugas: 'Kirim penawaran filter kit dan schedule inspeksi lapangan',
        catatan: 'Customer bersedia servis pekan ini',
        rapat: 'Rapat Koordinasi Servis',
      },
      {
        salam: 'Selamat siang',
        pic: 'Bapak/Ibu',
        customer: `PT ${city.toUpperCase()} SAWIT MAKMUR`,
        model: 'L4018',
        sn: '31822',
        job: 'PS2',
        tanggal: fmt(today),
        sisaHari: 'H-4 hari lagi',
        lokasi: city,
        hm: '500 HM',
        teknisi: 'Mekanik',
        part: '- Cartridge Oil Filter (1 pcs) (Free)\n- Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)',
        cabang: defaultBranchText,
        garansi: '30/10/2026',
        tugas: 'Koordinasi standby unit di estate perkebunan',
        catatan: 'Operator konfirmasi unit siap hari Kamis',
        rapat: 'Weekly Operation Review',
      },
      {
        salam: 'Selamat sore',
        pic: 'Bapak/Ibu',
        customer: `PT ${city.toUpperCase()} PRIMA COAL`,
        model: 'U50',
        sn: '81904',
        job: 'PS3',
        tanggal: fmt(today),
        sisaHari: 'Bulan depan (H-25)',
        lokasi: city,
        hm: '1000 HM',
        teknisi: 'Mekanik',
        part: '- Cartridge Oil Filter (1 pcs) (Free)\n- Filter Hydraulic (1 pcs) (Free)\n- Cartridge Fuel (1 pcs) (Free)\n- Kubota Engine Oil (5 L) (2 pcs) (Disediakan user)\n- Kubota Oil UDT13 (18 L) (1 pcs) (Disediakan user)',
        cabang: defaultBranchText,
        garansi: '15/12/2026',
        tugas: 'Pengecekan ketersediaan Kubota Genuine Part di gudang',
        catatan: 'Part siap dikirim dari depo',
        rapat: 'Review Kesiapan Suku Cadang',
      },
    ]
  }, [db.customers, db.units, db.mechanics, db.servicePlans, currentBranch])

  const currentSample = sampleDataList[sampleIndex] || sampleDataList[0]
  const currentText = templates[activeKey] || ''

  // Sinkronkan state lokal saat cabang aktif berganti
  useEffect(() => {
    setTemplates(loadWATemplates(currentBranch))
  }, [currentBranch])

  // Dengarkan event sinkronisasi real-time agar jika template diedit dari halaman Settings atau tab lain,
  // tampilan editor dan preview langsung ter-update seketika tanpa perlu reload.
  useEffect(() => {
    const handleTemplatesChanged = (e: Event) => {
      const customEvent = e as CustomEvent<{ templates: WATemplatesStore; branch?: string }>
      const activeBranchCode = (currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB').toUpperCase()
      if (customEvent.detail?.templates) {
        if (!customEvent.detail.branch || customEvent.detail.branch === activeBranchCode) {
          setTemplates(customEvent.detail.templates)
          setIsSaved(true)
        }
      } else {
        setTemplates(loadWATemplates(currentBranch))
      }
    }
    window.addEventListener('serviceops:wa-templates-changed', handleTemplatesChanged)
    window.addEventListener('storage', handleTemplatesChanged)
    return () => {
      window.removeEventListener('serviceops:wa-templates-changed', handleTemplatesChanged)
      window.removeEventListener('storage', handleTemplatesChanged)
    }
  }, [currentBranch])

  // Ambil template cabang dari cloud saat halaman dibuka, agar edit di satu
  // perangkat dipakai juga oleh pengiriman otomatis (cron) dan perangkat lain.
  useEffect(() => {
    let cancelled = false
    loadWaTemplatesFromSupabase(currentBranch)
      .then((cloud) => {
        if (cancelled || !cloud) return
        const merged: WATemplatesStore = { ...loadWATemplates(currentBranch) }
        let ada = false
        for (const key of Object.keys(merged) as TemplateKey[]) {
          const v = (cloud as Record<string, string | undefined>)[key]
          if (typeof v === 'string' && v.trim()) {
            merged[key] = v
            ada = true
          }
        }
        if (!ada) return
        setTemplates(merged)
        saveWATemplates(merged, currentBranch)
      })
      .catch(() => { /* offline/local-only: tetap pakai localStorage */ })
    return () => { cancelled = true }
  }, [currentBranch])

  // Save handler with debounce / hotkey
  const handleSave = useCallback(() => {
    saveWATemplates(templates, currentBranch)
    setIsSaved(true)
    // Sinkronkan ke cloud agar kirim otomatis (cron 08:00) memakai teks yang sama.
    saveWaTemplatesToSupabase(currentBranch, templates)
      .then((ok) => {
        if (ok) {
          notify('✅ Seluruh template WhatsApp berhasil disimpan & disinkronkan ke cloud! Format baru langsung aktif pada pusat alert.')
        } else {
          notify('✅ Template tersimpan di perangkat ini. Cloud belum tersinkron (offline) — teks otomatis memakai versi terakhir di cloud.')
        }
      })
      .catch(() => {
        notify('✅ Template tersimpan di perangkat ini. Sinkronisasi cloud gagal (offline).')
      })
  }, [templates, currentBranch])

  // Keyboard shortcut Ctrl+S / Cmd+S
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [handleSave])

  // Handle template text editing
  const handleTextChange = (val: string) => {
    setTemplates((prev) => ({ ...prev, [activeKey]: val }))
    setIsSaved(false)
  }

  // Insert token code at cursor position in textarea
  const handleInsertToken = (tokenCode: string) => {
    const el = textareaRef.current
    if (!el) {
      handleTextChange((templates[activeKey] || '') + ' ' + tokenCode)
      return
    }

    const start = el.selectionStart ?? el.value.length
    const end = el.selectionEnd ?? el.value.length
    const original = el.value

    const spaceBefore = start > 0 && !/\s/.test(original.charAt(start - 1)) ? ' ' : ''
    const spaceAfter = end < original.length && !/\s/.test(original.charAt(end)) ? ' ' : ''

    const next = original.slice(0, start) + spaceBefore + tokenCode + spaceAfter + original.slice(end)
    handleTextChange(next)

    setTimeout(() => {
      el.focus()
      const newPos = start + spaceBefore.length + tokenCode.length + spaceAfter.length
      el.setSelectionRange(newPos, newPos)
    }, 10)
  }

  // Reset active template to factory default
  const handleResetActive = () => {
    const meta = TEMPLATE_METAS.find((m) => m.key === activeKey)
    if (confirm(`Kembalikan template "${meta?.label}" ke format default sistem?`)) {
      const updated = {
        ...templates,
        [activeKey]: DEFAULT_WA_TEMPLATES[activeKey],
      }
      setTemplates(updated)
      saveWATemplates(updated, currentBranch)
      saveWaTemplatesToSupabase(currentBranch, updated).catch(() => {})
      setIsSaved(true)
      notify(`🔄 Template "${meta?.shortLabel}" berhasil dikembalikan ke standar awal!`)
    }
  }

  // Reset all templates to default
  const handleResetAll = () => {
    if (confirm('Apakah Anda yakin ingin mereset SELURUH 5 template alert + penugasan WhatsApp ke pengaturan awal pabrik?')) {
      const def = resetWATemplates(currentBranch)
      setTemplates(def)
      saveWaTemplatesToSupabase(currentBranch, def).catch(() => {})
      setIsSaved(true)
      notify('🔄 Seluruh 5 template alert WhatsApp telah direset ke format standar bawaan!')
    }
  }

  // Live preview text with tokens substituted
  const livePreview = useMemo(() => {
    return applyWATokens(currentText, currentSample)
  }, [currentText, currentSample])

  // Copy live preview text
  const handleCopyPreview = () => {
    copyText(livePreview, 'Pesan uji coba WhatsApp berhasil disalin ke clipboard!')
    setCopiedPreview(true)
    setTimeout(() => setCopiedPreview(false), 2000)
  }

  // Filtered tokens for quick toolbar
  const visibleTokens = useMemo(() => {
    if (selectedTokenCategory === 'all') return WA_TOKENS
    return WA_TOKENS.filter((t) => t.category === selectedTokenCategory)
  }, [selectedTokenCategory])

  // Filtered tokens for cheat sheet
  const cheatFilteredTokens = useMemo(() => {
    if (!cheatSearch.trim()) return WA_TOKENS
    const q = cheatSearch.toLowerCase()
    return WA_TOKENS.filter(
      (t) =>
        t.code.toLowerCase().includes(q) ||
        t.label.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.example.toLowerCase().includes(q)
    )
  }, [cheatSearch])

  const activeMeta = TEMPLATE_METAS.find((m) => m.key === activeKey) || TEMPLATE_METAS[0]

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1400, margin: '0 auto', width: '100%' }}>
      {/* 1. TOP HEADER & GLOBAL CONTROLS */}
      <div
        style={{
          background: 'var(--panel)',
          border: '1px solid var(--border)',
          borderRadius: 12,
          padding: '16px 20px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        <div style={{ maxWidth: 740 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 22 }}>💬</span>
            <h2 style={{ margin: 0, fontSize: 17.5, fontWeight: 800, color: 'var(--text)', letterSpacing: '-0.02em' }}>
              Pusat Kustomisasi Template WhatsApp
            </h2>
            <span
              style={{
                fontSize: 11,
                fontWeight: 750,
                padding: '2px 8px',
                borderRadius: 99,
                background: 'var(--accent-soft)',
                color: 'var(--accent)',
                border: '1px solid var(--accent-border)',
              }}
            >
              5 Alert & Penugasan
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.5 }}>
            Kustomisasi tata bahasa pesan WhatsApp yang dikirim dari <strong>Pusat Alert & Pengingat Due Date</strong>. Gunakan token placeholder (seperti <code style={{ color: 'var(--accent)', fontWeight: 700 }}>#PIC</code>, <code style={{ color: 'var(--accent)', fontWeight: 700 }}>#Customer</code>, <code style={{ color: 'var(--accent)', fontWeight: 700 }}>#Model</code>, <code style={{ color: 'var(--accent)', fontWeight: 700 }}>#Job</code>) agar data unit dan pelanggan terisi otomatis secara akurat.
          </p>
        </div>

        {/* Global Action Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => (onSwitchToGateway ? onSwitchToGateway() : navigate('/settings?tab=whatsapp'))}
            style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700 }}
            title="Buka Pusat Pengaturan & Gateway WhatsApp"
          >
            <span>📡</span>
            <span>Gateway WhatsApp ↗</span>
          </button>

          {canEdit && (
            <button
              type="button"
              className="btn ghost small"
              onClick={handleResetAll}
              title="Kembalikan semua template ke default awal pabrik"
              style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <span>🔄</span>
              <span>Reset Semua Standar</span>
            </button>
          )}

          {canEdit && (
            <button
              type="button"
              className="btn primary small"
              onClick={handleSave}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontWeight: 800,
                fontSize: 12.5,
                padding: '7px 18px',
                boxShadow: isSaved ? 'none' : '0 2px 10px var(--accent-glow, rgba(37, 99, 235, 0.35))',
              }}
            >
              <span>{isSaved ? '✓' : '💾'}</span>
              <span>{isSaved ? 'Template Tersimpan' : 'Simpan Template (Ctrl+S)'}</span>
            </button>
          )}
        </div>
      </div>

      {/* SYNC STATUS BANNER */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          background: 'rgba(16, 185, 129, 0.08)',
          border: '1px solid rgba(16, 185, 129, 0.28)',
          borderRadius: 10,
          padding: '10px 16px',
          fontSize: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, color: 'var(--text)' }}>
          <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', background: '#10b981', flexShrink: 0 }} />
          <span>
            <strong>Sinkronisasi Aktif:</strong> Format template ini langsung dipakai secara otomatis oleh antrean pengiriman di{' '}
            <strong style={{ color: 'var(--accent)' }}>Pengaturan WhatsApp (/settings?tab=whatsapp)</strong> dan pengiriman cron cloud Supabase untuk <strong>Cabang {currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'}</strong>.
          </span>
        </div>
        <button
          type="button"
          onClick={() => (onSwitchToGateway ? onSwitchToGateway() : navigate('/settings?tab=whatsapp'))}
          className="btn ghost small"
          style={{ fontSize: 11, padding: '3px 10px', fontWeight: 750, color: 'var(--accent)', borderColor: 'var(--accent-border)' }}
        >
          Lihat Antrean Pengiriman ↗
        </button>
      </div>

      {/* 2. MODERN SEGMENTED TABS: 5 ALERT TEMPLATES + PENUGASAN */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 8,
        }}
      >
        {TEMPLATE_METAS.map((m) => {
          const isActive = activeKey === m.key
          return (
            <button
              key={m.key}
              type="button"
              onClick={() => setActiveKey(m.key)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 9,
                padding: '10px 14px',
                borderRadius: 10,
                border: isActive ? `2px solid ${m.color}` : '1px solid var(--border)',
                background: isActive ? 'var(--panel)' : 'var(--panel-2)',
                color: isActive ? 'var(--text)' : 'var(--muted)',
                cursor: 'pointer',
                textAlign: 'left',
                boxShadow: isActive ? 'var(--shadow-sm)' : 'none',
                transition: 'all 0.15s ease',
                position: 'relative',
              }}
            >
              {/* Category Icon Badge */}
              <div
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 8,
                  background: m.bgColor,
                  color: m.color,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 16,
                  flexShrink: 0,
                }}
              >
                {m.icon}
              </div>

              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 12, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: isActive ? 'var(--text)' : 'var(--muted)' }}>
                  {m.shortLabel}
                </div>
                <div
                  style={{
                    fontSize: 10.5,
                    fontWeight: 650,
                    color: m.color,
                    marginTop: 2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {m.badgeLabel}
                </div>
              </div>

              {isActive && (
                <div
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: m.color,
                    position: 'absolute',
                    top: 8,
                    right: 8,
                  }}
                />
              )}
            </button>
          )
        })}
      </div>

      {/* 3. ACTIVE TEMPLATE CONTEXT & TRIGGER INFO BANNER */}
      <div
        style={{
          background: 'var(--panel)',
          border: `1px solid ${activeMeta.borderColor}`,
          borderLeft: `4px solid ${activeMeta.color}`,
          borderRadius: 10,
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
          fontSize: 12.5,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 16 }}>{activeMeta.icon}</span>
            <strong style={{ color: 'var(--text)', fontSize: 13 }}>{activeMeta.label}</strong>
          </div>
          <span className="badge slate" style={{ fontSize: 11, fontWeight: 700 }}>
            👤 Penerima: {activeMeta.targetRecipient}
          </span>
          <span style={{ color: 'var(--muted)', fontSize: 12 }}>
            ⚡ <strong>Kondisi Pemicu:</strong> {activeMeta.triggerCondition}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn ghost small"
            onClick={handleResetActive}
            title="Kembalikan template ini ke susunan kalimat standar"
            style={{ fontSize: 11.5, padding: '3px 10px' }}
          >
            Kembalikan ke Standar
          </button>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => setShowCheatSheet(!showCheatSheet)}
            style={{ fontSize: 11.5, padding: '3px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            <span>📖</span>
            <span>{showCheatSheet ? 'Tutup Kamus Token' : 'Lihat Kamus Token'}</span>
          </button>
        </div>
      </div>

      {/* 4. EXPANDABLE TOKEN CHEAT SHEET (CLEAN DRAWER) */}
      {showCheatSheet && (
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 16 }}>📖</span>
              <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>
                Kamus & Referensi Lengkap Token Placeholder
              </strong>
              <span style={{ fontSize: 11, color: 'var(--muted)' }}>({cheatFilteredTokens.length} token tersedia)</span>
            </div>

            <div className="search" style={{ maxWidth: 300, width: '100%' }}>
              <span className="mag">🔍</span>
              <input
                className="input small"
                value={cheatSearch}
                onChange={(e) => setCheatSearch(e.target.value)}
                placeholder="Cari token (mis. #PIC, #Job, #HM)..."
                style={{ fontSize: 12 }}
              />
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: 8,
              maxHeight: 280,
              overflowY: 'auto',
              paddingRight: 4,
            }}
          >
            {cheatFilteredTokens.map((t) => (
              <div
                key={t.code}
                style={{
                  background: 'var(--panel-2)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <code
                    style={{
                      fontFamily: 'var(--mono, monospace)',
                      fontWeight: 800,
                      color: 'var(--accent)',
                      fontSize: 12.5,
                    }}
                  >
                    {t.code}
                  </code>
                  <button
                    type="button"
                    className="btn ghost small"
                    onClick={() => handleInsertToken(t.code)}
                    style={{ fontSize: 10.5, padding: '2px 7px', height: 22 }}
                    title={`Sisipkan ${t.code} ke teks`}
                  >
                    ＋ Sisipkan
                  </button>
                </div>
                <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text)' }}>{t.label}</div>
                <div style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.4 }}>{t.description}</div>
                <div style={{ fontSize: 10.5, color: 'var(--faint)', fontStyle: 'italic', marginTop: 2 }}>
                  Contoh: &quot;{t.example}&quot;
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 5. DUAL-PANE STUDIO: EDITOR (KIRI) & WHATSAPP MOCKUP (KANAN) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
          gap: 16,
          alignItems: 'stretch',
        }}
      >
        {/* PANE 1: MODERN TEMPLATE EDITOR */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          {/* Header Editor */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span style={{ fontSize: 14 }}>✏️</span>
              <span style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text)' }}>
                Editor Template Teks
              </span>
            </div>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>
              {currentText.length} karakter • {currentText.split('\n').length} baris
            </div>
          </div>

          {/* Quick-Insert Token Toolbar */}
          <div
            style={{
              background: 'var(--panel-2)',
              border: '1px solid var(--border)',
              borderRadius: 8,
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {/* Filter Category Chips */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
              <span style={{ fontSize: 11, fontWeight: 750, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                ⚡ Klik Token Untuk Menyisipkan:
              </span>
              <div style={{ display: 'flex', gap: 3 }}>
                {[
                  { id: 'all', label: 'Semua' },
                  { id: 'kontak', label: 'Kontak' },
                  { id: 'unit', label: 'Unit' },
                  { id: 'jadwal', label: 'Jadwal' },
                  { id: 'teknis', label: 'Teknis' },
                  { id: 'mom', label: 'MOM' },
                ].map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedTokenCategory(c.id)}
                    style={{
                      fontSize: 10.5,
                      padding: '2px 7px',
                      borderRadius: 4,
                      border: 'none',
                      background: selectedTokenCategory === c.id ? 'var(--accent)' : 'transparent',
                      color: selectedTokenCategory === c.id ? '#ffffff' : 'var(--muted)',
                      fontWeight: selectedTokenCategory === c.id ? 750 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Click-to-Insert Pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {visibleTokens.map((t) => (
                <button
                  key={t.code}
                  type="button"
                  onClick={() => handleInsertToken(t.code)}
                  title={`${t.label} (Contoh: ${t.example})\nKlik untuk menyisipkan ke kursor`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '3px 8px',
                    borderRadius: 6,
                    background: 'var(--panel)',
                    border: '1px solid var(--border)',
                    fontSize: 11,
                    cursor: 'pointer',
                    transition: 'all 0.12s ease',
                  }}
                  className="hover-card"
                >
                  <code style={{ fontWeight: 800, color: 'var(--accent)', fontFamily: 'var(--mono, monospace)' }}>
                    {t.code}
                  </code>
                  <span style={{ fontSize: 10.5, color: 'var(--muted)' }}>{t.label.split(' ')[0]}</span>
                  <span style={{ fontSize: 9, opacity: 0.6 }}>＋</span>
                </button>
              ))}
            </div>
          </div>

          {/* Monospace Textarea Editor */}
          <textarea
            ref={textareaRef}
            className="input"
            value={currentText}
            onChange={(e) => handleTextChange(e.target.value)}
            rows={15}
            style={{
              width: '100%',
              fontFamily: 'var(--mono, monospace)',
              fontSize: 12.5,
              lineHeight: 1.6,
              resize: 'vertical',
              minHeight: 310,
              padding: 12,
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--panel)',
              color: 'var(--text)',
            }}
            placeholder="Tuliskan format pesan WhatsApp di sini..."
          />

          {/* Footer Status & Actions */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              {isSaved ? (
                <span style={{ color: 'var(--good, #10b981)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span>✓</span> Tersimpan di browser
                </span>
              ) : (
                <span style={{ color: 'var(--amber, #f59e0b)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <span style={{ animation: 'pulse 1.5s infinite' }}>●</span> Ada perubahan belum disimpan
                </span>
              )}
            </div>

            {canEdit && (
              <button
                type="button"
                className="btn primary small"
                onClick={handleSave}
                style={{ fontWeight: 800, padding: '6px 16px' }}
              >
                💾 Simpan Template
              </button>
            )}
          </div>
        </div>

        {/* PANE 2: AUTHENTIC WHATSAPP LIVE SIMULATOR */}
        <div
          style={{
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: 12,
            padding: '16px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          {/* Header Preview & Sample Switcher */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <span style={{ fontSize: 15 }}>📱</span>
              <span style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--text)' }}>
                Simulasi Chat WhatsApp (Live)
              </span>
            </div>

            {/* Test Sample Selector */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span style={{ color: 'var(--muted)' }}>Uji Data:</span>
              <select
                className="select small"
                style={{ fontSize: 11.5, padding: '3px 8px', maxWidth: 220 }}
                value={sampleIndex}
                onChange={(e) => setSampleIndex(Number(e.target.value))}
              >
                {sampleDataList.map((s, idx) => (
                  <option key={idx} value={idx}>
                    {s.customer} ({s.pic})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* WhatsApp Phone Mockup Container */}
          <div
            style={{
              flex: 1,
              minHeight: 360,
              background: '#0b141a',
              borderRadius: 10,
              border: '1px solid rgba(255, 255, 255, 0.1)',
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: 'inset 0 2px 8px rgba(0, 0, 0, 0.4)',
            }}
          >
            {/* Top Bar of WhatsApp Chat */}
            <div
              style={{
                background: '#202c33',
                padding: '9px 14px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: '#25d366',
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 14,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                BP
              </div>

              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: '#e9edef', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeKey === 'mechanicDispatch' ? `Mas ${currentSample.teknisi}` : currentSample.pic}
                </div>
                <div style={{ color: '#8696a0', fontSize: 10.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeKey === 'mechanicDispatch' ? 'Teknisi Servis Lapangan • Online' : `${currentSample.customer} • Online`}
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  type="button"
                  className="btn ghost small"
                  onClick={() => {
                    window.open(`https://wa.me/?text=${encodeURIComponent(livePreview)}`, '_blank')
                  }}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11,
                    color: '#25d366',
                    borderColor: 'rgba(37, 211, 102, 0.4)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    background: 'rgba(37, 211, 102, 0.08)',
                  }}
                  title="Buka pesan uji coba ini langsung di WhatsApp Web / Desktop"
                >
                  <span>💬</span>
                  <span>Test Kirim WA</span>
                </button>

                <button
                  type="button"
                  className="btn ghost small"
                  onClick={handleCopyPreview}
                  style={{
                    padding: '3px 10px',
                    fontSize: 11,
                    color: copiedPreview ? '#25d366' : '#8696a0',
                    borderColor: copiedPreview ? '#25d366' : 'rgba(255, 255, 255, 0.18)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    background: copiedPreview ? 'rgba(37, 211, 102, 0.12)' : 'transparent',
                  }}
                  title="Salin hasil teks ini ke clipboard"
                >
                  <span>{copiedPreview ? '✓' : '📋'}</span>
                  <span>{copiedPreview ? 'Tersalin!' : 'Salin Pesan'}</span>
                </button>
              </div>
            </div>

            {/* Chat Messages Body */}
            <div
              style={{
                flex: 1,
                padding: '16px 14px',
                background: 'linear-gradient(180deg, #0b141a 0%, #080f14 100%)',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-start',
                gap: 8,
              }}
            >
              {/* Date Marker */}
              <div style={{ textAlign: 'center', margin: '4px 0 8px 0' }}>
                <span
                  style={{
                    background: '#182229',
                    color: '#8696a0',
                    fontSize: 10.5,
                    padding: '3px 10px',
                    borderRadius: 6,
                    fontWeight: 600,
                  }}
                >
                  HARI INI
                </span>
              </div>

              {/* WhatsApp Message Bubble */}
              <div
                style={{
                  background: '#005c4b',
                  color: '#e9edef',
                  padding: '10px 14px',
                  borderRadius: '10px 10px 2px 10px',
                  maxWidth: '92%',
                  alignSelf: 'flex-end',
                  fontSize: 12.5,
                  lineHeight: 1.55,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.3)',
                  position: 'relative',
                }}
              >
                {livePreview}

                {/* Bubble Meta: Time & Read Receipt */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'flex-end',
                    gap: 3,
                    marginTop: 6,
                    fontSize: 10,
                    color: '#8696a0',
                  }}
                >
                  <span>10:35</span>
                  <span style={{ color: '#53bdeb', fontWeight: 800 }}>✓✓</span>
                </div>
              </div>
            </div>

            {/* Simulated Chat Input Footer */}
            <div
              style={{
                background: '#202c33',
                padding: '8px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <span style={{ fontSize: 16, opacity: 0.6 }}>😊</span>
              <div
                style={{
                  flex: 1,
                  background: '#2a3942',
                  color: '#8696a0',
                  padding: '6px 12px',
                  borderRadius: 8,
                  fontSize: 12,
                }}
              >
                Ketik pesan...
              </div>
              <span style={{ fontSize: 15, opacity: 0.6 }}>📎</span>
              <span style={{ fontSize: 15, opacity: 0.6 }}>🎤</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
