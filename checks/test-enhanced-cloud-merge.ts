import { mergeBranchData } from '../src/cloudMerge'

console.log('Testing Enhanced Cloud Merge...');

// Test 1: Deduplication of Units with different IDs but same Serial Number
const cloudWithOldId = {
  units: [
    { id: 'u-old-1', serial: 'SN-001', model: 'FD100', customerId: 'c-old-1', hm: 100, updatedAt: '2026-09-17' },
    { id: 'u-old-2', serial: 'SN-002', model: 'FD150', customerId: 'c-old-2', hm: 200, updatedAt: '2026-09-17' }
  ],
  customers: [
    { id: 'c-old-1', name: 'PT PAMA', phone: '081111' },
    { id: 'c-old-2', name: 'PT INDOFOOD', phone: '082222' }
  ],
  servicePlans: [
    { id: 'p-old-1', unitId: 'u-old-1', serial: 'SN-001', job: 'PS1', plannedDate: '2026-10-01', status: 'planned' }
  ]
};

const localWithNewId = {
  units: [
    { id: 'u-new-1', serial: 'SN-001', model: 'FD100', customerId: 'c-new-1', hm: 150, updatedAt: '2026-09-20' }
  ],
  customers: [
    { id: 'c-new-1', name: 'PT PAMA', phone: '081111' }
  ],
  servicePlans: [
    { id: 'p-new-1', unitId: 'u-new-1', serial: 'SN-001', job: 'PS1', plannedDate: '2026-10-01', status: 'planned' }
  ]
};

const res = mergeBranchData(cloudWithOldId, localWithNewId);

console.log('Merged units count:', res.merged.units.length);
console.log('Merged customers count:', res.merged.customers.length);
console.log('Merged plans count:', res.merged.servicePlans.length);

if (res.merged.units.length === 2) {
  console.log('PASS: SN-001 was NOT duplicated! SN-002 from cloud was safely preserved.');
} else {
  console.error('FAIL: Expected 2 units, got', res.merged.units.length);
}

if (res.merged.customers.length === 2) {
  console.log('PASS: Customer PT PAMA was NOT duplicated! PT INDOFOOD was preserved.');
} else {
  console.error('FAIL: Expected 2 customers, got', res.merged.customers.length);
}

if (res.merged.servicePlans.length === 1) {
  console.log('PASS: Plan for SN-001 PS1 2026-10-01 was NOT duplicated!');
} else {
  console.error('FAIL: Expected 1 plan, got', res.merged.servicePlans.length);
}
