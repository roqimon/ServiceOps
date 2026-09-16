// Seed — data demo yang deterministik (PRNG fixed-seed, MS Excel-style LCG)
// dan relatif terhadap "hari ini" (demoToday → tanggal bisa digeser dari sidebar).
// Semua bucket horizon: overdue / thisWeek / week2 / week3 / week4 / later.
import type { DB, ServicePlan, MatrixRowItem, Mechanic } from './types'
import { DB_VERSION } from './types'
import { addDays, addMonths, startOfWeek } from './dates'
import { demoToday } from './demo'
import { MATRIX_FAMILIES, SEED_CUSTOMERS, SEED_UNITS, SEED_PLANS } from './seed-data'
import { getEquipmentWarrantyEnd } from './warrantyData'

export const SEED_EMPLOYEES: Mechanic[] = [
  { id: 'm5', name: 'ARIS BUDIANTO', role: 'BOH', location: 'Palembang', areaZone: 'Palembang', phone: '0811-663-353', specialty: 'BOH', active: true },
  { id: 'm6', name: 'ALAM FIRMANSYAH', role: 'BC', location: 'Palembang', areaZone: 'Palembang', phone: '0852-2678-7037', specialty: 'BC', active: true },
  { id: 'm7', name: 'TRIO PRADITYA', role: 'BC', location: 'Palembang', areaZone: 'Palembang', phone: '0813-8452-5523', specialty: 'BC', active: true },
  { id: 'm8', name: 'ARI EFENDI', role: 'BC', location: 'Palembang', areaZone: 'Palembang', phone: '0853-3513-3470', specialty: 'BC', active: true },
  { id: 'm9', name: 'ANDRI BATUBARA', role: 'SPV SERVICE', location: 'Palembang', areaZone: 'Palembang', phone: '0821-4315-9596', specialty: 'SPV SERVICE', active: true },
  { id: 'm1', name: 'WIRA ADMAJAYA', role: 'MEKANIK', location: 'Palembang', areaZone: 'Palembang', phone: '0853-1168-6892', specialty: 'MEKANIK', active: true },
  { id: 'm10', name: 'NOVA CATUR IRIANTO', role: 'MEKANIK', location: 'Lampung', areaZone: 'Lampung', phone: '0812-7457-7397', specialty: 'MEKANIK', active: true },
  { id: 'm3', name: 'REZA', role: 'MEKANIK', location: 'Palembang', areaZone: 'Palembang', phone: '0853-4800-7354', specialty: 'MEKANIK', active: true },
  { id: 'm2', name: 'ROHIM', role: 'MEKANIK', location: 'Palembang', areaZone: 'Palembang', phone: '0821-8968-2825', specialty: 'MEKANIK', active: true },
  { id: 'm4', name: 'IKHSAN BUDI PRASETYO', role: 'MEKANIK', location: 'Palembang', areaZone: 'Palembang', phone: '0819-3683-3942', specialty: 'MEKANIK', active: true },
  { id: 'm11', name: 'ANGGI KURNIAWAN', role: 'BAS', location: 'Palembang', areaZone: 'Palembang', phone: '0857-9134-1410', specialty: 'BAS', active: true },
  { id: 'm12', name: 'BUDI SETIAWAN', role: 'ADMIN SERVICE', location: 'Palembang', areaZone: 'Palembang', phone: '0812-7686-8140', specialty: 'ADMIN SERVICE', active: true },
  { id: 'm13', name: 'SUGIONO', role: 'COP', location: 'Palembang', areaZone: 'Palembang', phone: '0812-8243-4621', specialty: 'COP', active: true },
  { id: 'm14', name: 'DIMAS BAGUS', role: 'LIS', location: 'Palembang', areaZone: 'Palembang', phone: '0898-5688-301', specialty: 'LIS', active: true },
  { id: 'm15', name: 'RICHARD ALFREDO', role: 'WHS CREW', location: 'Palembang', areaZone: 'Palembang', phone: '0813-6957-1229', specialty: 'WHS CREW', active: true },
  { id: 'm16', name: 'WAHIDIN RIMANTO', role: 'WHS CREW', location: 'Palembang', areaZone: 'Palembang', phone: '0823-0648-7219', specialty: 'WHS CREW', active: true },
  { id: 'm17', name: 'ANDRE PRANATA', role: 'WHS CREW', location: 'Palembang', areaZone: 'Palembang', phone: '0838-7646-5316', specialty: 'WHS CREW', active: true },
  { id: 'm18', name: 'M SURATMAN', role: 'WHS CREW', location: 'Palembang', areaZone: 'Palembang', phone: '0812-7810-5663', specialty: 'WHS CREW', active: true },
  { id: 'm19', name: 'YULVENDRI', role: 'WHS CREW', location: 'Palembang', areaZone: 'Palembang', phone: '0812-7218-0423', specialty: 'WHS CREW', active: true },
  { id: 'm20', name: 'PUTRA RAMADANI', role: 'WHS CREW', location: 'Palembang', areaZone: 'Palembang', phone: '0812-7907-1662', specialty: 'WHS CREW', active: true },
  { id: 'm21', name: 'MUHAMMAD MALIK', role: 'OFFICE BOY', location: 'Palembang', areaZone: 'Palembang', phone: '0821-8221-8884', specialty: 'OFFICE BOY', active: true },
]

