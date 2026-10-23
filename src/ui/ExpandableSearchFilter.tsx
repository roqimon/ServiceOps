import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react'
import { parseQueryString, parseFlexibleDateString, parseFlexibleDateRangeString } from '../utils/multiTagFilter'
import { KNOWN_CUSTOMER_CODES, KNOWN_CUSTOMER_ALIASES, getCustomerCode, getCustomerShortName } from '../customerColors'
import { cleanModel } from '../rules'
import type { Customer, DB, ServicePlan, Unit, Mechanic } from '../types'

export interface SearchSuggestion {
  value: string
  label: string
  sublabel?: string
  category?: 'customer' | 'model' | 'location' | 'month' | 'year' | 'date' | 'date-range' | 'quarter' | 'period' | 'job' | 'basis' | 'status' | 'readiness' | 'support' | 'priority' | 'warranty' | 'mechanic' | 'unit' | 'productFamily' | 'general'
  keywords?: string[]
}

export const CATEGORY_META: Record<string, { icon: string; label: string; color: string }> = {
  date: { icon: '📅', label: 'Tanggal', color: '#0284c7' },
  'date-range': { icon: '📅', label: 'Rentang Tgl', color: '#0284c7' },
  quarter: { icon: '📊', label: 'Kuartal', color: '#06b6d4' },
  period: { icon: '⏳', label: 'Periode', color: '#6366f1' },
  priority: { icon: '⚡', label: 'Prioritas', color: '#e11d48' },
  support: { icon: '🤝', label: 'Support', color: '#0891b2' },
  basis: { icon: '⚙️', label: 'Basis Jadwal', color: '#8b5cf6' },
  month: { icon: '📅', label: 'Bulan', color: '#8b5cf6' },
  year: { icon: '🗓️', label: 'Tahun', color: '#0ea5e9' },
  customer: { icon: '🏢', label: 'Pelanggan', color: '#2563eb' },
  model: { icon: '🚜', label: 'Model', color: '#d97706' },
  productFamily: { icon: '🚜', label: 'Kategori Unit', color: '#f59e0b' },
  location: { icon: '📍', label: 'Lokasi', color: '#059669' },
  job: { icon: '🔧', label: 'Pekerjaan', color: '#db2777' },
  status: { icon: '⏳', label: 'Status', color: '#4f46e5' },
  readiness: { icon: '📦', label: 'Part Ready', color: '#0d9488' },
  warranty: { icon: '🛡️', label: 'Garansi', color: '#10b981' },
  mechanic: { icon: '👷', label: 'Mekanik', color: '#ea580c' },
  unit: { icon: '🔢', label: 'Serial SN', color: '#64748b' },
  general: { icon: '🏷️', label: 'Filter', color: '#6b7280' },
}

