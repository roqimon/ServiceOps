// Date helpers — all dates are local calendar dates 'YYYY-MM-DD' (no time).

export function toISO(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function todayISO(): string {
  // Selalu pakai tanggal sistem (demo date override dihapus).
  return toISO(new Date())
}

export function sysTodayISO(): string {
  return toISO(new Date())
}

export function parseISO(d: string): Date {
  return new Date(d + 'T00:00:00')
}

export function addDays(d: string, n: number): string {
  const dt = parseISO(d)
  dt.setDate(dt.getDate() + n)
  return toISO(dt)
}

/** Ambil tanggal hari kerja berikutnya (Senin - Jumat, melewati Sabtu & Minggu) */
export function getNextWorkingDay(fromDate: string = todayISO()): string {
  const dt = parseISO(fromDate.split('T')[0])
  dt.setDate(dt.getDate() + 1)
  // 0 = Minggu, 6 = Sabtu -> maju terus sampai hari kerja (1=Senin s/d 5=Jumat)
  while (dt.getDay() === 0 || dt.getDay() === 6) {
    dt.setDate(dt.getDate() + 1)
  }
  return toISO(dt)
}

export function addMonths(d: string, n: number): string {
  const dt = parseISO(d)
  const day = dt.getDate()
  dt.setDate(1)
  dt.setMonth(dt.getMonth() + n)
  const lastDay = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate()
  dt.setDate(Math.min(day, lastDay))
  return toISO(dt)
}

export function addWeeks(d: string, n: number): string {
  return addDays(d, 7 * n)
}

/** Monday of the week containing d. */
export function startOfWeek(d: string): string {
  const dt = parseISO(d)
  const day = dt.getDay() // 0 = Sun
  const diff = (day === 0 ? -6 : 1 - day)
  return addDays(d, diff)
}

export function diffDays(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000)
}

export function currentTimeStr(): string {
  const d = new Date()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function currentDateTimeISO(): string {
  return `${todayISO()}T${currentTimeStr()}`
}

/** Format jam 24-jam (HH:mm: 00:00 - 23:59) */
export function fmtTime24(timeStr?: string): string {
  if (!timeStr) return ''
  const clean = timeStr.trim().replace(/^T/, '')
  const parts = clean.split(':')
  if (parts.length >= 2) {
    const hh = String(Math.min(23, Math.max(0, Number(parts[0]) || 0))).padStart(2, '0')
    const mm = String(Math.min(59, Math.max(0, Number(parts[1]) || 0))).padStart(2, '0')
    return `${hh}:${mm}`
  }
  return timeStr
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']

/** Format tanggal default sistem: dd/mm/yyyy (misal: 08/09/2026). */
export function fmt(d: string): string {
  if (!d) return ''
  if (d.includes('T')) {
    const [datePart, timePart] = d.split('T')
    const t = fmtTime24(timePart)
    return t ? `${fmt(datePart)} · ${t}` : fmt(datePart)
  }
  const [y, m, day] = d.split('-').map(Number)
  if (!y || !m || !day) return d
  return `${String(day).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`
}

/** Format tanggal dd/mm/yyyy (alias fmt). */
export function fmtDMY(d: string): string {
  return fmt(d)
}

export const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
]

/** Parse string dd/mm/yyyy, d/m/yyyy, atau ddmmyyyy ke format ISO YYYY-MM-DD. */
export function parseDMYToISO(str: string): string {
  if (!str) return ''
  const trimmed = str.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed // sudah ISO
  // Mendukung ketik angka langsung tanpa pemisah: ddmmyyyy (8 digit)
  if (/^\d{8}$/.test(trimmed)) {
    const d = Number(trimmed.slice(0, 2))
    const m = Number(trimmed.slice(2, 4))
    const y = Number(trimmed.slice(4, 8))
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && y <= 2100) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }
  const parts = trimmed.split(/[/.-]/)
  if (parts.length === 3) {
    const d = Number(parts[0])
    const m = Number(parts[1])
    const y = Number(parts[2])
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12 && y >= 1900 && y <= 2100) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }
  return ''
}

export function fmtDateTime(d: string, time?: string): string {
  if (!d) return ''
  const dateFormatted = fmt(d.split('T')[0])
  const rawT = time || (d.includes('T') ? d.split('T')[1]?.slice(0, 5) : '')
  const t = fmtTime24(rawT)
  return t ? `${dateFormatted} · ${t}` : dateFormatted
}

export function fmtMonth(d: string): string {
  const [, m, y] = d.split('-').map(Number)
  if (!m || !y) return d
  return `${MONTHS[m - 1]} ${y}`
}

/** Nama bulan panjang ala codex: "Agustus 2026". */
export function fmtMonthLong(d: string): string {
  const dt = parseISO(d)
  return dt.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })
}

export function fmtHM(n?: number): string {
  return n == null ? '–' : `${n}H`
}