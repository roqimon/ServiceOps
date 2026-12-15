/**
 * Referensi aturan ServiceOps yang bersumber dari portal BP Net (apps.binapertiwi.co.id).
 * Semua angka interval & garansi di bawah ini dikutip dari dokumen Bitrix Disk BP Net
 * (fileId dicantumkan supaya bisa dibuka ulang di portal).
 */

export interface BpNetDoc {
  key: string
  title: string
  docNo?: string
  rev?: string
  date?: string
  fileId: number
  pages?: string
  folder?: string
  notes?: string
}

export const BP_NET_DOCS: Record<string, BpNetDoc> = {
  matrix_periodical: {
    key: 'matrix_periodical',
    title: 'Matrix Parts Support Periodical Service.xlsb',
    fileId: 4136,
    folder: 'Company Drive > Material Management',
    notes: 'Sheet KUBOTA, KOMFORK, KOMGENS, KIRGENS, MST, TOWERLAMP, ATEX',
  },
  memo_mmm_001: {
    key: 'memo_mmm_001',
    title: 'MEMO MMM-001 Parts Support Periodical Service.pdf',
    docNo: 'MEM/MMM/001/V1/2020/Rev.00',
    rev: '00',
    date: '30 Juni 2020',
    fileId: 53575,
    pages: 'hlm. 1-2',
    notes: 'Merujuk MEM/CTSD/001/VI/2020/Rev.02 tentang Periodical Service dan Periodical Inspection',
  },
  komatsu_om_forklift: {
    key: 'komatsu_om_forklift',
    title: 'TEN00556-01.pdf — Operation & Maintenance Manual Komatsu Forklift (-17 series)',
    fileId: 12228,
    pages: '1-6 (1.7.1/1.7.2), 4-44 s/d 4-50 (4.4 & 4.14)',
    notes: 'Model list: FD20/25-17, FD30-17, FD30H/35A-17, FG20/25-17, FG30/35A-17, dll.',
  },
  komatsu_om_fd100: {
    key: 'komatsu_om_fd100',
    title: 'OMM100-160e-8_AEE08E1-03.pdf — OMM Komatsu Forklift FD100-160',
    fileId: 12360,
    pages: '1-8',
    notes: 'Kalimat sama: "first one month (or initial 200 hours)"',
  },
  komatsu_lcc_fd30: {
    key: 'komatsu_lcc_fd30',
    title: 'LCC FD30C-17 & FD30T-17.xlsx',
    fileId: 62358,
    folder: 'Life Cycle Cost',
    notes: 'Sheet FD30 / Chart FD30-17 memuat tabel interval yang sama dengan OMM',
  },
  om_kubota_mx5100: {
    key: 'om_kubota_mx5100',
    title: 'OM MX5100 TC259-19712ENG.pdf — Operator Manual Kubota MX5100',
    fileId: 14142,
    pages: 'hlm. 40-41 (SERVICE INTERVALS)',
  },
  warranty_kubota_tractor: {
    key: 'warranty_kubota_tractor',
    title: 'WARRANTY LETTER KUBOTA FARM TRACTOR.pdf',
    docNo: 'REC-TSW-001-RSM-2023',
    rev: '03',
    date: '21 Januari 2024',
    fileId: 78530,
    pages: 'hlm. 1 (tabel Factory / BP to Customer)',
    folder: 'E - Library > WARRANTY LETTER TSD > Customer > Unit',
  },
  warranty_kubota_combine: {
    key: 'warranty_kubota_combine',
    title: 'WARRANTY LETTER COMBINE HARVESTER KUBOTA.pdf',
    docNo: 'REC-TSW-001-RSM-2023',
    rev: '03',
    date: '21 Januari 2024',
    fileId: 78529,
    pages: 'hlm. 1',
  },
  warranty_kubota_transplanter: {
    key: 'warranty_kubota_transplanter',
    title: 'WARRANTY LETTER RICE TRANSPLANTER & IMPLEMENT KUBOTA.pdf',
    docNo: 'REC-TSW-001-RSM-2023',
    rev: '03',
    date: '21 Januari 2024',
    fileId: 78525,
    pages: 'hlm. 1',
  },
  warranty_komatsu_forklift: {
    key: 'warranty_komatsu_forklift',
    title: 'WARRANTY LETTER KOMATSU FORKLIFT.pdf',
    fileId: 78517,
    pages: 'hlm. 1',
    notes: '12 bulan atau Unlimited Hour Meter sejak Delivery Field Guidance/Commissioning. Versi 2024: fileId 73975.',
  },
  warranty_komatsu_genset: {
    key: 'warranty_komatsu_genset',
    title: 'WARRANTY LETTER KOMATSU GENERATOR.pdf',
    fileId: 78519,
    pages: 'hlm. 1',
  },
  warranty_kirloskar: {
    key: 'warranty_kirloskar',
    title: 'WARRANTY LETTER KIRLOSKAR GENERATOR.pdf',
    fileId: 78518,
    pages: 'hlm. 1',
  },
  warranty_atex: {
    key: 'warranty_atex',
    title: 'WARRANTY LETTER ATEX TRANSPORTER.pdf',
    fileId: 78515,
    pages: 'hlm. 1',
  },
  warranty_atex_general: {
    key: 'warranty_atex_general',
    title: 'WARRANTY ATEX.pdf',
    fileId: 78486,
    pages: 'hlm. 1',
  },
  warranty_towerlamp: {
    key: 'warranty_towerlamp',
    title: 'WARRANTY LETTER ALLMAKES TOWER LAMP.pdf',
    fileId: 78528,
    pages: 'hlm. 1 (tabel per komponen)',
  },
}

