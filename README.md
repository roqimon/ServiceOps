# Plan — Service Planning

Prototype frontend (localStorage) sesuai PRD. Data satu sumber untuk semua menu; tidak ada backend.
Panel service unit berdasarkan tanggal delivery, update pekerjaan terakhir, dan/atau HM — terhubung ke kebutuhan spare part, customer, unit, mekanik, calendar, serta MOM.

## Menjalankan

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # produksi ke dist/
npm run check      # business-rule sanity test (horizon, aggregation, seed)
```

## Menu (sesuai Information Architecture)

| Menu | Fungsi |
|---|---|
| Dashboard | Service rate %, unit service, horizon (overdue/w1-4/later), part readiness, MOM action items |
| Plan Service | FGC + Periodical Service, filter horizon & basis (delivery/last/hm), override lapangan |
| Calendar | Visual event dari Plan Service; klik event = popup edit yang sama |
| Spare Parts | Kebutuhan part dari plan: per pekerjaan/minggu/bulan; aggregate material; Copy TSV / XLSX |
| MOM | Meeting berkesinambungan + action items (add/hide/delete/PIC/due/status) |
| Master Data | Units, Mechanics, Customers, Materials, Service Matrix |
| Reports | KPI: Service Rate, Overdue, Part Readiness, Open MOM Actions |

## Demo date (simulasi tanggal)

Sidebar menyediakan kontrol **Demo date** (‹ input ›):

- Semua tanggal seed & perhitungan horizon mengikuti tanggal tersebut — bergeser mulus saat tanggal diubah (data otomatis di-reseed relatif tanggal baru).
- Tombol ↺ mengembalikan ke tanggal sistem (hari ini).

## Business Rules (default → override)

- **FGC** = +7 hari dari Delivery
- **PS1** = +1 bulan setelah FGC
- **PS2** = +3 bulan setelah PS1
- **PS3** = +6 bulan setelah PS2
- **HM-based** mengambil interval dari Service Matrix per product family
  (Kubota 50/200/400…, Komatsu Genset 250/500/750…, Forklift 200/600/1200…, Towerlamp Initial/50/250/500)

Semua nilai bisa di-override manual; alasan override dicatat di `overrideNote`.

## Horizon

`overdue < hari ini` → `minggu ini (hari ini..+6)` → `minggu 2` → `minggu 3` → `minggu 4` → `bulan depan+`.
Rujukan minggu = `startOfWeek(hari ini)` (Senin), konsisten antara Dashboard/Plans/Calendar/Parts.

## Arsitektur (prototype)

```
src/
  types.ts        entity model
  db.ts           satu store localStorage + CRC (corrupt → reseed), subscribe/upsert/remove
  demo.ts         demo date override + subscriber (reseed otomatis saat tanggal digeser)
  seed.ts         data demo deterministik (PRNG fixed-seed) relatif terhadap demo date
  rules.ts        bisnis: template schedule, horizon, stats, aggregation
  dates.ts        util tanggal (date-only, tanpa timezone)
  export.ts       toast + TSV/XLSX (xlsx load lazy di blok dynamic import)
  selectors.ts    lookup id → label
  theme.tsx       light (default) / dark
  pages/*         Dashboard, Plans(+modal), Calendar, Parts, Mom, Master, Reports
  ui/*            Modal, Field, Badge, Toasts, Icons (SVG inline)
  checks/         business-rule sanity (npm run check)
```

## Ke production (PRD section 14)

Backend API + DB · Auth & role · Audit trail · Multi-user real-time sync · SAP integration (update supply/ETA) · Import/export Excel · Ganti storage `db.ts` ke API (sengaja terisolasi).

## Ponytail: shortcut yang sengaja diambil

- `ponytail:seed-anchor` — tanggal seed relatif `demoToday()` (bergeser mengikuti demo date); anchor tetap (mis. fixed date) bisa ditambahkan bila butuh repro deterministik lintas tanggal.
- `ponytail:hm-forecast` — planned date untuk basis HM tidak di-estimate dari rate pertumbuhan HM (diset manual). Tambah inferensi bila perlu.
- `ponytail:xlsx-audit` — dep `xlsx` (0.18.5) punya advisory high (prototype pollution di parser). Dipakai **write-only** (export), tidak pernah `read` dari file user → risk minim untuk prototype lokal. Bila mau audit bersih: ganti ke SheetJS CDN 0.20.x — satu perubahan di `export.ts`.
- `ponytail:localstorage-reset` — bila seed berubah tapi schema/CRC sama, browser lama tidak auto-reset. Pakai tombol "↺ Reset demo data" di sidebar.
- `ponytail:no-backend` — scope full stack diturunkan ke frontend prototype per PRD (keputusan user). `db.ts` terisolasi agar mudah diswap ke API nanti.