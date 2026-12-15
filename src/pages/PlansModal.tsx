import { useEffect, useMemo, useRef, useState } from 'react'
import type { ServicePlan, PartRequirement, Unit, Customer, ServiceMatrixEntry, PlanBasis, Mechanic } from '../types'
import { newId, upsert, remove } from '../db'
import { useApp } from '../useApp'
import { WA_ADMIN } from '../waAdmin'
import { useAuth } from '../auth'
import { Modal } from '../ui/Modal'
import { DatePicker } from '../ui/DatePicker'
import { nextPlanTemplate, computePlannedDate, normalizeAreaZone, getMatrixPartsForPlan, inferProductFamily, matrixFor, cleanModel, cleanZoneName, checkWarrantyWindow, BRANCH_HUB_MAP, buildLocationSuggestions, normalizeBranchCode } from '../rules'
import { fmt, todayISO, MONTHS } from '../dates'
import { notify } from '../export'
import { getCustomerCode, getCustomerAliases } from '../customerColors'
import { findCustomer, normalizeCustomerName, isMechanic } from '../selectors'
import { Badge } from '../ui/Badge'
import { IconCheckCircle } from '../ui/Icons'
import { getEquipmentWarrantyEnd, EQUIPMENT_WARRANTY_LIST } from '../warrantyData'
import { BP_NET_DOCS, bpNetFileUrl, getBpNetRefForUnit } from '../bpNetRefs'



export interface SuggestionItem {
  value: string
  label?: string
  sublabel?: string
  badge?: string
  badgeTone?: 'blue' | 'green' | 'amber' | 'neutral'
  priority?: boolean
  searchTerms?: string[]
}