export function bpNetFileUrl(fileId: number): string {
  return `https://apps.binapertiwi.co.id/bitrix/tools/disk/focus.php?fileId=${fileId}&action=openFileDetail&ncc=1`
}

export interface BpScheduleRef {
  monthsLabel: string
  hmLabel: string
  docKeys: string[]
  quote: string
  note?: string
}

export interface BpWarrantyRef {
  periodLabel: string
  months?: number | null
  hmLimit?: number | null
  docKeys: string[]
  quote: string
  note?: string
}

export interface BpNetUnitRef {
  family: string
  modelLabel?: string
  schedule?: BpScheduleRef
  warranty?: BpWarrantyRef
  docs: BpNetDoc[]
}

function docsFor(keys: string[]): BpNetDoc[] {
  return keys.map((k) => BP_NET_DOCS[k]).filter(Boolean) as BpNetDoc[]
}

const FORKLIFT_SCHEDULE: BpScheduleRef = {
  monthsLabel: '1 bln / 3 bln / 6 bln / 12 bln',
  hmLabel: '200 / 600 / 1200 / 2400 HM',
  docKeys: ['komatsu_om_forklift', 'komatsu_om_fd100'],
  quote:
    'New lift truck: "after the first month or 200 hours" — 4.14 Schedule Chart: Every 2 weeks (100h), Every 1 month (200h), Every 3 months (600h), Every 6 months (1200h), Every 1 year (2400h).',
  note: 'Keputusan: interval servis & matrix FD tetap OMM 200 / 600 / 1200 HM; dukungan part PS1 mengikuti PS1 200 H. Sheet KOMFORK di matrix BP memakai 250 / 500 / 750 / 1000 / 1250 / 1500 HM sebagai pembanding.',
}

const KUBOTA_SCHEDULE_STD: BpScheduleRef = {
  monthsLabel: 'milestone waktu di OM: 1 thn / 2 thn / 4 thn (item tertentu)',
  hmLabel: 'PS1 50 · PS2 200 · PS3 400 · PS4 800 · PS5 1000 · PS6 2000 HM',
  docKeys: ['matrix_periodical', 'om_kubota_mx5100'],
  quote:
    'Sheet KUBOTA baris MX5100: header PS1 (Initial) 50, PS2 200, PS3 400, PS4 800, PS5 1000, PS6 2000 HM. OM MX5100 hlm. 40-41: service intervals berbasis HM + beberapa item 1/2/4 tahun.',
}

const KUBOTA_SCHEDULE_MSERIES: BpScheduleRef = {
  monthsLabel: 'milestone waktu di OM: 1 thn / 2 thn / 4 thn (item tertentu)',
  hmLabel: 'PS1 50 · PS2 250 · PS3 500 · PS4 750 · PS5 1000 · PS6 2000 HM',
  docKeys: ['matrix_periodical'],
  quote: 'Sheet KUBOTA bagian M-SERIES (M108, M6040, M704K): 50 / 250 / 500 / 750 / 1000 / 2000 HM.',
}

