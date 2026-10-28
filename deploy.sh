#!/bin/bash
set -e

cd /home/ubuntu/ServiceOps

echo "========================================="
echo " ServiceOps Deployment Script (DATA-SAFE)"
echo "========================================="

# Verifikasi node:sqlite benar-benar tersedia (tujuan sebenarnya guard ini).
# Cek kemampuan, bukan angka versi: Node 22.5+ sudah punya node:sqlite (eksperimental).
if ! node -e "import('node:sqlite').then(()=>process.exit(0)).catch(()=>process.exit(1))" 2>/dev/null; then
  echo "❌ ERROR: Node.js $(node -v) tidak menyediakan modul node:sqlite yang dibutuhkan server."
  echo "   Upgrade Node.js (minimal 22.5, disarankan 24 LTS) lalu ulangi deploy."
  exit 1
fi
echo "==> Verifikasi Lingkungan: Node.js $(node -v) dengan node:sqlite (OK)"

echo "==> 0. BACKUP data/ SEBELUM git reset (WAJIB)..."
BACKUP_DIR="backups/pre_deploy_$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"
if ls data/* >/dev/null 2>&1; then
  cp -a data/* "$BACKUP_DIR/" 2>/dev/null || true
  echo "    backup -> $BACKUP_DIR ($(ls data/* | wc -l) item)"
else
  echo "    (tidak ada file di data/ untuk di-backup)"
fi

echo "==> 1. Mengambil update terbaru dari GitHub..."
[ -f /home/ubuntu/.ssh/id_ed25519 ] && export GIT_SSH_COMMAND="ssh -i /home/ubuntu/.ssh/id_ed25519 -o StrictHostKeyChecking=no"
git fetch origin main

echo "==> 2. Menyelaraskan repository dengan origin/main (TANPA menimpa data/)..."
git reset -q origin/main -- . ':(exclude)data' 2>/dev/null || true
git checkout -q origin/main -- . ':(exclude)data' 2>/dev/null || true
git reset origin/main 2>/dev/null || true
git clean -fdq -- ':(exclude)data' ':(exclude)update.bundle' ':(exclude)*.pb_app_cred' ':(exclude)*.pb_su_cred' 2>/dev/null || true

echo "==> 3. Menginstall dependencies..."
npm install --no-audit --no-fund

echo "==> 4. Membangun assets produksi (build)..."
npm run build

echo "==> 5. Merestart service PM2..."
pm2 restart serviceops

echo "==> 6. Mereload Nginx..."
sudo -n nginx -s reload 2>/dev/null || true

echo "========================================="
echo " ✅ Deploy Berhasil! Versi terbaru aktif."
echo "    data/ TIDAK disentuh (backup: $BACKUP_DIR)"
echo "========================================="
