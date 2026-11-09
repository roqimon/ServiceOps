/**
 * Handler Pesan Masuk WhatsApp - PERMANENTLY DISABLED
 * Sistem beroperasi Outbound-Only (notifikasi template terdaftar saja).
 * Fungsi ini mengembalikan false seketika tanpa melakukan aksi apapun.
 */
import type { WASocket } from '@whiskeysockets/baileys'

export function loadBranchData(_branchCode: string): { db: any; alertSettings: any } {
  return { db: { units: [], mechanics: [], customers: [], servicePlans: [] }, alertSettings: { recipients: [] } }
}

export async function handleIncomingWaMessage(
  _sock: WASocket,
  _msg: any,
  _branchCode: string = 'PLB'
): Promise<boolean> {
  // STRICT GUARD: Jangan pernah kirim pesan balasan apapun ke pesan masuk.
  return false
}