const KUBOTA_SCHEDULE_M9540: BpScheduleRef = {
  monthsLabel: 'milestone waktu di OM: 1 thn / 2 thn / 4 thn (item tertentu)',
  hmLabel: 'PS1 50 · PS2 300 · PS3 600 · PS4 900 · PS5 1200 · PS6 1800 HM',
  docKeys: ['matrix_periodical'],
  quote: 'Sheet KUBOTA bagian M9540: 50 / 300 / 600 / 900 / 1200 / 1800 HM.',
}

const GENSET_SCHEDULE: BpScheduleRef = {
  monthsLabel: 'berbasis HM (matrix BP)',
  hmLabel: 'PS1 250 · PS2 500 · PS3 750 · PS4 1000 · PS5 1250 · PS6 1500 HM',
  docKeys: ['matrix_periodical'],
  quote: 'Sheet KOMGENS / KIRGENS: PS1 250, PS2 500, PS3 750, PS4 1000, PS5 1250, PS6 1500 HM.',
}

const ATEX_SCHEDULE: BpScheduleRef = {
  monthsLabel: 'berbasis HM (matrix BP)',
  hmLabel: 'PS1 50 · PS2 200 · PS3 400 · PS4 600 · PS5 800 HM',
  docKeys: ['matrix_periodical'],
  quote: 'Sheet ATEX (BP511/520/521): PS1 50, PS2 200, PS3 400, PS4 600, PS5 800 HM.',
}

const TOWERLAMP_SCHEDULE: BpScheduleRef = {
  monthsLabel: 'berbasis HM (matrix BP)',
  hmLabel: 'PS1 50 · PS2 250 · PS3 500 HM',
  docKeys: ['matrix_periodical'],
  quote: 'Sheet TOWERLAMP: Initial, PS1 50, PS2 250, PS3 500 HM.',
  note: 'Sheet BP hanya PS1 50 / PS2 250 / PS3 500 HM. PS4 1000 HM di aplikasi adalah tambahan internal (di luar BP) dan sudah ditandai di matrix.',
}

const WAR_FORKLIFT: BpWarrantyRef = {
  periodLabel: '12 bulan / Unlimited HM',
  months: 12,
  hmLimit: null,
  docKeys: ['warranty_komatsu_forklift'],
  quote: '12 (twelve) month or Unlimited Hour Meter from date of Delivery Field Guidance/Commissioning to customer.',
}

const WAR_KUBOTA_B: BpWarrantyRef = {
  periodLabel: '12 bulan / 600 HM',
  months: 12,
  hmLimit: 600,
  docKeys: ['warranty_kubota_tractor'],
  quote: 'TRAKTOR SERI B KMI: 12 Months / 600 Hm.',
}

const WAR_KUBOTA_LMX: BpWarrantyRef = {
  periodLabel: '12 bulan / 1.000 HM',
  months: 12,
  hmLimit: 1000,
  docKeys: ['warranty_kubota_tractor'],
  quote: 'TRAKTOR SERI L, MX dan MU KMI: 12 Months / 1000 Hm.',
}

const WAR_KUBOTA_M: BpWarrantyRef = {
  periodLabel: '12 bulan / 1.200 HM',
  months: 12,
  hmLimit: 1200,
  docKeys: ['warranty_kubota_tractor'],
  quote: 'TRAKTOR SERI M KMI: 12 Months / 1200 Hm.',
}

const WAR_KUBOTA_COMBINE: BpWarrantyRef = {
  periodLabel: '12 bulan / 500-600 HM',
  months: 12,
  hmLimit: 600,
  docKeys: ['warranty_kubota_combine'],
  quote: 'DC-35: 12 Months / 500 Hm; DC-60, DC-70, DC-70+, DC-93: 12 Months / 600 Hm.',
}

const WAR_KUBOTA_TRANSPLANTER: BpWarrantyRef = {
  periodLabel: '12 bulan / 200 HM',
  months: 12,
  hmLimit: 200,
  docKeys: ['warranty_kubota_transplanter'],
  quote: 'SPW-48C & SPV-6CMD: 12 Months / 200 Hm; ALL IMPLEMENT ORIGINAL KUBOTA: 6 Months.',
}

const WAR_KUBOTA_IMPLEMENT: BpWarrantyRef = {
  periodLabel: '6 bulan',
  months: 6,
  hmLimit: null,
  docKeys: ['warranty_kubota_transplanter'],
  quote: 'ALL IMPLEMENT ORIGINAL KUBOTA KMI: 6 Months.',
}

