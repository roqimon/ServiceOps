async function testTrigger() {
  try {
    const res = await fetch('http://127.0.0.1:5174/api/wa/alert-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branch: 'PLB',
        testPhone: '0821-8968-2825',
        types: ['overdue', 'h7', 'h30', 'warranty30', 'mom']
      })
    })
    const data = await res.json()
    console.log('Response:', JSON.stringify(data, null, 2))
  } catch (err) {
    console.error('Trigger error:', err)
  }
}
testTrigger()
