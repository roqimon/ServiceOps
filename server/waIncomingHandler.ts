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
        text: `Maaf, nomor WhatsApp Anda (+${senderNumber || senderJid}) belum terdaftar sebagai mekanik atau petugas resmi di ServiceOps Cabang ${branchCode}.\n\nHubungi Admin Cabang untuk mendaftarkan nomor telepon Anda di menu Master Data Mekanik.`,
      })
    }
    return false
  }

  // 2. Parsing Perintah Pesan
  const msgTimestamp = msg.messageTimestamp ? new Date(Number(msg.messageTimestamp) * 1000) : new Date()
  const cmd = parseWaMessage(rawText, msgTimestamp)

  // A. Perintah Bantuan (HELP)
  if (cmd.type === 'HELP') {
    const helpText = `📱 *PANDUAN BOT SERVICEOPS CABANG ${branchCode}*
━━━━━━━━━━━━━━━━━━━━━
Halo, *${auth.mechanicName || 'Mekanik'}*!
Anda dapat memperbarui jam kerja (HM) dan melaporkan servis selesai langsung dari WhatsApp:

1️⃣ *UPDATE HM SAJA*
Format: \`[No Seri / 5 Karakter Akhir] [HM]\`
Contoh:
• \`A0816 200\`
• \`HM A0816 200\`
• \`A0816 200 24-09\` _(dengan tanggal)_

2️⃣ *LAPOR SERVIS SELESAI + UPDATE HM*
Format: \`[Jenis Servis] [No Seri] [HM]\`
Contoh:
• \`PS2 A0816 200\`
• \`PS 500 A0816 500\`
• \`24-09 PS2 A0816 200\` _(tanggal di depan)_
• \`FGC A0816 50\`

💡 *Format Tanggal Fleksibel:*
Dapat diletakkan di depan atau belakang (\`24-09\`, \`24 sep\`, \`1/1/2026\`).
_Jika tanpa tanggal, sistem otomatis menggunakan tanggal hari ini._`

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
        text: `❌ *UNIT TIDAK DITEMUKAN*
━━━━━━━━━━━━━━━━━━━━━
Nomor seri / akhiran *"${cmd.serialCandidate}"* tidak ditemukan pada data Cabang ${branchCode}.

Mohon periksa kembali nomor seri pada unit alat berat Anda, atau ketik *!help* untuk panduan format.`,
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
          const custName = cust?.name ? `(${cust.name})` : ''
          return `${i + 1}. *${u.model}* ${custName} - SN: \`${u.serial}\``
        })
        .join('\n')

      await sock.sendMessage(senderJid, {
        text: `⚠️ *DITEMUKAN BEBERAPA UNIT YANG COCOK*
━━━━━━━━━━━━━━━━━━━━━
Akhiran *"${cmd.serialCandidate}"* dimiliki oleh ${match.collidedUnits.length} unit:

${unitList}

Mohon ketik lebih spesifik (misal sertakan model atau ketik SN lebih panjang):
Contoh: \`${match.collidedUnits[0].model} ${cmd.serialCandidate} ${cmd.hm}\``,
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
        text: `⚠️ *PERINGATAN ANGKA HM LEBIH KECIL*
━━━━━━━━━━━━━━━━━━━━━
🚜 Unit      : *${targetUnit.model}*
🔢 No. Seri  : \`${targetUnit.serial}\`
⏱️ HM Input  : *${cmd.hm} Jam*
⏱️ HM Sistem : *${updateResult.oldHm} Jam*

HM baru yang Anda masukkan (*${cmd.hm}*) lebih kecil dari HM yang tercatat sebelumnya (*${updateResult.oldHm}*).
Mohon periksa apakah ada angka yang terlewat (kurang nol). Jika ada penggantian meteran baru, mohon hubungi Admin Cabang.`,
      })
      return true
    }

    if (!updateResult.success) {
      await sock.sendMessage(senderJid, {
        text: `❌ *GAGAL MEMPERBARUI DATA*\n\n${updateResult.error || 'Terjadi kesalahan sistem di server.'}`,
      })
      return true
    }

    // Sukses: Susun balasan rapi ke WhatsApp
    const shortSn = targetUnit.serial.length > 7 ? `...${targetUnit.serial.slice(-5)}` : targetUnit.serial
    const isService = cmd.type === 'SERVICE_DONE'

    const header = isService
      ? `✅ *SERVIS & HM BERHASIL DICATAT!*`
      : `✅ *UPDATE HM BERHASIL!*`

    let detailPekerjaan = ''
    if (isService) {
      const planInfo = updateResult.completedPlan
        ? `*${updateResult.completedPlan.job}* (Jadwal Ter-checklist DONE)`
        : `*${cmd.job}* (Dicatat Selesai)`
      detailPekerjaan = `🔧 Pekerjaan : ${planInfo}\n`
    }

    const tglInfo = cmd.isBackdate
      ? `${cmd.serviceDate} *(Backdate)*`
      : `${cmd.serviceDate} *(Hari ini)*`

    const responseMsg = `${header}
━━━━━━━━━━━━━━━━━━━━━
🚜 Unit       : *${targetUnit.model}* (SN: \`${shortSn}\`)
🏢 Customer   : *${updateResult.customerName}*
${detailPekerjaan}⏱️ HM Baru    : *${updateResult.newHm} Jam* _(sebelumnya: ${updateResult.oldHm} Jam)_
📅 Tgl Servis : ${tglInfo}
👤 Pencatat   : *${auth.mechanicName || 'Mekanik'}*
⏰ Diterima   : ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
━━━━━━━━━━━━━━━━━━━━━
Data di web ServiceOps otomatis tersinkronisasi!`

    await sock.sendMessage(senderJid, { text: responseMsg })
    console.log(`[WA-BOT-${branchCode}] ✅ Berhasil memproses pesan dari ${auth.mechanicName}: ${rawText}`)
    return true
  }

  // Pesan tidak dikenali: jika pengirim mengetik sesuatu yang menyerupai perintah, berikan hint bantuan
  if (/^(hm|ps\d|servis|service)/i.test(rawText)) {
    await sock.sendMessage(senderJid, {
      text: `Format perintah tidak dikenali. Ketik *!help* untuk melihat panduan cara update HM dan lapor servis.`,
    })
  }

  return false
}