export function buildDefaultSuggestions(dbOrCustomers?: any, fallbackCustomers: Customer[] = []): SearchSuggestion[] {
  const suggestions: SearchSuggestion[] = []
  const seenValues = new Set<string>()

  function addSuggestion(s: SearchSuggestion) {
    const key = s.value.trim().toLowerCase()
    if (!key || seenValues.has(key)) return
    seenValues.add(key)
    suggestions.push(s)
  }

  // Resolusi data dari parameter db atau customers array
  const isDb = dbOrCustomers && typeof dbOrCustomers === 'object' && !Array.isArray(dbOrCustomers)
  const customers: Customer[] = isDb ? (dbOrCustomers.customers || []) : (Array.isArray(dbOrCustomers) ? dbOrCustomers : fallbackCustomers)
  const units: Unit[] = isDb ? (dbOrCustomers.units || []) : []
  const servicePlans: ServicePlan[] = isDb ? (dbOrCustomers.servicePlans || []) : []
  const mechanics: Mechanic[] = isDb ? (dbOrCustomers.mechanics || []) : []
  const serviceMatrix = isDb ? (dbOrCustomers.serviceMatrix || []) : []

  // 1. Bulan (Januari - Desember)
  const MONTHS_LIST: SearchSuggestion[] = [
    { value: 'Januari', label: 'Januari', sublabel: 'Bulan Servis (01 · Jan)', category: 'month', keywords: ['jan', 'januari', 'january', '01', '1'] },
    { value: 'Februari', label: 'Februari', sublabel: 'Bulan Servis (02 · Feb)', category: 'month', keywords: ['feb', 'februari', 'february', '02', '2'] },
    { value: 'Maret', label: 'Maret', sublabel: 'Bulan Servis (03 · Mar)', category: 'month', keywords: ['mar', 'maret', 'march', '03', '3'] },
    { value: 'April', label: 'April', sublabel: 'Bulan Servis (04 · Apr)', category: 'month', keywords: ['apr', 'april', '04', '4'] },
    { value: 'Mei', label: 'Mei', sublabel: 'Bulan Servis (05 · May)', category: 'month', keywords: ['mei', 'may', '05', '5'] },
    { value: 'Juni', label: 'Juni', sublabel: 'Bulan Servis (06 · Jun)', category: 'month', keywords: ['jun', 'juni', 'june', '06', '6'] },
    { value: 'Juli', label: 'Juli', sublabel: 'Bulan Servis (07 · Jul)', category: 'month', keywords: ['jul', 'juli', 'july', '07', '7'] },
    { value: 'Agustus', label: 'Agustus', sublabel: 'Bulan Servis (08 · Agu)', category: 'month', keywords: ['agu', 'aug', 'agustus', 'august', '08', '8'] },
    { value: 'September', label: 'September', sublabel: 'Bulan Servis (09 · Sep)', category: 'month', keywords: ['sep', 'september', '09', '9'] },
    { value: 'Oktober', label: 'Oktober', sublabel: 'Bulan Servis (10 · Okt)', category: 'month', keywords: ['okt', 'oct', 'oktober', 'october', '10'] },
    { value: 'November', label: 'November', sublabel: 'Bulan Servis (11 · Nov)', category: 'month', keywords: ['nov', 'november', '11'] },
    { value: 'Desember', label: 'Desember', sublabel: 'Bulan Servis (12 · Des)', category: 'month', keywords: ['des', 'dec', 'desember', 'december', '12'] },
  ]
  for (const m of MONTHS_LIST) addSuggestion(m)

  // 1b. Kuartal (Q1 - Q4)
  addSuggestion({ value: 'Q1', label: 'Q1', sublabel: 'Kuartal 1 (Januari - Maret)', category: 'quarter', keywords: ['q1', 'kuartal 1', 'triwulan 1', 'k1'] })
  addSuggestion({ value: 'Q2', label: 'Q2', sublabel: 'Kuartal 2 (April - Juni)', category: 'quarter', keywords: ['q2', 'kuartal 2', 'triwulan 2', 'k2'] })
  addSuggestion({ value: 'Q3', label: 'Q3', sublabel: 'Kuartal 3 (Juli - September)', category: 'quarter', keywords: ['q3', 'kuartal 3', 'triwulan 3', 'k3'] })
  addSuggestion({ value: 'Q4', label: 'Q4', sublabel: 'Kuartal 4 (Oktober - Desember)', category: 'quarter', keywords: ['q4', 'kuartal 4', 'triwulan 4', 'k4'] })

  // 1c. Bucket Periode Mingguan & Bulanan
  addSuggestion({ value: 'W1', label: 'W1', sublabel: 'Minggu ke-1 / Minggu Ini', category: 'period', keywords: ['w1', 'minggu 1', 'minggu ini', 'this week'] })
  addSuggestion({ value: 'W2', label: 'W2', sublabel: 'Minggu ke-2', category: 'period', keywords: ['w2', 'minggu 2'] })
  addSuggestion({ value: 'W3', label: 'W3', sublabel: 'Minggu ke-3', category: 'period', keywords: ['w3', 'minggu 3'] })
  addSuggestion({ value: 'W4', label: 'W4', sublabel: 'Minggu ke-4', category: 'period', keywords: ['w4', 'minggu 4'] })
  addSuggestion({ value: 'M1', label: 'M1', sublabel: 'Bulan Berjalan (Semua W1-W4)', category: 'period', keywords: ['m1', 'bulan ini', 'this month'] })
  addSuggestion({ value: 'M2', label: 'M2', sublabel: 'Bulan Depan', category: 'period', keywords: ['m2', 'bulan depan', 'next month'] })

  // 2. Tahun (Tahun dari database + sekitarnya)
  const currentYear = new Date().getFullYear()
  const yearSet = new Set<string>([
    String(currentYear - 2),
    String(currentYear - 1),
    String(currentYear),
    String(currentYear + 1),
    String(currentYear + 2),
  ])
  for (const p of servicePlans) {
    if (p.plannedDate && p.plannedDate.length >= 4) {
      const y = p.plannedDate.slice(0, 4)
      if (/^\d{4}$/.test(y)) yearSet.add(y)
    }
  }
  for (const u of units) {
    if (u.deliveryDate && u.deliveryDate.length >= 4) {
      const y = u.deliveryDate.slice(0, 4)
      if (/^\d{4}$/.test(y)) yearSet.add(y)
    }
  }
  const sortedYears = Array.from(yearSet).sort()
  for (const yr of sortedYears) {
    addSuggestion({ value: yr, label: yr, sublabel: `Tahun Servis / Data (${yr})`, category: 'year' })
  }

  // 3. Pekerjaan (Job & Presets)
  addSuggestion({ value: 'PS2 or PS3', label: 'PS2 or PS3', sublabel: 'Pilihan Servis PS2 atau PS3', category: 'job', keywords: ['ps2', 'ps3', 'or'] })
  addSuggestion({ value: 'PS1 or PS2 or PS3', label: 'PS1 or PS2 or PS3', sublabel: 'Pilihan Servis PS1/PS2/PS3', category: 'job', keywords: ['ps1', 'ps2', 'ps3', 'or'] })
  addSuggestion({ value: 'PS1', label: 'PS1', sublabel: 'Periodic Service 1 (250H)', category: 'job' })
  addSuggestion({ value: 'PS2', label: 'PS2', sublabel: 'Periodic Service 2 (500H)', category: 'job' })
  addSuggestion({ value: 'PS3', label: 'PS3', sublabel: 'Periodic Service 3 (1000H)', category: 'job' })
  addSuggestion({ value: 'FGC', label: 'FGC', sublabel: 'Final General Check (50H)', category: 'job' })
  addSuggestion({ value: 'General Check', label: 'General Check', sublabel: 'Pemeriksaan Umum', category: 'job' })
  addSuggestion({ value: 'Overhaul', label: 'Overhaul', sublabel: 'Pekerjaan Overhaul', category: 'job' })
  addSuggestion({ value: 'Non-PS', label: 'Non-PS', sublabel: 'Kebutuhan Part Selain PS (RPL / Proyek / SVC / Repair)', category: 'job', keywords: ['non-ps', 'non ps', 'svc', 'req service', 'service request', 'repair', 'proyek'] })
  addSuggestion({ value: 'REQ SERVICE', label: 'REQ SERVICE', sublabel: 'Customer / Kebutuhan Borongan RPL (Non-PS)', category: 'customer', keywords: ['req service', 'req', 'request service', 'service request'] })
  for (const p of servicePlans) {
    if (p.job?.trim()) {
      const j = p.job.trim()
      addSuggestion({ value: j, label: j, sublabel: 'Pekerjaan Servis', category: 'job' })
    }
  }

  // 3b. Basis Penjadwalan
  addSuggestion({ value: 'Basis HM', label: 'Basis HM', sublabel: 'Penjadwalan Berdasarkan Hour Meter', category: 'basis', keywords: ['basis hm', 'hm', 'hour meter', 'hourmeter'] })
  addSuggestion({ value: 'Basis Kalender', label: 'Basis Kalender', sublabel: 'Penjadwalan Berdasarkan Kalender Tanggal', category: 'basis', keywords: ['basis kalender', 'kalender', 'calendar'] })
  addSuggestion({ value: 'Basis Manual', label: 'Basis Manual', sublabel: 'Penjadwalan Manual / Ad-hoc', category: 'basis', keywords: ['basis manual', 'manual'] })

  // 4. Status Servis & Status Unit
  addSuggestion({ value: 'planned or overdue', label: 'Planned or Overdue', sublabel: 'Jadwal Terencana atau Terlambat (Aktif)', category: 'status', keywords: ['planned', 'overdue', 'terjadwal', 'terlambat', 'or'] })
  addSuggestion({ value: 'planned', label: 'Planned', sublabel: 'Jadwal Terencana', category: 'status', keywords: ['terjadwal', 'plan', 'rencana'] })
  addSuggestion({ value: 'in-progress', label: 'In Progress', sublabel: 'Sedang Berjalan (Servis)', category: 'status', keywords: ['berjalan', 'progress', 'proses', 'inprogress', 'sedang berjalan', 'sedang servis'] })
  addSuggestion({ value: 'overdue', label: 'Overdue', sublabel: 'Terlambat / Lewat Jadwal', category: 'status', keywords: ['lewat', 'terlambat', 'telat', 'jatuh tempo'] })
  addSuggestion({ value: 'done', label: 'Done', sublabel: 'Pekerjaan Selesai', category: 'status', keywords: ['selesai', 'tuntas'] })
  addSuggestion({ value: 'pending', label: 'Pending', sublabel: 'Servis Ditunda / Menunggu', category: 'status', keywords: ['tertunda', 'tunda', 'hold', 'menunggu'] })
  addSuggestion({ value: 'canceled', label: 'Canceled', sublabel: 'Jadwal Servis Dibatalkan', category: 'status', keywords: ['batal', 'dibatalkan', 'cancelled'] })
  addSuggestion({ value: 'active', label: 'Active', sublabel: 'Unit Beroperasi / Aktif', category: 'status', keywords: ['aktif', 'jalan', 'operasi'] })
  addSuggestion({ value: 'breakdown', label: 'Breakdown', sublabel: 'Unit Rusak / BD', category: 'status', keywords: ['rusak', 'bd', 'mati'] })
  addSuggestion({ value: 'standby', label: 'Standby', sublabel: 'Unit Siaga / Cadangan', category: 'status', keywords: ['siaga', 'cadangan'] })

  // 5. Kesiapan Part
  addSuggestion({ value: 'ready or partial', label: 'Ready or Partial', sublabel: 'Spare Part Siap atau Sebagian', category: 'readiness', keywords: ['ready', 'partial', 'siap', 'sebagian', 'or'] })
  addSuggestion({ value: 'ready', label: 'Ready', sublabel: 'Spare Part Siap Lengkap', category: 'readiness', keywords: ['siap', 'lengkap'] })
  addSuggestion({ value: 'partial', label: 'Partial', sublabel: 'Spare Part Sebagian', category: 'readiness', keywords: ['sebagian'] })
  addSuggestion({ value: 'not-ready', label: 'Not Ready', sublabel: 'Spare Part Belum Siap', category: 'readiness', keywords: ['belum siap', 'kosong', 'indent'] })
  addSuggestion({ value: 'by-customer', label: 'By Customer', sublabel: 'Disediakan Pelanggan / Customer', category: 'readiness', keywords: ['by customer', 'by-customer', 'customer', 'pelanggan', 'cust', 'by cust'] })

  // 6. Model Unit
  for (const u of units) {
    if (u.model?.trim()) {
      const m = u.model.trim()
      addSuggestion({
        value: m,
        label: m,
        sublabel: `Model Unit · ${u.productFamily || 'Alat Berat'}`,
        category: 'model',
      })
      const cleanM = cleanModel(m)
      if (cleanM && cleanM.toLowerCase() !== m.toLowerCase()) {
        addSuggestion({
          value: cleanM,
          label: cleanM,
          sublabel: `Model Unit (Base) · ${cleanM}`,
          category: 'model',
        })
      }
    }
  }
  for (const p of servicePlans) {
    if (p.unitModel?.trim()) {
      const m = p.unitModel.trim()
      addSuggestion({
        value: m,
        label: m,
        sublabel: 'Model Unit',
        category: 'model',
      })
      const cleanM = cleanModel(m)
      if (cleanM && cleanM.toLowerCase() !== m.toLowerCase()) {
        addSuggestion({
          value: cleanM,
          label: cleanM,
          sublabel: `Model Unit (Base) · ${cleanM}`,
          category: 'model',
        })
      }
    }
  }
  for (const mat of serviceMatrix) {
    if (mat.model?.trim()) {
      const m = mat.model.trim()
      addSuggestion({
        value: m,
        label: m,
        sublabel: `Model Matrix · ${mat.productFamily || ''}`,
        category: 'model',
      })
    }
  }

  // 7. Product Family (Kategori Alat Berat)
  for (const u of units) {
    if (u.productFamily?.trim()) {
      const pf = u.productFamily.trim()
      addSuggestion({ value: pf, label: pf, sublabel: 'Kategori Alat Berat', category: 'general' })
    }
  }
  for (const mat of serviceMatrix) {
    if (mat.productFamily?.trim()) {
      const pf = mat.productFamily.trim()
      addSuggestion({ value: pf, label: pf, sublabel: 'Kategori Alat Berat', category: 'general' })
    }
  }

  // 8. Lokasi & Area Zone
  const knownLocations = [
    'Belitung',
    'Kelapa Kampit',
    'Tanjung Pandan',
    'Manggar',
    'Palembang',
    'Lahat',
    'Muara Enim',
    'Bangka',
    'Pangkal Pinang',
  ]
  for (const loc of knownLocations) {
    addSuggestion({ value: loc, label: loc, sublabel: 'Lokasi Operasional', category: 'location' })
  }
  for (const u of units) {
    if (u.location?.trim()) {
      addSuggestion({ value: u.location.trim(), label: u.location.trim(), sublabel: 'Lokasi Unit', category: 'location' })
    }
    if (u.areaZone?.trim()) {
      addSuggestion({ value: u.areaZone.trim(), label: u.areaZone.trim(), sublabel: 'Zona Area Unit', category: 'location' })
    }
  }
  for (const c of customers) {
    if (c.location?.trim()) {
      addSuggestion({ value: c.location.trim(), label: c.location.trim(), sublabel: `Lokasi Pelanggan · ${c.name}`, category: 'location' })
    }
    if (c.areaZone?.trim()) {
      addSuggestion({ value: c.areaZone.trim(), label: c.areaZone.trim(), sublabel: `Zona Pelanggan · ${c.name}`, category: 'location' })
    }
  }
  for (const p of servicePlans) {
    if (p.location?.trim()) {
      addSuggestion({ value: p.location.trim(), label: p.location.trim(), sublabel: 'Lokasi Servis', category: 'location' })
    }
    if (p.areaZone?.trim()) {
      addSuggestion({ value: p.areaZone.trim(), label: p.areaZone.trim(), sublabel: 'Zona Servis', category: 'location' })
    }
  }

  // 9. Pelanggan Resmi & Singkatan
  for (const [fullName, aliases] of Object.entries(KNOWN_CUSTOMER_ALIASES)) {
    const code = KNOWN_CUSTOMER_CODES[fullName] || aliases[0]
    if (code) {
      addSuggestion({ value: code, label: code, sublabel: fullName, category: 'customer', keywords: aliases })
    }
    for (const alias of aliases) {
      if (alias !== code) {
        addSuggestion({ value: alias, label: alias, sublabel: `${code ? code + ' · ' : ''}${fullName}`, category: 'customer', keywords: [code, fullName] })
      }
    }
    addSuggestion({ value: fullName, label: fullName, sublabel: `Kode: ${code || aliases.join(', ')}`, category: 'customer', keywords: aliases })
  }

  // 10. Customer Dinamis Database
  for (const c of customers) {
    if (!c || !c.name) continue
    const code = getCustomerCode(c.name, c.code)
    const shortName = getCustomerShortName(c.name)
    if (code && code !== 'CUS') {
      addSuggestion({ value: code, label: code, sublabel: c.name, category: 'customer', keywords: [shortName, c.name] })
    }
    if (shortName && shortName !== c.name && shortName.length > 2) {
      addSuggestion({ value: shortName, label: shortName, sublabel: `${code ? code + ' · ' : ''}${c.name}`, category: 'customer', keywords: [code, c.name] })
    }
    addSuggestion({ value: c.name, label: c.name, sublabel: `Kode: ${code}`, category: 'customer', keywords: [code, shortName] })
  }

  // 11. Mekanik Servis
  for (const m of mechanics) {
    if (m.name?.trim()) {
      addSuggestion({ value: m.name.trim(), label: m.name.trim(), sublabel: 'Mekanik Servis', category: 'mechanic' })
    }
  }

  // 12. Serial Number Unit (dari units & servicePlans)
  for (const u of units) {
    if (u.serial?.trim()) {
      const sn = u.serial.trim()
      addSuggestion({
        value: sn,
        label: sn,
        sublabel: `Serial SN · ${u.model || ''}`,
        category: 'unit',
        keywords: [sn, sn.toLowerCase(), u.model || ''],
      })
    }
  }
  for (const p of servicePlans) {
    if (p.serial?.trim()) {
      const sn = p.serial.trim()
      addSuggestion({
        value: sn,
        label: sn,
        sublabel: `Serial SN (Plan) · ${p.unitModel || ''}`,
        category: 'unit',
        keywords: [sn, sn.toLowerCase(), p.unitModel || ''],
      })
    }
  }

  // 13. Prioritas & Alert (Prior, H-7, H-30)
  addSuggestion({ value: 'Prior', label: 'Prior', sublabel: 'Pusat Alert / Prioritas (Overdue + H-7 + H-30 + Warranty)', category: 'priority', keywords: ['prior', 'urgent', 'mendesak', 'prioritas', 'alert'] })
  addSuggestion({ value: 'H-7', label: 'H-7', sublabel: 'Alert Jatuh Tempo Mendekat (H-7)', category: 'priority', keywords: ['h-7', 'h7', 'h - 7'] })
  addSuggestion({ value: 'H-30', label: 'H-30', sublabel: 'Alert Jatuh Tempo Bulan Ini (H-30)', category: 'priority', keywords: ['h-30', 'h30', 'h - 30'] })

  // 14. Dukungan Part (Support)
  addSuggestion({ value: 'bp', label: 'By BP', sublabel: 'Dukungan Internal BP / Principal', category: 'support', keywords: ['bp', 'bina pertiwi', 'principal', 'pricipal', 'prinsipal', 'by bp', 'by principal'] })
  addSuggestion({ value: 'principal', label: 'By Principal', sublabel: 'Disediakan Principal (Bina Pertiwi)', category: 'support', keywords: ['principal', 'pricipal', 'prinsipal', 'by principal', 'bp', 'bina pertiwi'] })

  // 15. Warranty
  addSuggestion({ value: 'warranty', label: 'Warranty', sublabel: 'Unit Dalam Garansi', category: 'warranty', keywords: ['garansi'] })
  addSuggestion({ value: 'not warranty', label: 'Not Warranty', sublabel: 'Unit Lewat Garansi', category: 'warranty', keywords: ['tidak garansi', 'habis garansi'] })

  return suggestions
}

