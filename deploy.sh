#!/bin/bash
set -e

# Pindah ke direktori ServiceOps
cd /home/ubuntu/ServiceOps

echo "========================================="
echo " 🚀 ServiceOps Deployment Script"
echo "========================================="

echo "==> 1. Mengambil update terbaru dari GitHub..."
git fetch origin main

echo "==> 2. Menyelaraskan repository dengan origin/main..."
git reset --hard origin/main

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
echo "========================================="
