# Two-Way WhatsApp Bot (Update HM & Lapor Servis) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Membangun bot WhatsApp interaktif dua arah (Two-Way Bot) pada server VPS ServiceOps menggunakan Baileys socket yang memungkinkan mekanik di lapangan memperbarui HM alat berat (`A0816 200`) dan menandai jadwal servis selesai (`PS2 A0816 200`) langsung via WhatsApp.

**Architecture:** Modul terisolasi di sisi server Node.js: `waCommandParser` (ekstraksi perintah & suffix matching), `waAuthService` (verifikasi nomor WA mekanik), dan `waDbService` (pembaruan atomic disk `data/db_<BRANCH>.json`), dihubungkan ke event `messages.upsert` pada `server/waBotService.ts`.

**Tech Stack:** Node.js, TypeScript, `@whiskeysockets/baileys`, Node.js FS (atomic disk write), Vitest/Node test runner.

**Spec:** [spec_two_way_wa_bot.md](file:///C:/Users/Workplus/.gemini/antigravity/brain/12190f1e-7632-4fb2-80a1-94b59b8ea1d0/spec_two_way_wa_bot.md)

## Global Constraints
- Bahasa balasan bot: Bahasa Indonesia profesional, ringkas, dan jelas dengan format WhatsApp (*bold*, emoji).
- Data Safety: Operasi tulis disk WAJIB menyertakan pre-write backup ke `backups/` agar tidak merusak database cabang (`data/db_<BRANCH>.json`).
- Minimal 4 karakter untuk pencocokan akhiran nomor seri (suffix match).
- Suffix collision (>1 unit dengan akhiran sama) WAJIB ditangani tanpa menebak, dengan membalas opsi unit yang cocok.

## Review Focus
1. **Nomor tidak terdaftar**: Nomor asing yang mengirim pesan harus ditolak dengan santun tanpa memproses database.
2. **Tabrakan akhiran (Suffix Collision)**: Kasus seperti `00001` (yang dimiliki 3 unit berbeda di PLB) harus memicu balasan klarifikasi model.
3. **Format HM lebih kecil**: Peringatan jika mekanik salah ketik angka HM yang lebih kecil dari HM tercatat sebelumnya.
4. **Variasi Job Servis**: `PS 2`, `PS2`, `PS-2`, `PS250`, `FGC` harus dapat dicocokkan ke nama job yang ada di ServicePlan.
5. **Format pesan bebas/bukan perintah**: Chat acak/salam tidak boleh menyebabkan error sistem dan dijawab dengan panduan singkat `!help`.

---

### Task 1: Message Parser & Smart Suffix Matcher (`server/waCommandParser.ts`)

**Files:**
- Create: `server/waCommandParser.ts`
- Test: `tests/waCommandParser.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface ParsedCommand {
    type: 'UPDATE_HM' | 'SERVICE_DONE' | 'HELP' | 'UNKNOWN'
    job?: string
    serialCandidate?: string
    hm?: number
    rawText: string
  }
  export function parseWaMessage(text: string): ParsedCommand
  export function matchUnitBySerialOrSuffix(
    units: Array<{ id: string; serial: string; model: string; customerId: string }>,
    candidate: string
  ): {
    status: 'EXACT' | 'SUFFIX_UNIQUE' | 'COLLISION' | 'NOT_FOUND'
    matchedUnit?: any
    collidedUnits?: any[]
  }
  ```

- [ ] **Step 1: Write the failing test**
  Buat file `tests/waCommandParser.test.ts` yang menguji:
  - Parsing `A0816 200` -> `type: 'UPDATE_HM'`, `serialCandidate: 'A0816'`, `hm: 200`
  - Parsing `HM 12345 1450` -> `type: 'UPDATE_HM'`, `serialCandidate: '12345'`, `hm: 1450`
  - Parsing `PS2 A0816 200` -> `type: 'SERVICE_DONE'`, `job: 'PS2'`, `serialCandidate: 'A0816'`, `hm: 200`
  - Parsing `PS 500 C1023 500` -> `type: 'SERVICE_DONE'`, `job: 'PS500'`, `serialCandidate: 'C1023'`, `hm: 500`
  - Suffix matching unik (`A0816` vs `KBUMAEDRHT8BA0816`) -> status `SUFFIX_UNIQUE`
  - Suffix collision (`00001` dengan 2 unit berakhiran 00001) -> status `COLLISION`

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx tsx tests/waCommandParser.test.ts`
  Expected: FAIL (file `server/waCommandParser.ts` belum ada).

- [ ] **Step 3: Write implementation**
  Buat `server/waCommandParser.ts` dengan regex fleksibel untuk:
  - Deteksi job pattern (`^(PS\s*\d+|PS\s*\d{3,4}|FGC|INSPEKSI|BACKLOG|PM)\b`)
  - Deteksi HM pattern (`\b(?:HM\s*)?(\d{1,6})\b`)
  - Deteksi serial candidate (alfanumerik 4–25 karakter)
  - Logika matching: exact match diprioritaskan, jika tidak ada cari suffix $\ge 4$ char.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx tsx tests/waCommandParser.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**
  ```bash
  git add server/waCommandParser.ts tests/waCommandParser.test.ts
  git commit -m "feat(wa-bot): add waCommandParser with smart suffix matching and job detection"
  ```

---

### Task 2: Authorization & Whitelist Guard (`server/waAuthService.ts`)

**Files:**
- Create: `server/waAuthService.ts`
- Test: `tests/waAuthService.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface AuthResult {
    isAuthorized: boolean
    mechanicName?: string
    role?: 'mechanic' | 'admin' | 'user'
  }
  export function checkWaSenderAuth(
    senderJid: string,
    mechanics: Array<{ id: string; name: string; phone?: string }>,
    alertRecipients?: Array<{ phone: string; name?: string }>
  ): AuthResult
  export function normalizePhone(rawPhone?: string): string
  ```

- [ ] **Step 1: Write the failing test**
  Buat file `tests/waAuthService.test.ts` yang menguji:
  - Normalisasi nomor: `628123456789@s.whatsapp.net` -> `08123456789` / `628123456789`
  - Cocok dengan mekanik yang memiliki nomor berawalan `08`, `+628`, atau `628`
  - Menolak nomor asing yang tidak terdaftar.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx tsx tests/waAuthService.test.ts`
  Expected: FAIL

- [ ] **Step 3: Write implementation**
  Implementasikan normalisasi nomor telepon dan pencocokan terhadap daftar mekanik & admin.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx tsx tests/waAuthService.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**
  ```bash
  git add server/waAuthService.ts tests/waAuthService.test.ts
  git commit -m "feat(wa-bot): add waAuthService for mechanic whitelist authorization"
  ```

---

### Task 3: Data Safety & Database Service (`server/waDbService.ts`)

**Files:**
- Create: `server/waDbService.ts`
- Test: `tests/waDbService.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface UpdateHmResult {
    success: boolean
    oldHm: number
    newHm: number
    unit: any
    customerName?: string
    completedPlan?: any
    warning?: string
    error?: string
  }
  export function executeWaUpdate(options: {
    branchCode: string
    unitId: string
    newHm: number
    jobName?: string
    reporterName: string
    forceSmallerHm?: boolean
  }): Promise<UpdateHmResult>
  ```

- [ ] **Step 1: Write the failing test**
  Buat test `tests/waDbService.test.ts` menggunakan dummy mock database:
  - Update HM unit berhasil mengubah `unit.hm` dan `unit.hmUpdatedAt`.
  - Jika ada `jobName` (misal `PS2`), mencari plan yang cocok dan mengubah status menjadi `done`.
  - Validasi jika `newHm < oldHm` menghasilkan warning jika tidak di-force.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx tsx tests/waDbService.test.ts`
  Expected: FAIL

- [ ] **Step 3: Write implementation**
  Implementasikan pembacaan aman `data/db_<BRANCH>.json`, backup file sebelum ditimpa, pembaruan record unit dan plan, dan penulisan atomic.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx tsx tests/waDbService.test.ts`
  Expected: PASS

- [ ] **Step 5: Commit**
  ```bash
  git add server/waDbService.ts tests/waDbService.test.ts
  git commit -m "feat(wa-bot): add waDbService for safe unit HM and plan done updates"
  ```

---

### Task 4: Integrate Message Handler with Baileys in `server/waBotService.ts`

**Files:**
- Modify: `server/waBotService.ts`
- Test: `tests/waIntegration.test.ts`

**Interfaces:**
- Consumes: `parseWaMessage`, `matchUnitBySerialOrSuffix`, `checkWaSenderAuth`, `executeWaUpdate`

- [ ] **Step 1: Write integration test simulation**
  Buat script `tests/waIntegration.test.ts` yang mensimulasikan pesan masuk `messages.upsert` dan memverifikasi balasan teks yang dihasilkan formatnya rapi dan sesuai.

- [ ] **Step 2: Connect event listener in `server/waBotService.ts`**
  Pada `server/waBotService.ts`:
  - Impor modul `waCommandParser`, `waAuthService`, dan `waDbService`.
  - Daftarkan event listener `sess.sock.ev.on('messages.upsert', ...)` saat koneksi aktif.
  - Tangani:
    - Autentikasi pengirim.
    - Parsing perintah (Format A, Format B, Help, Collision).
    - Eksekusi database.
    - Kirim pesan balasan via `sock.sendMessage(senderJid, { text: responseText })`.

- [ ] **Step 3: Run integration test**
  Run: `npx tsx tests/waIntegration.test.ts`
  Expected: PASS

- [ ] **Step 4: Run full project build**
  Run: `npm run build`
  Expected: Sukses 100% tanpa error TypeScript.

- [ ] **Step 5: Commit**
  ```bash
  git add server/waBotService.ts tests/waIntegration.test.ts
  git commit -m "feat(wa-bot): wire up interactive two-way messages.upsert in waBotService"
  ```

---

### Task 5: Production Deployment & Live Verification on VPS

**Files:**
- Execute: `git push origin main`, `ssh bpservice "cd /home/ubuntu/ServiceOps && bash deploy.sh"`

- [ ] **Step 1: Push commits to GitHub**
  `git push origin main`

- [ ] **Step 2: Deploy to VPS**
  Jalankan `bash deploy.sh` di VPS via SSH.

- [ ] **Step 3: Live Verification**
  - Cek log PM2 di VPS: `pm2 logs serviceops --lines 50`.
  - Pastikan listener Baileys `messages.upsert` terpasang tanpa crash.