/**
 * Mencari suggestion yang cocok dengan teks input.
 * Mengembalikan null jika input adalah kata asal/tidak terdefinisi.
 */
export function findMatchingDefinedSuggestion(
  rawText: string,
  suggestions: SearchSuggestion[]
): SearchSuggestion | null {
  const q = rawText.trim().toLowerCase()
  if (!q) return null

  // -2. Cek jika rentang tanggal fleksibel (misal: 1-1-26 - 31-12-26, 1-1-2026 - 31-12-2026, 1/1/26 s/d 31/12/26)
  const parsedRange = parseFlexibleDateRangeString(rawText)
  if (parsedRange) {
    return {
      value: parsedRange.display,
      label: parsedRange.display,
      sublabel: `Filter Rentang Tanggal (${parsedRange.display})`,
      category: 'date-range',
    }
  }

  // -1. Cek jika tanggal fleksibel (misal: 1-1-26, 1/1/26, 1/1/2026, 25-09-2026, 09/2026)
  const parsedDate = parseFlexibleDateString(rawText)
  if (parsedDate) {
    return {
      value: parsedDate.display,
      label: parsedDate.display,
      sublabel: `Filter Tanggal (${parsedDate.display})`,
      category: 'date',
    }
  }

  // 0. Cek jika 4 digit tahun (2000 - 2099)
  if (/^\d{4}$/.test(q)) {
    const yNum = parseInt(q, 10)
    if (yNum >= 2000 && yNum <= 2099) {
      const existing = suggestions.find((s) => s.category === 'year' && s.value === q)
      if (existing) return existing
      return { value: q, label: q, sublabel: `Tahun Servis / Data (${q})`, category: 'year' }
    }
  }

  // 1. Exact value match
  const exactVal = suggestions.find((s) => s.value.toLowerCase() === q)
  if (exactVal) return exactVal

  // 2. Exact label match
  const exactLab = suggestions.find((s) => s.label.toLowerCase() === q)
  if (exactLab) return exactLab

  // 3. Keywords exact match
  const kwMatch = suggestions.find((s) => s.keywords?.some((k) => k.toLowerCase() === q))
  if (kwMatch) return kwMatch

  // 4. Sublabel exact word match
  const subMatch = suggestions.find((s) => {
    const sub = (s.sublabel || '').toLowerCase()
    return sub === q || sub.startsWith(q + ' ') || sub.includes(' ' + q + ' ') || sub.endsWith(' ' + q)
  })
  if (subMatch) return subMatch

  // 5. Prefix match (minimal 2 karakter)
  if (q.length >= 2) {
    const prefixMatch = suggestions.find(
      (s) => s.value.toLowerCase().startsWith(q) || s.label.toLowerCase().startsWith(q)
    )
    if (prefixMatch) return prefixMatch
  }

  // 6. Substring match (minimal 3 karakter)
  if (q.length >= 3) {
    const subValMatch = suggestions.find(
      (s) => s.value.toLowerCase().includes(q) || s.label.toLowerCase().includes(q)
    )
    if (subValMatch) return subValMatch
  }

  return null
}

