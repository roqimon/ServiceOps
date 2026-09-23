// restore-plb-cloud.ts
// Pulihkan record cloud PocketBase PLB dari snapshot backup lokal yang disimpan
// saat push rental/lokasi kemarin. Sebelum menimpa, selalu backup kondisi cloud
// saat ini ke backups/.
//
// Pemakaian:
//   node restore-plb-cloud.ts <snapshot.json> --dry    # tampilkan perbandingan, tanpa tulis
//   node restore-plb-cloud.ts <snapshot.json> --apply  # backup + tulis
//
// Snapshot yang dianggap baik (385 unit/1446 plan/99 cust):
//   backups/pb_plb_cloud_before_loc_2026-09-22T13-02-15-180Z.json
//   backups/pb_plb_cloud_before_locmanual_2026-09-22T13-17-30-789Z.json

import fs from 'node:fs'
import path from 'node:path'

const PROJECT = '/home/ubuntu/ServiceOps'
const PB_URL = (process.env.POCKETBASE_URL || 'http://127.0.0.1:8090').replace(/\/$/, '')
const RECORD_ID = 'a1miaja0bn7966r' // BRANCH_RECORD_IDS.PLB

const args = process.argv.slice(2)
const snapArg = args.find((a) => a.endsWith('.json') && !a.startsWith('--'))
const isApply = args.includes('--apply')
if (!snapArg) {
  console.error('Gunakan: node restore-plb-cloud.ts <snapshot.json> [--dry|--apply]')
  process.exit(1)
}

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

async function updateCloud(token: string, payload: any): Promise<void> {
  const res = await fetch(`${PB_URL}/api/collections/branch_databases/records/${RECORD_ID}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`PATCH gagal (${res.status}): ${txt.slice(0, 300)}`)
  }
}

function counts(d: any): string {
  return `units=${d?.units?.length ?? 0} plans=${d?.servicePlans?.length ?? 0} cust=${d?.customers?.length ?? 0}`
}

login().then(async (token) => {
  const snap = JSON.parse(fs.readFileSync(snapArg, 'utf8'))
  const snapData = snap?.data || snap || {}

  const current = await fetchCloud(token)
  const curData = current?.data || {}

  console.log('Snapshot :', path.basename(snapArg), '->', counts(snapData))
  console.log('Cloud saat ini :', counts(curData))

  // Jangan restore bila snapshot CLEARLY lebih kecil — guard.
  const snapUnits = snapData.units?.length ?? 0
  const curUnits = curData.units?.length ?? 0
  if (snapUnits < 100 || snapUnits < curUnits) {
    console.error('🛑 Guard: snapshot tidak layak (~kecil / lebih kecil dari cloud). Batalkan.')
    process.exit(1)
  }

  if (!isApply) {
    console.log('\n[DRY-RUN] dipreview, bukan ditulis. Jalankan --apply untuk menerapkan.')
    return
  }

  // Backup kondisi cloud sebelum ditimpa
  const ts = new Date().toISOString().replace(/[:.]/g, '-')
  const bkpDir = path.join(PROJECT, 'backups')
  fs.mkdirSync(bkpDir, { recursive: true })
  fs.writeFileSync(path.join(bkpDir, `pb_plb_cloud_before_restore_${ts}.json`), JSON.stringify(current, null, 2))
  console.log(`\n[backup kondisi-now] dibuat: pb_plb_cloud_before_restore_${ts}.json`)

  const nowIso = new Date().toISOString()
  await updateCloud(token, {
    branch_code: 'PLB',
    data: snapData,
    total_units: snapUnits,
    total_plans: snapData.servicePlans?.length ?? 0,
    last_sync: nowIso,
    updated_at: nowIso,
  })
  console.log(`[APPLIED] cloud PLB direstore: ${counts(snapData)}`)
}).catch((e) => {
  console.error('ERROR:', e.message)
  process.exit(1)
})