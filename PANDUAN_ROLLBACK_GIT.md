# PANDUAN PENGGUNAAN GIT & CARA ROLLBACK (PENGAMAN KODE)
**Aplikasi: ServiceOps (http://127.0.0.1:5174/)**

Aplikasi ServiceOps sekarang sudah terhubung dengan Git lokal dan GitHub (`roqimon/ServiceOps`).
Jika terjadi masalah (bug, error setelah edit kode, atau tampilan rusak), Anda bisa dengan mudah mengembalikan kode ke versi sebelumnya yang stabil ("rolling/rollback").

---

## 1. CARA MELIHAT RIWAYAT VERSI (COMMIT)
Buka terminal (PowerShell / Command Prompt) di folder `D:\Apps\ServiceOps`, lalu ketik:
```bash
git log --oneline
```
Anda akan melihat daftar versi yang pernah disimpan, contoh:
```text
a1b2c3d (HEAD -> main, origin/main) feat: update tampilan kalender
8f9e0a1 feat: perbaikan logika sparepart
7d6c5b4 feat: initial commit ServiceOps with full offline database and WA bot
```
Setiap baris memiliki kode unik 7 karakter (misalnya `8f9e0a1`) yang disebut **Commit Hash**.

---

## 2. CARA MEMBATALKAN EDIT YANG BELUM DI-COMMIT
Jika Anda baru saja mengubah file kode dan aplikasi menjadi error, tetapi Anda belum melakukan commit:
```bash
git restore .
```
Semua file yang baru saja diedit akan otomatis kembali ke kondisi terakhir yang tersimpan rapi.

---

## 3. CARA KEMBALI KE VERSI LAMA (ROLLBACK / ROLLING)

### Pilihan A: Mengembalikan Kode ke Versi Tertentu Secara Bersih (Revert) - Direkomendasikan
Jika ingin membatalkan perubahan dari commit terakhir secara aman tanpa menghapus riwayat:
```bash
git revert HEAD --no-edit
git push origin main
```

### Pilihan B: Memutar Balik Kode ke Versi Masa Lalu (Reset Hard)
Jika ingin membuang semua perubahan baru dan kembali persis ke commit tertentu:
```bash
# Ganti <commit-id> dengan ID commit yang stabil, misal: 7d6c5b4
git reset --hard <commit-id>
```
*Catatan: File database aktif Anda (`data/db.json`) dan sesi WhatsApp aman karena sudah diproteksi di `.gitignore` dan tidak akan terhapus oleh perintah reset.*

---

## 4. CARA MENYIMPAN VERSI BARU (COMMIT & BACKUP KE GITHUB)
Setiap kali Anda atau asisten selesai melakukan penambahan fitur atau perbaikan penting:
```bash
# 1. Tandai semua perubahan file kode
git add .

# 2. Simpan dengan pesan penjelasan
git commit -m "feat: penjelasan perubahan yang dilakukan"

# 3. Unggah ke GitHub agar tersimpan di cloud
git push origin main
```

---

## 5. REPOSITORI GITHUB
Repositori online Anda tersimpan secara aman & privat di:
👉 **https://github.com/roqimon/ServiceOps**
