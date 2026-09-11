// Helper: kapitalisasi otomatis untuk input teks.
// Dipakai di handler onChange input agar nilai yang disimpan juga uppercase
// (CSS text-transform hanya mengubah tampilan, bukan nilai).
export function cap(v: string): string {
  return v.toUpperCase()
}