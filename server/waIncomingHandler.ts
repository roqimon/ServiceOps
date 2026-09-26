/**
 * Handler Pesan Masuk (Two-Way Interactive WhatsApp Bot)
 * Menerima pesan dari Baileys socket, memvalidasi otorisasi,
 * mem-parsing perintah update HM / servis selesai, dan mengirim balasan.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { WASocket } from '@whiskeysockets/baileys'
import { parseWaMessage, matchUnitBySerialOrSuffix } from './waCommandParser.ts'
import { checkWaSenderAuth, normalizePhone } from './waAuthService.ts'
import { executeWaUpdate } from './waDbService.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')
const dataDir = path.resolve(projectRoot, 'data')

export function loadBranchData(branchCode: string): { db: any; alertSettings: any } {
  const code = (branchCode || 'PLB').trim().toUpperCase()
  const dbFile = path.resolve(dataDir, code === 'HO' ? 'db.json' : `db_${code}.json`)
  const settingsFile = path.resolve(dataDir, `wa_alert_settings_${code}.json`)

  let db: any = { units: [], mechanics: [], customers: [], servicePlans: [] }
  let alertSettings: any = { recipients: [] }

  if (fs.existsSync(dbFile)) {
    try {
      db = JSON.parse(fs.readFileSync(dbFile, 'utf8'))
    } catch {}
  }

  if (fs.existsSync(settingsFile)) {
    try {
      alertSettings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
    } catch {}
  }

  return { db, alertSettings }
}

export async function handleIncomingWaMessage(
  sock: WASocket,
  msg: any,
  branchCode: string = 'PLB'
): Promise<boolean> {
  // Abaikan pesan jika socket tidak siap
  if (!sock || !msg || !msg.message) {
    return false
  }

  const senderJid = msg.key.remoteJid || ''
  // Abaikan pesan status WhatsApp (broadcast status@broadcast) atau pesan grup
  if (!senderJid || senderJid.includes('@broadcast') || senderJid.includes('@g.us')) {
    return false
  }

  const senderNumber = normalizePhone(senderJid)
  const myNumber = normalizePhone(sock.user?.id)
  const myLid = (sock.user as any)?.lid ? String((sock.user as any).lid).split(/[@:]/)[0] : ''
  const senderClean = senderJid.split(/[@:]/)[0]

  const isSelfChat = Boolean(
    (myNumber && senderNumber && myNumber === senderNumber) ||
    (myLid && senderClean === myLid) ||
    (msg.key?.fromMe && senderJid.endsWith('@lid'))
  )

  // Abaikan jika pesan outbound dikirim bot ke kontak lain, KECUALI self-chat (Message Yourself)
  if (msg.key?.fromMe && !isSelfChat) {
    return false
  }

  // Ambil teks pesan dari berbagai jenis format payload Baileys
  const rawText = (
    msg.message.conversation ||
    msg.message.extendedTextMessage?.text ||
    msg.message.imageMessage?.caption ||
    ''
  ).trim()

  if (!rawText) return false

  console.log(`[WA-BOT-${branchCode}] 📩 INCOMING: fromMe=${msg.key?.fromMe}, isSelf=${isSelfChat}, sender=${senderJid} (${senderNumber}), text="${rawText}"`)

  const { db, alertSettings } = loadBranchData(branchCode)

  // 1. Verifikasi Otorisasi Nomor Pengirim (Whitelist)
  let auth = checkWaSenderAuth(
    senderJid,
    Array.isArray(db.mechanics) ? db.mechanics : [],
    Array.isArray(alertSettings.recipients) ? alertSettings.recipients : []
  )

  // Jika pesan dari nomor bot itu sendiri (Message Yourself / Admin HP), otomatis diotorisasi
  if ((isSelfChat || (myNumber && senderNumber && myNumber === senderNumber)) && !auth.isAuthorized) {
    auth = {
      isAuthorized: true,
      mechanicName: 'Admin / Operator Cabang',
      role: 'admin',
    }
  }

  if (!auth.isAuthorized) {
    console.warn(`[WA-BOT-${branchCode}] ⛔ Nomor tidak terdaftar: ${senderJid} (${senderNumber})`)
    // Balas santun jika pengirim mencoba mengirimkan pola perintah
    const testCmd = parseWaMessage(rawText)
    if (testCmd.type !== 'UNKNOWN' || /^(!help|help|hm\b)/i.test(rawText)) {
      await sock.sendMessage(senderJid, {
        text: `Nomor Anda (+${senderNumber || senderJid}) belum terdaftar di Cabang ${branchCode}.\n\nHubungi Admin Cabang untuk didaftarkan di Master Data Mekanik.`,
      })
    }
    return false
  }

  // 2. Parsing Perintah Pesan
  const msgTimestamp = msg.messageTimestamp ? new Date(Number(msg.messageTimestamp) * 1000) : new Date()
  const cmd = parseWaMessage(rawText, msgTimestamp)

  // A. Perintah Bantuan (HELP)
  if (cmd.type === 'HELP') {
    const helpText = `*PANDUAN BOT CABANG ${branchCode}*
Halo, *${auth.mechanicName || 'Mekanik'}*!

*1. Update HM*
Format: [No Seri/Akhiran] [HM]
Contoh:
- 74585 267
- 267 74585

*2. Servis Selesai + HM*
Format: [Servis] [No Seri] [HM] [Tanggal]
Contoh:
- PS2 74585 267
- 24-09 PS2 74585 267

*Catatan:*
- Urutan kata bebas dibolak-balik
- Tanggal opsional (default hari ini)`

    await sock.sendMessage(senderJid, { text: helpText })
    return true
  }

  // B. Perintah Update HM atau Servis Selesai
  if (cmd.type === 'UPDATE_HM' || cmd.type === 'SERVICE_DONE') {
    const units = Array.isArray(db.units) ? db.units : []
    const match = matchUnitBySerialOrSuffix(units, cmd.serialCandidate || '')

    // Kasus 1: Unit Tidak Ditemukan
    if (match.status === 'NOT_FOUND') {
      await sock.sendMessage(senderJid, {
        text: `*UNIT TIDAK DITEMUKAN*\n\nNomor seri / akhiran "${cmd.serialCandidate}" tidak terdaftar di Cabang ${branchCode}.\n\nKetik *!help* untuk bantuan format.`,
      })
      return true
    }

    // Kasus 2: Tabrakan Nomor Seri (Suffix Collision)
    if (match.status === 'COLLISION' && match.collidedUnits) {
      const customers = Array.isArray(db.customers) ? db.customers : []
      const unitList = match.collidedUnits
        .slice(0, 5)
        .map((u, i) => {
          const cust = customers.find((c: any) => c.id === u.customerId)
          const custName = cust?.name ? ` (${cust.name})` : ''
          return `${i + 1}. *${u.model}*${custName}\nSN: ${u.serial}`
        })
        .join('\n\n')

      await sock.sendMessage(senderJid, {
        text: `*DITEMUKAN BEBERAPA UNIT YANG COCOK*\n\nAkhiran "${cmd.serialCandidate}" ada di ${match.collidedUnits.length} unit:\n\n${unitList}\n\nKetik lebih spesifik (sertakan model atau SN lengkap):\nContoh: ${match.collidedUnits[0].model} ${cmd.serialCandidate} ${cmd.hm}`,
      })
      return true
    }

    // Kasus 3: Unit Cocok (Exact atau Suffix Unik)
    const targetUnit = match.matchedUnit
    const updateResult = await executeWaUpdate({
      branchCode,
      unitId: targetUnit.id,
      newHm: cmd.hm || 0,
      jobName: cmd.type === 'SERVICE_DONE' ? cmd.job : undefined,
      serviceDate: cmd.serviceDate,
      reporterName: auth.mechanicName || 'Mekanik Lapangan',
    })

    // Sub-Kasus: Peringatan HM Baru Lebih Kecil
    if (updateResult.warning === 'HM_SMALLER') {
      await sock.sendMessage(senderJid, {
        text: `*PERINGATAN: ANGKA HM LEBIH KECIL*\n\n*Unit:* ${targetUnit.model}\n*SN:* ${targetUnit.serial}\n*HM Input:* ${cmd.hm} Jam\n*HM Sistem:* ${updateResult.oldHm} Jam\n\nHM baru lebih kecil dari HM sistem. Mohon periksa kembali atau hubungi Admin Cabang.`,
      })
      return true
    }

    if (!updateResult.success) {
      await sock.sendMessage(senderJid, {
        text: `*GAGAL MEMPERBARUI DATA*\n\n${updateResult.error || 'Terjadi kesalahan sistem di server.'}`,
      })
      return true
    }

    // Sukses: Format Mobile-First Vertikal Ringkas
    const fullSn = targetUnit.serial
    const isService = cmd.type === 'SERVICE_DONE'

    const header = isService
      ? `*SERVIS & HM BERHASIL DICATAT*`
      : `*UPDATE HM BERHASIL*`

    let detailPekerjaan = ''
    if (isService) {
      const jobDisplay = updateResult.completedPlan?.job || cmd.job
      detailPekerjaan = `*Pekerjaan:* ${jobDisplay} Selesai\n`
    }

    const tglInfo = cmd.isBackdate
      ? `${cmd.serviceDate} (Backdate)`
      : `${cmd.serviceDate}`

    const responseMsg = `${header}

*Unit:* ${targetUnit.model}
*SN:* ${fullSn}
*Customer:* ${updateResult.customerName}
${detailPekerjaan}*HM:* ${updateResult.newHm} Jam
*Tanggal:* ${tglInfo}
*Pencatat:* ${auth.mechanicName || 'Mekanik'}`

    await sock.sendMessage(senderJid, { text: responseMsg })
    console.log(`[WA-BOT-${branchCode}] Berhasil memproses pesan dari ${auth.mechanicName}: ${rawText}`)
    return true
  }

  // Pesan tidak dikenali: jika pengirim mengetik sesuatu yang menyerupai perintah, berikan hint bantuan
  if (/^(hm|ps\d|servis|service)/i.test(rawText)) {
    await sock.sendMessage(senderJid, {
      text: `Format tidak dikenali. Ketik *!help* untuk panduan.`,
    })
  }

  return false
}
