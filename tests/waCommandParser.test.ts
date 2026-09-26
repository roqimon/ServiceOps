import { parseWaMessage, matchUnitBySerialOrSuffix, extractFlexibleDate } from '../server/waCommandParser.ts'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

console.log('--- Testing extractFlexibleDate ---')
const refDate = new Date('2026-09-26T12:00:00Z')

// 1. Date at back
{
  const res = extractFlexibleDate('PS2 A0816 200 24-09', refDate)
  assert(res.extractedDate === '2026-09-24', `expected 2026-09-24, got ${res.extractedDate}`)
  assert(res.cleanText === 'PS2 A0816 200', `expected cleanText 'PS2 A0816 200', got '${res.cleanText}'`)
}

// 2. Date at front
{
  const res = extractFlexibleDate('24 sep PS2 A0816 200', refDate)
  assert(res.extractedDate === '2026-09-24', `expected 2026-09-24, got ${res.extractedDate}`)
  assert(res.cleanText === 'PS2 A0816 200', `expected cleanText 'PS2 A0816 200', got '${res.cleanText}'`)
}

// 3. Full year format
{
  const res = extractFlexibleDate('1/1/2026 A0816 200', refDate)
  assert(res.extractedDate === '2026-01-01', `expected 2026-01-01, got ${res.extractedDate}`)
  assert(res.cleanText === 'A0816 200', `expected cleanText 'A0816 200', got '${res.cleanText}'`)
}

// 4. No date -> default refDate
{
  const res = extractFlexibleDate('PS2 A0816 200', refDate)
  assert(res.extractedDate === '2026-09-26', `expected 2026-09-26, got ${res.extractedDate}`)
  assert(res.cleanText === 'PS2 A0816 200', `expected cleanText 'PS2 A0816 200', got '${res.cleanText}'`)
  assert(res.isBackdate === false, `expected isBackdate false`)
}

console.log('--- Testing parseWaMessage ---')
// Format A: Update HM only
{
  const cmd = parseWaMessage('A0816 200', refDate)
  assert(cmd.type === 'UPDATE_HM', `expected UPDATE_HM, got ${cmd.type}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
  assert(cmd.serviceDate === '2026-09-26', `expected 2026-09-26, got ${cmd.serviceDate}`)
}

// Format A with prefix HM
{
  const cmd = parseWaMessage('HM 12345 1450', refDate)
  assert(cmd.type === 'UPDATE_HM', `expected UPDATE_HM, got ${cmd.type}`)
  assert(cmd.serialCandidate === '12345', `expected 12345, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 1450, `expected 1450, got ${cmd.hm}`)
}

// Format B: Service Done with date at back
{
  const cmd = parseWaMessage('PS2 A0816 200 24-09', refDate)
  assert(cmd.type === 'SERVICE_DONE', `expected SERVICE_DONE, got ${cmd.type}`)
  assert(cmd.job === 'PS2', `expected PS2, got ${cmd.job}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
  assert(cmd.serviceDate === '2026-09-24', `expected 2026-09-24, got ${cmd.serviceDate}`)
  assert(cmd.isBackdate === true, `expected isBackdate true`)
}

// Format B: Spaced job name like PS 500
{
  const cmd = parseWaMessage('PS 500 C1023 500', refDate)
  assert(cmd.type === 'SERVICE_DONE', `expected SERVICE_DONE, got ${cmd.type}`)
  assert(cmd.job === 'PS500', `expected PS500, got ${cmd.job}`)
  assert(cmd.serialCandidate === 'C1023', `expected C1023, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 500, `expected 500, got ${cmd.hm}`)
}

console.log('--- Testing Shuffled / Acak Order ---')
// Shuffled: HM first, then SN (200 A0816)
{
  const cmd = parseWaMessage('200 A0816', refDate)
  assert(cmd.type === 'UPDATE_HM', `expected UPDATE_HM, got ${cmd.type}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
}

// Shuffled: SN, then Job, then HM (A0816 PS2 200)
{
  const cmd = parseWaMessage('A0816 PS2 200', refDate)
  assert(cmd.type === 'SERVICE_DONE', `expected SERVICE_DONE, got ${cmd.type}`)
  assert(cmd.job === 'PS2', `expected PS2, got ${cmd.job}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
}

// Shuffled: HM, then Job, then SN (200 PS2 A0816)
{
  const cmd = parseWaMessage('200 PS2 A0816', refDate)
  assert(cmd.type === 'SERVICE_DONE', `expected SERVICE_DONE, got ${cmd.type}`)
  assert(cmd.job === 'PS2', `expected PS2, got ${cmd.job}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
}

// Shuffled: SN, then HM, then Job (A0816 200 PS2)
{
  const cmd = parseWaMessage('A0816 200 PS2', refDate)
  assert(cmd.type === 'SERVICE_DONE', `expected SERVICE_DONE, got ${cmd.type}`)
  assert(cmd.job === 'PS2', `expected PS2, got ${cmd.job}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
}

// Shuffled: Date in front, then HM, Job, SN (24-09 200 PS2 A0816)
{
  const cmd = parseWaMessage('24-09 200 PS2 A0816', refDate)
  assert(cmd.type === 'SERVICE_DONE', `expected SERVICE_DONE, got ${cmd.type}`)
  assert(cmd.job === 'PS2', `expected PS2, got ${cmd.job}`)
  assert(cmd.serialCandidate === 'A0816', `expected A0816, got ${cmd.serialCandidate}`)
  assert(cmd.hm === 200, `expected 200, got ${cmd.hm}`)
  assert(cmd.serviceDate === '2026-09-24', `expected 2026-09-24, got ${cmd.serviceDate}`)
  assert(cmd.isBackdate === true, `expected isBackdate true`)
}

console.log('--- Testing matchUnitBySerialOrSuffix ---')
const mockUnits = [
  { id: 'u1', serial: 'KBUMAEDRHT8BA0816', model: 'PC200-8', customerId: 'c1' },
  { id: 'u2', serial: '4H.6588.3802300001', model: '91WS50', customerId: 'c2' },
  { id: 'u3', serial: '6H.6085.3802100001', model: 'KG160WS', customerId: 'c3' },
  { id: 'u4', serial: '12345', model: 'D85ESS', customerId: 'c4' },
]

// Exact match
{
  const match = matchUnitBySerialOrSuffix(mockUnits, '12345')
  assert(match.status === 'EXACT', `expected EXACT, got ${match.status}`)
  assert(match.matchedUnit?.id === 'u4', `expected u4, got ${match.matchedUnit?.id}`)
}

// Suffix match unique
{
  const match = matchUnitBySerialOrSuffix(mockUnits, 'A0816')
  assert(match.status === 'SUFFIX_UNIQUE', `expected SUFFIX_UNIQUE, got ${match.status}`)
  assert(match.matchedUnit?.id === 'u1', `expected u1, got ${match.matchedUnit?.id}`)
}

// Suffix collision (00001)
{
  const match = matchUnitBySerialOrSuffix(mockUnits, '00001')
  assert(match.status === 'COLLISION', `expected COLLISION, got ${match.status}`)
  assert(match.collidedUnits?.length === 2, `expected 2 collided units, got ${match.collidedUnits?.length}`)
}

// Not found
{
  const match = matchUnitBySerialOrSuffix(mockUnits, 'XYZ999')
  assert(match.status === 'NOT_FOUND', `expected NOT_FOUND, got ${match.status}`)
}

console.log('✅ ALL TESTS PASSED SUCCESSFULLY!')
