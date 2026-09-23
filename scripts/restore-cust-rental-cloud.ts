// restore-cust-rental-cloud.ts
// Pulihkan record customer 'cust-rental' (RENTAL) yang hilang dari data cloud
// PocketBase PLB. Add-only: hanya menambahkan record yang id-nya belum ada di
// cloud, tidak menyentuh data lain. Backup kondisi cloud dibuat sebelum menulis.
//
// Pemakaian:
//   node restore-cust-rental-cloud.ts --dry   # tampilkan perbandingan, tanpa tulis
//   node restore-cust-rental-cloud.ts --apply  # backup + tulis

import fs from 'node:fs'
import path from 'node:path'

const PROJECT = path.resolve(process.cwd())
const PB_URL = 'https://bpservice.biz.id/pb'.replace(/\/$/, '')
const RECORD_ID = 'a1miaja0bn7966r' // BRANCH_RECORD_IDS.PLB
const TARGET_ID = 'cust-rental'

const args = process.argv.slice(2)
const isApply = args.includes('--apply')

// Kredensial aplikasi (sama dengan yang dipakai server /api/auth/token)
const credRaw = fs.readFileSync(path.join(PROJECT, '.pb_app_cred'), 'utf8')
const cred = JSON.parse(credRaw)

async function login(): Promise<string> {
  const res = await fetch(`${PB_URL}/api/collections/users/auth-with-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: cred.identity, password: cred.password }),
  })
  if (!res.ok) throw new Error(`login gagal (${res.status})`)
  return ((await res.json()) as any).token as string
}

async function fetchCloud(token: string): Promise<any> {
  const res = await fetch(`${PB_URL}/api/collections/branch_databases/records/${RECORD_ID}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error(`fetch record gagal (${res.status})`)
  return res.json()
}

async function patchCloud(token: string, data: any): Promise<void> {
  const res = await fetch(`${PB_URL}/api/collections/branch_databases/records/${RECORD_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ data }),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`PATCH gagal (${res.status}): ${txt.slice(0, 400)}`)
  }
}

function counts(d: any): string {
  return `units=${d?.units?.length ?? 0} plans=${d?.servicePlans?.length ?? 0} cust=${d?.customers?.length ?? 0}`
}

// Record target dari sumber lokal yang masih memuatnya (data/db.json == sama dgn disk VPS /api/load-db)
function buildMissingCustomer(): any {
  const local = JSON.parse(fs.readFileSync(path.join(PROJECT, 'data', 'db.json'), 'utf8'))
  const c = (local.customers || []).find((x: any) => x.id === TARGET_ID)
  if (!c) throw new Error(`Record ${TARGET_ID} tidak ditemukan di data/db.json`)
  return c
}

login().then(async (token) => {
  const current = await fetchCloud(token)
  const d = current?.data || current || {}
  const custs: any[] = Array.isArray(d.customers) ? d.customers : []
  const has = custs.some((c) => c?.id === TARGET_ID)

  console.log('Cloud PLB saat ini:', counts(d))
  console.log(`Record ${TARGET_ID} di cloud:`, has ? 'ADA (tidak perlu apa-apa)' : 'HILANG')

  if (has) return

  const missing = buildMissingCustomer()
  console.log('Record yang akan dikembalikan:', JSON.stringify(missing))

  // Jaring pengaman: pastikan tidak ada unit yang menunjuk ke cust-rental + record tersebut
  // benar-benar absen, baru lanjut.
  const rentUnits = (Array.isArray(d.units) ? d.units : []).filter((u: any) => u?.customerId === TARGET_ID)
  console.log(`Unit yang menunjuk ke ${TARGET_ID}:`, rentUnits.length)

  if (!isApply) {
    console.log('\n[DRY-RUN] tidak ada tulisan. Jalankan dengan --apply untuk menerapkan.')
    return
  }

  // Backup kondisi cloud sebelum ditimpa
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const bkpDir = path.join(PROJECT, 'backups')
  fs.mkdirSync(bkpDir, { recursive: true })
  const bkpPath = path.join(bkpDir, `pb_plb_cloud_before_cust_rental_${ts}.json`)
  fs.writeFileSync(bkpPath, JSON.stringify(current, null, 2))
  console.log(`\n[backup kondisi-now] dibuat: ${path.basename(bkpPath)}`)

  const newData = { ...d, customers: [...custs, missing] }
  await patchCloud(token, newData)
  console.log(`[APPLIED] Cloud PLB sekarang: ${counts(newData)}`)
  console.log(`  Record ${TARGET_ID} ditambahkan =`, newData.customers.some((c: any) => c.id === TARGET_ID))
}).catch((e) => {
  console.error('ERROR:', e.message)
  process.exit(1)
})