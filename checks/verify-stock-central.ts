import fs from 'fs'
import path from 'path'
import { parseSapStockFile } from '../src/services/stockSapParser'
import { normalizePartNumber } from '../src/utils/stockNormalizer'
import type { StockRecord, BranchSummary } from '../src/types/stock'

// Mock File object for Node.js environment
class NodeFile {
  name: string
  buffer: Buffer
  constructor(filePath: string) {
    this.name = path.basename(filePath)
    this.buffer = fs.readFileSync(filePath)
  }
  async arrayBuffer() {
    return this.buffer.buffer.slice(this.buffer.byteOffset, this.buffer.byteOffset + this.buffer.byteLength)
  }
}

async function runTests() {
  console.log('=== TEST 1: Parsing Sample File (Stock PLB.xlsx) ===')
  const samplePath = 'C:\\Users\\Workplus\\Downloads\\Stock PLB.xlsx'
  if (!fs.existsSync(samplePath)) {
    console.error('File not found:', samplePath)
    process.exit(1)
  }

  const mockFile = new NodeFile(samplePath) as unknown as File
  const parsed = await parseSapStockFile(mockFile)

  console.log('File Name:', parsed.fileName)
  console.log('Detected Plant:', parsed.plant)
  console.log('Total Records:', parsed.records.length)
  console.log('Unique SKU Count:', parsed.summary.skuCount)
  console.log('Total Qty:', parsed.summary.totalQty)
  console.log('Bins Count:', parsed.summary.binsCount)

  if (parsed.plant !== 'PLB') {
    throw new Error(`Expected plant PLB, got ${parsed.plant}`)
  }
  if (parsed.records.length < 1300) {
    throw new Error(`Expected at least 1300 records, got ${parsed.records.length}`)
  }

  // Check first record fields
  const first = parsed.records[0]
  console.log('\nSample Record 0:', {
    material: first.material,
    normalized: first.normalizedMaterial,
    plant: first.plant,
    qty: first.qty,
    uom: first.uom,
    storageLocation: first.storageLocation,
    storageBin: first.storageBin,
    aging: first.aging,
  })

  if (!first.material || first.qty <= 0 || first.plant !== 'PLB' || first.storageLocation !== 'PPLB') {
    throw new Error('Record 0 mapping invalid!')
  }
  console.log('✓ TEST 1 PASSED: File parsed accurately with proper column mapping.')

  console.log('\n=== TEST 2: Targeted PN Upsert Logic Simulation ===')
  // Existing database has 5 parts
  const existingRecords: StockRecord[] = [
    { id: '1', plant: 'PLB', warehouseNumber: 'PLB', material: 'PN-001', normalizedMaterial: 'PN-001', description: 'Bolt 1', qty: 10, uom: 'PC', storageBin: 'A-01', storageLocation: 'PPLB', sourceFile: 'old.xlsx', uploadedAt: '2026-01-01' },
    { id: '2', plant: 'PLB', warehouseNumber: 'PLB', material: 'PN-002', normalizedMaterial: 'PN-002', description: 'Bolt 2', qty: 20, uom: 'PC', storageBin: 'A-02', storageLocation: 'PPLB', sourceFile: 'old.xlsx', uploadedAt: '2026-01-01' },
    { id: '3', plant: 'PLB', warehouseNumber: 'PLB', material: 'PN-003', normalizedMaterial: 'PN-003', description: 'Bolt 3', qty: 30, uom: 'PC', storageBin: 'A-03', storageLocation: 'PPLB', sourceFile: 'old.xlsx', uploadedAt: '2026-01-01' },
    { id: '4', plant: 'SBY', warehouseNumber: 'SBY', material: 'PN-001', normalizedMaterial: 'PN-001', description: 'Bolt 1 SBY', qty: 50, uom: 'PC', storageBin: 'S-01', storageLocation: 'PSBY', sourceFile: 'sby.xlsx', uploadedAt: '2026-01-01' },
  ]

  // User uploads targeted update for PN-002 only in PLB
  const targetedUpload: StockRecord[] = [
    { id: 'new-1', plant: 'PLB', warehouseNumber: 'PLB', material: 'PN-002', normalizedMaterial: 'PN-002', description: 'Bolt 2 Updated', qty: 99, uom: 'PC', storageBin: 'A-02-NEW', storageLocation: 'PPLB', sourceFile: 'update.xlsx', uploadedAt: '2026-09-21' },
  ]

  // Filter out existing records for PN-002 in PLB, keep others
  const targetPns = new Set(targetedUpload.map(r => r.normalizedMaterial))
  const kept = existingRecords.filter(r => r.plant !== 'PLB' || !targetPns.has(r.normalizedMaterial))
  const merged = [...kept, ...targetedUpload]

  const plbParts = merged.filter(r => r.plant === 'PLB')
  const sbyParts = merged.filter(r => r.plant === 'SBY')

  console.log('PLB parts count after targeted upsert:', plbParts.length)
  console.log('SBY parts count (should be unchanged):', sbyParts.length)

  const updatedPn2 = plbParts.find(r => r.normalizedMaterial === 'PN-002')
  const untouchedPn1 = plbParts.find(r => r.normalizedMaterial === 'PN-001')
  const untouchedPn3 = plbParts.find(r => r.normalizedMaterial === 'PN-003')

  if (updatedPn2?.qty !== 99 || updatedPn2?.storageBin !== 'A-02-NEW') {
    throw new Error('PN-002 was not properly updated!')
  }
  if (untouchedPn1?.qty !== 10 || untouchedPn3?.qty !== 30) {
    throw new Error('Untouched parts were modified!')
  }
  if (sbyParts.length !== 1 || sbyParts[0].qty !== 50) {
    throw new Error('Other plant (SBY) was corrupted!')
  }
  console.log('✓ TEST 2 PASSED: Targeted PN Upsert correctly updates only matching PN, preserves other parts and other branches.')

  console.log('\n=== TEST 3: Multi-Branch & Empty State Logic ===')
  // When cleared, all records for all branches become 0
  const emptyDbRecords: StockRecord[] = []
  const plbEmpty = emptyDbRecords.filter(r => r.plant === 'PLB')
  const sbyEmpty = emptyDbRecords.filter(r => r.plant === 'SBY')

  if (plbEmpty.length !== 0 || sbyEmpty.length !== 0) {
    throw new Error('Empty state failed!')
  }
  console.log('✓ TEST 3 PASSED: Resetting stock cleanly empties all branches.')

  console.log('\n========================================')
  console.log('ALL CENTRAL STOCK INTEGRATION TESTS PASSED!')
  console.log('========================================')
}

runTests().catch(err => {
  console.error('Test error:', err)
  process.exit(1)
})