// ---------------------------------------------------------------- PRNG (deterministik, lokal per seed)
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------------------------------------------------------------- date helpers
function ymd(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
const relativeDate = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  dt.setDate(dt.getDate() + n)
  return ymd(dt)
}

// 6 family yang ada di matrix parts — dipakai per unit
const FAMILY_CYCLE = MATRIX_FAMILIES.map((f) => f.family)
const hashOf = (s: string): number => {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return h
}

function familyOfModel(model: string, serial: string): string {
  const m = (model || '').toUpperCase()
  if (m.includes('FD') || m.includes('FB') || m.includes('FORKLIFT')) return 'Komatsu Forklift'
  if (m.includes('MX') || m.includes('MU') || m.includes('M95') || m.includes('B24') || m.includes('L32') || m.includes('DC') || m.includes('KUBOTA') || m.includes('TRACTOR')) return 'Kubota'
  if (m.includes('WPG') || m.includes('EGS') || m.includes('KOMGENS')) return 'Komatsu Genset'
  if (m.includes('WS') || m.includes('KG') || m.includes('KIRLOS')) return 'Kirloskar Genset'
  if (m.includes('LTFH') || m.includes('TOWER')) return 'Towerlamp'
  if (m.includes('BP') || m.includes('ATEX') || m.includes('ATX') || m.includes('TRANSPORTER')) return 'ATEX Transporter'
  return FAMILY_CYCLE[hashOf(serial) % FAMILY_CYCLE.length]
}

// Nama model ramah per family jika model kosong
const MODEL_POOL: Record<string, string[]> = {
  'Komatsu Forklift': ['FD50AYT-10', 'FD30T-17', 'FD100-8', 'FD25C-17', 'FD35T-17'],
  Kubota: ['MX5100', 'MU5702', 'M9540', 'B2440', 'L3228', 'DC70', 'DC93'],
  'Komatsu Genset': ['WPG1400B7/S', 'EGS1200-6', 'EGS900-6'],
  'Kirloskar Genset': ['69WS50/S', '110WS50/S', 'KG30WS'],
  Towerlamp: ['AM-LTFH-6X480WMP', 'AM-LTFH-6X300WMP'],
  'ATEX Transporter': ['BP511/520', 'BP501', 'BP650'],
}
const friendlyModel = (family: string, serial: string, fallback: string): string => {
  if (fallback && fallback !== 'Unit' && fallback !== '?') return fallback
  const pool = MODEL_POOL[family]
  return pool ? pool[hashOf(serial) % pool.length] : (fallback || 'Unit')
}
const PART_QTY_HINT: Record<string, (job: string) => number> = {
  'Komatsu Forklift': () => 1,
  Kubota: (t) => (t === 'FGC' ? 4 : t === 'PS1' ? 3 : 2),
  'Komatsu Genset': (t) => (t === 'FGC' ? 6 : t === 'PS1' ? 4 : t === 'PS2' ? 3 : 3),
  'Kirloskar Genset': (t) => (t === 'FGC' ? 6 : t === 'PS1' ? 4 : t === 'PS2' ? 3 : 3),
  Towerlamp: (t) => (t === 'FGC' ? 3 : 2),
  'ATEX Transporter': (t) => (t === 'FGC' ? 4 : 3),
}
const HM_RANGE: Record<string, [number, number]> = {
  Kubota: [120, 2600],
  'Komatsu Forklift': [40, 12500],
  'Komatsu Genset': [30, 9500],
  'Kirloskar Genset': [10, 8200],
  Towerlamp: [2, 900],
  'ATEX Transporter': [5, 1500],
}

