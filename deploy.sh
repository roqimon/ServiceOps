#!/bin/bash
set -e

cd /home/ubuntu/ServiceOps

echo "========================================="
echo " ServiceOps Deployment Script (DATA-SAFE)"
echo "========================================="

# Verifikasi Node.js >= 24 untuk node:sqlite native support
NODE_MAJOR=$(node -v | cut -d'.' -f1 | tr -d 'v')
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "❌ ERROR: ServiceOps membutuhkan Node.js versi 24 atau lebih baru (terdeteksi: $(node -v))."
  echo "   Silakan upgrade Node.js via nvm / apt sebelum melanjutkan."
  exit 1
fi
echo "==> Verifikasi Lingkungan: Node.js $(node -v) (OK)"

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
git fetch origin main

echo "==> 2. Menyelaraskan repository dengan origin/main (TANPA menimpa data/)..."
git checkout origin/main -- . ':(exclude)data' 2>/dev/null || git reset --hard origin/main
git reset -q origin/main -- . ':(exclude)data' 2>/dev/null || true
git clean -fdq -- ':(exclude)data' ':(exclude)*.pb_app_cred' 2>/dev/null || true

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