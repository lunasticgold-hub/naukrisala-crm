// Opens Google Meet's front page in the bot's own browser. Joins nothing.
import { createRequire } from 'node:module'
const { chromium } = createRequire(createRequire(`${process.env.BOT_DIR}/package.json`).resolve('@vexa/remote-browser'))('playwright')
const out = { browser: false, meet: false }
try {
  const b = await chromium.launch({ headless: true, args: ['--no-sandbox'] }); out.browser = true
  const p = await b.newPage(); const r = await p.goto(process.env.MEET_URL || 'https://meet.google.com/', { timeout: 30_000, waitUntil: 'domcontentloaded' }); out.meet = Boolean(r?.ok()); await b.close()
} catch { /* the two answers above say what failed */ }
console.log(JSON.stringify(out)); process.exit(0)
