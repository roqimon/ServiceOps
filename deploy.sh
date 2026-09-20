#!/bin/bash
set -e

cd /home/ubuntu/ServiceOps

echo "========================================="
echo " ServiceOps Deployment Script (DATA-SAFE)"
echo "========================================="

echo "==> 0. BACKUP data/ SEBELUM git reset (WAJIB)..."
BACKUP_DIR="backups/pre_deploy_$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR"
if ls data/*.json >/dev/null 2>&1; then
  cp -a data/*.json "$BACKUP_DIR/"
  echo "    backup -> $BACKUP_DIR ($(ls data/*.json | wc -l) file)"
else
  echo "    (tidak ada file data/*.json untuk di-backup)"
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