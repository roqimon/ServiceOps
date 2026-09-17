// Bandingkan pesan TETAP cron vs template PRODUK (DEFAULT_WA_TEMPLATES), JUJUR:
// hanya rapikan spasi di dalam baris, JANGAN sentuh newline / tanda hubung / bullet.
import fs from 'node:fs'
import { applyWATokens, DEFAULT_WA_TEMPLATES } from '../src/waTemplates'

const cron = fs.readFileSync('api/cron/wa-alert.ts', 'utf8')
const D = DEFAULT_WA_TEMPLATES as unknown as Record<string, string>

const T = {
  salam: 'Selamat pagi', pic: 'Pak Hendra', customer: 'PT AGRO MAKMUR ABADI',
  model: 'MX5100', sn: 'KBUL7BDRET8A74586', job: 'PS2', tanggal: '01/10/2026',
  sisaHari: 'Lewat 3 hari', lokasi: 'Palembang', hm: '250 HM', garansi: '15/10/2026',
  tugas: 'Kalibrasi flow meter', rapat: 'Rapat Mingguan Service #14', cabang: 'Cabang Palembang',
}

function ambilPesanTetap(anchor: string): string {
  const i = cron.indexOf(anchor)
  if (i < 0) return ''
  const start = cron.lastIndexOf('msg = `', i)
  const end = cron.indexOf('`', start + 8)
  // Escape \n pada sumber .ts masih 2 karakter; ubah jadi newline nyata.
  const raw = cron.slice(start + 7, end).split('\\n').join('\u000A')
  return raw.replace(/\$\{([^}]+)\}/g, (_, expr: string) => {
    const e = expr.trim()
    const map: Record<string, string> = {
      salam: T.salam, pic: T.pic, realName: T.pic, customerName: T.customer,
      model: T.model, sn: T.sn, job: T.job, tanggal: T.tanggal, sisaHari: T.sisaHari,
      lokasi: T.lokasi, hm: T.hm, garansi: T.garansi, tugas: T.tugas, rapat: T.rapat,
      branchName: T.cabang,
    }
    if (e in map) return map[e]
    if (e.includes('diff')) return '12'
    return `<${e}>`
  })
}

// normalizer minimal: hanya rapikan spasi/tab berlebih; newline DIPERTAHANKAN
const norm = (s: string) => s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trimEnd()).join('\n').trim()

const pasangan: [string, string, string][] = [
  ['overdue', 'Izin konfirmasi dan koordinasi', D.serviceOverdue],
  ['h7', 'Izin mengingatkan, unit berikut', D.serviceUpcoming],
  ['h30', 'Izin menginformasikan, bulan depan', D.serviceUpcoming30d],
  ['warranty30', 'terkait masa garansi resmi', D.warrantyReminder],
  ['mom', 'Mengingatkan follow-up action item', D.momFollowup],
]

console.log('PERBANDINGAN pesan tetap cron vs template produk (newline dipertahankan)\n')
let sama = 0
const detail: Record<string, { tetap: string; produk: string }> = {}
for (const [cat, anchor, tpl] of pasangan) {
  const tetap = norm(ambilPesanTetap(anchor))
  const produk = norm(applyWATokens(tpl, T as any))
  detail[cat] = { tetap, produk }
  const identik = tetap === produk
  if (identik) sama++
  const barisTetap = tetap.split('\n').length
  const barisProduk = produk.split('\n').length
  console.log(`  ${cat.padEnd(11)} ${identik ? 'SETARA ' : 'BERBEDA'} | baris ${barisTetap} vs ${barisProduk} | char ${tetap.length} vs ${produk.length}`)
  if (!identik) {
    const a = tetap.split('\n'), b = produk.split('\n')
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if ((a[i] ?? '') !== (b[i] ?? '')) {
        console.log(`      baris ${i + 1} beda:`)
        console.log(`        tetap : ${JSON.stringify((a[i] ?? '').slice(0, 100))}`)
        console.log(`        produk: ${JSON.stringify((b[i] ?? '').slice(0, 100))}`)
      }
    }
  }
}
console.log(`\n=> ${sama}/5 kategori setara persis`)
fs.writeFileSync('checks/_parity_out.json', JSON.stringify(detail, null, 2))
