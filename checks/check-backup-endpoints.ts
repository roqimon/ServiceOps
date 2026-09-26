import assert from 'node:assert'

export function formatDailyDate(name: string): string {
  const m = name.match(/ServiceOps_Daily_(?:[A-Za-z0-9]+_)?(\d{4}-\d{2}-\d{2})/)
  if (m) {
    const [y, mo, d] = m[1].split('-').map(Number)
    const date = new Date(y, mo - 1, d)
    return date.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  return name
}

export function formatIntradayTime(name: string, mtime?: string): string {
  const m = name.match(/checkpoint_(?:[A-Za-z0-9]+_)?\d{4}-\d{2}-\d{2}_(\d{2})[-:]?(\d{2})(?:[-:]?(\d{2}))?/)
  if (m) {
    return `${m[1]}:${m[2]}${m[3] ? `:${m[3]}` : ''}`
  }
  if (mtime) {
    return new Date(mtime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  }
  return name
}

// Tests
assert.ok(formatDailyDate('ServiceOps_Daily_PLB_2026-09-26.json').includes('2026'), 'Branch prefixed daily backup date should parse')
assert.ok(formatDailyDate('ServiceOps_Daily_2026-09-26.json').includes('2026'), 'Legacy daily backup date should parse')
assert.strictEqual(formatIntradayTime('checkpoint_PLB_2026-09-26_14-30.json'), '14:30', 'Branch prefixed intraday checkpoint time with hyphen')
assert.strictEqual(formatIntradayTime('checkpoint_plb_2026-09-26_143000.json'), '14:30:00', 'Branch prefixed intraday checkpoint time without hyphen')
assert.strictEqual(formatIntradayTime('checkpoint_2026-09-26_14-30-15.json'), '14:30:15', 'Legacy intraday checkpoint time')

console.log('✅ Backup filename formatting tests passed!')
