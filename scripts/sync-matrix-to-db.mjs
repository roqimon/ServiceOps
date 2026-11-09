
import fs from 'fs';

const seedContent = fs.readFileSync('src/seed-data.ts', 'utf8');
const lines = seedContent.split('\n');

const startIdx = lines.findIndex(l => l.includes('export const MATRIX_FAMILIES'));
let endIdx = lines.findIndex(l => l.includes('export const SEED_CUSTOMERS'));

console.log('startIdx:', startIdx, 'endIdx:', endIdx);
const rawSnippet = lines.slice(startIdx, endIdx).join('\n');
const equalsIdx = rawSnippet.indexOf('=');
const rawArrayStr = rawSnippet.substring(equalsIdx + 1).trim().replace(/;$/, '');
const matrixFamilies = JSON.parse(rawArrayStr);

console.log('Extracted families:', matrixFamilies.length);
const dbRaw = fs.readFileSync('data/db.json', 'utf8');
const db = JSON.parse(dbRaw);

const newServiceMatrix = matrixFamilies.map((fam, idx) => ({
  id: `smf_${idx + 1}`,
  productFamily: fam.family,
  intervals: fam.intervals,
  months: fam.months || [],
  serviceLabels: fam.labels || [],
  rows: fam.rows.map((r, rIdx) => ({
    id: `mxr_${idx + 1}_${rIdx + 1}`,
    unitModel: r.unitModel,
    material: r.material,
    description: r.description,
    qty: r.qty,
    uom: r.uom || 'PC',
    intervals: r.intervals || [],
    support: r.support,
    remarks: r.remarks,
    itc: r.itc
  }))
}));

const existingRental = db.serviceMatrix?.find(f => f.productFamily === 'Rental Fleet');
if (existingRental) {
  newServiceMatrix.push(existingRental);
}

db.serviceMatrix = newServiceMatrix;
fs.writeFileSync('data/db.json', JSON.stringify(db, null, 2), 'utf8');
console.log('Successfully updated data/db.json with', newServiceMatrix.length, 'families and total rows:', newServiceMatrix.reduce((a, f) => a + f.rows.length, 0));
