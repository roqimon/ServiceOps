import fs from 'fs';
import { effDate } from '../src/rules';

const raw = JSON.parse(fs.readFileSync('D:/Apps/ServiceOps/backups/daily/ServiceOps_Daily_PLB_2026-09-21.json', 'utf8'));
const db = raw.db || raw;

const today = '2026-09-21';

console.log('Testing with real effDate from rules.ts:');

// Test timeframe = 'year' for 2026
const targetYearPrefix = '2026';
const yearPlans = db.servicePlans.filter((p: any) => {
  const d = effDate(db, p, today);
  return d && d.startsWith(targetYearPrefix);
});

console.log('Total Plan Periode for Year 2026 with effDate:', yearPlans.length);

const done2026 = yearPlans.filter((p: any) => p.status === 'done');
const overdue2026 = yearPlans.filter((p: any) => p.status !== 'done' && effDate(db, p, today) < today);
const terjadwal2026 = yearPlans.filter((p: any) => p.status !== 'done' && effDate(db, p, today) >= today);

console.log(`Year 2026: Total=${yearPlans.length}, Done=${done2026.length}, Overdue=${overdue2026.length}, Terjadwal=${terjadwal2026.length}`);

// Test timeframe = 'month'
for (let m = 1; m <= 12; m++) {
  const targetMonthPrefix = `2026-${String(m).padStart(2, '0')}`;
  const monthPlans = db.servicePlans.filter((p: any) => {
    const d = effDate(db, p, today);
    return d && d.startsWith(targetMonthPrefix);
  });
  if (monthPlans.length === 243) {
    console.log(`MATCH Month ${targetMonthPrefix}: ${monthPlans.length}`);
  }
}

// What if timeframe = 'year' for all years?
for (let y = 2020; y <= 2027; y++) {
  const yPrefix = String(y);
  const yPlans = db.servicePlans.filter((p: any) => {
    const d = effDate(db, p, today);
    return d && d.startsWith(yPrefix);
  });
  console.log(`Year ${y}: Total=${yPlans.length}, Done=${yPlans.filter((p:any)=>p.status==='done').length}`);
}
