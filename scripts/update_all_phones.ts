import fs from 'node:fs'
import path from 'node:path'
import { WA_ADMIN } from '../src/waAdmin'

const TARGET_PHONE = WA_ADMIN.display
const FORMATTED_PHONE = WA_ADMIN.display
const dataDir = path.resolve('data')

const files = fs.readdirSync(dataDir).filter(f => /^db(_[A-Z]+)?\.json$/.test(f))

let totalCustUpdated = 0
let totalMechUpdated = 0

for (const f of files) {
  const filePath = path.join(dataDir, f)
  try {
    const raw = fs.readFileSync(filePath, 'utf8')
    const data = JSON.parse(raw)
    let modified = false

    if (Array.isArray(data.customers)) {
      for (const c of data.customers) {
        if (c.phone !== FORMATTED_PHONE) {
          c.phone = FORMATTED_PHONE
          totalCustUpdated++
          modified = true
        }
        if (!c.contact || c.contact === '-') {
          c.contact = 'Rohim'
          modified = true
        }
      }
    }

    if (Array.isArray(data.mechanics)) {
      for (const m of data.mechanics) {
        if (m.phone !== TARGET_PHONE && m.phone !== FORMATTED_PHONE) {
          m.phone = TARGET_PHONE
          totalMechUpdated++
          modified = true
        }
      }
    }

    // WA alert config / settings di dalam file DB
    for (const k of ['waAlertSettings', 'waAlertConfig']) {
      if (data[k]) {
        if (data[k].testPhone !== TARGET_PHONE) {
          data[k].testPhone = TARGET_PHONE
          modified = true
        }
        for (const sub of ['overdue', 'h7', 'h30', 'warranty30']) {
          if (data[k][sub] && data[k][sub].testPhone !== TARGET_PHONE) {
            data[k][sub].testPhone = TARGET_PHONE
            modified = true
          }
        }
      }
    }

    if (modified) {
      fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8')
      console.log(`Updated ${f}`)
    }
  } catch (err: any) {
    console.error(`Error updating ${f}:`, err.message)
  }
}

// Update file wa_alert_settings_*.json
const settingFiles = fs.readdirSync(dataDir).filter(f => /^wa_alert_settings.*\.json$/.test(f))
for (const sf of settingFiles) {
  const sPath = path.join(dataDir, sf)
  try {
    const sData = JSON.parse(fs.readFileSync(sPath, 'utf8'))
    let sModified = false
    for (const sub of ['overdue', 'h7', 'h30', 'warranty30']) {
      if (sData[sub]) {
        sData[sub].testPhone = TARGET_PHONE
        sModified = true
      }
    }
    if (sData.testPhone !== undefined) {
      sData.testPhone = TARGET_PHONE
      sModified = true
    }
    if (sModified) {
      fs.writeFileSync(sPath, JSON.stringify(sData, null, 2), 'utf8')
      console.log(`Updated setting file ${sf}`)
    }
  } catch (err: any) {
    console.error(`Error updating ${sf}:`, err.message)
  }
}

console.log(`✅ Selesai! Total Customer diupdate: ${totalCustUpdated}, Mekanik: ${totalMechUpdated}`)
