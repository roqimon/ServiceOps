import { normalizePhone, checkWaSenderAuth } from '../server/waAuthService.ts'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`)
}

console.log('--- Testing normalizePhone ---')
assert(normalizePhone('0812-3456-7890') === '6281234567890', 'normalizes 08xxx with dashes')
assert(normalizePhone('+62 812 3456 7890') === '6281234567890', 'normalizes +62 with spaces')
assert(normalizePhone('6281234567890@s.whatsapp.net') === '6281234567890', 'strips JID suffix')
assert(normalizePhone('6281234567890:5@s.whatsapp.net') === '6281234567890', 'strips device ID from JID')

console.log('--- Testing checkWaSenderAuth ---')
const mockMechanics = [
  { id: 'm1', name: 'Budi Pratama', phone: '0812-3456-7890' },
  { id: 'm2', name: 'Agus Santoso', phone: '+6281987654321' },
]

const mockAlertRecipients = [
  { name: 'Admin PLB', phone: '081399998888' },
]

// 1. Authorized mechanic with 08 format
{
  const res = checkWaSenderAuth('6281234567890@s.whatsapp.net', mockMechanics, mockAlertRecipients)
  assert(res.isAuthorized === true, 'expected isAuthorized true')
  assert(res.mechanicName === 'Budi Pratama', `expected Budi Pratama, got ${res.mechanicName}`)
  assert(res.role === 'mechanic', `expected role mechanic, got ${res.role}`)
}

// 2. Authorized mechanic with +62 format
{
  const res = checkWaSenderAuth('6281987654321@s.whatsapp.net', mockMechanics, mockAlertRecipients)
  assert(res.isAuthorized === true, 'expected isAuthorized true')
  assert(res.mechanicName === 'Agus Santoso', `expected Agus Santoso, got ${res.mechanicName}`)
}

// 3. Authorized admin
{
  const res = checkWaSenderAuth('6281399998888@s.whatsapp.net', mockMechanics, mockAlertRecipients)
  assert(res.isAuthorized === true, 'expected isAuthorized true')
  assert(res.mechanicName === 'Admin PLB', `expected Admin PLB, got ${res.mechanicName}`)
  assert(res.role === 'admin', `expected role admin, got ${res.role}`)
}

// 4. Unauthorized stranger
{
  const res = checkWaSenderAuth('6289999999999@s.whatsapp.net', mockMechanics, mockAlertRecipients)
  assert(res.isAuthorized === false, 'expected isAuthorized false')
  assert(!res.mechanicName, 'mechanicName should be undefined')
}

console.log('✅ ALL AUTH TESTS PASSED SUCCESSFULLY!')
