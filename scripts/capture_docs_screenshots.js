import { execSync } from 'child_process'
import path from 'path'

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const outDir = 'D:\\Apps\\ServiceOps\\docs_assets'

const targets = [
  { name: 'screenshot_plans.png', url: 'https://service-ops-ten.vercel.app/plans' },
  { name: 'screenshot_mom.png', url: 'https://service-ops-ten.vercel.app/mom' },
  { name: 'screenshot_settings.png', url: 'https://service-ops-ten.vercel.app/settings' },
]

for (const t of targets) {
  const dest = path.join(outDir, t.name)
  console.log(`Capturing ${t.name} from ${t.url}...`)
  const cmd = `"${chromePath}" --headless=new --disable-gpu --window-size=1280,860 --virtual-time-budget=6000 --screenshot="${dest}" "${t.url}"`
  try {
    execSync(cmd, { stdio: 'ignore' })
    console.log(`Saved ${t.name}`)
  } catch (e) {
    console.error(`Error on ${t.name}:`, e)
  }
}
console.log('All screenshots captured!')
