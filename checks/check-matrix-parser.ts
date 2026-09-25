import { readFileSync } from 'node:fs'
import { parseMatrixWorkbook } from '../src/services/matrixExcelParser'

const filePath = 'D:/Bina Pertiwi/LLM/Data Tambahan/Revis_Matrix_Parts_Support_Periodical_Service_update26_05_2025.xlsx'
console.log('Testing parseMatrixWorkbook with:', filePath)

const fileBuffer = readFileSync(filePath)
const result = parseMatrixWorkbook(fileBuffer)

console.log('Parse success:', result.success)
console.log('Stats:', result.stats)

if (!result.success) {
  console.error('Errors:', result.errors)
  process.exit(1)
}

if (result.families.length !== 6) {
  console.error(`Expected 6 families, got ${result.families.length}`)
  process.exit(1)
}

console.log('Families found:')
for (const f of result.families) {
  const models = new Set(f.rows?.map((r) => r.unitModel))
  console.log(`- ${f.productFamily}: ${f.rows?.length} parts, ${models.size} models, intervals: [${f.intervals.join(', ')}]`)
  
  // Verify every row has an id and unitModel
  for (const r of f.rows || []) {
    if (!r.id || !r.material || !r.unitModel) {
      console.error('Row missing required field:', r)
      process.exit(1)
    }
  }
}

console.log('✅ All checks passed successfully!')