const WAR_KOMGENS: BpWarrantyRef = {
  periodLabel: '12 bulan / Unlimited HM',
  months: 12,
  hmLimit: null,
  docKeys: ['warranty_komatsu_genset'],
  quote: '12 (twelve) month or Unlimited Hour Meter from date of Delivery Field Guidance/Commissioning to customer.',
}

const WAR_KIRGENS: BpWarrantyRef = {
  periodLabel: '12 bulan / 3.000 HM',
  months: 12,
  hmLimit: 3000,
  docKeys: ['warranty_kirloskar'],
  quote: '12 (twelve) month or 3000 Hour Meter from date of Delivery Field Guidance/Commissioning to customer.',
}

const WAR_ATEX_511: BpWarrantyRef = {
  periodLabel: '6 bulan / 500 HM (BP511)',
  months: 6,
  hmLimit: 500,
  docKeys: ['warranty_atex'],
  quote: 'ATEX BP511: 6 Months / 500 Hm.',
  note: 'Data SAP mencatat masa garansi 12 bulan untuk unit ATEX; sesuai keputusan, tanggal SAP tetap acuan utama aplikasi dan ketentuan BP ditampilkan sebagai pembanding/peringatan.',
}

const WAR_ATEX_521: BpWarrantyRef = {
  periodLabel: '12 bulan / 1.000 HM (BP521)',
  months: 12,
  hmLimit: 1000,
  docKeys: ['warranty_atex'],
  quote: 'BP521DE-W, BP521LADE-W: 12 Months / 1000 Hm.',
}

const WAR_TOWERLAMP: BpWarrantyRef = {
  periodLabel: 'per komponen (1-2 thn / 3000-6000 HM)',
  months: null,
  hmLimit: null,
  docKeys: ['warranty_towerlamp'],
  quote:
    'Kubota D1105 engine 1 Year / 3000 Hours; LED 220V 2 Years / 6000 Hours; Stamford alternator 1 Year / 3000 Hours; Metal Halide Bulb 1000 Hours.',
}

/** Ambil referensi BP Net untuk satu unit (keluarga + model). */
export function getBpNetRefForUnit(
  family?: string | null,
  model?: string | null,
  _serial?: string | null,
): BpNetUnitRef {
  const fam = (family || '').trim()
  const m = (model || '').toUpperCase().replace(/\s+/g, '')
  const out: BpNetUnitRef = { family: fam || '—', modelLabel: model || undefined, docs: [] }

  if (fam === 'Komatsu Forklift') {
    out.schedule = FORKLIFT_SCHEDULE
    out.warranty = WAR_FORKLIFT
  } else if (fam === 'Komatsu Genset') {
    out.schedule = GENSET_SCHEDULE
    out.warranty = WAR_KOMGENS
  } else if (fam === 'Kirloskar Genset') {
    out.schedule = GENSET_SCHEDULE
    out.warranty = WAR_KIRGENS
  } else if (fam === 'ATEX Transporter') {
    out.schedule = ATEX_SCHEDULE
    out.warranty = /BP521/.test(m) ? WAR_ATEX_521 : WAR_ATEX_511
  } else if (fam === 'Towerlamp') {
    out.schedule = TOWERLAMP_SCHEDULE
    out.warranty = WAR_TOWERLAMP
  } else if (fam === 'Kubota') {
    if (/^(DC|COMBINE)/.test(m)) {
      out.modelLabel = 'Kubota Combine Harvester'
      out.schedule = KUBOTA_SCHEDULE_STD
      out.warranty = /DC-?35/.test(m)
        ? { ...WAR_KUBOTA_COMBINE, periodLabel: '12 bulan / 500 HM', hmLimit: 500, quote: 'DC-35: 12 Months / 500 Hm.' }
        : WAR_KUBOTA_COMBINE
    } else if (/SPW|SPV|TRANSPLANTER/.test(m)) {
      out.modelLabel = 'Kubota Rice Transplanter'
      out.schedule = KUBOTA_SCHEDULE_STD
      out.warranty = WAR_KUBOTA_TRANSPLANTER
    } else if (/^(M108|M6040|M704K|M9540|M85|M95)/.test(m)) {
      out.modelLabel = /^M9540/.test(m) ? 'Kubota Seri M — M9540' : 'Kubota Seri M'
      out.schedule = /^M9540/.test(m) ? KUBOTA_SCHEDULE_M9540 : KUBOTA_SCHEDULE_MSERIES
      out.warranty = WAR_KUBOTA_M
    } else if (/^(MX|MU|L\d)/.test(m)) {
      out.modelLabel = 'Kubota Seri L / MX / MU'
      out.schedule = KUBOTA_SCHEDULE_STD
      out.warranty = WAR_KUBOTA_LMX
    } else if (/^B24/.test(m)) {
      out.modelLabel = 'Kubota Seri B'
      out.schedule = KUBOTA_SCHEDULE_STD
      out.warranty = WAR_KUBOTA_B
    } else if (/IMPLEMENT|HOWARD|EMDEK/.test(m)) {
      out.modelLabel = 'Implement Kubota'
      out.schedule = KUBOTA_SCHEDULE_STD
      out.warranty = WAR_KUBOTA_IMPLEMENT
    } else {
      out.schedule = KUBOTA_SCHEDULE_STD
      out.warranty = WAR_KUBOTA_LMX
    }
  }

  const keys = new Set<string>()
  out.schedule?.docKeys.forEach((k) => keys.add(k))
  out.warranty?.docKeys.forEach((k) => keys.add(k))
  out.docs = docsFor([...keys])
  return out
}