/**
 * Memvalidasi dan meresolusi query teks menjadi nilai chip yang terdefinisi.
 * Mendukung klausa 'or' (misal: "PS2 or PS3", "SWP or AKS", "planned or overdue").
 * Mengembalikan null jika input tidak valid / kata asal.
 */
export function validateAndResolveQuery(
  rawText: string,
  suggestions: SearchSuggestion[]
): string | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null

  // Cek jika tanggal fleksibel langsung
  const parsedDate = parseFlexibleDateString(trimmed)
  if (parsedDate) return parsedDate.display

  // Cek apakah langsung cocok dengan salah satu suggestion (misal preset "PS2 or PS3", "planned or overdue")
  const directMatch = findMatchingDefinedSuggestion(trimmed, suggestions)
  if (directMatch) return directMatch.value

  // Jika mengandung operator ' or ' / ' OR ' / '|' / '||'
  if (/\s+(?:or|OR|\||\|\|)\s+/.test(trimmed)) {
    const parts = trimmed.split(/\s+(?:or|OR|\||\|\|)\s+/).map((p) => p.trim()).filter(Boolean)
    if (parts.length > 1) {
      const resolvedParts: string[] = []
      for (const p of parts) {
        const match = findMatchingDefinedSuggestion(p, suggestions)
        if (!match) return null // Sub-bagian tidak dikenali
        resolvedParts.push(match.value)
      }
      return resolvedParts.join(' or ')
    }
  }

  return null
}

