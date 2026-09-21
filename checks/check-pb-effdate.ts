import fs from 'fs';
import { effDate } from '../src/rules';

const cred = JSON.parse(fs.readFileSync('D:/Apps/ServiceOps/.pb_app_cred', 'utf8'));

async function checkEffDate() {
  const authRes = await fetch('https://bpservice.biz.id/pb/api/collections/users/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cred)
  });
  const token = (await authRes.json()).token;

  const recRes = await fetch('https://bpservice.biz.id/pb/api/collections/branch_databases/records?filter=(branch_code="PLB")', {
    headers: { 'Authorization': token }
  });
  const plbItem = (await recRes.json()).items[0];
  const db = typeof plbItem.data === 'string' ? JSON.parse(plbItem.data) : plbItem.data;

  const today = '2026-09-21';
  const targetYearPrefix = '2026';

  const timeframePlans = db.servicePlans.filter((p: any) => {
    const d = effDate(db, p, today);
    return d && d.startsWith(targetYearPrefix);
  });

  console.log('timeframePlans length with effDate for 2026:', timeframePlans.length);

  // Check which plans had plannedDate in 2026 but effDate NOT in 2026
  const shiftedOut = db.servicePlans.filter((p: any) => {
    const orig = (p.plannedDate || '').startsWith('2026');
    const eff = effDate(db, p, today).startsWith('2026');
    return orig && !eff;
  });
  console.log('Shifted out of 2026 count:', shiftedOut.length);
  for (const p of shiftedOut) {
    console.log('  Shifted out:', p.id, p.serial, p.job, p.plannedDate, '-> effDate:', effDate(db, p, today));
  }

  // Check which plans had plannedDate NOT in 2026 but effDate in 2026
  const shiftedIn = db.servicePlans.filter((p: any) => {
    const orig = (p.plannedDate || '').startsWith('2026');
    const eff = effDate(db, p, today).startsWith('2026');
    return !orig && eff;
  });
  console.log('Shifted in to 2026 count:', shiftedIn.length);
}

checkEffDate().catch(console.error);
