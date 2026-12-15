import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BP_NET_DOCS,
  bpNetFileUrl,
  listBpScheduleRefs,
  listBpWarrantyRefs,
  type BpNetDoc,
} from '../bpNetRefs'

function DocLink({ fileId, label }: { fileId: number; label?: string }) {
  return (
    <a
      href={bpNetFileUrl(fileId)}
      target="_blank"
      rel="noreferrer"
      style={{ color: 'var(--accent)', fontWeight: 650, textDecoration: 'none', whiteSpace: 'nowrap' }}
      title="Buka dokumen di portal BP Net (perlu login BP Net)"
    >
      {label || `fileId ${fileId}`} ↗
    </a>
  )
}

function DocList({ docs }: { docs: BpNetDoc[] }) {
  if (!docs.length) return <span style={{ color: 'var(--muted)' }}>—</span>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {docs.map((d) => (
        <div key={d.key} style={{ fontSize: 11.5, lineHeight: 1.35 }}>
          <span style={{ fontWeight: 600 }}>{d.title}</span>
          {d.pages ? <span style={{ color: 'var(--muted)' }}> · {d.pages}</span> : null}
          <br />
          <DocLink fileId={d.fileId} />
        </div>
      ))}
    </div>
  )
}

export default function ReferensiBpNet() {
  const nav = useNavigate()
  const scheduleRows = useMemo(() => listBpScheduleRefs(), [])
  const warrantyRows = useMemo(() => listBpWarrantyRefs(), [])
  const docs = useMemo(() => Object.values(BP_NET_DOCS), [])

  const th: React.CSSProperties = {
    textAlign: 'left',
    padding: '9px 10px',
    fontSize: 11,
    fontWeight: 800,
    color: 'var(--muted)',
    borderBottom: '1px solid var(--border)',
    whiteSpace: 'nowrap',
  }
  const td: React.CSSProperties = {
    padding: '9px 10px',
    fontSize: 12,
    verticalAlign: 'top',
    borderBottom: '1px solid var(--border)',
  }
  const table: React.CSSProperties = {
    width: '100%',
    borderCollapse: 'collapse',
    background: 'var(--panel)',
  }
  const card: React.CSSProperties = {
    background: 'var(--panel)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    padding: '14px',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    minWidth: 0,
  }

  return (
    <div style={{ padding: '20px', maxWidth: '1400px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button type="button" className="btn small ghost" onClick={() => nav(-1)} style={{ fontSize: 12, padding: '4px 10px' }}>
              ← Kembali
            </button>
            <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>📚 Referensi BP Net</h1>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)', lineHeight: 1.5 }}>
            Sumber aturan Plan Service (interval bulan/HM) dan ketentuan garansi di aplikasi ini. Semua dokumen ada di portal BP Net
            (Bitrix Disk, <code>apps.binapertiwi.co.id</code>) — link membuka halaman dokumen di portal, jadi perlu login BP Net.
          </p>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--muted)', textAlign: 'right' }}>
          <div>{scheduleRows.length} aturan jadwal · {warrantyRows.length} ketentuan garansi</div>
          <div>{docs.length} dokumen acuan</div>
        </div>
      </div>

      {/* 1. Jadwal servis */}
      <div style={card}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>1. Jadwal Periodic Service (Plan Service)</div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
            Interval HM dipakai Service Matrix; interval bulan mengikuti siklus FGC → PS1 → PS2 → PS3.
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Produk / famili</th>
                <th style={th}>Interval bulan</th>
                <th style={th}>Interval HM</th>
                <th style={th}>Kutipan acuan</th>
                <th style={th}>Dokumen BP Net</th>
              </tr>
            </thead>
            <tbody>
              {scheduleRows.map((row, i) => (
                <tr key={`${row.label}-${i}`}>
                  <td style={{ ...td, fontWeight: 700 }}>
                    {row.family}
                    <div style={{ fontWeight: 500, fontSize: 11, color: 'var(--muted)' }}>{row.label}</div>
                  </td>
                  <td style={td}>{row.ref.monthsLabel}</td>
                  <td style={{ ...td, fontWeight: 650 }}>{row.ref.hmLabel}</td>
                  <td style={{ ...td, fontSize: 11.5, color: 'var(--muted)', maxWidth: 360 }}>
                    {row.ref.quote}
                    {row.ref.note ? <div style={{ marginTop: 4, color: 'var(--warn, #b45309)' }}>Catatan: {row.ref.note}</div> : null}
                  </td>
                  <td style={td}>
                    <DocList docs={row.docs} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 2. Garansi */}
      <div style={card}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>2. Ketentuan Garansi (dipakai cek jendela garansi Plan Service)</div>
          <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 2 }}>
            Berlaku <b>mana yang lebih dulu tercapai</b>: batas bulan atau batas HM. Batas tanggal yang dipakai aplikasi diambil dari
            data SAP (<code>warrantyEndDate</code>) sebagai acuan utama; ketentuan BP Net di bawah sebagai pembanding. Cek HM hanya aktif bila HM unit terisi di aplikasi.
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Produk</th>
                <th style={th}>Masa garansi</th>
                <th style={th}>Batas HM</th>
                <th style={th}>Kutipan surat</th>
                <th style={th}>Dokumen BP Net</th>
              </tr>
            </thead>
            <tbody>
              {warrantyRows.map((row, i) => (
                <tr key={`${row.label}-${i}`}>
                  <td style={{ ...td, fontWeight: 700 }}>{row.label}</td>
                  <td style={td}>{row.ref.periodLabel}</td>
                  <td style={{ ...td, fontWeight: 650 }}>{row.ref.hmLimit ? `${row.ref.hmLimit.toLocaleString('id-ID')} HM` : row.ref.hmLimit === null ? 'Unlimited' : '—'}</td>
                  <td style={{ ...td, fontSize: 11.5, color: 'var(--muted)', maxWidth: 360 }}>
                    {row.ref.quote}
                    {row.ref.note ? <div style={{ marginTop: 4, color: 'var(--warn, #b45309)' }}>Catatan: {row.ref.note}</div> : null}
                  </td>
                  <td style={td}>
                    <DocList docs={row.docs} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Dokumen */}
      <div style={card}>
        <div style={{ fontWeight: 800, fontSize: 14 }}>3. Daftar dokumen acuan di BP Net</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Judul dokumen</th>
                <th style={th}>No. dokumen</th>
                <th style={th}>Rev</th>
                <th style={th}>Tanggal</th>
                <th style={th}>Halaman / catatan</th>
                <th style={th}>File BP Net</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.key}>
                  <td style={{ ...td, fontWeight: 650 }}>
                    {d.title}
                    {d.folder ? <div style={{ fontWeight: 500, fontSize: 11, color: 'var(--muted)' }}>{d.folder}</div> : null}
                  </td>
                  <td style={{ ...td, fontSize: 11.5 }}>{d.docNo || '—'}</td>
                  <td style={{ ...td, fontSize: 11.5 }}>{d.rev || '—'}</td>
                  <td style={{ ...td, fontSize: 11.5 }}>{d.date || '—'}</td>
                  <td style={{ ...td, fontSize: 11.5, color: 'var(--muted)', maxWidth: 320 }}>
                    {d.pages || '—'}
                    {d.notes ? <div style={{ marginTop: 3 }}>{d.notes}</div> : null}
                  </td>
                  <td style={td}>
                    <DocLink fileId={d.fileId} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
