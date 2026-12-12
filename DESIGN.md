# ServiceOps — Design System (Soft Modern PT Bina Pertiwi)

## 1. Tujuan & Pengguna Utama
- Aplikasi operasional & monitoring servis alat berat (PWA mobile untuk teknisi/supervisor lapangan & dashboard desktop untuk admin/operasional cabang).

## 2. Token Warna & Permukaan
- **Kanvas utama:** `#F8FAFC`
- **Panel sekunder / track:** `#F1F5F9`
- **Surface kartu / tabel / drawer:** `#FFFFFF` dengan border `1px solid #E2E8F0`, inner top highlight `inset 0 1px 0 rgba(255,255,255,0.85)`, dan shadow halus `0 1px 2px rgba(15,23,42,0.04)`.
- **Primer Brand:** `#1B2552` (CTA utama, item aktif, tanggal terpilih).
- **Aksen Dinamis:** `#6DC0F9` hanya untuk dekorasi non-teks; teks biru menggunakan `#1D4ED8`.
- **Semantik Status:**
  - Sukses (`Tersubmit` / `Aktif`): `#1D7745` di atas `#E3F3E8`
  - Info (`Siap Input`): `#1D4ED8` di atas `#E8F1FF`
  - Peringatan (`Dry-Run` / `Warning`): `#96580A` di atas `#FCF0DC`
  - Kritis (`Invalid` / `Expired`): `#BB3434` di atas `#FDECEB`

## 3. Tipografi, Radius & Motion
- Angka KPI, jam kerja (HM), dan tanggal (`DD/MM/YYYY`) memakai `font-variant-numeric: tabular-nums`.
- Radius: kartu/drawer `14px`, input/tombol `9px`, badge/pill `9999px`.
- Transisi ringan `150–200ms cubic-bezier(.22, 1, .36, 1)` dengan `@media (prefers-reduced-motion: reduce)` dan `focus-visible` ring `#1B2552`.

## 4. Pola Layout Inti (`/auto-ticket`)
- **Desktop (`1280px–1440px`):** Header status sesi → 4 KPI filter interaktif → Segmented control + Modern `DD/MM/YYYY` Date Picker → Tabel scannable → Slide-Over Detail & Edit Drawer (`480px`) + Floating Selection Dock.
- **Mobile (`~390px`):** Card list tap-friendly dengan target sentuh ≥ `44×44px`, Bottom Sheet drawer (`88vh`), dan dock aksi di atas bottom nav (`safe-area-inset-bottom`).
