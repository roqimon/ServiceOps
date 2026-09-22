// flag-rental-locations-manual.ts
// Set `locationManual = true` pada 13 unit rental di cloud PLB supaya
// `/units` menampilkan lokasi asli unit (step 1 getActualSiteLocation),
// bukan lokasi customer RENTAL ("Sumatera Selatan").
//
// Pemakaian:
//   node flag-rental-locations-manual.ts --dry     # review, tanpa menulis
//   node flag-rental-locations-manual.ts --apply   # backup + tulis

import fs from 'node:fs'
import path from 'node:path'

const PROJECT = '/home/ubuntu/ServiceOps'
const PB_URL = (process.env.POCKETBASE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '')
const RECORD_ID = 'a1miaja0bn7966r' // BRANCH_RECORD_IDS.PLB
const args = process.argv.slice(2)
const isApply = args.includes('--apply')

async function login(): Promise<string> {
  const credRaw = fs.readFileSync(path.join(PROJECT, '.pb_app_cred'), 'utf8')
  const cred = JSON.parse(credRaw)
  const res = await fetch(`${PB_URL}/api/collections/users/auth-with-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cred),
  })
  if (!res.ok) throw new Error(`login gagal (${res.status})`)
  return (await res.json() as any).token
}

async function fetchCloud(token: string): Promise<any> {
  const res = await fetch(`${PB_URL}/api/collections/branch_databases/records/${RECORD_ID}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw new Error(`fetch gagal (${res.status})`)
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

login().then(async (token) => {
  const rec = await fetchCloud(token)
  const cloud = rec.data || {}
  const units = cloud.units || []

  let flagged = 0
  for (const u of units) {
    if ((u.customerId || '') === 'cust-rental') {
      const changed = !u.locationManual || u.locationManual !== true
      u.locationManual = true
      if (changed) flagged++
    }
  }

  console.log(`cloud PLB units=${units.length}`)
  console.log(`RENCANA: tandai locationManual=true untuk ${flagged} unit rental`)
  const sample = units.filter((u: any) => u.customerId === 'cust-rental').map((u: any) => ({ s: u.serial, loc: u.location, manual: u.locationManual }))
  console.log('  unit rental:', JSON.stringify(sample))

  if (!isApply) {
    console.log('\n[DRY-RUN] belum ada tulisan. Jalankan --apply untuk menulis.')
    return
  }

  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const bkpDir = path.join(PROJECT, 'backups')
  fs.mkdirSync(bkpDir, { recursive: true })
  fs.writeFileSync(path.join(bkpDir, `pb_plb_cloud_before_locmanual_${ts}.json`), JSON.stringify(rec, null, 2))
  console.log(`\n[backup] dibuat`)

  await patchCloud(token, { ...cloud, units })
  console.log(`[APPLIED] ${flagged} unit rental ditandai locationManual=true.`)
}).catch((e) => {
  console.error('ERROR:', e.message)
  process.exit(1)
})