// Dropdown saran custom dengan dukungan prioritas, badge, dan styling adaptif tema.
// Menggantikan <datalist> bawaan browser dan mendukung input teks manual bebas.
function SuggestionInput({
  value,
  onChange,
  options,
  placeholder,
  type,
  min,
  style,
  onSelect,
}: {
  value: string
  onChange: (v: string) => void
  options: (string | SuggestionItem)[]
  placeholder?: string
  type?: string
  min?: number
  style?: React.CSSProperties
  onSelect?: (item: SuggestionItem) => void
}) {
  const [open, setOpen] = useState(false)
  const [focused, setFocused] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const boxRef = useRef<HTMLDivElement>(null)

  const normalizedOptions = useMemo<SuggestionItem[]>(() => {
    return options.map((opt) => {
      if (typeof opt === 'string') {
        return { value: opt, label: opt }
      }
      return opt
    })
  }, [options])

  const filtered = useMemo<SuggestionItem[]>(() => {
    const q = value.trim().toLowerCase()
    let list = normalizedOptions
    if (q) {
      list = normalizedOptions.filter((item) => {
        const valMatch = item.value.toLowerCase().includes(q)
        const labelMatch = item.label ? item.label.toLowerCase().includes(q) : false
        const subMatch = item.sublabel ? item.sublabel.toLowerCase().includes(q) : false
        const badgeMatch = item.badge ? item.badge.toLowerCase().includes(q) : false
        const termMatch = item.searchTerms ? item.searchTerms.some((t) => t.toLowerCase().includes(q)) : false
        return valMatch || labelMatch || subMatch || badgeMatch || termMatch
      })
    }
    const prioritized = list.filter((x) => x.priority)
    const regular = list.filter((x) => !x.priority)
    return [...prioritized, ...regular].slice(0, 60)
  }, [normalizedOptions, value])

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false)
        setActiveIndex(-1)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  function selectOption(item: SuggestionItem) {
    onChange(item.value)
    if (onSelect) {
      onSelect(item)
    }
    setOpen(false)
    setActiveIndex(-1)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!open || filtered.length === 0) {
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIndex((i) => (i + 1) % filtered.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIndex((i) => (i <= 0 ? filtered.length - 1 : i - 1))
    } else if (e.key === 'Enter') {
      if (activeIndex >= 0 && filtered[activeIndex]) {
        e.preventDefault()
        selectOption(filtered[activeIndex])
      } else {
        setOpen(false)
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
      setActiveIndex(-1)
    }
  }

  return (
    <div ref={boxRef} style={{ position: 'relative', ...style }}>
      <input
        className="input"
        type={type ?? 'text'}
        min={min}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(true)
          setActiveIndex(-1)
        }}
        onFocus={() => {
          setFocused(true)
          setOpen(true)
        }}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        style={{ width: '100%' }}
      />
      {open && focused && filtered.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 9999,
            marginTop: 4,
            maxHeight: 240,
            overflowY: 'auto',
            background: 'var(--panel-elevated, #ffffff)',
            border: '1px solid var(--border-strong, #cbd5e1)',
            borderRadius: 8,
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          }}
        >
          {filtered.map((item, i) => {
            const isPriority = !!item.priority
            const prevItem = filtered[i - 1]
            const showDivider = !isPriority && prevItem && prevItem.priority

            return (
              <div key={`${item.value}-${i}`}>
                {showDivider && (
                  <div style={{ borderTop: '1px solid var(--border)', margin: '2px 0' }} />
                )}
                <div
                  onMouseDown={(e) => {
                    e.preventDefault()
                    selectOption(item)
                  }}
                  onMouseEnter={() => setActiveIndex(i)}
                  style={{
                    padding: '7px 12px',
                    cursor: 'pointer',
                    background:
                      i === activeIndex
                        ? 'var(--accent-soft, #eff6ff)'
                        : isPriority
                        ? 'rgba(37, 99, 235, 0.04)'
                        : 'transparent',
                    borderLeft: isPriority ? '3px solid var(--accent, #2563eb)' : '3px solid transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 13,
                    transition: 'background 0.1s ease',
                  }}
                >
                  <span
                    style={{
                      fontWeight: isPriority ? 650 : 400,
                      color: isPriority ? 'var(--accent, #2563eb)' : 'var(--text, #0f172a)',
                    }}
                  >
                    {item.label || item.value}
                  </span>
                  {item.badge && (
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '1px 6px',
                        borderRadius: 4,
                        background: isPriority ? 'var(--accent-soft, #eff6ff)' : 'var(--bg-soft, #f1f5f9)',
                        color: isPriority ? 'var(--accent, #2563eb)' : 'var(--muted, #475569)',
                        border: isPriority ? '1px solid var(--accent-border, #bfdbfe)' : '1px solid var(--border, #e2e8f0)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

const STATUS_OPTIONS = [
  { v: 'planned', l: 'Planned (Terjadwal)' },
  { v: 'in-progress', l: 'In Progress (Pengerjaan)' },
  { v: 'done', l: 'Done (Selesai)' },
  { v: 'cancelled', l: 'Cancelled (Batal)' },
] as const

const BASIS_OPTIONS = [
  { v: 'time', l: 'Waktu (Bulan)' },
  { v: 'hm', l: 'Jam Kerja (HM)' },
  { v: 'manual', l: 'Manual (Kesepakatan)' },
] as const

interface LocalPartItem {
  id: string
  material: string
  itc?: string
  category?: string
  description: string
  qty: number
  support?: string
  interval?: string
  note?: string
}

export function PlanServiceModal({
  plan,
  initialDate,
  initialUnitId,
  onClose,
}: {
  plan?: ServicePlan
  initialDate?: string
  initialUnitId?: string
  onClose: () => void
}) {
  const { db } = useApp()
  const { canEdit, currentBranch } = useAuth()
  const create = !plan
  const today = todayISO()

  const [selectedUnitId, setSelectedUnitId] = useState(create ? (initialUnitId ?? '') : (plan?.unitId ?? ''))
  const currentUnit = db.units.find((u) => u.id === selectedUnitId)
  const currentCust = currentUnit ? db.customers.find((c) => c.id === currentUnit.customerId) : undefined

  const initialTemplate = useMemo(() => {
    if (create && initialUnitId) {
      const u = db.units.find((x) => x.id === initialUnitId)
      if (u) return nextPlanTemplate(db, u)
    }
    return null
  }, [create, initialUnitId, db])

  const [customerName, setCustomerName] = useState<string>(
    (plan?.customerName ?? currentCust?.name ?? '').toUpperCase()
  )
  const [unitModel, setUnitModel] = useState<string>(
    (plan?.unitModel ?? currentUnit?.model ?? '').split('/')[0].trim()
  )
  const [serial, setSerial] = useState<string>(
    plan?.serial ?? currentUnit?.serial ?? ''
  )

  const effectiveUnit = useMemo(() => {
    return selectedUnitId
      ? db.units.find((u) => u.id === selectedUnitId)
      : serial
      ? db.units.find((u) => u.serial && u.serial.trim().toUpperCase() === serial.trim().toUpperCase())
      : currentUnit
  }, [db.units, selectedUnitId, serial, currentUnit])

  const effectiveWarrantyEnd = useMemo(() => {
    return (
      effectiveUnit?.warrantyEndDate ||
      getEquipmentWarrantyEnd(serial) ||
      (selectedUnitId ? getEquipmentWarrantyEnd(db.units.find((u) => u.id === selectedUnitId)?.serial) : undefined)
    )
  }, [effectiveUnit, serial, selectedUnitId, db.units])

  const [currentHm, setCurrentHm] = useState<string>(
    plan?.currentHm?.toString() ?? currentUnit?.hm?.toString() ?? ''
  )

  const [job, setJob] = useState<string>(
    plan?.job ?? initialTemplate?.job ?? ''
  )
  const [basis, setBasis] = useState<PlanBasis>(
    plan?.basis ?? initialTemplate?.basis ?? (initialDate ? 'manual' : 'time')
  )
  const [baseDate, setBaseDate] = useState<string>(
    plan?.baseDate ?? initialTemplate?.baseDate ?? initialDate ?? today
  )
  const [intervalMonths, setIntervalMonths] = useState<string>(
    plan?.intervalMonths?.toString() ?? initialTemplate?.intervalMonths?.toString() ?? '0'
  )
  const [hmInterval, setHmInterval] = useState<string>(
    plan?.hmInterval?.toString() ?? initialTemplate?.hmInterval?.toString() ?? '200'
  )
  const [hoursPerDay, setHoursPerDay] = useState<string>(
    plan?.hoursPerDay?.toString() ?? initialTemplate?.hoursPerDay?.toString() ?? '7'
  )
  const [daysPerWeek, setDaysPerWeek] = useState<string>(
    plan?.daysPerWeek?.toString() ?? initialTemplate?.daysPerWeek?.toString() ?? '6'
  )
  const [autoCalibrateHm, setAutoCalibrateHm] = useState<boolean>(
    plan?.autoCalibrateHm ?? true
  )
  const [plannedDate, setPlannedDate] = useState<string>(() => {
    if (create) {
      const targetUnit = initialUnitId ? db.units.find((x) => x.id === initialUnitId) : undefined
      const targetSerial = targetUnit?.serial ?? plan?.serial
      const wEnd = targetUnit?.warrantyEndDate || getEquipmentWarrantyEnd(targetSerial)
      if (wEnd) return wEnd
    }
    return plan?.plannedDate ?? initialTemplate?.plannedDate ?? initialDate ?? today
  })
  const [plannedDateTouched, setPlannedDateTouched] = useState<boolean>(false)
  const [plannedDateManual, setPlannedDateManual] = useState<boolean>(!!plan?.plannedDateManual)

  // Dalam mode Buat Plan Baru, sinkronkan Planned Date ke Equipment Warranty End dari SAP bila tersedia
  useEffect(() => {
    if (create && effectiveWarrantyEnd && !plannedDateTouched && !plannedDateManual) {
      setPlannedDate(effectiveWarrantyEnd)
    }
  }, [create, effectiveWarrantyEnd, plannedDateTouched, plannedDateManual])

  const [workOrderNo, setWorkOrderNo] = useState<string>(
    plan?.workOrderNo ?? ''
  )

  const [areaZone, setAreaZone] = useState<string>(
    normalizeAreaZone(plan?.location || plan?.areaZone || currentUnit?.location || currentCust?.location || currentCust?.areaZone || '') || 'Zona Palembang'
  )
  const [location, setLocation] = useState<string>(() => {
    const raw = plan?.location ?? currentUnit?.location ?? currentCust?.location ?? currentCust?.areaZone ?? plan?.areaZone ?? 'PALEMBANG'
    return cleanZoneName(raw).toUpperCase() || 'PALEMBANG'
  })
  const [mechanicIds, setMechanicIds] = useState<string[]>(
    plan?.mechanicIds ?? (plan?.mechanicId ? [plan.mechanicId] : [])
  )
  const [partStatus, setPartStatus] = useState<string>(
    plan?.partStatus ?? (plan?.partReady === true ? 'ready' : plan?.partReady === false ? 'not-ready' : 'not-ready')
  )
  const [status, setStatus] = useState<string>(
    plan?.status ?? 'planned'
  )
  const [overrideNote, setOverrideNote] = useState<string>(
    plan?.overrideNote ?? ''
  )

  const [partItems, setPartItems] = useState<LocalPartItem[]>(() => {
    if (plan) {
      return db.partRequirements
        .filter((r) => r.servicePlanId === plan.id)
        .map((r) => ({
          id: r.id,
          material: r.material,
          itc: r.itc,
          category: r.category,
          description: r.description,
          qty: r.qty,
          support: r.support,
          interval: r.interval,
          note: r.note,
        }))
    }
    return []
  })

  const [err, setErr] = useState('')

  // Deteksi Customer aktif secara fleksibel (ID, nama, kode singkatan misal WBS/SWP, atau kemiripan nama)
  const activeCustomer = useMemo(() => {
    if (!customerName.trim()) return undefined
    const exact = findCustomer(db, customerName)
    if (exact) return exact
    const clean = customerName.trim().toLowerCase()
    return db.customers.find(
      (c) =>
        c.name.toLowerCase().includes(clean) ||
        (c.code && c.code.toLowerCase() === clean) ||
        normalizeCustomerName(c.name).includes(normalizeCustomerName(clean))
    )
  }, [db, customerName])

  // Unit-unit yang dimiliki oleh customer aktif
  const customerUnits = useMemo(() => {
    if (!activeCustomer) return []
    return db.units.filter((u) => u.customerId === activeCustomer.id)
  }, [db.units, activeCustomer])

  // 1. Rekomendasi Customer: nama customer bersih (dengan searchTerms kode WBS, SWP, dll agar mudah dicari)
  const customerSuggestions = useMemo<SuggestionItem[]>(() => {
    return db.customers
      .map((c) => {
        const code = c.code || getCustomerCode(c.name)
        const aliases = getCustomerAliases(c.name)
        return {
          value: c.name.toUpperCase(),
          label: c.name.toUpperCase(),
          searchTerms: [c.name, code, ...aliases].filter(Boolean),
        }
      })
      .sort((a, b) => a.label.localeCompare(b.label))
  }, [db.customers])

  // 2. Rekomendasi Model Unit: jika customer dipilih, HANYA tampilkan model milik customer tersebut agar super clean.
  // Jika customer belum dipilih, tampilkan semua model master.
  const unitModelOptions = useMemo<SuggestionItem[]>(() => {
    const strip = (m: string) => cleanModel(m) || m.split('/')[0].trim()

    if (activeCustomer && customerUnits.length > 0) {
      const custModels = new Set<string>()
      for (const u of customerUnits) {
        const m = strip(u.model)
        if (m) custModels.add(m)
      }
      return Array.from(custModels).sort().map((model) => ({
        value: model,
        label: model,
        priority: true,
        searchTerms: [model, activeCustomer?.name || '', activeCustomer?.code || ''].filter(Boolean),
      }))
    }

    // Jika customer belum dipilih atau belum punya unit terdaftar, tampilkan semua model master
    const allModelsSet = new Set<string>()
    for (const u of db.units) {
      const m = strip(u.model)
      if (m) allModelsSet.add(m)
    }
    for (const m of db.serviceMatrix) {
      if (m.rows) {
        for (const r of m.rows) {
          if (r.unitModel) {
            const stripped = strip(r.unitModel)
            if (stripped) allModelsSet.add(stripped)
          }
        }
      }
    }

    return Array.from(allModelsSet).sort().map((m) => ({
      value: m,
      label: m,
      priority: false,
    }))
  }, [db.units, db.serviceMatrix, activeCustomer, customerUnits])

  // 3. Rekomendasi SN: jika customer dipilih, HANYA tampilkan nomor seri (SN) milik customer tersebut.
  // Jika model unit juga sudah dipilih, saring hanya SN yang cocok dengan model tersebut.
  // Jika customer belum dipilih, tampilkan seluruh daftar nomor seri.
  const serialOptions = useMemo<SuggestionItem[]>(() => {
    const cleanModelInput = cleanModel(unitModel.trim()).toUpperCase()

    if (activeCustomer && customerUnits.length > 0) {
      let filteredUnits = customerUnits
      if (cleanModelInput) {
        const matchingModelUnits = customerUnits.filter((u) => {
          const uModelClean = (cleanModel(u.model) || u.model).toUpperCase()
          return uModelClean.includes(cleanModelInput) || cleanModelInput.includes(uModelClean)
        })
        if (matchingModelUnits.length > 0) {
          filteredUnits = matchingModelUnits
        }
      }

      const seen = new Set<string>()
      const list: SuggestionItem[] = []
      for (const u of filteredUnits) {
        if (!u.serial || seen.has(u.serial)) continue
        seen.add(u.serial)
        list.push({
          value: u.serial,
          label: u.serial,
          priority: true,
          searchTerms: [u.serial, u.model].filter(Boolean),
        })
      }
      return list.sort((a, b) => a.label.localeCompare(b.label))
    }

    // Jika customer belum dipilih, tampilkan seluruh daftar SN (db.units + sheet 2)
    const seen = new Set<string>()
    const list: SuggestionItem[] = []
    for (const u of db.units) {
      if (!u.serial || seen.has(u.serial)) continue
      seen.add(u.serial)
      list.push({
        value: u.serial,
        label: u.serial,
        priority: false,
        searchTerms: [u.serial, u.model].filter(Boolean),
      })
    }
    // Tambahkan juga serial number dari data PLB sheet 2 yang belum ada di db.units
    for (const entry of EQUIPMENT_WARRANTY_LIST) {
      if (!entry.serial || seen.has(entry.serial)) continue
      seen.add(entry.serial)
      list.push({
        value: entry.serial,
        label: entry.serial,
        priority: false,
        searchTerms: [entry.serial, entry.model || '', entry.customer || ''].filter(Boolean),
      })
    }
    return list.sort((a, b) => a.label.localeCompare(b.label))
  }, [db.units, activeCustomer, customerUnits, unitModel])

  // 3. Autocomplete lokasi: HANYA dari data lokasi yang sudah ada (unit/customer/mekanik/plan),
  //    ditampilkan UPPERCASE murni tanpa kata 'Zona'. Lokasi customer aktif diprioritaskan.
  const locationSuggestions = useMemo<SuggestionItem[]>(() => {
    const activeLoc = activeCustomer ? cleanZoneName(activeCustomer.location || activeCustomer.areaZone).toUpperCase() : ''
    const base = buildLocationSuggestions(db, [
      activeCustomer?.location,
      activeCustomer?.areaZone,
      customerUnits[0]?.location,
      customerUnits[0]?.areaZone,
    ])
    const items: SuggestionItem[] = base.map((loc) => {
      const value = loc.toUpperCase()
      return {
        value,
        label: value,
        priority: Boolean(activeLoc && value === activeLoc),
        badge: activeLoc && value === activeLoc ? 'Lokasi Customer' : undefined,
        badgeTone: 'blue',
      }
    })
    items.sort((a, b) => {
      if (a.priority && !b.priority) return -1
      if (!a.priority && b.priority) return 1
      return a.label.localeCompare(b.label)
    })
    return items
  }, [db, activeCustomer, customerUnits])

  // Rekomendasi penyedia spare part
  const SUPPORT_SUGGESTIONS = ['By Bina Pertiwi', 'By Customer']
  const [supportOpen, setSupportOpen] = useState<string | null>(null) // id part yang dropdown penyedia-nya terbuka

  function handleCustomerChange(name: string) {
    const up = name.toUpperCase()
    setCustomerName(up)
    const found = findCustomer(db, up)
    if (found) {
      setCustomerName(found.name.toUpperCase())
      const cleanLoc = cleanZoneName(found.location || found.areaZone).toUpperCase()
      if (cleanLoc) setLocation(cleanLoc)
      if (found.areaZone) setAreaZone(normalizeAreaZone(found.areaZone))

      // Auto-sync jika customer ini hanya memiliki 1 unit di master data dan input masih kosong/default
      const unitsOfCust = db.units.filter((u) => u.customerId === found.id)
      if (unitsOfCust.length === 1) {
        const single = unitsOfCust[0]
        if (!unitModel || (currentUnit && unitModel === currentUnit.model)) {
          setSelectedUnitId(single.id)
          setUnitModel(cleanModel(single.model) || single.model.split('/')[0].trim())
        }
        if (!serial || (currentUnit && serial === currentUnit.serial)) {
          setSerial(single.serial || '')
        }
        if ((!currentHm || currentHm === '0' || (currentUnit && currentHm === String(currentUnit.hm))) && single.hm) {
          setCurrentHm(String(single.hm))
        }
        if (single.location || single.areaZone) {
          const sLoc = cleanZoneName(single.location || single.areaZone).toUpperCase()
          if (sLoc) setLocation(sLoc)
        }
        if (single.areaZone) {
          setAreaZone(normalizeAreaZone(single.areaZone))
        }
        if (create) {
          const wEnd = single.warrantyEndDate || getEquipmentWarrantyEnd(single.serial)
          if (wEnd) {
            setPlannedDate(wEnd)
            setPlannedDateTouched(false)
            setPlannedDateManual(false)
          }
        }
      }
    }
  }

  function handleUnitModelChange(m: string) {
    setUnitModel(m)
    // Jika customer sudah terisi dan hanya ada 1 unit dengan model ini milik customer, bantu sinkronkan SN
    if (activeCustomer && (!serial || (currentUnit && serial === currentUnit.serial))) {
      const matchUnits = customerUnits.filter(
        (u) => (cleanModel(u.model) || u.model).trim().toUpperCase() === m.trim().toUpperCase()
      )
      if (matchUnits.length === 1) {
        const u = matchUnits[0]
        setSelectedUnitId(u.id)
        setSerial(u.serial || '')
        if (u.hm !== undefined) setCurrentHm(String(u.hm))
        if (u.location || u.areaZone) {
          const uLoc = cleanZoneName(u.location || u.areaZone).toUpperCase()
          if (uLoc) setLocation(uLoc)
        }
        if (u.areaZone) setAreaZone(normalizeAreaZone(u.areaZone))
        if (create) {
          const wEnd = u.warrantyEndDate || getEquipmentWarrantyEnd(u.serial)
          if (wEnd) {
            setPlannedDate(wEnd)
            setPlannedDateTouched(false)
            setPlannedDateManual(false)
          }
        }
      }
    }
  }

  function handleSerialChange(val: string) {
    setSerial(val)
    const clean = val.trim().toUpperCase()
    if (!clean) return
    const matchedUnit = db.units.find((u) => u.serial && u.serial.trim().toUpperCase() === clean)
    const wEnd = matchedUnit?.warrantyEndDate || getEquipmentWarrantyEnd(clean)

    if (matchedUnit) {
      setSelectedUnitId(matchedUnit.id)
      const cleanMod = cleanModel(matchedUnit.model) || matchedUnit.model.split('/')[0].trim()
      setUnitModel(cleanMod)
      if (matchedUnit.hm !== undefined) {
        setCurrentHm(String(matchedUnit.hm))
      }
      const matchedCust = db.customers.find((c) => c.id === matchedUnit.customerId)
      if (matchedCust) {
        setCustomerName(matchedCust.name.toUpperCase())
        const cLoc = cleanZoneName(matchedCust.location || matchedCust.areaZone).toUpperCase()
        if (cLoc) setLocation(cLoc)
        if (matchedCust.areaZone) setAreaZone(normalizeAreaZone(matchedCust.areaZone))
      } else if (matchedUnit.location || matchedUnit.areaZone) {
        const uLoc = cleanZoneName(matchedUnit.location || matchedUnit.areaZone).toUpperCase()
        if (uLoc) setLocation(uLoc)
        if (matchedUnit.areaZone) setAreaZone(normalizeAreaZone(matchedUnit.areaZone))
      }
    } else {
      const warrantyEntry = EQUIPMENT_WARRANTY_LIST.find((x) => x.serial.trim().toUpperCase() === clean)
      if (warrantyEntry) {
        if (!unitModel && warrantyEntry.model) {
          setUnitModel(cleanModel(warrantyEntry.model) || warrantyEntry.model.split('/')[0].trim())
        }
        if (!customerName && warrantyEntry.customer) {
          setCustomerName(warrantyEntry.customer.toUpperCase())
        }
      }
    }

    if (create && wEnd) {
      setPlannedDate(wEnd)
      setPlannedDateTouched(false)
      setPlannedDateManual(false)
    }
  }

  const calculateAndApplyDate = (overrides?: {
    bDate?: string
    hDay?: string
    dWeek?: string
    hmInt?: string
    intM?: string
    cHm?: string
    bBasis?: PlanBasis
  }) => {
    const activeBasis = overrides?.bBasis ?? basis
    if (activeBasis === 'manual') return

    const bDate = overrides?.bDate !== undefined ? overrides.bDate : baseDate
    const hDay = overrides?.hDay !== undefined ? Number(overrides.hDay) : Number(hoursPerDay)
    const dWeek = overrides?.dWeek !== undefined ? Number(overrides.dWeek) : Number(daysPerWeek)
    const hmInt = overrides?.hmInt !== undefined ? Number(overrides.hmInt) : Number(hmInterval)
    const intM = overrides?.intM !== undefined ? Number(overrides.intM) : Number(intervalMonths)

    const dummyUnit: Unit = {
      id: selectedUnitId || 'temp',
      customerId: '',
      productFamily: 'other',
      model: unitModel,
      serial,
      deliveryDate: bDate || today,
      hm: 0, // Dalam mode +Hour Meter, interval dihitung murni penambahan jam dari baseDate
      hmUpdatedAt: today,
    }

    const computed = computePlannedDate(
      {
        basis: activeBasis,
        baseDate: bDate,
        intervalMonths: intM > 0 ? intM : undefined,
        hmInterval: hmInt > 0 ? hmInt : undefined,
        hoursPerDay: hDay > 0 ? hDay : undefined,
        daysPerWeek: dWeek > 0 ? dWeek : undefined,
      },
      dummyUnit,
      today,
    )

    if (computed) {
      setPlannedDate(computed)
      setPlannedDateManual(false)
      setPlannedDateTouched(false)
    }
  }

  const calculatedPlannedDate = useMemo(() => {
    if (basis === 'manual') return plannedDate
    const dummyUnit: Unit = {
      id: selectedUnitId || 'temp',
      customerId: '',
      productFamily: 'other',
      model: unitModel,
      serial,
      deliveryDate: baseDate || today,
      hm: 0, // Murni penambahan jam dari baseDate
      hmUpdatedAt: today,
    }
    const computed = computePlannedDate(
      {
        basis,
        baseDate,
        intervalMonths: intervalMonths ? Number(intervalMonths) : undefined,
        hmInterval: hmInterval ? Number(hmInterval) : undefined,
        hoursPerDay: hoursPerDay ? Number(hoursPerDay) : undefined,
        daysPerWeek: daysPerWeek ? Number(daysPerWeek) : undefined,
      },
      dummyUnit,
      today,
    )
    return computed ?? plannedDate
  }, [basis, baseDate, intervalMonths, hmInterval, hoursPerDay, daysPerWeek, plannedDate, selectedUnitId, unitModel, serial, currentHm, today])

  // Sinkronkan Interval (Bulan), +Hour Meter & Base Date otomatis saat job berubah (Chained Rolling Maintenance)
  const jobSyncKey = useRef('')
  useEffect(() => {
    const j = job.trim().toUpperCase()
    if (!j) return
    const key = `${basis}::${j}::${unitModel.trim()}::${selectedUnitId || serial}`
    if (jobSyncKey.current === key) return
    jobSyncKey.current = key

    // Cari unit terkait
    const targetUnit = selectedUnitId
      ? db.units.find((u) => u.id === selectedUnitId)
      : serial
      ? db.units.find((u) => u.serial && u.serial.trim().toUpperCase() === serial.trim().toUpperCase())
      : undefined

    // Temukan pekerjaan sebelumnya dari unit ini (Chained / Rolling Base Date)
    let chainedBaseDate = baseDate
    if (targetUnit && create) {
      const existingPlans = db.servicePlans
        .filter((p) => (p.unitId === targetUnit.id || (p.serial && p.serial === targetUnit.serial)))
        .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate))

      if (j.includes('PS3')) {
        const prev = existingPlans.filter((p) => p.job.toUpperCase().includes('PS2')).pop()
          || existingPlans.filter((p) => p.job.toUpperCase().includes('PS1')).pop()
        if (prev?.plannedDate) chainedBaseDate = prev.plannedDate
      } else if (j.includes('PS2')) {
        const prev = existingPlans.filter((p) => p.job.toUpperCase().includes('PS1')).pop()
          || existingPlans.filter((p) => p.job.toUpperCase().includes('FGC')).pop()
        if (prev?.plannedDate) chainedBaseDate = prev.plannedDate
      } else if (j.includes('PS1')) {
        const prev = existingPlans.filter((p) => p.job.toUpperCase().includes('FGC')).pop()
        if (prev?.plannedDate) chainedBaseDate = prev.plannedDate
        else if (targetUnit.deliveryDate) chainedBaseDate = targetUnit.deliveryDate
      } else if (j.includes('FGC') && targetUnit.deliveryDate) {
        chainedBaseDate = targetUnit.deliveryDate
      }
    }

    if (chainedBaseDate && chainedBaseDate !== baseDate) {
      setBaseDate(chainedBaseDate)
    }

    if (basis === 'time') {
      const months = j.includes('FGC') ? 0 : j.includes('PS1') ? 1 : j.includes('PS2') ? 3 : j.includes('PS3') ? 6 : 1
      setIntervalMonths(String(months))
      if (!create || !effectiveWarrantyEnd) {
        setPlannedDateTouched(false)
        setPlannedDateManual(false)
        calculateAndApplyDate({ bDate: chainedBaseDate, intM: String(months) })
      }
    } else if (basis === 'hm') {
      const family = inferProductFamily(unitModel.trim(), serial.trim())
      const matrix = matrixFor(db, family)

      let jobIdx = -1
      const psMatch = j.match(/\bPS(\d+)\b/i)
      if (psMatch) {
        jobIdx = parseInt(psMatch[1], 10) - 1
      } else if (j.includes('FGC') || j.includes('INITIAL')) {
        jobIdx = 0
      }

      let hmVal: number | undefined = undefined
      if (matrix && matrix.intervals && matrix.intervals.length > 0 && jobIdx >= 0) {
        const clampedIdx = Math.min(jobIdx, matrix.intervals.length - 1)
        hmVal = clampedIdx === 0 ? matrix.intervals[0] : (matrix.intervals[clampedIdx] - matrix.intervals[clampedIdx - 1])
      } else {
        // Fallback jika tidak ada di matrix sequence: ambil angka HM jika tertulis di nama job
        const matchHm = j.match(/\b(\d+)\s*HM\b/i)
        if (matchHm) hmVal = Number(matchHm[1])
      }

      if (hmVal !== undefined && hmVal > 0) {
        setHmInterval(String(hmVal))
        if (!create || !effectiveWarrantyEnd) {
          setPlannedDateTouched(false)
          setPlannedDateManual(false)
          calculateAndApplyDate({ bDate: chainedBaseDate, hmInt: String(hmVal) })
        }
      }
    }
  }, [basis, job, unitModel, serial, selectedUnitId, db, create])

  // Sinkronkan Tanggal Target Servis (plannedDate) ke nilai auto saat input perhitungan berubah, kecuali user override manual.
  useEffect(() => {
    if (basis === 'manual' || plannedDateTouched || plannedDateManual) return
    if (create && effectiveWarrantyEnd) return
    if (calculatedPlannedDate && calculatedPlannedDate !== plannedDate) {
      setPlannedDate(calculatedPlannedDate)
    }
  }, [calculatedPlannedDate, basis, plannedDateTouched, plannedDateManual, plannedDate, create, effectiveWarrantyEnd])

  const targetPlannedDate = (plannedDateTouched || plannedDateManual) ? plannedDate : (calculatedPlannedDate || plannedDate)
  const warrantyCheck = useMemo(() => {
    return checkWarrantyWindow(effectiveUnit, { job, plannedDate: targetPlannedDate })
  }, [effectiveUnit, job, targetPlannedDate])

  // Referensi BP Net: jadwal servis & ketentuan garansi unit ini (dokumen + fileId + link).
  const bpNetRef = useMemo(() => {
    const family = effectiveUnit?.productFamily || inferProductFamily(unitModel.trim(), serial.trim())
    return getBpNetRefForUnit(family, unitModel || effectiveUnit?.model || '', serial || effectiveUnit?.serial || '')
  }, [effectiveUnit, unitModel, serial])

  const matchingMatrixParts = useMemo(() => {
    if (!unitModel.trim()) return []
    const dummyPlan: ServicePlan = {
      id: 'temp',
      unitId: selectedUnitId || undefined,
      customerName: customerName.trim().toUpperCase(),
      unitModel: unitModel.trim(),
      serial: serial.trim() || undefined,
      currentHm: currentHm ? Number(currentHm) : undefined,
      job: job.trim(),
      basis,
      baseDate: baseDate || today,
      plannedDate: plannedDate || today,
      intervalMonths: intervalMonths ? Number(intervalMonths) : undefined,
      hmInterval: hmInterval ? Number(hmInterval) : undefined,
      hoursPerDay: hoursPerDay ? Number(hoursPerDay) : undefined,
      daysPerWeek: daysPerWeek ? Number(daysPerWeek) : undefined,
      areaZone: normalizeAreaZone(areaZone),
      location: location.trim() || undefined,
      mechanicIds,
      mechanicId: mechanicIds[0] || undefined,
      partStatus: partStatus as ServicePlan['partStatus'],
      partReady: partStatus === 'ready',
      status: status as ServicePlan['status'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const currentUnit = db.units.find((u) => u.id === selectedUnitId)
    return getMatrixPartsForPlan(db, dummyPlan, currentUnit)
  }, [db, unitModel, job, selectedUnitId, customerName, serial, currentHm, basis, baseDate, intervalMonths, hmInterval, hoursPerDay, daysPerWeek, plannedDate, areaZone, location, mechanicIds, partStatus, status, today])

  // JOB_PRESETS dinamis: rekomendasi Nama Pekerjaan (Job) — referensi model unit, default kosong.
  const jobPresets = useMemo(() => {
    const base = ['FGC', 'PS1', 'PS2', 'PS3', 'Trouble Warranty', 'Call service']
    const family = inferProductFamily(unitModel.trim(), serial.trim())
    const matrix = matrixFor(db, family)
    if (!matrix || !matrix.intervals || matrix.intervals.length === 0) {
      return base
    }
    const ps = base.slice(1, 4).map((p, i) => {
      const hm = matrix.intervals[i]
      return hm !== undefined ? `${p} (${hm} HM)` : p
    })
    return ['FGC', ...ps, 'Trouble Warranty', 'Call service']
  }, [db, unitModel, serial])

  function handlePullMatrixParts() {
    if (matchingMatrixParts.length === 0) {
      notify(`Tidak ditemukan data matrix untuk model unit "${unitModel}"`, 'err')
      return
    }

    const newParts: LocalPartItem[] = matchingMatrixParts.map((r) => ({
      id: newId(),
      material: r.material,
      itc: r.itc,
      description: r.description,
      qty: r.qty || 1,
      support: r.support || '',
      note: r.remarks,
    }))

    setPartItems((prev) => {
      const existingMaterials = new Set(prev.map((p) => p.material.trim().toLowerCase()))
      const uniqueNew = newParts.filter((p) => !existingMaterials.has(p.material.trim().toLowerCase()))
      return [...prev, ...uniqueNew]
    })

    notify(`${matchingMatrixParts.length} suku cadang berhasil ditarik dari Service Matrix!`)
  }

  function handleAddPartManual() {
    setPartItems((prev) => [
      ...prev,
      {
        id: newId(),
        material: '',
        itc: '',
        category: '',
        description: '',
        qty: 1,
        support: '',
        interval: '',
        note: '',
      },
    ])
  }

  // Auto-fill part dari matrix saat model + job dipilih (mis. "MX5100 PS 1").
  // Saat job berubah (mis. PS2 -> PS3), part matrix lama DIHAPUS lalu diisi ulang sesuai job baru.
  // Job FGC / tidak ada kecocokan matrix -> part matrix dikosongkan (FGC tidak ada spare part).
  const autoFilledKey = useRef('')
  const autoFilledIds = useRef<string[]>([])
  useEffect(() => {
    const model = unitModel.trim().toUpperCase()
    const j = job.trim().toUpperCase()
    if (!model || !j) return
    const key = `${model}::${j}`
    if (autoFilledKey.current === key) return // kombinasi sama, tidak perlu reset

    // Debounce: tunggu user berhenti mengetik sebelum auto-fill (hindari notif spam saat ketik model/job)
    const t = setTimeout(() => {
      // Hapus part matrix dari kombinasi sebelumnya (jika ada)
      if (autoFilledIds.current.length > 0) {
        const idsToRemove = new Set(autoFilledIds.current)
        setPartItems((prev) => prev.filter((p) => !idsToRemove.has(p.id)))
        autoFilledIds.current = []
      }

      autoFilledKey.current = key

      // FGC / non-periodic (Call service, Trouble Warranty) / tidak ada part matrix -> biarkan kosong
      if (matchingMatrixParts.length === 0) {
        const jUpper = j.toUpperCase()
        const isExcluded =
          jUpper.includes('FGC') ||
          jUpper.includes('FIRST GENERAL CHECK') ||
          jUpper.includes('CALL') ||
          jUpper.includes('PANGGILAN') ||
          jUpper.includes('TROUBLE') ||
          jUpper.includes('CLAIM') ||
          (jUpper.includes('WARRANTY') && !jUpper.includes('PS'))
        if (!isExcluded) {
          notify(`Tidak ada spare part untuk ${model} ${j} (ikuti matrix)`)
        }
        return
      }

      const newParts: LocalPartItem[] = matchingMatrixParts.map((r) => ({
        id: newId(),
        material: r.material,
        itc: r.itc,
        description: r.description,
        qty: r.qty || 1,
        support: r.support || '',
        note: r.remarks,
      }))
      autoFilledIds.current = newParts.map((p) => p.id)
      setPartItems((prev) => {
        const existingMaterials = new Set(prev.map((p) => p.material.trim().toLowerCase()))
        const uniqueNew = newParts.filter((p) => !existingMaterials.has(p.material.trim().toLowerCase()))
        return [...prev, ...uniqueNew]
      })
      notify(`${newParts.length} spare part otomatis terisi dari matrix (${model} ${j})`)
    }, 600)
    return () => clearTimeout(t)
  }, [unitModel, job, matchingMatrixParts])

  function handleRemovePart(id: string) {
    setPartItems((prev) => prev.filter((p) => p.id !== id))
  }

  function handleUpdatePart(id: string, patch: Partial<LocalPartItem>) {
    setPartItems((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  }

  // Target cabang untuk penugasan & isolasi: unit -> customer -> plan -> currentBranch
  const modalBranch = useMemo(() => {
    const raw = effectiveUnit?.branch || activeCustomer?.branch || plan?.branch || (currentBranch !== 'HO' ? currentBranch : '')
    return normalizeBranchCode(raw)
  }, [effectiveUnit?.branch, activeCustomer?.branch, plan?.branch, currentBranch])

  const displayMechanics = useMemo(() => {
    const activeMechs = (db.mechanics || []).filter((m) => m && m.active && isMechanic(m))

    // 1. Saring berdasarkan cabang jika cabang target spesifik diketahui
    let branchFiltered = activeMechs
    if (modalBranch) {
      branchFiltered = activeMechs.filter((m) => {
        const mb = normalizeBranchCode(m.branch)
        if (mb) return mb === modalBranch
        return modalBranch === 'PLB' // Mekanik legacy tanpa branch default ke PLB
      })
      // Jika di cabang non-PLB belum ada data mekanik spesifik, fallback ke activeMechs
      if (branchFiltered.length === 0 && modalBranch !== 'PLB') {
        branchFiltered = activeMechs
      }
    }

    // 2. Wajib deduplikasi berdasarkan NAMA agar mekanik tidak pernah muncul berulang
    const seenNames = new Set<string>()
    const deduped: Mechanic[] = []
    for (const m of branchFiltered) {
      const norm = (m.name || '').trim().toUpperCase()
      if (!norm || seenNames.has(norm)) continue
      seenNames.add(norm)
      deduped.push(m)
    }

    return deduped.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  }, [db.mechanics, modalBranch])

  const isMechanicSelected = (m: Mechanic): boolean => {
    const normName = (m.name || '').trim().toUpperCase()
    return mechanicIds.some((id) => {
      if (id === m.id) return true
      const existing = db.mechanics.find((x) => x.id === id)
      return existing && (existing.name || '').trim().toUpperCase() === normName
    })
  }

  function toggleMechanic(m: Mechanic) {
    if (!isMechanic(m)) return // Syarat mutlak: hanya bagian Mekanik yang dapat ditugaskan
    const normName = (m.name || '').trim().toUpperCase()
    const currentlySelected = isMechanicSelected(m)

    if (currentlySelected) {
      setMechanicIds((prev) =>
        prev.filter((id) => {
          if (id === m.id) return false
          const existing = db.mechanics.find((x) => x.id === id)
          return !existing || (existing.name || '').trim().toUpperCase() !== normName
        })
      )
    } else {
      setMechanicIds((prev) => [...prev, m.id])
    }
  }

  const selectedCount = useMemo(() => {
    let count = 0
    for (const m of displayMechanics) {
      if (isMechanicSelected(m)) count++
    }
    return count
  }, [displayMechanics, mechanicIds, db.mechanics])

  function handleSave() {
    if (!canEdit) {
      setErr('Hanya Mode Editor yang dapat mengubah atau menyimpan plan')
      return
    }
    if (!customerName.trim()) {
      setErr('Nama Customer / PT wajib diisi')
      return
    }
    if (!unitModel.trim()) {
      setErr('Model Unit wajib diisi')
      return
    }
    if (!job.trim()) {
      setErr('Nama pekerjaan (Job) wajib diisi')
      return
    }

    const targetPlanned = (plannedDateTouched || plannedDateManual) ? plannedDate : (calculatedPlannedDate || plannedDate)
    if (!targetPlanned) {
      setErr('Tanggal rencana (Planned Date) wajib diisi')
      return
    }

    const activeBranch = currentBranch && currentBranch !== 'HO' ? currentBranch : 'PLB'
    const defaultCity = currentBranch && currentBranch !== 'HO' ? (BRANCH_HUB_MAP[currentBranch]?.city || currentBranch).toUpperCase() : 'PALEMBANG'
    const defaultZone = currentBranch && currentBranch !== 'HO' ? (BRANCH_HUB_MAP[currentBranch]?.zone || `Zona ${currentBranch}`) : 'Zona Palembang'

    const planId = plan?.id ?? newId()
    const cleanLoc = cleanZoneName(location).toUpperCase() || location.trim().toUpperCase() || defaultCity
    const normZone = normalizeAreaZone(cleanLoc, activeBranch) || defaultZone
    const siteLoc = cleanLoc
    const custNameUpper = customerName.trim().toUpperCase()

    // 1. AUTO-REGISTER / SYNC CUSTOMER KE MASTER DATA (Raw Data)
    let customer = findCustomer(db, custNameUpper)
    if (!customer) {
      const newCustId = newId()
      const branchPic = currentBranch === 'PLB'
        ? { contact: WA_ADMIN.name, phone: WA_ADMIN.display }
        : (() => {
            const spv = db.mechanics.find((m) => m.active && (m.role?.toLowerCase().includes('spv') || m.role?.toLowerCase().includes('admin') || m.role?.toLowerCase().includes('service')))
            const spvPhone = (spv?.phone || '').replace(/\D/g, '')
            const safePhone = (spvPhone === WA_ADMIN.raw || spvPhone === WA_ADMIN.intl) ? '' : (spv?.phone || '')
            return {
              contact: spv?.name || 'PIC Service',
              phone: safePhone,
            }
          })()

      customer = {
        id: newCustId,
        name: custNameUpper,
        code: getCustomerCode(custNameUpper),
        areaZone: normZone,
        location: siteLoc,
        contact: branchPic.contact,
        phone: branchPic.phone,
        branch: activeBranch,
      }
      upsert<Customer>('customers', customer)
    } else {
      let changed = false
      const updatedCust = { ...customer }
      // Langsung update Master Customer (Raw Data) jika lokasi diisi/diubah saat buat plan manual
      if (siteLoc && (customer.location !== siteLoc || !customer.areaZone)) {
        updatedCust.location = siteLoc
        updatedCust.areaZone = normZone || normalizeAreaZone(siteLoc, activeBranch)
        changed = true
      }
      if (!customer.branch) {
        updatedCust.branch = activeBranch
        changed = true
      }
      if (changed) {
        upsert<Customer>('customers', updatedCust)
        customer = updatedCust
      }
    }
    const finalCustName = customer.name.toUpperCase()

    // 2. AUTO-REGISTER / SYNC UNIT KE MASTER DATA (Raw Data)
    const rawSerial = serial.trim()
    const rawModel = cleanModel(unitModel.trim()) || unitModel.trim()
    let unit = selectedUnitId ? db.units.find((u) => u.id === selectedUnitId) : undefined
    if (!unit && rawSerial) {
      unit = db.units.find((u) => u.serial && u.serial.trim().toUpperCase() === rawSerial.toUpperCase())
    }

    if (!unit && rawSerial) {
      const family = inferProductFamily(rawModel, rawSerial)
      const newUnitId = newId()
      unit = {
        id: newUnitId,
        customerId: customer.id,
        model: rawModel,
        serial: rawSerial,
        productFamily: family,
        deliveryDate: baseDate || targetPlanned || today,
        hm: currentHm ? Number(currentHm) : 0,
        hmUpdatedAt: today,
        location: siteLoc,
        areaZone: normZone || customer.areaZone || defaultZone,
        branch: activeBranch,
      }
      upsert<Unit>('units', unit)
    } else if (unit) {
      let unitChanged = false
      const updatedUnit = { ...unit }
      if (unit.customerId !== customer.id) {
        updatedUnit.customerId = customer.id
        unitChanged = true
      }
      if (currentHm && Number(currentHm) > (unit.hm || 0)) {
        updatedUnit.hm = Number(currentHm)
        updatedUnit.hmUpdatedAt = today
        unitChanged = true
      }
      if (rawModel && rawModel !== unit.model) {
        updatedUnit.model = rawModel
        unitChanged = true
      }
      if (siteLoc && (unit.location !== siteLoc || !unit.areaZone)) {
        updatedUnit.location = siteLoc
        updatedUnit.areaZone = normZone || normalizeAreaZone(siteLoc, activeBranch)
        unitChanged = true
      }
      if (!unit.branch) {
        updatedUnit.branch = activeBranch
        unitChanged = true
      }
      if (unitChanged) {
        upsert<Unit>('units', updatedUnit)
      }
    }

    const finalUnitId = unit?.id || selectedUnitId || undefined

    const newPlanRecord: ServicePlan = {
      id: planId,
      unitId: finalUnitId,
      customerName: finalCustName,
      unitModel: rawModel,
      serial: rawSerial || undefined,
      currentHm: currentHm ? Number(currentHm) : undefined,
      job: job.trim(),
      basis,
      baseDate: baseDate || targetPlanned,
      plannedDate: targetPlanned,
      plannedDateManual: plannedDateManual || undefined,
      intervalMonths: basis === 'time' && intervalMonths ? Number(intervalMonths) : undefined,
      hmInterval: basis === 'hm' && hmInterval ? Number(hmInterval) : undefined,
      hoursPerDay: basis === 'hm' && hoursPerDay ? Number(hoursPerDay) : undefined,
      daysPerWeek: basis === 'hm' && daysPerWeek ? Number(daysPerWeek) : undefined,
      autoCalibrateHm: basis === 'hm' ? autoCalibrateHm : undefined,
      workOrderNo: workOrderNo.trim() || undefined,
      areaZone: normZone,
      location: siteLoc || undefined,
      mechanicIds,
      mechanicId: mechanicIds[0] || undefined,
      mechanicName: plan?.mechanicName,
      partStatus: partStatus as ServicePlan['partStatus'],
      partReady: partStatus === 'ready',
      status: status as ServicePlan['status'],
      completionDate: plan?.completionDate,
      completionHm: plan?.completionHm,
      overrideNote: overrideNote.trim() || undefined,
      notes: plan?.notes,
      branch: plan?.branch || unit?.branch || customer?.branch || activeBranch,
      createdAt: plan?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    upsert<ServicePlan>('servicePlans', newPlanRecord)

    const existingParts = (db.partRequirements || []).filter((r) => r.servicePlanId === planId)
    existingParts.forEach((r) => remove('partRequirements', r.id))

    ;(partItems || []).forEach((p) => {
      if (p.material.trim() || p.description.trim()) {
        upsert<PartRequirement>('partRequirements', {
          id: p.id,
          servicePlanId: planId,
          requiredDate: targetPlanned,
          material: p.material.trim(),
          itc: p.itc?.trim() || undefined,
          category: p.category?.trim() || undefined,
          description: p.description.trim(),
          qty: p.qty || 1,
          support: p.support,
          interval: p.interval,
          note: p.note,
        })
      }
    })

    // 3. AUTO-REGISTER SPARE PART BARU KE SERVICE MATRIX (Hanya untuk servis berkala / PS)
    // Call service, FGC, dan Trouble Warranty TIDAK BOLEH auto-register part ke Service Matrix!
    const jobUpper = job.toUpperCase()
    const isExcludedJob =
      jobUpper.includes('FGC') ||
      jobUpper.includes('FIRST GENERAL CHECK') ||
      jobUpper.includes('CALL') ||
      jobUpper.includes('PANGGILAN') ||
      jobUpper.includes('TROUBLE') ||
      jobUpper.includes('CLAIM') ||
      (jobUpper.includes('WARRANTY') && !jobUpper.includes('PS'))

    const psMatch = job.match(/\bPS(\d+)\b/i)

    if (partItems.length > 0 && rawModel && !isExcludedJob && psMatch) {
      const family = inferProductFamily(rawModel, rawSerial)
      const matrixEntry = matrixFor(db, family)
      if (matrixEntry) {
        let matrixUpdated = false
        const currentRows = matrixEntry.rows ? [...matrixEntry.rows] : []

        let intervalPoint = matrixEntry.intervals?.[0] ?? 200
        if (psMatch && matrixEntry.intervals && matrixEntry.intervals.length > 0) {
          const idx = Math.min(parseInt(psMatch[1], 10) - 1, matrixEntry.intervals.length - 1)
          if (idx >= 0) intervalPoint = matrixEntry.intervals[idx]
        }

        for (const p of partItems) {
          const matTrim = p.material.trim()
          const descTrim = p.description.trim()
          if (!matTrim && !descTrim) continue

          const alreadyInMatrix = currentRows.some(
            (r) =>
              (r.unitModel?.trim().toUpperCase() === rawModel.toUpperCase() || !r.unitModel) &&
              r.material.trim().toLowerCase() === matTrim.toLowerCase(),
          )

          if (!alreadyInMatrix) {
            currentRows.push({
              id: newId(),
              unitModel: rawModel,
              material: matTrim,
              itc: p.itc?.trim() || undefined,
              description: descTrim,
              qty: p.qty || 1,
              intervals: [intervalPoint],
              support: p.support || 'By Bina Pertiwi',
              remarks: p.note || undefined,
            })
            matrixUpdated = true
          }
        }

        if (matrixUpdated) {
          upsert<ServiceMatrixEntry>('serviceMatrix', {
            ...matrixEntry,
            rows: currentRows,
          })
        }
      }
    }

    notify(`Plan Service "${job}" untuk ${rawModel} (${custNameUpper}) berhasil disimpan & data otomatis tersinkron ke Master Data!`)
    onClose()
  }

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 18 }}>🚜</span>
          <span>{create ? 'Buat Jadwal Plan Service Baru' : `Edit Plan Service: ${job} · ${unitModel}`}</span>
          {!create && (
            <Badge tone={status === 'done' ? 'green' : status === 'in-progress' ? 'blue' : 'amber'}>
              {status.toUpperCase()}
            </Badge>
          )}
        </div>
      }
      onClose={onClose}
      width="min(980px, calc(100vw - 32px))"
      height="calc(100vh - 24px)"
      footer={
        !canEdit ? (
          <>
            <span style={{ fontSize: 13, color: 'var(--muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              🔒 <b>Mode Lihat (Read-Only):</b> Masuk Mode Editor dengan PIN untuk menyimpan atau menghapus data.
            </span>
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>Tutup</button>
          </>
        ) : (
          <>
            {!create && (
              <button
                className="btn danger small"
                onClick={() => {
                  if (confirm(`Hapus jadwal plan servis "${job}" unit ${unitModel} beserta seluruh kebutuhan part-nya?`)) {
                    ;(db.partRequirements || []).filter((r) => r.servicePlanId === plan!.id).forEach((r) => remove('partRequirements', r.id))
                    remove('servicePlans', plan!.id)
                    notify('Plan service berhasil dihapus')
                    onClose()
                  }
                }}
              >
                🗑️ Hapus Plan
              </button>
            )}
            <span className="grow" />
            <button className="btn ghost" onClick={onClose}>Batal</button>
            <button className="btn primary" onClick={handleSave}>
              <IconCheckCircle size={15} />
              <span>✓ Simpan Plan Service</span>
            </button>
          </>
        )
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {err && <div className="badge red mb">{err}</div>}

        {/* --- SECTION 1: CUSTOMER & UNIT --- */}
        <div className="card panel" style={{ padding: '12px 16px', background: 'var(--panel)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(200px, 1.6fr) minmax(110px, 0.7fr) minmax(150px, 1fr) minmax(90px, 0.55fr)', gap: '10px 14px' }}>
            <div>
              <label className="label" style={{ fontWeight: 700 }}>Nama Customer / PT *</label>
              <SuggestionInput
                value={customerName}
                onChange={handleCustomerChange}
                options={customerSuggestions}
                placeholder="Ketik nama Customer atau kode (cth: WBS)..."
                style={{ textTransform: 'uppercase' }}
              />
            </div>

            <div>
              <label className="label" style={{ fontWeight: 700 }}>Model Unit *</label>
              <SuggestionInput
                value={unitModel}
                onChange={handleUnitModelChange}
                options={unitModelOptions}
                placeholder="cth: FD150E-8"
              />
            </div>

            <div>
              <label className="label" style={{ fontWeight: 700 }}>SN</label>
              <SuggestionInput
                value={serial}
                onChange={handleSerialChange}
                options={serialOptions}
                placeholder="No Seri Unit"
              />
            </div>

            <div>
              <label className="label" style={{ fontWeight: 700 }}>HM Unit</label>
              <input
                type="number"
                min="0"
                className="input"
                value={currentHm}
                onChange={(e) => {
                  setCurrentHm(e.target.value)
                  calculateAndApplyDate({ cHm: e.target.value })
                }}
                placeholder="cth: 485"
              />
            </div>
          </div>
        </div>

        {/* --- SECTION 2: PEKERJAAN & JADWAL --- */}
        <div className="card panel" style={{ padding: '12px 16px', background: 'var(--panel)' }}>
          {/* Baris utama: Job + Tanggal target + Lokasi/Zona */}
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 0.9fr) minmax(170px, 1fr) minmax(180px, 1.1fr)', gap: '10px 14px' }}>
            <div>
              <label className="label" style={{ fontWeight: 700 }}>Nama Pekerjaan (Job) *</label>
              <SuggestionInput
                value={job}
                onChange={setJob}
                options={jobPresets}
                placeholder="FGC, PS1, PS2, Repair..."
              />
            </div>

            <div>
              <label className="label" style={{ fontWeight: 700 }}>
                Planned Date *
              </label>
              <DatePicker
                inputStyle={{ fontWeight: 750, color: 'var(--accent)' }}
                value={plannedDate}
                onChange={(val) => {
                  setPlannedDate(val)
                  setPlannedDateTouched(true)
                  setPlannedDateManual(true)
                }}
                required
              />
              <div className="small faint" style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 3 }}>
                {effectiveWarrantyEnd && (() => {
                  const isWarrantyActive = effectiveWarrantyEnd >= today
                  const warrantyColor = isWarrantyActive ? '#16a34a' : '#ef4444'
                  return (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                      <span
                        style={{ color: warrantyColor, fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        title={isWarrantyActive ? 'Masa garansi unit masih aktif' : 'Masa garansi unit telah berakhir'}
                      >
                        <span>🛡️ Akhir Warranty:</span>
                        <b style={{ color: warrantyColor, fontWeight: 750 }}>{fmt(effectiveWarrantyEnd)}</b>
                        <span
                          style={{
                            fontSize: 9.5,
                            fontWeight: 700,
                            padding: '1px 5px',
                            borderRadius: 4,
                            background: isWarrantyActive ? 'rgba(22, 163, 74, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                            color: warrantyColor,
                            border: `1px solid ${isWarrantyActive ? 'rgba(22, 163, 74, 0.3)' : 'rgba(239, 68, 68, 0.3)'}`,
                          }}
                        >
                          {isWarrantyActive ? 'Masih Garansi' : 'Garansi Habis'}
                        </span>
                      </span>
                      {plannedDate !== effectiveWarrantyEnd && (
                        <button
                          type="button"
                          className="btn small ghost"
                          style={{
                            padding: '0 6px',
                            height: 20,
                            fontSize: 10.5,
                            color: warrantyColor,
                            borderColor: isWarrantyActive ? 'rgba(22, 163, 74, 0.35)' : 'rgba(239, 68, 68, 0.35)',
                          }}
                          onClick={() => {
                            setPlannedDate(effectiveWarrantyEnd)
                            setPlannedDateManual(false)
                            setPlannedDateTouched(false)
                          }}
                          title="Gunakan tanggal Equipment Warranty End dari SAP PLB Performance Monitoring"
                        >
                          ↺ Gunakan Akhir Warranty
                        </button>
                      )}
                    </div>
                  )
                })()}
              </div>
              {warrantyCheck.isExceeded && (
                <div
                  style={{
                    marginTop: 5,
                    padding: '3px 8px',
                    borderRadius: 4,
                    fontSize: 10.5,
                    fontWeight: 650,
                    background: 'rgba(245, 158, 11, 0.12)',
                    color: 'var(--warn, #d97706)',
                    border: '1px solid var(--warn-border, #fde68a)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                  title={`Batas waktu akhir garansi pabrik adalah ${fmt(warrantyCheck.deadlineDate)}`}
                >
                  <span>⚠️ Melewati batas garansi pabrik ({fmt(warrantyCheck.deadlineDate)})</span>
                </div>
              )}
              {(bpNetRef.schedule || bpNetRef.warranty) && (
                <div
                  style={{
                    marginTop: 6,
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: 'var(--panel-2, rgba(0,0,0,0.03))',
                    border: '1px solid var(--border)',
                    fontSize: 10.5,
                    lineHeight: 1.5,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <div style={{ fontWeight: 800, color: 'var(--text)' }}>📚 Acuan BP Net</div>
                  {bpNetRef.schedule && (
                    <div>
                      <b>Jadwal:</b> {bpNetRef.schedule.hmLabel} · {bpNetRef.schedule.monthsLabel}{' '}
                      {bpNetRef.schedule.docKeys.map((k) => {
                        const d = BP_NET_DOCS[k]
                        return d ? (
                          <a key={k} href={bpNetFileUrl(d.fileId)} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)', fontWeight: 650 }}>
                            [{d.fileId}] ↗
                          </a>
                        ) : null
                      })}
                    </div>
                  )}
                  {bpNetRef.warranty && (
                    <div>
                      <b>Garansi BP:</b> {bpNetRef.warranty.periodLabel} (bulan atau HM, mana yang lebih dulu){' '}
                      {bpNetRef.warranty.docKeys.map((k) => {
                        const d = BP_NET_DOCS[k]
                        return d ? (
                          <a key={k} href={bpNetFileUrl(d.fileId)} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)', fontWeight: 650 }}>
                            [{d.fileId}] ↗
                          </a>
                        ) : null
                      })}
                    </div>
                  )}
                  {warrantyCheck.deadlineDate && (
                    <div>
                      <b>Batas dipakai:</b> {fmt(warrantyCheck.deadlineDate)}{' '}
                      {warrantyCheck.deadlineSource === 'SAP' ? '(data SAP — acuan utama)' : '(ketentuan BP)'}
                    </div>
                  )}
                  {warrantyCheck.sapVsBpMismatch && (
                    <div style={{ color: 'var(--warn, #d97706)', fontWeight: 650 }}>
                      ℹ️ SAP: {fmt(warrantyCheck.deadlineDate)} vs BP: {warrantyCheck.bpEndDate ? fmt(warrantyCheck.bpEndDate) : '-'} — acuan utama SAP.
                    </div>
                  )}
                  {warrantyCheck.hmExceeded && (
                    <div style={{ color: 'var(--danger, #ef4444)', fontWeight: 750 }}>
                      ⚠️ HM unit {warrantyCheck.unitHm} sudah mencapai batas garansi {warrantyCheck.warrantyHmLimit} HM
                    </div>
                  )}
                  <a href="/referensi" style={{ color: 'var(--muted)', fontSize: 10, textDecoration: 'underline' }}>
                    Lihat semua referensi BP Net →
                  </a>
                </div>
              )}
            </div>

            <div>
              <label className="label" style={{ fontWeight: 700 }}>Lokasi</label>
              <SuggestionInput
                value={location}
                onChange={(val) => setLocation(val.toUpperCase())}
                options={locationSuggestions}
                placeholder="cth: PALEMBANG, MUARA ENIM..."
                style={{ textTransform: 'uppercase', fontWeight: 650 }}
              />
            </div>
          </div>

          {/* Sub-baris: perhitungan jadwal */}
          <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px dashed var(--border)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginBottom: 8 }}>
              ⚙️ Perhitungan Jadwal Otomatis
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns:
                  basis === 'hm'
                    ? 'minmax(130px, 1.2fr) minmax(150px, 1.3fr) minmax(100px, 1fr) minmax(100px, 1fr) minmax(100px, 1fr)'
                    : basis === 'time'
                    ? 'minmax(140px, 1.2fr) minmax(160px, 1.4fr) minmax(120px, 1fr)'
                    : 'minmax(160px, 1fr) 2fr',
                gap: '10px 12px',
                alignItems: 'start',
              }}
            >
              <div>
                <label className="label" style={{ fontWeight: 700, fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                  Basis Service
                </label>
                <select
                  className="select"
                  value={basis}
                  onChange={(e) => {
                    const nextB = e.target.value as PlanBasis
                    setBasis(nextB)
                    setPlannedDateTouched(false)
                    setPlannedDateManual(false)
                    let targetHm = hmInterval
                    if (nextB === 'hm') {
                      const j = job.trim().toUpperCase()
                      const family = inferProductFamily(unitModel.trim(), serial.trim())
                      const matrix = matrixFor(db, family)
                      let jobIdx = -1
                      const psMatch = j.match(/\bPS(\d+)\b/i)
                      if (psMatch) jobIdx = parseInt(psMatch[1], 10) - 1
                      else if (j.includes('FGC') || j.includes('INITIAL')) jobIdx = 0
                      if (matrix && matrix.intervals && matrix.intervals.length > 0 && jobIdx >= 0) {
                        const clampedIdx = Math.min(jobIdx, matrix.intervals.length - 1)
                        const val = clampedIdx === 0 ? matrix.intervals[0] : (matrix.intervals[clampedIdx] - matrix.intervals[clampedIdx - 1])
                        if (val) {
                          targetHm = String(val)
                          setHmInterval(targetHm)
                        }
                      }
                    }
                    calculateAndApplyDate({ bBasis: nextB, hmInt: targetHm })
                  }}
                >
                  {BASIS_OPTIONS.map((b) => (
                    <option key={b.v} value={b.v}>{b.l}</option>
                  ))}
                </select>
              </div>

              {basis !== 'manual' && (
                <div>
                  <label className="label" style={{ fontWeight: 700, fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                    Tanggal Acuan (Base Date)
                  </label>
                  <DatePicker
                    value={baseDate}
                    onChange={(val) => {
                      setBaseDate(val)
                      calculateAndApplyDate({ bDate: val })
                    }}
                  />
                </div>
              )}

              {basis === 'time' && (
                <div>
                  <label className="label" style={{ fontWeight: 700, fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                    Interval (Bulan)
                  </label>
                  <input
                    type="number"
                    min="1"
                    className="input"
                    value={intervalMonths}
                    onChange={(e) => {
                      setIntervalMonths(e.target.value)
                      calculateAndApplyDate({ intM: e.target.value })
                    }}
                    placeholder="cth: 1, 3, 6"
                  />
                </div>
              )}

              {basis === 'hm' && (
                <>
                  <div>
                    <label className="label" style={{ fontWeight: 700, fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                      +Hour Meter
                    </label>
                    <input
                      type="number"
                      min="1"
                      className="input"
                      value={hmInterval}
                      onChange={(e) => {
                        setHmInterval(e.target.value)
                        calculateAndApplyDate({ hmInt: e.target.value })
                      }}
                      placeholder="cth: 150"
                    />
                  </div>
                  <div>
                    <label className="label" style={{ fontWeight: 700, fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                      Jam Kerja / Hari
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="24"
                      className="input"
                      value={hoursPerDay}
                      onChange={(e) => {
                        setHoursPerDay(e.target.value)
                        calculateAndApplyDate({ hDay: e.target.value })
                      }}
                      placeholder="default: 7"
                    />
                  </div>
                  <div>
                    <label className="label" style={{ fontWeight: 700, fontSize: '11.5px', whiteSpace: 'nowrap' }}>
                      Hari Kerja / Minggu
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="7"
                      className="input"
                      value={daysPerWeek}
                      onChange={(e) => {
                        setDaysPerWeek(e.target.value)
                        calculateAndApplyDate({ dWeek: e.target.value })
                      }}
                      placeholder="default: 6"
                    />
                  </div>
                  <div style={{ gridColumn: '1 / -1', marginTop: 4 }}>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: '12px',
                        cursor: 'pointer',
                        padding: '6px 10px',
                        borderRadius: 6,
                        background: autoCalibrateHm ? 'rgba(56, 189, 248, 0.08)' : 'var(--panel)',
                        border: '1px solid ' + (autoCalibrateHm ? 'var(--accent)' : 'var(--border)'),
                        userSelect: 'none',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={autoCalibrateHm}
                        onChange={(e) => setAutoCalibrateHm(e.target.checked)}
                        style={{ cursor: 'pointer', width: 15, height: 15 }}
                      />
                      <div>
                        <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                          Auto-kalibrasi laju setelah PS1 selesai (FGC → PS1)
                        </span>
                        <div style={{ fontSize: '10.5px', color: 'var(--muted)', marginTop: 1 }}>
                          Jam kerja/hari riil otomatis dihitung dari durasi aktual dan delta HM antara FGC dan PS1 selesai.
                        </div>
                      </div>
                    </label>
                  </div>
                </>
              )}

              {basis === 'manual' && (
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 22, fontStyle: 'italic' }}>
                  Jadwal ditentukan langsung pada Tanggal Target Servis di atas (tanpa perhitungan otomatis).
                </div>
              )}
            </div>
          </div>
        </div>

        {/* --- SECTION 3: LOKASI & MEKANIK --- */}
        <div className="card panel" style={{ padding: '12px 16px', background: 'var(--panel)' }}>
          <div>
            <label className="label" style={{ fontWeight: 700, marginBottom: 6, display: 'block' }}>
              👨‍🔧 Penugasan Mekanik ({selectedCount} dipilih):
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {displayMechanics.length === 0 ? (
                <span style={{ fontSize: 12, color: 'var(--muted)', fontStyle: 'italic' }}>
                  Belum ada personil mekanik aktif untuk cabang ini.
                </span>
              ) : (
                displayMechanics.map((m) => {
                  const isSelected = isMechanicSelected(m)
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`btn small ${isSelected ? 'primary' : 'ghost'}`}
                      onClick={() => toggleMechanic(m)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 12,
                        borderRadius: 16,
                      }}
                    >
                      <span>{isSelected ? '✓' : '＋'}</span>
                      <span>{m.name}</span>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        </div>

        {/* --- SECTION 4: STATUS & CATATAN --- */}
        <div className="card panel" style={{ padding: '12px 16px', background: 'var(--panel)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px 14px' }}>
            <div>
              <label className="label" style={{ fontWeight: 700 }}>Status Pelaksanaan Plan</label>
              <select
                className="select"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                {STATUS_OPTIONS.map((o) => (
                  <option key={o.v} value={o.v}>{o.l}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="label" style={{ fontWeight: 700 }}>Kesiapan Suku Cadang (Part)</label>
              <select
                className="select"
                value={partStatus}
                onChange={(e) => setPartStatus(e.target.value)}
              >
                <option value="ready">✅ Suku Cadang Siap (Ready)</option>
                <option value="partial">⚠️ Suku Cadang Sebagian (Partial)</option>
                <option value="not-ready">❌ Suku Cadang Belum Siap (Not Ready)</option>
                <option value="by-customer">🏢 Disediakan Customer</option>
              </select>
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <label className="label" style={{ fontWeight: 700 }}>Catatan Lapangan / Override Remarks</label>
            <textarea
              className="input"
              rows={2}
              value={overrideNote}
              onChange={(e) => setOverrideNote(e.target.value)}
              placeholder="Catatan kendala akses site, penundaan, atau koordinasi khusus..."
              style={{ width: '100%', resize: 'vertical' }}
            />
          </div>
        </div>

        {/* --- SECTION 5: KEBUTUHAN SUKU CADANG --- */}
        <div className="card panel" style={{ padding: '12px 16px', background: 'var(--panel)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text)' }}>
              Kebutuhan Spare Part({partItems.length} item)
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {matchingMatrixParts.length > 0 && (
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={handlePullMatrixParts}
                  title="Tarik seluruh part matrix sesuai model unit ini"
                  style={{ fontSize: 11.5, color: 'var(--accent)', fontWeight: 700 }}
                >
                  <span>⚡ Tarik dari Matrix ({matchingMatrixParts.length} Part)</span>
                </button>
              )}
              <button
                type="button"
                className="btn small ghost"
                onClick={handleAddPartManual}
                style={{ fontSize: 11.5 }}
              >
                <span>＋ Tambah Part Manual</span>
              </button>
            </div>
          </div>

          {partItems.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '16px', background: 'var(--panel-2)', borderRadius: 8, color: 'var(--muted)', fontSize: 12 }}>
              Belum ada suku cadang yang ditambahkan.{' '}
              {matchingMatrixParts.length > 0 ? (
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={handlePullMatrixParts}
                  style={{ marginLeft: 6, fontSize: 11.5 }}
                >
                  ⚡ Tarik {matchingMatrixParts.length} part dari Service Matrix
                </button>
              ) : (
                'Klik "＋ Tambah Part Manual" untuk menambahkan suku cadang.'
              )}
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="data" style={{ fontSize: 12, width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: 32 }}>#</th>
                    <th style={{ width: 130 }}>PN</th>
                    <th style={{ width: 130 }}>ITC</th>
                    <th>Description</th>
                    <th style={{ width: 70, textAlign: 'center' }}>Jumlah</th>
                    <th style={{ width: 140 }}>Penyedia</th>
                    <th style={{ width: 40, textAlign: 'center' }}>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {partItems.map((p, idx) => (
                    <tr key={p.id}>
                      <td className="num">{idx + 1}</td>
                      {/* PN */}
                      <td>
                        <input
                          className="input small"
                          value={p.material}
                          onChange={(e) => handleUpdatePart(p.id, { material: e.target.value })}
                          placeholder="PN"
                          style={{ fontFamily: 'var(--mono, monospace)', fontWeight: 700, width: '100%' }}
                        />
                      </td>
                      {/* ITC */}
                      <td>
                        <input
                          className="input small"
                          value={p.itc ?? ''}
                          onChange={(e) => handleUpdatePart(p.id, { itc: e.target.value })}
                          placeholder="ITC"
                          style={{ fontFamily: 'var(--mono, monospace)', width: '100%' }}
                        />
                      </td>
                      {/* Description */}
                      <td>
                        <input
                          className="input small"
                          value={p.description}
                          onChange={(e) => handleUpdatePart(p.id, { description: e.target.value })}
                          placeholder="Description"
                          style={{ width: '100%' }}
                        />
                      </td>
                      {/* Jumlah */}
                      <td>
                        <input
                          type="number"
                          min="1"
                          className="input small"
                          style={{ textAlign: 'center', fontWeight: 700, width: '100%' }}
                          value={p.qty}
                          onChange={(e) => handleUpdatePart(p.id, { qty: Number(e.target.value) || 1 })}
                        />
                      </td>
                      {/* Penyedia: default kosong, rekomendasi By Bina Pertiwi / By Customer */}
                      <td>
                        <div style={{ position: 'relative' }}>
                          <input
                            className="input small"
                            value={p.support ?? ''}
                            onFocus={() => setSupportOpen(p.id)}
                            onBlur={() => setTimeout(() => setSupportOpen(null), 150)}
                            onChange={(e) => handleUpdatePart(p.id, { support: e.target.value })}
                            placeholder="Penyedia"
                            style={{ width: '100%' }}
                          />
                          {supportOpen === p.id && (
                            <div style={{ position: 'absolute', top: '100%', left: 0, zIndex: 20, background: 'var(--panel)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: 150 }}>
                              {SUPPORT_SUGGESTIONS.map((s) => (
                                <div
                                  key={s}
                                  onMouseDown={(e) => { e.preventDefault(); handleUpdatePart(p.id, { support: s }); setSupportOpen(null) }}
                                  style={{ padding: '6px 10px', cursor: 'pointer', fontSize: 12, whiteSpace: 'nowrap' }}
                                  onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-soft)')}
                                  onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                                >
                                  {s}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ width: 24, height: 24, color: 'var(--danger)' }}
                          onClick={() => handleRemovePart(p.id)}
                          title="Hapus baris part ini"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}
