// push-rental-to-cloud.ts
// Dorong data RENTAL dari file db_PLB.json VPS ke record cloud PocketBase PLB.
// Aman: ADD-ONLY (tidak menghapus apa pun dari cloud), backup dibuat sebelum menulis.
//
// Pemakaian:
//   node push-rental-to-cloud.ts --dry      # hitung & tampilkan plan, tanpa menulis
//   node push-rental-to-cloud.ts --apply    # backup + tulis ke cloud
//
// Sumber data: data/db_PLB.json (VPS)

import fs from 'node:fs'
import path from 'node:path'

const PROJECT = '/home/ubuntu/ServiceOps'
const PB_URL = (process.env.POCKETBASE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '')
const BRANCH = 'PLB'
const RECORD_ID = 'a1miaja0bn7966r' // BRANCH_RECORD_IDS.PLB
const SRC = path.join(PROJECT, 'data', 'db_PLB.json')

const args = process.argv.slice(2)
const isApply = args.includes('--apply')

interface Entity { id: string }
const byId = <T extends Entity>(arr: T[]) => new Map(arr.map((x) => [x.id, x]))

async function login(): Promise<string> {
  const credRaw = fs.readFileSync(path.join(PROJECT, '.pb_app_cred'), 'utf8')
  const cred = JSON.parse(credRaw)
  const res = await fetch(`${PB_URL}/api/collections/users/auth-with-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cred),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`login gagal (${res.status}): ${txt.slice(0, 200)}`)
  }
  const d = (await res.json()) as any
  return d.token as string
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
    throw new Error(`PATCH gagal (${res.status}): ${txt.slice(0, 300)}`)
  }
}

function main() {
  const src = JSON.parse(fs.readFileSync(SRC, 'utf8'))
  const srcUnits: any[] = src.units || []
  const srcPlans: any[] = src.servicePlans || []
  const srcCusts: any[] = src.customers || []

  // Identifikasi rental: unit dengan customerId cust-rental ATAU serial ada di daftar FR dikenal
  const rentalUnits = srcUnits.filter((u) => (u.customerId || '') === 'cust-rental')
  const rentSn = new Set(rentalUnits.map((u) => String(u.serial)))
  const rentPlans = srcPlans.filter((p) => rentSn.has(String(p.serial)) || /rental/i.test(p.customerName || ''))
  const rentCusts = srcCusts.filter((c) => (c.id || '') === 'cust-rental' || /rental/i.test(c.name || ''))

  console.log(`SOURCE db_PLB.json: units=${srcUnits.length} plans=${srcPlans.length} customers=${srcCusts.length}`)
  console.log(`  -> rental: units=${rentalUnits.length} plans=${rentPlans.length} customers=${rentCusts.length}`)

  const tokenPromise = login()
  tokenPromise.then(async (token) => {
    const rec = await fetchCloud(token)
    const cloud = rec.data || {}

    const cloudUnits = cloud.units || []
    const cloudPlans = cloud.servicePlans || []
    const cloudCusts = cloud.customers || []

    // ADD-ONLY merge (by id; fallback by serial untuk units)
    const unitById = byId(cloudUnits)
    const addUnits = rentalUnits.filter((u) => !unitById.has(u.id))
    const realAddUnits = addUnits.filter((u) => !cloudUnits.some((c: any) => String(c.serial) === String(u.serial)))

    const planById = byId(cloudPlans)
    const addPlans = rentPlans.filter((p) => !planById.has(p.id))

    const custById = byId(cloudCusts)
    const addCusts = rentCusts.filter((c) => !custById.has(c.id))

    const monthCount: Record<string, number> = {}
    for (const p of addPlans) {
      const m = (p.plannedDate || '').slice(0, 7) || '?'
      monthCount[m] = (monthCount[m] || 0) + 1
    }

    console.log('\n=== RENCANA (ADD-ONLY) ===')
    console.log(`  + ${realAddUnits.length} unit rental`)
    console.log(`  + ${addCusts.length} customer Rental`)
    console.log(`  + ${addPlans.length} plan rental per bulan:`)
    for (const [m, n] of Object.entries(monthCount).sort()) console.log(`      ${m}: ${n}`)

    if (!isApply) {
      console.log('\n[DRY-RUN] tidak ada tulisan. Jalankan dengan --apply untuk menulis.')
      return
    }

    // Backup dulu
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const bkpDir = path.join(PROJECT, 'backups')
    fs.mkdirSync(bkpDir, { recursive: true })
    const bkpPath = path.join(bkpDir, `pb_plb_cloud_before_rental_${ts}.json`)
    fs.writeFileSync(bkpPath, JSON.stringify(rec, null, 2))
    console.log(`\n[did back up ke] ${bkpPath} (${rec.data?.units?.length} units / ${rec.data?.servicePlans?.length} plans)`)

    const mergedUnits = [...cloudUnits, ...realAddUnits]
    const mergedPlans = [...cloudPlans, ...addPlans]
    const mergedCusts = [...cloudCusts, ...addCusts]

    await patchCloud(token, { ...cloud, units: mergedUnits, servicePlans: mergedPlans, customers: mergedCusts })
    console.log(`\n[APPLIED] cloud PLB sekarang: units=${mergedUnits.length} plans=${mergedPlans.length} customers=${mergedCusts.length}`)
    console.log('  unit rental:', mergedUnits.filter((u) => u.customerId === 'cust-rental').length)
    console.log('  plan rental:', mergedPlans.filter((p) => /rental/i.test(p.customerName || '')).length)
  }).catch((e) => {
    console.error('ERROR:', e.message)
    process.exit(1)
  })
}

main()