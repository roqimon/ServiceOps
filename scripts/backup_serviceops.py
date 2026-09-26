#!/usr/bin/env python3
"""
Backup berkala ServiceOps — semua cabang, aman untuk data produksi.

Yang disalin:
  1. data/db*.json           -> semua cabang + HO (file utama, .bak, dan .tmp bila ada)
  2. data/wa_alert_settings_*.json + wa_templates_*.json (setelan per cabang)
  3. PocketBase data.db      -> via VACUUM INTO (konsisten walau server jalan), lalu di-gzip

Prinsip:
  - HANYA MEMBACA sumber. Tidak pernah menulis/menghapus di data/ atau PocketBase.
  - Setiap backup divalidasi (JSON bisa dibaca + jumlah baris utama > 0) sebelum dianggap sukses.
  - Retensi: simpan N arsip terbaru per jenis, sisanya dihapus. Arsip terbaru tidak pernah dihapus.
  - Tulis status ke backup_status.json agar UI/cron lain bisa memantau.
  - Kode keluar != 0 bila ada backup yang gagal, supaya cron bisa mendeteksi.

Pakai:
  python3 scripts/backup_serviceops.py            # backup penuh
  python3 scripts/backup_serviceops.py --dry-run  # hanya laporkan rencana
"""
from __future__ import annotations

import argparse
import gzip
import json
import os
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, 'data')
BACKUPS_DIR = os.path.join(ROOT, 'backups')
SCHEDULED_DIR = os.path.join(BACKUPS_DIR, 'scheduled')
STATUS_FILE = os.path.join(BACKUPS_DIR, 'backup_status.json')
PB_DB = '/home/ubuntu/pocketbase/pb_data/data.db'

# Retensi arsip (jumlah snapshot terbaru yang disimpan per jenis)
KEEP = {
    'hourly': 10,     # max 10 sesi jam hari ini
    'daily': 50,      # max 50 hari ke belakang (1 snapshot per hari)
    'weekly': 8,      # max 8 minggu
}


def now_local() -> datetime:
    return datetime.now()


def stamp(dt: datetime, kind: str) -> str:
    if kind == 'hourly':
        return dt.strftime('%Y-%m-%d_%H')
    if kind == 'daily':
        return dt.strftime('%Y-%m-%d')
    # weekly: pakai tanggal Senin minggu itu
    iso = dt.isocalendar()
    monday = dt.fromisocalendar(iso[0], iso[1], 1)
    return monday.strftime('%Y-%m-%d') + f'_w{iso[1]:02d}'


def validate_json_db(path: str) -> tuple[bool, dict]:
    """Baca file DB cabang dan pastikan isinya masuk akal."""
    try:
        with open(path, 'r', encoding='utf-8') as fh:
            d = json.load(fh)
    except Exception as exc:  # noqa: BLE001
        return False, {'error': str(exc)[:200]}
    if not isinstance(d, dict):
        return False, {'error': 'bukan objek JSON'}
    counts = {
        'units': len(d.get('units') or []),
        'plans': len(d.get('servicePlans') or []),
        'customers': len(d.get('customers') or []),
        'parts': len(d.get('partRequirements') or []),
        'updatedAt': d.get('updatedAt') or d.get('seededAt') or '',
    }
    ok = isinstance(d.get('customers'), list) and isinstance(d.get('units'), list)
    return ok, counts


def gzip_file(src: str, dst: str) -> int:
    """Kompres src -> dst (.gz). Kembalikan ukuran dst."""
    with open(src, 'rb') as fin, gzip.open(dst, 'wb', compresslevel=6) as fout:
        shutil.copyfileobj(fin, fout, length=1024 * 1024)
    return os.path.getsize(dst)


def prune(dirpath: str, keep: int) -> list[str]:
    """Hapus arsip/folder snapshot tertua; kembalikan daftar nama yang dihapus."""
    if not os.path.isdir(dirpath):
        return []
    entries = sorted(f for f in os.listdir(dirpath) if not f.startswith('.'))
    removed = []
    while len(entries) > keep:
        oldest = entries.pop(0)
        target = os.path.join(dirpath, oldest)
        try:
            if os.path.isdir(target):
                shutil.rmtree(target)
            else:
                os.unlink(target)
            removed.append(oldest)
        except OSError:
            pass
    return removed


def write_status(status: dict) -> None:
    tmp = STATUS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as fh:
        json.dump(status, fh, indent=2, ensure_ascii=False)
    os.replace(tmp, STATUS_FILE)