/** Daftar baris referensi jadwal servis per keluarga untuk halaman Referensi BP Net. */
export function listBpScheduleRefs(): { family: string; label: string; ref: BpScheduleRef; docs: BpNetDoc[] }[] {
  return [
    { family: 'Komatsu Forklift', label: 'OMM Komatsu Forklift (-17 series)', ref: FORKLIFT_SCHEDULE, docs: docsFor(FORKLIFT_SCHEDULE.docKeys) },
    { family: 'Kubota', label: 'Kubota standard (B, L, MX, MU, DC)', ref: KUBOTA_SCHEDULE_STD, docs: docsFor(KUBOTA_SCHEDULE_STD.docKeys) },
    { family: 'Kubota', label: 'Kubota Seri M (M108/M6040/M704K)', ref: KUBOTA_SCHEDULE_MSERIES, docs: docsFor(KUBOTA_SCHEDULE_MSERIES.docKeys) },
    { family: 'Kubota', label: 'Kubota M9540', ref: KUBOTA_SCHEDULE_M9540, docs: docsFor(KUBOTA_SCHEDULE_M9540.docKeys) },
    { family: 'Komatsu Genset', label: 'Komatsu Genset', ref: GENSET_SCHEDULE, docs: docsFor(GENSET_SCHEDULE.docKeys) },
    { family: 'Kirloskar Genset', label: 'Kirloskar Genset', ref: GENSET_SCHEDULE, docs: docsFor(GENSET_SCHEDULE.docKeys) },
    { family: 'ATEX Transporter', label: 'ATEX Transporter', ref: ATEX_SCHEDULE, docs: docsFor(ATEX_SCHEDULE.docKeys) },
    { family: 'Towerlamp', label: 'Tower Lamp', ref: TOWERLAMP_SCHEDULE, docs: docsFor(TOWERLAMP_SCHEDULE.docKeys) },
  ]
}

/** Daftar ketentuan garansi per produk/famili untuk halaman Referensi BP Net. */
export function listBpWarrantyRefs(): { label: string; ref: BpWarrantyRef; docs: BpNetDoc[] }[] {
  const items: { label: string; ref: BpWarrantyRef }[] = [
    { label: 'Komatsu Forklift', ref: WAR_FORKLIFT },
    { label: 'Komatsu Genset', ref: WAR_KOMGENS },
    { label: 'Kirloskar Genset', ref: WAR_KIRGENS },
    { label: 'Kubota Traktor Seri L / MX / MU', ref: WAR_KUBOTA_LMX },
    { label: 'Kubota Traktor Seri M', ref: WAR_KUBOTA_M },
    { label: 'Kubota Traktor Seri B', ref: WAR_KUBOTA_B },
    { label: 'Kubota Combine Harvester', ref: WAR_KUBOTA_COMBINE },
    { label: 'Kubota Rice Transplanter', ref: WAR_KUBOTA_TRANSPLANTER },
    { label: 'Kubota Implement', ref: WAR_KUBOTA_IMPLEMENT },
    { label: 'ATEX Transporter BP511', ref: WAR_ATEX_511 },
    { label: 'ATEX Transporter BP521', ref: WAR_ATEX_521 },
    { label: 'Tower Lamp (per komponen)', ref: WAR_TOWERLAMP },
  ]
  return items.map((it) => ({ ...it, docs: docsFor(it.ref.docKeys) }))
}
