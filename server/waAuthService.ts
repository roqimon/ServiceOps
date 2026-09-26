/**
 * Modul Autentikasi Pengirim Pesan WhatsApp (Whitelist Guard)
 * Memastikan hanya nomor telepon mekanik & admin/PIC terdaftar yang dapat mengeksekusi perintah.
 */

export interface AuthResult {
  isAuthorized: boolean
  mechanicName?: string
  role?: 'mechanic' | 'admin' | 'user'
}

/**
 * Normalisasi nomor telepon Indonesia ke format standar 628xxxxxxxxxx
 * - Menangani: 0812-xxx, +62 812-xxx, 62812xxx@s.whatsapp.net, device ID (:X)
 */
export function normalizePhone(rawPhone?: string): string {
  if (!rawPhone) return ''
  // 1. Bersihkan prefix JID dan device port jika berasal dari Baileys
  let clean = String(rawPhone).split('@')[0]
  clean = clean.split(':')[0]

  // 2. Buang semua karakter non-angka
  clean = clean.replace(/\D/g, '')

  // 3. Konversi format 08xxx menjadi 628xxx
  if (clean.startsWith('08')) {
    clean = '62' + clean.slice(1)
  }

  // 4. Jika hanya diawali 8 (misal 8123...), tambahkan 62
  if (clean.startsWith('8') && clean.length >= 9) {
    clean = '62' + clean
  }

  return clean
}

/**
 * Periksa apakah pengirim pesan terdaftar di daftar mekanik atau penerima notifikasi cabang
 */
export function checkWaSenderAuth(
  senderJid: string,
  mechanics: Array<{ id: string; name: string; phone?: string; [key: string]: any }> = [],
  alertRecipients: Array<{ phone: string; name?: string; [key: string]: any }> = []
): AuthResult {
  const normSender = normalizePhone(senderJid)
  if (!normSender || normSender.length < 9) {
    return { isAuthorized: false }
  }

  // 1. Cek pada daftar mekanik
  for (const m of mechanics) {
    if (!m.phone) continue
    const normM = normalizePhone(m.phone)
    if (normM === normSender) {
      return {
        isAuthorized: true,
        mechanicName: m.name,
        role: 'mechanic',
      }
    }
  }

  // 2. Cek pada daftar admin / penerima alert
  for (const a of alertRecipients) {
    if (!a.phone) continue
    const normA = normalizePhone(a.phone)
    if (normA === normSender) {
      return {
        isAuthorized: true,
        mechanicName: a.name || 'Admin',
        role: 'admin',
      }
    }
  }

  return { isAuthorized: false }
}
