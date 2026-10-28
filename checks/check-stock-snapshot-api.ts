import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { registerApiRoutes } from '../server/api.ts'

async function main() {
  const app = Fastify({ logger: false })
  await registerApiRoutes(app)

  const response = await app.inject({
    method: 'GET',
    url: '/api/stock-snapshots',
  })

  assert.equal(
    response.statusCode,
    401,
    `stock snapshot API must reject anonymous reads, got ${response.statusCode}: ${response.body}`,
  )

  await app.close()
  console.log('STOCK SNAPSHOT API AUTH CHECK PASSED')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