export interface ExpandableSearchFilterProps {
  chips: string[]
  onChipsChange: (chips: string[]) => void
  pendingText: string
  onPendingTextChange: (text: string) => void
  placeholder?: string
  defaultExpanded?: boolean
  className?: string
  style?: React.CSSProperties
  onReset?: () => void
  customers?: Customer[]
  suggestions?: SearchSuggestion[]
  db?: DB | any
}

export const ExpandableSearchFilter: React.FC<ExpandableSearchFilterProps> = ({
  chips,
  onChipsChange,
  pendingText,
  onPendingTextChange,
  placeholder = 'Ketik "SWP, plan, PS2 or PS3"...',
  defaultExpanded = false,
  className,
  style,
  onReset,
  customers = [],
  suggestions,
  db,
}) => {
  const activeCount = chips.length + (pendingText.trim() ? 1 : 0)
  const hasFilters = activeCount > 0
  const [isExpanded, setIsExpanded] = useState<boolean>(defaultExpanded)
  const [isFocused, setIsFocused] = useState(false)
  const [alignRight, setAlignRight] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1)
  const [validationError, setValidationError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Master suggestions (mencakup Pelanggan, Model, Lokasi, Bulan, Tahun, Job, Status, Mekanik, dll.)
  const allSuggestions = useMemo(() => {
    if (suggestions && suggestions.length > 0) return suggestions
    return buildDefaultSuggestions(db || customers, customers)
  }, [suggestions, db, customers])

  // Filtered suggestions sesuai teks yang sedang diketik
  const filteredSuggestions = useMemo(() => {
    const q = pendingText.trim().toLowerCase()
    if (!q) {
      // Default rekomendasi saat input masih kosong: tampilkan beragam kategori populer
      const defaultCategories = ['priority', 'support', 'job', 'status', 'readiness', 'month', 'year', 'customer', 'model', 'location']
      const picked: SearchSuggestion[] = []
      for (const cat of defaultCategories) {
        const items = allSuggestions.filter((s) => s.category === cat && !chips.some((c) => c.toLowerCase() === s.value.toLowerCase()))
        picked.push(...items.slice(0, 2))
      }
      return picked.slice(0, 10)
    }

    // Scoring relevansi pencarian agar saran yang paling relevan (misal prefix match atau serial number match) muncul di atas
    return allSuggestions
      .map((item) => {
        if (chips.some((c) => c.toLowerCase() === item.value.toLowerCase())) return null
        const val = item.value.toLowerCase()
        const lab = item.label.toLowerCase()
        const sub = (item.sublabel || '').toLowerCase()
        const kw = (item.keywords || []).map((k) => k.toLowerCase()).join(' ')

        let score = 0
        if (val === q || lab === q) score += 100
        else if (val.startsWith(q) || lab.startsWith(q)) score += 50
        else if (val.includes(q) || lab.includes(q)) {
          score += 30
          // Prioritas ekstra untuk serial number jika sebagian substring cocok di tengah/akhir
          if (item.category === 'unit') score += 15
        } else if (kw.includes(q)) score += 20
        else if (sub.includes(q)) score += 10

        if (score === 0) return null
        return { item, score }
      })
      .filter((entry): entry is { item: SearchSuggestion; score: number } => entry !== null)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item)
      .slice(0, 12)
  }, [allSuggestions, pendingText, chips])

  // Reset highlight index bila daftar saran berubah
  useEffect(() => {
    setHighlightedIndex(-1)
  }, [filteredSuggestions.length, pendingText])

  // Focus input saat popover terbuka
  useEffect(() => {
    if (isExpanded) {
      inputRef.current?.focus()
    }
  }, [isExpanded])

  // Evaluasi alignment popover (left vs right) agar tidak overflow tepi layar
  useEffect(() => {
    if (isExpanded && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect()
      if (window.innerWidth - rect.left < 450 && rect.right > 400) {
        setAlignRight(true)
      } else {
        setAlignRight(false)
      }
    }
  }, [isExpanded])

  const commitPendingText = useCallback(
    (text: string, silentReject = false) => {
      const trimmed = text.trim()
      if (!trimmed) return

      // Split clauses jika ada koma (misal paste "SWP, September, PS2")
      const clauses = trimmed.includes(',')
        ? trimmed.split(',').map((c) => c.trim()).filter(Boolean)
        : [trimmed]

      const validResolved: string[] = []
      let firstInvalid: string | null = null

      for (const clause of clauses) {
        const resolved = validateAndResolveQuery(clause, allSuggestions)
        if (resolved) {
          if (!chips.some((c) => c.toLowerCase() === resolved.toLowerCase()) && !validResolved.includes(resolved)) {
            validResolved.push(resolved)
          }
        } else {
          firstInvalid = clause
        }
      }

      if (validResolved.length > 0) {
        onChipsChange([...chips, ...validResolved])
        onPendingTextChange('')
        setValidationError(null)
      }

      if (firstInvalid && !silentReject) {
        setValidationError(`"${firstInvalid}" tidak terdaftar dalam data (Bulan, Tahun, Model, Lokasi, Job, Pelanggan, dll.)`)
      } else if (!firstInvalid) {
        onPendingTextChange('')
      }
    },
    [chips, onChipsChange, onPendingTextChange, allSuggestions]
  )

  const selectSuggestion = (item: SearchSuggestion) => {
    if (!chips.some((c) => c.toLowerCase() === item.value.toLowerCase())) {
      onChipsChange([...chips, item.value])
    }
    onPendingTextChange('')
    setValidationError(null)
    setHighlightedIndex(-1)
    inputRef.current?.focus()
  }

  // Klik di luar menutup popover dan menyimpan kata yang sedang diketik (bila valid)
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsFocused(false)
        if (pendingText.trim()) {
          commitPendingText(pendingText, true)
        }
        setIsExpanded(false)
      }
    }

    document.addEventListener('mousedown', handleOutsideClick)
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [pendingText, commitPendingText])

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (filteredSuggestions.length > 0) {
        e.preventDefault()
        setHighlightedIndex((prev) => (prev < filteredSuggestions.length - 1 ? prev + 1 : 0))
      }
    } else if (e.key === 'ArrowUp') {
      if (filteredSuggestions.length > 0) {
        e.preventDefault()
        setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredSuggestions.length - 1))
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      // Jika ada saran yang sedang dipilih/highlight via panah keyboard
      if (filteredSuggestions.length > 0 && highlightedIndex >= 0 && filteredSuggestions[highlightedIndex]) {
        selectSuggestion(filteredSuggestions[highlightedIndex])
      } else if (pendingText.trim()) {
        commitPendingText(pendingText.trim())
      }
    } else if (e.key === ',') {
      e.preventDefault()
      if (pendingText.trim()) {
        commitPendingText(pendingText.trim())
      }
    } else if (e.key === ' ' && !pendingText.trim()) {
      // Abaikan spasi jika input masih kosong agar tidak diawali spasi berlebih
      e.preventDefault()
    } else if (e.key === 'Backspace' && !pendingText && chips.length > 0) {
      onChipsChange(chips.slice(0, -1))
    } else if (e.key === 'Escape') {
      setIsFocused(false)
      if (pendingText.trim()) {
        commitPendingText(pendingText, true)
      }
      setIsExpanded(false)
    }
  }

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text')
    if (
      pasted.includes(',') ||
      pasted.includes(' or ') ||
      pasted.includes(' OR ') ||
      pasted.includes('|')
    ) {
      e.preventDefault()
      const combined = `${pendingText} ${pasted}`.trim()
      commitPendingText(combined)
    }
  }

  const removeChip = (idxToRemove: number) => {
    onChipsChange(chips.filter((_, idx) => idx !== idxToRemove))
  }

  const handleClearAll = (e?: React.MouseEvent) => {
    if (e) e.stopPropagation()
    onChipsChange([])
    onPendingTextChange('')
    if (onReset) onReset()
    setIsExpanded(false)
  }

  const toggleExpand = (e: React.MouseEvent) => {
    e.stopPropagation()
    setIsExpanded((prev) => {
      const next = !prev
      if (!next && pendingText.trim()) {
        commitPendingText(pendingText)
      }
      return next
    })
  }

  return (
    <div
      ref={containerRef}
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        flexShrink: 0,
        ...style,
      }}
    >
      {/* Trigger Button Tetap (Fixed size, tidak mendesak tombol lain saat dibuka) */}
      <button
        type="button"
        onClick={toggleExpand}
        className={`btn small ${hasFilters || isExpanded ? 'primary' : 'ghost'} ${className || ''}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 10px',
          borderRadius: 8,
          height: 30,
          border: hasFilters || isExpanded ? '1px solid var(--accent)' : '1px solid var(--border)',
          background: hasFilters || isExpanded ? 'var(--accent-soft)' : 'var(--panel)',
          color: hasFilters || isExpanded ? 'var(--accent)' : 'var(--text-soft)',
          cursor: 'pointer',
          transition: 'all 0.15s ease',
          whiteSpace: 'nowrap',
          flexShrink: 0,
        }}
        title={
          hasFilters
            ? `Filter Aktif (${activeCount}): ${chips.join(', ')}. Klik untuk melihat / edit.`
            : 'Buka Search Bar Multi-Filter (Koma / Spasi = AND, "or" = OR)'
        }
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <line x1="21" y1="21" x2="16.65" y2="16.65" />
        </svg>
        <span style={{ fontSize: '12px', fontWeight: hasFilters || isExpanded ? 700 : 500 }}>
          {hasFilters ? `Filter (${activeCount})` : 'Cari'}
        </span>
        <span style={{ fontSize: '9px', opacity: 0.7, marginLeft: -2 }}>
          {isExpanded ? '▲' : '▼'}
        </span>
        {hasFilters && (
          <span
            onClick={handleClearAll}
            style={{
              marginLeft: 3,
              cursor: 'pointer',
              borderRadius: '50%',
              padding: '0 3px',
              fontSize: '12px',
              fontWeight: 'bold',
              color: 'var(--danger)',
              lineHeight: 1,
            }}
            title="Reset semua filter pencarian"
          >
            ×
          </span>
        )}
      </button>

      {/* Floating Popover Dropdown (Muncul melayang tanpa menggeser tombol lain) */}
      {isExpanded && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: alignRight ? 'auto' : 0,
            right: alignRight ? 0 : 'auto',
            zIndex: 1200,
            width: '450px',
            maxWidth: 'min(92vw, 490px)',
            background: 'var(--panel)',
            border: '1px solid var(--border)',
            borderRadius: '10px',
            boxShadow: '0 12px 32px -4px rgba(0, 0, 0, 0.22), 0 4px 12px rgba(0, 0, 0, 0.08)',
            padding: '11px 13px',
            display: 'flex',
            flexDirection: 'column',
            gap: '9px',
            boxSizing: 'border-box',
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header Popover */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: 'var(--text)' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span>Filter Pencarian</span>
              {hasFilters && (
                <span
                  style={{
                    fontSize: '10.5px',
                    color: 'var(--accent)',
                    background: 'var(--accent-soft)',
                    padding: '1px 6px',
                    borderRadius: '10px',
                    fontWeight: 600,
                  }}
                >
                  {activeCount} aktif
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {hasFilters && (
                <button
                  type="button"
                  onClick={() => {
                    onChipsChange([])
                    onPendingTextChange('')
                    if (onReset) onReset()
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--danger, #ef4444)',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                  title="Reset semua filter pencarian"
                >
                  Reset Semua
                </button>
              )}
              <button
                type="button"
                onClick={toggleExpand}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--muted)',
                  fontSize: '13px',
                  fontWeight: 'bold',
                  cursor: 'pointer',
                  padding: '0 4px',
                  lineHeight: 1,
                }}
                title="Tutup pencarian"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Input Box dengan Chips */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '5px',
              padding: '4px 8px',
              borderRadius: '8px',
              border: isFocused ? '1px solid var(--accent)' : '1px solid var(--border)',
              background: 'var(--bg-soft, rgba(0, 0, 0, 0.02))',
              boxShadow: isFocused ? '0 0 0 2px rgba(37, 99, 235, 0.15)' : 'none',
              minHeight: '34px',
              cursor: 'text',
              transition: 'border-color 0.15s, box-shadow 0.15s',
            }}
            onClick={() => inputRef.current?.focus()}
          >
            {chips.map((chip, idx) => (
              <span
                key={`${chip}-${idx}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 7px',
                  borderRadius: 5,
                  background: 'var(--panel-hover, rgba(0, 0, 0, 0.06))',
                  color: 'var(--accent)',
                  border: '1px solid var(--accent)',
                  fontSize: '11.5px',
                  fontWeight: 600,
                  lineHeight: 1.4,
                  whiteSpace: 'nowrap',
                }}
              >
                <span>{chip}</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeChip(idx)
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--muted)',
                    padding: '0 1px',
                    fontSize: '12px',
                    lineHeight: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    fontWeight: 'bold',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--danger)')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--muted)')}
                  title={`Hapus "${chip}"`}
                >
                  ×
                </button>
              </span>
            ))}

            <input
              ref={inputRef}
              type="text"
              value={pendingText}
              onChange={(e) => onPendingTextChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              onFocus={() => setIsFocused(true)}
              onBlur={() => setIsFocused(false)}
              placeholder={chips.length === 0 ? placeholder : 'Tambah filter (koma/pilih)...'}
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--text)',
                fontSize: '12px',
                flex: '1 1 120px',
                minWidth: '100px',
                padding: '3px 0',
                margin: 0,
              }}
            />
          </div>

          {/* Pesan Peringatan Input Tidak Terdaftar / Asal */}
          {validationError && (
            <div
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                color: '#ef4444',
                fontSize: '11px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <span style={{ fontSize: '13px' }}>⚠️</span>
              <span>{validationError}</span>
            </div>
          )}

          {/* Daftar Rekomendasi (Klik atau Navigasi Panah Bawah/Atas + Enter) */}
          {filteredSuggestions.length > 0 ? (
            <div
              style={{
                maxHeight: '210px',
                overflowY: 'auto',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--panel)',
                display: 'flex',
                flexDirection: 'column',
                boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.03)',
              }}
            >
              <div
                style={{
                  padding: '4px 9px',
                  fontSize: '10px',
                  fontWeight: 700,
                  color: 'var(--muted)',
                  background: 'var(--bg-soft)',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  letterSpacing: '0.4px',
                }}
              >
                <span>DATA TERDEFINISI (KLIK ATAU ↑↓ ENTER)</span>
                <span style={{ fontSize: '9.5px', fontWeight: 500 }}>
                  {filteredSuggestions.length} pilihan
                </span>
              </div>
              {filteredSuggestions.map((item, idx) => {
                const isSelected = idx === highlightedIndex
                const meta = item.category ? CATEGORY_META[item.category] || CATEGORY_META.general : CATEGORY_META.general

                return (
                  <div
                    key={`${item.value}-${idx}`}
                    ref={(el) => {
                      if (isSelected && el) {
                        el.scrollIntoView({ block: 'nearest' })
                      }
                    }}
                    onClick={() => selectSuggestion(item)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    style={{
                      padding: '6px 10px',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: isSelected ? 'var(--accent-soft, rgba(37, 99, 235, 0.12))' : 'transparent',
                      borderLeft: isSelected ? '3px solid var(--accent)' : '3px solid transparent',
                      transition: 'background 0.08s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '7px', overflow: 'hidden' }}>
                      <span style={{ fontSize: '13px', flexShrink: 0 }}>{meta.icon}</span>
                      <span
                        style={{
                          fontSize: '11px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: isSelected ? 'var(--accent)' : 'var(--bg-soft)',
                          color: isSelected ? '#ffffff' : 'var(--accent)',
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        {item.value}
                      </span>
                      <span
                        style={{
                          fontSize: '9px',
                          fontWeight: 700,
                          padding: '1px 5px',
                          borderRadius: '4px',
                          background: meta.color + '1a',
                          color: meta.color,
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          textTransform: 'uppercase',
                          letterSpacing: '0.3px',
                        }}
                      >
                        {meta.label}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          color: isSelected ? 'var(--text)' : 'var(--muted)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          fontWeight: isSelected ? 600 : 400,
                        }}
                      >
                        {item.sublabel ? item.sublabel : item.label}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: '10px',
                        color: 'var(--accent)',
                        opacity: isSelected ? 1 : 0,
                        fontWeight: 700,
                        flexShrink: 0,
                        marginLeft: 6,
                      }}
                    >
                      Pilih ↵
                    </span>
                  </div>
                )
              })}
            </div>
          ) : pendingText.trim() ? (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                background: 'var(--panel)',
                textAlign: 'center',
                fontSize: '11.5px',
                color: 'var(--muted)',
              }}
            >
              <div style={{ fontSize: '16px', marginBottom: '3px' }}>🔍</div>
              <div style={{ fontWeight: 600, color: 'var(--text)' }}>
                Tidak ada data yang cocok dengan "{pendingText.trim()}"
              </div>
              <div style={{ fontSize: '10px', marginTop: '2px', opacity: 0.85 }}>
                Hanya data terdaftar (Bulan, Tahun, Model, Lokasi, Job, Pelanggan, dll.) yang dapat dijadikan chip filter.
              </div>
            </div>
          ) : null}

          {/* Petunjuk Penggunaan */}
          <div
            style={{
              fontSize: '10.5px',
              color: 'var(--muted)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '5px',
              lineHeight: 1.4,
              paddingTop: '2px',
            }}
          >
            <span style={{ color: 'var(--accent)', flexShrink: 0 }}>💡</span>
            <span>
              Ketik <strong>Koma (,)</strong> atau <strong>Enter</strong> untuk jadikan chip • Hanya data terdaftar (Bulan, Tahun, Model, Lokasi, Job, dll.) yang diterima • Gunakan{' '}
              <strong>Spasi</strong> untuk klausa <strong>or</strong> (misal:{' '}
              <code style={{ background: 'var(--bg-soft)', padding: '1px 4px', borderRadius: 3 }}>
                PS2 or PS3
              </code>
              ).
            </span>
          </div>
        </div>
      )}
    </div>
  )
}

export default ExpandableSearchFilter
