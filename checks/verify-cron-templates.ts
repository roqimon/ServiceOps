// Uji: pemetaan kategori -> template kustom, TANPA mengarang teks template.
// Semua teks yang dipakai di sini diambil dari DEFAULT_WA_TEMPLATES (template produk asli).
import { applyWATokens, DEFAULT_WA_TEMPLATES } from '../src/waTemplates'

// tiruan helper pickTemplate seperti di api/cron/wa-alert.ts
function pickTemplate(tpl: Record<string, string> | undefined, key: string, fallback: string): string {
  if (!tpl) return fallback
  const mapped: Record<string, string | undefined> = {
    overdue: tpl.serviceOverdue,
    h7: tpl.serviceUpcoming,
    h30: tpl.serviceUpcoming30d,
    warranty30: tpl.warrantyReminder,
    mom: tpl.momFollowup,
  }
  const custom = mapped[key]
  return typeof custom === 'string' && custom.trim() ? custom : fallback
}

const D = DEFAULT_WA_TEMPLATES as unknown as Record<string, string>
const FALLBACK = 'PESAN-TETAP-CRON'

let ok = 0, bad = 0
const t = (nama: string, syarat: boolean) => { if (syarat) { ok++; console.log('OK  ', nama) } else { bad++; console.log('GAGAL', nama) } }

// 1. Tanpa template kustom -> pesan tetap cron (perilaku lama terjaga)
t('tanpa waTemplates -> pesan tetap dipakai', pickTemplate(undefined, 'overdue', FALLBACK) === FALLBACK)

// 2. Template produk asli di cloud -> dipakai, bukan pesan tetap.
//    Diuji untuk SEMUA kategori memakai teks default yang sesungguhnya.
const KEYMAP: [string, string][] = [
  ['overdue', 'serviceOverdue'],
  ['h7', 'serviceUpcoming'],
  ['h30', 'serviceUpcoming30d'],
  ['warranty30', 'warrantyReminder'],
  ['mom', 'momFollowup'],
]
for (const [cat, field] of KEYMAP) {
  const picked = pickTemplate(D, cat, FALLBACK)
  t(`${cat} -> ${field} dipakai apa adanya`, picked === D[field])
  t(`${cat} bukan pesan tetap`, picked !== FALLBACK)
}

// 3. Template kosong / tidak ada -> jatuh ke pesan tetap (tidak pernah kirim kosong)
t('template hanya spasi -> pesan tetap', pickTemplate({ serviceOverdue: '   ' }, 'overdue', FALLBACK) === FALLBACK)
t('template undefined -> pesan tetap', pickTemplate({ serviceOverdue: undefined as any }, 'overdue', FALLBACK) === FALLBACK)

// 4. Token terisi pada template produk asli (pakai contoh data nyata dari cabang)
const rendered = applyWATokens(D.serviceOverdue, {
  salam: 'Selamat pagi', pic: 'Pak Hendra', customer: 'PT AGRO MAKMUR ABADI',
  model: 'MX5100', sn: 'KBUL7BDRET8A74586', job: 'PS2', tanggal: '01/10/2026',
  sisaHari: 'Lewat 3 hari', lokasi: 'Palembang', hm: '250 HM', cabang: 'Cabang Palembang',
})
t('token #PIC terisi', rendered.includes('Pak Hendra'))
t('token #Model terisi', rendered.includes('MX5100'))
t('token #SN terisi', rendered.includes('KBUL7BDRET8A74586'))
t('tidak ada token mentah tersisa', !rendered.includes('#'))
t('awalan pesan sesuai template produk', rendered.startsWith('Selamat pagi Pak Hendra (PT AGRO MAKMUR ABADI)'))

console.log(`\nHASIL: ${ok} lulus, ${bad} gagal`)
if (bad > 0) process.exit(1)
