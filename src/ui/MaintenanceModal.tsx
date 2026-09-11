import React, { useState } from 'react'
import { Modal } from './Modal'
import { useAuth } from '../auth'
import { notify } from '../export'

interface Props {
  open: boolean
  onClose: () => void
}

export function MaintenanceModal({ open, onClose }: Props) {
  const { maintenanceMode, maintenanceMessage, setMaintenance } = useAuth()
  const [active, setActive] = useState(maintenanceMode)
  const [msg, setMsg] = useState(
    maintenanceMessage ||
      'Aplikasi sedang down karena token akses API telah expired dan kuota sistem gratis telah habis. Seluruh layanan cabang dihentikan sementara sampai lisensi diperbarui. Silakan lakukan perpanjangan token melalui https://opencode.ai/go'
  )
  const [loading, setLoading] = useState(false)

  if (!open) return null

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const ok = await setMaintenance(active, msg.trim())
      if (ok) {
        notify(
          active
            ? 'Mode Pemeliharaan DIAKTIFKAN. Seluruh cabang telah dikunci.'
            : 'Mode Pemeliharaan DINONAKTIFKAN. Seluruh cabang dapat mengakses kembali.'
        )
        onClose()
      } else {
        alert('Gagal memperbarui status pemeliharaan ke server Supabase.')
      }
    } catch (err: any) {
      alert(String(err?.message || err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal onClose={onClose} title="Kontrol Mode Pemeliharaan Sistem (Kantor Pusat)" width={520}>
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div
          style={{
            background: active ? 'rgba(239, 68, 68, 0.08)' : 'rgba(16, 185, 129, 0.08)',
            border: `1px solid ${active ? 'rgba(239, 68, 68, 0.25)' : 'rgba(16, 185, 129, 0.25)'}`,
            padding: '14px 16px',
            borderRadius: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontWeight: 750, fontSize: 14, color: active ? '#ef4444' : '#10b981' }}>
              {active ? '🚧 Mode Pemeliharaan: AKTIF (Cabang Terkunci)' : '🟢 Sistem Normal (Semua Cabang Aktif)'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
              {active
                ? 'Semua pengguna cabang akan dialihkan ke layar pemeliharaan secara real-time.'
                : 'Semua cabang dapat membuka dan mengelola data seperti biasa.'}
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              style={{ width: 18, height: 18, cursor: 'pointer' }}
            />
            <span style={{ fontSize: 13, fontWeight: 700 }}>Kunci</span>
          </label>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6, color: 'var(--text)' }}>
            Pesan Pengumuman untuk Cabang:
          </label>
          <textarea
            className="input"
            rows={3}
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            style={{ width: '100%', resize: 'vertical', fontSize: 13 }}
            placeholder="Ketik pesan yang akan tampil di layar cabang..."
          />
          <span style={{ fontSize: 11.5, color: 'var(--muted)', display: 'block', marginTop: 4 }}>
            Pesan ini akan otomatis tampil di layar semua cabang ketika mereka mencoba membuka aplikasi.
          </span>
        </div>

        <div
          style={{
            background: 'var(--panel-2, rgba(0,0,0,0.03))',
            padding: '12px 14px',
            borderRadius: 8,
            fontSize: 12,
            color: 'var(--muted)',
            lineHeight: 1.5,
          }}
        >
          <strong>Catatan Keamanan Super Admin:</strong>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            <li>Sebagai Super Admin (roqimon / HO), Anda tetap dapat mengakses semua menu selama pemeliharaan.</li>
            <li>Data cabang tidak hilang atau berubah, hanya ditutup akses publiknya.</li>
            <li>Setelah selesai update/perbaikan, hilangkan centang & simpan untuk membuka kembali.</li>
          </ul>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
          <button type="button" className="btn ghost" onClick={onClose} disabled={loading}>
            Batal
          </button>
          <button
            type="submit"
            className={`btn ${active ? 'danger' : 'primary'}`}
            disabled={loading}
            style={{ minWidth: 140, fontWeight: 700 }}
          >
            {loading ? 'Menyimpan ke Server...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
