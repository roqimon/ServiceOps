// update-rental-locations.ts
// Update lokasi 13 unit rental (dan plan-nya) di cloud PLB dari "Sumatera Selatan"
// ke lokasi asli per unit (sesuai kolom Lokasi di file HO Plan PS Rental).
//
// Mapping serial -> lokasi asli (urutan sama dengan 13 baris file HO).
//
// Pemakaian:
//   node update-rental-locations.ts --dry     # tampilkan perubahan, tanpa menulis
//   node update-rental-locations.ts --apply   # backup + tulis ke cloud

import fs from 'node:fs'
import path from 'node:path'

const PROJECT = '/home/ubuntu/ServiceOps'
const PB_URL = (process.env.POCKETBASE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '')
const RECORD_ID = 'a1miaja0bn7966r' // BRANCH_RECORD_IDS.PLB
const args = process.argv.slice(2)
const isApply = args.includes('--apply')

// serial -> lokasi asli
const SERIAL_TO_LOC: Record<string, string> = {
  '138268': 'Tanjung Enim', // FR0585
  '347856': 'Lampung', // FR0654
  '138894': 'Tanjung Enim', // FR0685
  '138960': 'Lampung', // FR0702
  '353108': 'Palembang', // FR0752
  '103219': 'Palembang', // FR0828
  '139842': 'Palembang', // FR0830
  '6763364': 'Palembang', // FR0832
  '6763054': 'Palembang', // FR0833
  '6764246': 'Palembang', // FR0834
  '360773': 'Lampung', // FR0869
  '162215': 'Palembang', // FR1058
  '369776': 'Lampung', // FR1152
}
const ZONE = (loc: string) => `Zona ${loc}`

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
  const plans = cloud.servicePlans || []

  let uChanged = 0
  for (const u of units) {
    const loc = SERIAL_TO_LOC[String(u.serial)]
    if (loc && (u.location || '') !== loc) {
      u.location = loc
      u.areaZone = ZONE(loc)
      uChanged++
    }
  }

  let pChanged = 0
  const pBySerial: Record<string, number> = {}
  for (const p of plans) {
    const loc = SERIAL_TO_LOC[String(p.serial)]
    if (loc && (p.location || '') !== loc) {
      p.location = loc
      p.areaZone = ZONE(loc)
      pChanged++
      pBySerial[String(p.serial)] = (pBySerial[String(p.serial)] || 0) + 1
    }
  }

  console.log(`cloud PLB: units=${units.length} plans=${plans.length}`)
  console.log(`RENCANA update: ${uChanged} unit, ${pChanged} plan rental`)
  console.log('  plan update per serial:', pBySerial)

  if (!isApply) {
    console.log('\n[DRY-RUN] belum ada tulisan. Jalankan --apply untuk menulis.')
    return
  }

  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const bkpDir = path.join(PROJECT, 'backups')
  fs.mkdirSync(bkpDir, { recursive: true })
  fs.writeFileSync(path.join(bkpDir, `pb_plb_cloud_before_loc_${ts}.json`), JSON.stringify(rec, null, 2))
  console.log(`\n[backup] dibuat (units=${units.length} plans=${plans.length})`)

  await patchCloud(token, { ...cloud, units, servicePlans: plans })
  console.log(`[APPLIED] ${uChanged} unit & ${pChanged} plan sudah di-update lokasinya.`)
}).catch((e) => {
  console.error('ERROR:', e.message)
  process.exit(1)
})