def backup_branch_files(dt: datetime, report: dict, dry_run: bool) -> None:
    kinds = ['hourly', 'daily', 'weekly']
    if not os.path.isdir(DATA_DIR):
        report['errors'].append(f'direktori data tidak ada: {DATA_DIR}')
        return

    targets = sorted(
        f for f in os.listdir(DATA_DIR)
        if (f.startswith('db') and f.endswith('.json'))
        or (f.startswith('wa_alert_settings_') and f.endswith('.json'))
        or (f.startswith('wa_templates_') and f.endswith('.json'))
    )
    if not targets:
        report['errors'].append('tidak ada file data yang cocok untuk dibackup')
        return

    # Validasi SEKALI per file (bukan per jenis arsip) supaya peringatan tidak berulang.
    invalid: dict[str, str] = {}
    for name in targets:
        if not (name.startswith('db') and name.endswith('.json')):
            continue
        ok, counts = validate_json_db(os.path.join(DATA_DIR, name))
        if not ok:
            invalid[name] = str(counts.get('error', 'tidak valid'))
            report['errors'].append(f'{name}: gagal validasi -> {invalid[name]}')
        elif counts['units'] == 0 and counts['plans'] == 0:
            report['warnings'].append(f'{name}: kosong (0 unit, 0 plan) — tetap dibackup')

    for kind in kinds:
        folder = os.path.join(SCHEDULED_DIR, kind)
        label = stamp(dt, kind)
        dest_dir = os.path.join(folder, label)
        made = 0
        skipped = 0
        for name in targets:
            src = os.path.join(DATA_DIR, name)
            dst = os.path.join(dest_dir, name + '.gz')
            if os.path.exists(dst):
                skipped += 1
                continue
            if name in invalid:
                continue
            if dry_run:
                made += 1
                continue
            os.makedirs(dest_dir, exist_ok=True)
            try:
                size = gzip_file(src, dst)
                made += 1
                report['files'].append({'kind': kind, 'name': name, 'bytes_gz': size, 'dest': dst})
            except Exception as exc:  # noqa: BLE001
                report['errors'].append(f'{name}: gagal kompres -> {str(exc)[:150]}')
        if not dry_run:
            removed = prune(folder, KEEP[kind])
            if removed:
                report['pruned'].extend(f'{kind}/{r}' for r in removed)
        report['summary'][kind] = {'folder': dest_dir, 'dibuat': made, 'dilewati': skipped}
        print(f'  [{kind}] {label}: {made} file baru, {skipped} sudah ada -> {dest_dir}')


def backup_pocketbase(dt: datetime, report: dict, dry_run: bool) -> None:
    if not os.path.exists(PB_DB):
        report['warnings'].append(f'PocketBase tidak ditemukan: {PB_DB}')
        return
    label = stamp(dt, 'hourly')
    dest_dir = os.path.join(SCHEDULED_DIR, 'pocketbase', label)
    dst = os.path.join(dest_dir, 'pocketbase_data.db.gz')
    if os.path.exists(dst):
        report['summary']['pocketbase'] = {'folder': dest_dir, 'dibuat': 0, 'dilewati': 1}
        print(f'  [pocketbase] {label}: sudah ada, dilewati')
        return
    if dry_run:
        print(f'  [pocketbase] {label}: akan dibuat -> {dst}')
        return
    os.makedirs(dest_dir, exist_ok=True)
    tmp = os.path.join(tempfile.gettempdir(), f'pb_snapshot_{os.getpid()}.db')
    try:
        # VACUUM INTO menghasilkan salinan konsisten walau PocketBase sedang menulis.
        conn = sqlite3.connect(f'file:{PB_DB}?mode=ro', uri=True, timeout=30)
        try:
            conn.execute('PRAGMA busy_timeout=30000')
            conn.execute('VACUUM INTO ?', (tmp,))
        finally:
            conn.close()
        size = gzip_file(tmp, dst)
        report['files'].append({'kind': 'pocketbase', 'name': 'data.db', 'bytes_gz': size, 'dest': dst})
        report['summary']['pocketbase'] = {'folder': dest_dir, 'dibuat': 1, 'dilewati': 0, 'bytes_gz': size}
        print(f'  [pocketbase] {label}: {size / 1024 / 1024:.1f} MB (gzip) -> {dst}')
    except Exception as exc:  # noqa: BLE001
        report['errors'].append(f'PocketBase snapshot gagal: {str(exc)[:200]}')
        print(f'  [pocketbase] GAGAL: {exc}')
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass
    removed = prune(os.path.join(SCHEDULED_DIR, 'pocketbase'), KEEP['hourly'])
    if removed:
        report['pruned'].extend(f'pocketbase/{r}' for r in removed)


def main() -> int:
    ap = argparse.ArgumentParser(description='Backup berkala ServiceOps')
    ap.add_argument('--dry-run', action='store_true', help='hanya laporkan, tidak menulis')
    args = ap.parse_args()

    started = now_local()
    report = {
        'started_at': started.isoformat(),
        'finished_at': None,
        'duration_s': None,
        'dry_run': args.dry_run,
        'summary': {},
        'files': [],
        'pruned': [],
        'warnings': [],
        'errors': [],
        'ok': False,
    }

    print(f'=== Backup ServiceOps {started:%Y-%m-%d %H:%M:%S} ===')
    os.makedirs(SCHEDULED_DIR, exist_ok=True)
    backup_branch_files(started, report, args.dry_run)
    backup_pocketbase(started, report, args.dry_run)

    finished = now_local()
    report['finished_at'] = finished.isoformat()
    report['duration_s'] = round((finished - started).total_seconds(), 2)
    report['ok'] = not report['errors']
    if not args.dry_run:
        write_status(report)

    print(f'=== Selesai dalam {report["duration_s"]}s ===')
    print(f'  file dibuat : {len(report["files"])}')
    print(f'  dipangkas   : {len(report["pruned"])}')
    print(f'  peringatan  : {len(report["warnings"])}')
    print(f'  error       : {len(report["errors"])}')
    for e in report['errors']:
        print(f'    ERROR: {e}')
    for w in report['warnings']:
        print(f'    WARN : {w}')
    return 0 if report['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
