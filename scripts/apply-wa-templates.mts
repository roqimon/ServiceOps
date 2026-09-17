/**
 * Tulis DEFAULT_WA_TEMPLATES (template PRODUK asli) ke cloud untuk satu cabang,
 * lalu verifikasi: baca balik + render pesan nyata dari data plan cabang tersebut.
 *
 * Tidak mengirim pesan apa pun. Hanya baca/tulis field data.waTemplates.
 * Pemakaian: node scripts/apply-wa-templates.mts <KODE_CABANG> [--apply]
 *   tanpa --apply = mode periksa (dry-run), tidak menulis ke cloud.
 */
import fs from 'node:fs'
import { DEFAULT_WA_TEMPLATES, applyWATokens } from 'file:///D:/Apps/ServiceOps/src/waTemplates.ts'

const [, , BRANCH_ARG, FLAG] = process.argv
const BRANCH = (BRANCH_ARG || 'PLB').toUpperCase()
const APPLY = FLAG === '--apply'

const PROJECT = 'https://bfajxpjrokbrbxxsnhnf.supabase.co'
const env = Object.fromEntries(
  fs.readFileSync('D:/Apps/ServiceOps/.env', 'utf8').split('\n')
    .filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
)
const KEY = env.VITE_SUPABASE_ANON_KEY!
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=representation' }

async function rest(method: string, path: string, body?: unknown) {
  const r = await fetch(`${PROJECT}/rest/v1/${path}`, {
    method, headers: H, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const txt = await r.text()
  let json: any = null
  try { json = txt ? JSON.parse(txt) : null } catch { json = txt }
  return { status: r.status, json }
}

console.log(`Cabang: ${BRANCH}  |  mode: ${APPLY ? 'TULIS' : 'PERIKSA (dry-run)'}\n`)

// 1. keadaan sekarang
const cur = await rest('GET', `branch_databases?select=data->waTemplates&branch_code=eq.${BRANCH}`)
const sebelum = cur.json?.[0]?.waTemplates ?? null
console.log('waTemplates SEBELUM :', JSON.stringify(sebelum))
console.log('akan ditulis        :', Object.keys(DEFAULT_WA_TEMPLATES).join(', '), '(template produk)')
console.log('  panjang teks      :', Object.entries(DEFAULT_WA_TEMPLATES).map(([k, v]) => `${k}=${(v as string).length}`).join(' '))

// 2. tulis bila diminta — PATCH hanya kolom data.waTemplates
if (APPLY) {
  const now = new Date().toISOString()
  const w = await rest('PATCH', `branch_databases?branch_code=eq.${BRANCH}`, {
    data: { waTemplates: DEFAULT_WA_TEMPLATES }, updated_at: now,
  })
  console.log(`\nPATCH -> status ${w.status}`)
}

// 3. baca balik
const after = await rest('GET', `branch_databases?select=data->waTemplates&branch_code=eq.${BRANCH}`)
const sesudah = after.json?.[0]?.waTemplates ?? null
console.log('waTemplates SESUDAH :', sesudah ? Object.keys(sesudah).join(', ') : String(sesudah))
const cocok = sesudah && Object.entries(DEFAULT_WA_TEMPLATES).every(([k, v]) => sesudah[k] === v)
console.log('cocok dengan template produk:', cocok ? 'YA' : 'TIDAK')

// 4. render pesan NYATA dari data plan cabang (bukti isi chat; tidak mengirim)
const dbRes = await rest('GET', `branch_databases?select=data&branch_code=eq.${BRANCH}`)
const db = dbRes.json?.[0]?.data ?? {}
const plans = (db.servicePlans ?? []).filter((p: any) => p.status !== 'done')
console.log(`\nplan aktif di cabang ini: ${plans.length} | unit: ${(db.units ?? []).length} | customer: ${(db.customers ?? []).length}`)

const contoh = plans.slice(0, 3)
// Samakan dengan jalur nyata: cron & reminders menambahkan sapaan ke nama PIC lebih dulu
// (detectSalutation: nama yang sudah diawali Pak/Bu/Mas tidak ditambah lagi).
const denganSapaan = (nama?: string) => {
  const n = (nama || '').trim()
  if (!n) return 'Bapak/Ibu'
  const low = n.toLowerCase()
  if (low.startsWith('pak ') || low.startsWith('bapak ') || low.startsWith('ibu ') || low.startsWith('bu ') || low.startsWith('mas ')) return n
  return `Bapak/Ibu ${n}`
}
for (const p of contoh) {
  const unit = (db.units ?? []).find((u: any) => u.id === p.unitId)
  const cust = (db.customers ?? []).find((c: any) => c.id === (unit?.customerId || p.customerId))
  const pesan = applyWATokens(DEFAULT_WA_TEMPLATES.serviceOverdue, {
    salam: 'Selamat pagi',
    pic: denganSapaan(cust?.contact),
    customer: cust?.name || p.customerName || 'Customer',
    model: unit?.model || p.unitModel || 'Unit',
    sn: unit?.serial || p.serial || '-',
    job: p.job || 'Servis Berkala',
    tanggal: p.plannedDate || '-',
    sisaHari: 'Lewat beberapa hari',
    lokasi: cust?.location || unit?.location || 'Palembang',
    hm: p.hmInterval ? `${p.hmInterval} HM` : '250 HM',
    cabang: 'Cabang Palembang',
  })
  console.log(`\n--- contoh pesan (plan ${p.job ?? '-'} / ${unit?.model ?? '-'}) ---`)
  console.log(pesan.split('\n').slice(0, 6).join('\n'))
  console.log('  ... [dipotong]')
}
console.log('\nSELESAI — tidak ada pesan yang dikirim oleh skrip ini.')
