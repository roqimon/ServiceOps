import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, '..')

try {
  if (typeof (process as any).loadEnvFile === 'function') {
    const envPath = path.join(projectRoot, '.env')
    if (fs.existsSync(envPath)) {
      ;(process as any).loadEnvFile(envPath)
    }
  }
} catch {
  // Ignore error if .env cannot be read
}
