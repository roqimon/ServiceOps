import fs from 'node:fs'
import path from 'node:path'
import { handleIncomingWaMessage } from '../server/waIncomingHandler.ts'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

const testBranch = 'TEST_INT'
const testDataDir = path.resolve('data')
const testDbFile = path.resolve(testDataDir, `db_${testBranch}.json`)
const testSettingsFile = path.resolve(testDataDir, `wa_alert_settings_${testBranch}.json`)

const initialDb = {
  units: [
    {
      id: 'u1',
      customerId: 'c1',
      model: 'PC200-8',
      serial: 'KBUMAEDRHT8BA0816',
      hm: 180,
      hmUpdatedAt: '2026-09-01',
    },
    {
      id: 'u2',
      customerId: 'c1',
      model: '91WS50',
      serial: '4H.6588.3802300001',
      hm: 100,
      hmUpdatedAt: '2026-09-01',
    },
    {
      id: 'u3',
      customerId: 'c1',
      model: 'KG160WS',
      serial: '6H.6085.3802100001',
      hm: 100,
      hmUpdatedAt: '2026-09-01',
    },
  ],
  customers: [{ id: 'c1', name: 'PT Bukit Asam' }],
  mechanics: [{ id: 'm1', name: 'Budi Lapangan', phone: '081234567890' }],
  servicePlans: [
    {
      id: 'p1',
      unitId: 'u1',
      job: 'PS 2',
      status: 'planned',
      plannedDate: '2026-09-25',
    },
  ],
}

fs.writeFileSync(testDbFile, JSON.stringify(initialDb, null, 2))
fs.writeFileSync(testSettingsFile, JSON.stringify({ recipients: [] }, null, 2))

async function runIntegration() {
  const sentMessages: { jid: string; text: string }[] = []

  // Mock WASocket
  const mockSock: any = {
    sendMessage: async (jid: string, content: { text: string }) => {
      sentMessages.push({ jid, text: content.text })
      return {}
    },
  }

  console.log('--- 1. Testing Unauthorized Sender ---')
  {
    sentMessages.length = 0
    const msg = {
      key: { remoteJid: '628999999999@s.whatsapp.net', fromMe: false },
      message: { conversation: 'A0816 200' },
    }
    await handleIncomingWaMessage(mockSock, msg, testBranch)
    assert(sentMessages.length === 1, 'expected 1 reply for unauthorized attempting command')
    assert(sentMessages[0].text.includes('belum terdaftar'), 'reply should mention not registered')
  }

  console.log('--- 2. Testing Help Command ---')
  {
    sentMessages.length = 0
    const msg = {
      key: { remoteJid: '6281234567890@s.whatsapp.net', fromMe: false },
      message: { conversation: '!help' },
    }
    await handleIncomingWaMessage(mockSock, msg, testBranch)
    assert(sentMessages.length === 1, 'expected 1 help reply')
    assert(sentMessages[0].text.includes('PANDUAN BOT'), 'reply should contain PANDUAN BOT')
    assert(sentMessages[0].text.includes('Budi Lapangan'), 'reply should greet Budi Lapangan')
  }

  console.log('--- 3. Testing Update HM with Suffix (A0816 200) ---')
  {
    sentMessages.length = 0
    const msg = {
      key: { remoteJid: '6281234567890@s.whatsapp.net', fromMe: false },
      message: { conversation: 'A0816 200' },
    }
    await handleIncomingWaMessage(mockSock, msg, testBranch)
    assert(sentMessages.length === 1, 'expected 1 reply')
    assert(sentMessages[0].text.includes('UPDATE HM BERHASIL'), 'reply should contain UPDATE HM BERHASIL')
    assert(sentMessages[0].text.includes('PC200-8'), 'reply should mention PC200-8')

    // Verifikasi database disk
    const db = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u1 = db.units.find((u: any) => u.id === 'u1')
    assert(u1.hm === 200, `expected hm 200, got ${u1.hm}`)
  }

  console.log('--- 4. Testing Suffix Collision (00001) ---')
  {
    sentMessages.length = 0
    const msg = {
      key: { remoteJid: '6281234567890@s.whatsapp.net', fromMe: false },
      message: { conversation: '00001 220' },
    }
    await handleIncomingWaMessage(mockSock, msg, testBranch)
    assert(sentMessages.length === 1, 'expected 1 collision reply')
    assert(sentMessages[0].text.includes('DITEMUKAN BEBERAPA UNIT YANG COCOK'), 'reply should inform collision')
    assert(sentMessages[0].text.includes('91WS50'), 'reply should list 91WS50')
    assert(sentMessages[0].text.includes('KG160WS'), 'reply should list KG160WS')
  }

  console.log('--- 5. Testing Service Done + Flexible Date (PS2 A0816 250 24-09) ---')
  {
    sentMessages.length = 0
    const msg = {
      key: { remoteJid: '6281234567890@s.whatsapp.net', fromMe: false },
      message: { conversation: 'PS2 A0816 250 24-09' },
    }
    await handleIncomingWaMessage(mockSock, msg, testBranch)
    assert(sentMessages.length === 1, 'expected 1 reply')
    assert(sentMessages[0].text.includes('SERVIS & HM BERHASIL DICATAT'), 'reply should confirm service')
    assert(sentMessages[0].text.includes('PS 2'), 'reply should mention PS 2')
    assert(sentMessages[0].text.includes('2026-09-24 *(Backdate)*'), 'reply should note backdate')

    // Verifikasi database disk
    const db = JSON.parse(fs.readFileSync(testDbFile, 'utf8'))
    const u1 = db.units.find((u: any) => u.id === 'u1')
    assert(u1.hm === 250, `expected hm 250, got ${u1.hm}`)
    assert(u1.hmUpdatedAt === '2026-09-24', `expected hmUpdatedAt 2026-09-24, got ${u1.hmUpdatedAt}`)

    const p1 = db.servicePlans.find((p: any) => p.id === 'p1')
    assert(p1.status === 'done', `expected p1 status done, got ${p1.status}`)
    assert(p1.completionHm === 250, `expected completionHm 250, got ${p1.completionHm}`)
    assert(p1.completionDate === '2026-09-24', `expected completionDate 2026-09-24, got ${p1.completionDate}`)
    assert(p1.mechanicName === 'Budi Lapangan', `expected mechanicName Budi Lapangan, got ${p1.mechanicName}`)
  }

  // Bersihkan file pengujian
  if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile)
  if (fs.existsSync(testSettingsFile)) fs.unlinkSync(testSettingsFile)

  console.log('✅ ALL INTEGRATION TESTS PASSED!')
}

runIntegration().catch((err) => {
  console.error(err)
  if (fs.existsSync(testDbFile)) fs.unlinkSync(testDbFile)
  if (fs.existsSync(testSettingsFile)) fs.unlinkSync(testSettingsFile)
  process.exit(1)
})