import { cleanZoneName, CUSTOMER_SITE_GEO_MAP } from './rules'

export const CUSTOMER_GEO_MAP: Record<string, { zone: string; location: string }> = Object.fromEntries(
  Object.entries(CUSTOMER_SITE_GEO_MAP).map(([name, val]) => [name, { zone: val.zone, location: val.loc }])
)

export function seedDB(): DB {
  const rng = mulberry32(20260830)
  const rand = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)]
  const ts = (daysAgo: number) => ymd(new Date(Date.now() - daysAgo * 86400000))
  const today = demoToday()
  const ws = startOfWeek(today)
  const thisWeekEnd = relativeDate(ws, 6)

  //--- customer enriched
  const CONTACTS = ['Bpk. Hendra', 'Ibu Ratna', 'Bpk. Dedi', 'Ibu Sari', 'Bpk. Andi', 'Ibu Maya', 'Bpk. Yanto', 'Ibu Dewi']
  const customers: DB['customers'] = SEED_CUSTOMERS.map((c) => {
    const geo = CUSTOMER_GEO_MAP[c.name] ?? { zone: 'Zona Palembang', location: 'Palembang' }
    return {
      id: c.id,
      name: c.name,
      code: c.code,
      contact: 'Andre Batubara',
      phone: '0821-4315-9596',
      areaZone: geo.zone,
      location: geo.location || cleanZoneName(geo.zone) || 'Palembang',
    }
  })

  //--- material master
  const matSeen = new Set<string>()
  const materials: DB['materials'] = []
  for (const f of MATRIX_FAMILIES) {
    for (const p of f.rows) {
      if (matSeen.has(p.material)) continue
      matSeen.add(p.material)
      materials.push({
        id: `mat_${materials.length + 1}`,
        code: p.material,
        material: p.material,
        description: p.description,
      })
    }
  }

  //--- service matrix
  const serviceMatrix: DB['serviceMatrix'] = MATRIX_FAMILIES.map((f, i) => {
    const rows: MatrixRowItem[] = f.rows.map((r, rIdx) => ({
      id: `mxr_${i}_${rIdx}`,
      unitModel: r.unitModel,
      material: r.material,
      description: r.description,
      itc: r.itc,
      qty: r.qty ?? 1,
      uom: r.uom?.trim() || 'PC',
      intervals: [...r.intervals],
      support: r.support,
      remarks: r.remarks,
    }))
    return {
      id: `mx_${i + 1}`,
      productFamily: f.family,
      label: f.intervals.map((n) => `${n}H`).join(' / '),
      intervals: [...f.intervals],
      months: f.months ? [...f.months] : f.intervals.map((_, idx) => (idx + 1) * 3),
      labels: f.labels ? [...f.labels] : f.intervals.map((n, idx) => `PS${idx + 1} (${n}H)`),
      remarks: 'Periodical Service Support',
      rows,
    }
  })

  //--- mechanics / karyawan (21 karyawan dari DATA KARYAWAN.xlsx)
  const mechanics: DB['mechanics'] = SEED_EMPLOYEES.map((item) => ({ ...item }))

  //--- units
  const custByName = new Map(SEED_CUSTOMERS.map((c) => [c.name, c.id]))
  const units: DB['units'] = []
  const unitBySerial = new Map<string, string>()
  const delivByUnit = new Map<string, string>()

  const PALEMBANG_ZONES = [
    { zone: 'Zona Palembang Kota & Pelabuhan', location: 'Kawasan Pelabuhan Boom Baru, Palembang' },
    { zone: 'Zona Palembang Kota & Pelabuhan', location: 'Jl. Residen H. Abdul Rozak No. 88, Palembang' },
    { zone: 'Zona Gandus & Tj. Api-Api', location: 'Kawasan Industri Gandus, Palembang' },
    { zone: 'Zona Gandus & Tj. Api-Api', location: 'Jl. Tanjung Api-Api KM 9, Palembang' },
    { zone: 'Zona Palembang Kota & Pelabuhan', location: 'Jl. Kolonel H. Barlian KM 6.5, Palembang' },
    { zone: 'Zona Prabumulih & Muara Enim', location: 'Site Perkebunan Sawit, Prabumulih' },
    { zone: 'Zona Lahat & Tambang Batubara', location: 'Site Tambang Batubara, Lahat' },
    { zone: 'Zona Banyuasin & Muba', location: 'Site Perkebunan Sawit, Banyuasin' },
    { zone: 'Zona Banyuasin & Muba', location: 'Site Agribisnis, Musi Banyuasin' },
    { zone: 'Zona Ogan Ilir & Kayuagung', location: 'Site Industri Kayu, Ogan Ilir' },
  ]

  SEED_UNITS.forEach((u, idx) => {
    const id = u.id
    const cust = custByName.get(u.customerName) ?? 'c1'
    const family = familyOfModel(u.model, u.serial)
    const [lo, hi] = HM_RANGE[family] ?? [30, 600]
        const hm = 0 // HM aktual unit — kosongkan jika tidak ada data nyata; plan dibuat dari tanggal pekerjaan sebelumnya
    const delivery = u.delivery
      ? u.delivery
      : idx % 5 === 0
        ? relativeDate(today, -rand(7, 25))
        : relativeDate(today, -rand(150, 900))
    const hmUpdated = relativeDate(today, -rand(2, 21))
    const cName = SEED_CUSTOMERS.find((c) => c.id === cust)?.name
    const geo = (cName && CUSTOMER_GEO_MAP[cName]) ? CUSTOMER_GEO_MAP[cName] : PALEMBANG_ZONES[idx % PALEMBANG_ZONES.length]
    units.push({
      id,
      customerId: cust,
      model: friendlyModel(family, u.serial, u.model),
      serial: u.serial,
      productFamily: family,
      deliveryDate: delivery,
      warrantyEndDate: u.warrantyEnd || getEquipmentWarrantyEnd(u.serial) || (delivery ? addMonths(delivery, 12) : undefined),
      hm,
      hmUpdatedAt: hmUpdated,
      location: geo.location || cleanZoneName(geo.zone) || 'Palembang',
      areaZone: geo.zone,
      status: 'active',
    })
    unitBySerial.set(u.serial, id)
    delivByUnit.set(id, delivery)
  })

  //--- service plans & part requirements (MURNI dari sheet Pending)
  const servicePlans: ServicePlan[] = []
  const partRequirements: DB['partRequirements'] = []
  const mec = () => `m${rand(1, 4)}`
  const baseOf = (pid: string) => delivByUnit.get(pid) ?? relativeDate(today, -180)

  // Plan Service MURNI dari sheet Pending (PLB Performance Monitoring)
  const OVERRIDE_NOTES = [
    'Part datang telat — jadwal digeser dari minggu lalu',
    'Permintaan customer (delay OK)',
    'Unit beroperasi di site remote (Lahat/Banyuasin)',
    'Menunggu mekanik outstation kembali',
    'HM belum mencapai target interval servis',
  ]

  SEED_PLANS.forEach((sp, idx) => {
    const unit = units.find((x) => x.serial === sp.serial)
    if (!unit) return
    const psIdx = parseInt(sp.ps.replace(/\D/g, ''), 10) || 1
    const fam = MATRIX_FAMILIES.find((f) => f.family === unit.productFamily)
    const interval = fam?.intervals[Math.min(psIdx - 1, (fam?.intervals.length ?? 1) - 1)] ?? 250

    // Gunakan tanggal real dari Excel Pending jika tersedia, atau hitung relatif
    let plannedDate = sp.planDate
    if (!plannedDate) {
      const bucket = idx % 6
      plannedDate =
        bucket === 0 ? relativeDate(today, -rand(5, 21))
        : bucket === 1 ? relativeDate(today, Math.max(0, rand(0, 3)))
        : bucket === 2 ? relativeDate(thisWeekEnd, rand(1, 7))
        : bucket === 3 ? relativeDate(addDays(ws, 14), rand(0, 6))
        : bucket === 4 ? relativeDate(addDays(ws, 21), rand(0, 6))
        : relativeDate(addDays(ws, 28), rand(0, 21))
    }

    const pid = `p${idx + 1}`
        const delivery = baseOf(unit.id)
        const jobName = sp.ps || `PS${Math.min(psIdx, 3)}`
        const planBase: ServicePlan['basis'] = idx % 3 === 0 ? 'hm' : idx % 6 === 5 ? 'manual' : 'time'
        const hmTarget = planBase === 'hm' ? interval : undefined
        const hoursPerDay = planBase === 'hm' ? (unit.productFamily.includes('Genset') ? 16 : 8) : undefined
        const intervalMonths = planBase === 'time' ? [1, 3, 6][idx % 3] : undefined
        // HM saat pekerjaan terakhir selesai — untuk basis hm, selalu < target HM (interval sebelumnya), agar tanggal service dihitung ke masa depan
        const prevInterval = fam?.intervals[Math.max(0, psIdx - 2)] ?? 0
        const currentHm = planBase === 'hm' ? Math.max(0, prevInterval + rand(0, Math.max(1, Math.floor((hmTarget ?? 0) - prevInterval) - 10))) : undefined
        // baseDate untuk basis hm = tanggal pekerjaan terakhir selesai (1-4 minggu lalu), bukan delivery
        const hmBaseDate = planBase === 'hm' ? relativeDate(today, -rand(7, 28)) : (delivery || relativeDate(today, -120))

    const overrideNote = idx % 10 === 0 ? pick(OVERRIDE_NOTES) : undefined
        // Normal: tidak ada in-progress — semua plan planned (overdue ditandai pending saat load)
        const status: ServicePlan['status'] = 'planned'

    const basisLabel =
      jobName === 'FGC' ? 'FGC (First 50H)'
      : planBase === 'hm' ? `HM ${hmTarget}h`
      : planBase === 'manual' ? (sp.woStatus ? `WO ${sp.woStatus}` : 'Request Customer')
      : `${jobName}+${intervalMonths ?? 6} Bulan`

    // part status: semua 'not-ready' sesuai permintaan user
    const partStatus: ServicePlan['partStatus'] = 'not-ready'

    servicePlans.push({
          id: pid,
          unitId: unit.id,
          job: jobName,
          basis: planBase,
          basisLabel,
          baseDate: hmBaseDate,
                    plannedDate,
                    intervalMonths,
                    hmInterval: hmTarget,
                    hoursPerDay,
                    // HM saat plan dibuat — untuk basis hm, selalu < target HM (interval sebelumnya), agar tanggal service dihitung ke masa depan
                    currentHm,
                    areaZone: unit.areaZone,
          location: unit.location,
          mechanicIds: [mec(), ...(idx % 4 === 0 ? [mec()] : [])],
          partStatus,
          status,
          ...(overrideNote ? { overrideNote } : {}),
          createdAt: ts(rand(7, 20)),
          updatedAt: ts(rand(0, 6)),
        })

    // Kebutuhan part dari matrix family sesuai unit model & job interval (dengan Qty eksak dari Matrix Excel)
    if (fam && fam.rows && fam.rows.length > 0) {
      const modelUpper = unit.model.toUpperCase().trim()
            // Alias model unit → model matrix (penamaan unit di lapangan beda dari matrix)
            const MODEL_ALIAS: Record<string, string> = {
                          '69WS50': 'KG62.5W',
                          '110WS50': 'KG100W',
                          'L3228': 'L3218',
                        }
            const resolvedModel = MODEL_ALIAS[modelUpper] || modelUpper
            const jobUpper = jobName.toUpperCase().trim()

      let targetInterval = hmTarget
      if (!targetInterval) {
        if (jobUpper.includes('PS1') || jobUpper.includes('INITIAL') || jobUpper.includes('FGC')) {
          targetInterval = fam.intervals[0]
        } else if (jobUpper.includes('PS2')) {
          targetInterval = fam.intervals[1] || fam.intervals[0]
        } else if (jobUpper.includes('PS3')) {
          targetInterval = fam.intervals[2] || fam.intervals[1] || fam.intervals[0]
        } else if (jobUpper.includes('PS4')) {
          targetInterval = fam.intervals[3] || fam.intervals[2]
        } else if (jobUpper.includes('PS5')) {
          targetInterval = fam.intervals[4] || fam.intervals[3]
        } else if (jobUpper.includes('PS6')) {
          targetInterval = fam.intervals[5] || fam.intervals[4]
        } else {
          targetInterval = fam.intervals[0]
        }
      }

      let matchingRows = fam.rows.filter((r) => {
        if (!r.unitModel || r.unitModel === 'All Models') return false
        const uM = r.unitModel.toUpperCase().trim()
                return resolvedModel.includes(uM) || uM.includes(resolvedModel)
      })

      if (matchingRows.length === 0) {
              matchingRows = fam.rows.filter((r) => {
                if (!r.unitModel || r.unitModel === 'All Models') return true
                const prefix = r.unitModel.split(/[-_\s]/)[0]
                          return prefix && resolvedModel.includes(prefix)
              })
            }
            // JANGAN fallback ke semua baris — model yang tidak ada di matrix = PN belum tersedia.

      // FGC tidak memiliki spare part (ikuti matrix) — kosongkan matchingRows
                  if (jobUpper.includes('FGC')) {
                    matchingRows = []
                  } else if (targetInterval) {
                    const byInt = matchingRows.filter((r) => r.intervals && r.intervals.includes(targetInterval!))
                    if (byInt.length > 0) matchingRows = byInt
                  }

      for (const pk of matchingRows) {
        partRequirements.push({
          id: `r${partRequirements.length + 1}`,
          servicePlanId: pid,
          requiredDate: plannedDate,
          material: pk.material,
          description: pk.description,
          qty: pk.qty > 0 ? pk.qty : 1,
          uom: pk.uom || 'PC',
        })
      }
    }
  })

  //--- moms (3 mingguan rapat terakhir)
  const moms: DB['moms'] = []
  for (let w = 0; w < 3; w++) {
    moms.push({
      id: `mom${w + 1}`,
      date: relativeDate(today, -w * 7),
      title: `Rapat Mingguan Service #${14 - w}`,
      participants: w === 0 ? 'Service · Logistik · Sales' : w === 1 ? 'Service · Logistik' : 'Service · Logistik · Sales',
      discussion:
        w === 0
          ? 'Review backlog overdue + prioritas part untuk planned service minggu ini. Jadwal mekanik outstation dikonfirmasi untuk site remote.'
          : w === 1
            ? 'Override rencana PS genset karena kiriman part telat; follow-up brake pad forklift ke supplier. Update matrix HM sesuai spec OEM.'
            : 'Backlog overdue genset dievaluasi; konfirmasi jadwal mekanik untuk planned FGC unit baru pekan ini.',
                })
              }

                const act = (id: string, momIdx: number, unitIdx: number, job: string, desc: string, pic: string[], due: string, status: 'open' | 'done') => ({
    id, momId: moms[momIdx].id, customerId: units[unitIdx]?.customerId,
    job: `${job} · ${units[unitIdx]?.model ?? ''}`, description: desc, pic,
    dueDate: due, status, hidden: false,
    createdAt: moms[momIdx].date,
  })
  const momActions: DB['momActions'] = [
    act('ma1', 0, 0, 'PS1', 'Follow-up filter fuel ke logistik', ['ANDRE PRANATA', 'WIRA ADMAJAYA'], relativeDate(today, -4), 'done'),
    act('ma2', 0, 1, 'FGC', 'Konfirmasi jadwal mekanik untuk unit baru', ['ANDRE PRANATA'], relativeDate(today, -2), 'done'),
    act('ma3', 1, 2, 'PS2', 'Update matrix HM sesuai spec OEM', ['ANDRE PRANATA', 'ROHIM'], relativeDate(today, 2), 'open'),
    act('ma4', 1, 3, 'PS3', 'Pesanan brake pad qty 4', ['ANDRE PRANATA'], relativeDate(today, 5), 'open'),
    act('ma5', 2, 5, 'PS1', 'Cek ketersediaan oil filter minggu ini', ['ANDRE PRANATA'], relativeDate(today, 1), 'open'),
    act('ma6', 2, 7, 'FGC', 'Kirim reminder FGC ke customer', ['ANDRE PRANATA', 'REZA'], relativeDate(today, 3), 'open'),
    act('ma7', 0, 4, 'PS2', 'Klaim garansi filter element ke principal', ['ANDRE PRANATA'], relativeDate(today, -6), 'done'),
    act('ma8', 1, 6, 'PS1', 'Konfirmasi jam operasional site (shift malam)', ['ANDRE PRANATA'], relativeDate(today, 4), 'open'),
    act('ma9', 2, 8, 'FGC', 'Siapkan pre-filter untuk unit baru', ['ANDRE PRANATA'], relativeDate(today, 2), 'open'),
    act('ma10', 2, 9, 'PS3', 'Reminder overhaul komponen yang jatuh tempo', ['ANDRE PRANATA'], relativeDate(today, 8), 'open'),
  ]



  //--- Sample Service Executions (Demo Progres, Delay, Biaya)
  const serviceExecutions: DB['serviceExecutions'] = []
  
  // Seed realistic execution for first 3 in-progress / planned plans
  servicePlans.slice(0, 5).forEach((p, pIdx) => {
    const pUnit = units.find((u) => u.id === p.unitId)
    const pReqs = partRequirements.filter((r) => r.servicePlanId === p.id)
    const mecName = mechanics.find((m) => m.id === p.mechanicIds?.[0])?.name || 'Wira'

    const stage: DB['serviceExecutions'][number]['stage'] =
      pIdx === 0 ? 'pengerjaan'
      : pIdx === 1 ? 'perjalanan'
      : pIdx === 2 ? 'testing-qc'
      : pIdx === 3 ? 'selesai'
      : 'persiapan'

    const partsUsed = pReqs.map((req, rIdx) => ({
      id: `pu_${pIdx}_${rIdx}`,
      material: req.material,
      description: req.description,
      qty: req.qty,
      unitPrice: (rIdx + 1) * 350000 + (pIdx * 120000),
      support: rIdx % 2 === 0 ? 'PS1-PS3 Support By Bina Pertiwi' : 'Provide By Customer',
    }))

    const laborCosts = [
      {
        id: `lc_${pIdx}_1`,
        mechanicId: p.mechanicIds?.[0] || 'm1',
        mechanicName: mecName,
        rateType: (pIdx % 2 === 0 ? 'per-hour' : 'per-day') as 'per-hour' | 'per-day' | 'flat',
        rateValue: pIdx % 2 === 0 ? 150000 : 750000,
        duration: pIdx % 2 === 0 ? 6 : 2,
        subtotal: pIdx % 2 === 0 ? 150000 * 6 : 750000 * 2,
      }
    ]

    const delays = pIdx === 0 ? [
      {
        id: `dl_${pIdx}_1`,
        category: 'weather' as const,
        reason: 'Hujan deras dan jalan akses tambang licin, pengerjaan ditunda 3 jam',
        startDate: relativeDate(today, -1),
        resolvedDate: today,
        notes: 'Mekanik standby di pos site',
      }
    ] : []

    const attachments = [
      {
        id: `att_${pIdx}_1`,
        category: 'before' as const,
        name: `Foto Kondisi Awal ${pUnit?.model || 'Unit'}.jpg`,
        fileType: 'image/jpeg',
        uploadedAt: relativeDate(today, -1),
        size: '1.8 MB',
      },
      {
        id: `att_${pIdx}_2`,
        category: 'document' as const,
        name: `Work Order SP-${p.job}.pdf`,
        fileType: 'application/pdf',
        uploadedAt: relativeDate(today, -1),
        size: '420 KB',
      }
    ]

    serviceExecutions.push({
      id: `exec_${p.id}`,
      servicePlanId: p.id,
      stage,
      actualStartDate: p.plannedDate,
      estimatedDurationHours: 8,
      actualDurationHours: stage === 'selesai' ? 7.5 : undefined,
      delays,
      partsUsed,
      laborCosts,
      additionalCost: 350000, // Biaya mobilisasi / transport
      additionalCostNote: `Transport & Mobilisasi ke ${p.areaZone || 'Site'}`,
      attachments,
      notes: `Pengerjaan servis ${p.job} unit ${pUnit?.model || ''} SN: ${pUnit?.serial || ''}`,
      updatedAt: new Date().toISOString(),
    })
  })

  return {
      version: DB_VERSION,
      seededAt: new Date().toISOString(),
      customers,
      units,
      servicePlans,
      partRequirements,
      pendingParts: [],
      materials,
      mechanics,
      serviceMatrix,
      moms,
      momActions,
      serviceExecutions,
    }
}

export default seedDB