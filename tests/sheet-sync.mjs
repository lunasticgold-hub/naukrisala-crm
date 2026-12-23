// Runs the Google Sheet script with fake Google services against the local CRM. Needs the app on :3000 and tests/permissions.mjs or workspace.mjs run before.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
const sql = (q) => execFileSync('psql', ['-h', '/tmp', '-p', '54322', '-U', 'postgres', '-d', 'crm', '-tAc', q], { encoding: 'utf8' }).trim()
let failed = 0; const check = (n, ok, i = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${ok ? '' : ' -> ' + JSON.stringify(i)}`) }
sql(`insert into app.secrets (key, hash) values ('webhook_token', extensions.crypt('local-key', extensions.gen_salt('bf', 8))) on conflict (key) do update set hash = excluded.hash`)
const src = readFileSync('src/lib/sheet-sync.ts', 'utf8'); const code = (0, eval)('(endpoint) => ' + src.slice(src.indexOf('`'), src.lastIndexOf('`') + 1))('http://localhost:3000/api/leads')
function sheet(heads, rows, key = 'local-key') {
  const props = { CRM_KEY: key }, data = [heads, ...rows], triggers = []
  const S = { getLastRow: () => data.length, getLastColumn: () => heads.length, getRange: (r, c, n, w) => ({ getDisplayValues: () => data.slice(r - 1, r - 1 + n).map((x) => Array.from({ length: w }, (_, i) => String(x[i] ?? ''))) }) }
  const chain = (k) => ({ forSpreadsheet: () => chain(k), onFormSubmit: () => chain(k), timeBased: () => chain(k), everyMinutes: () => chain(k), create: () => triggers.push(k) })
  const g = vm.createContext({ console: { log() {}, warn() {} }, SpreadsheetApp: { getActive: () => ({ getSheets: () => [S] }) }, PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: chain },
    UrlFetchApp: { fetch: (u, o) => { const out = execFileSync('curl', ['-s', '-w', '\n%{http_code}', '-XPOST', '-H', 'content-type: application/json', '-H', 'x-api-key: ' + o.headers['x-api-key'], '--data-binary', '@-', u], { input: o.payload, encoding: 'utf8' }); const i = out.lastIndexOf('\n'); return { getResponseCode: () => Number(out.slice(i + 1)), getContentText: () => out.slice(0, i) } } } })
  vm.runInContext(code, g); return { g, props, data, triggers }
}
const popup = sheet(['Timestamp', 'Name', 'Email', 'Phone number', 'Job title', 'Graduation year', 'Course', 'Page URL', 'Total work experience', 'Current profile', 'Source', 'Preferred contact method', 'Message', 'Submitted at (IST)'], [['1', 'Old Row', '', '+91 9812300001', '', '', 'AML & KYC Analyst', 'x']])
popup.g.setup(); check('Setup adds both triggers', popup.triggers.length === 2)
popup.g.sendNewLeads(); check('Old rows are not sent', sql(`select count(*) from leads where mobile like '%9812300001'`) === '0')
popup.data.push(['2', 'New Popup', 'n@example.com', '+91 9812300002', 'Clerk', '2020', 'AML & KYC Analyst', 'https://naukrisala.in/course-aml-kyc', '5 years', 'Internal audit', '', '', '', '']); popup.data.push(['3', 'No Phone', '', '', '', '', '', '']); popup.data.push(['4', 'Python Lead', '', '9812300003', '', '', 'Full Stack Python', 'https://naukrisala.in/', '', '', 'chat button: call back', 'Phone call'])
popup.g.sendNewLeads()
check('New popup lead arrives with course, source and notes', sql(`select course||'|'||source||'|'||(notes like '%5 years%') from leads where mobile like '%9812300002'`) === 'AML & KYC|Website Popup|true', sql(`select course,source,notes from leads where mobile like '%9812300002'`))
check('Call-back source and course mapping', sql(`select course||'|'||source from leads where mobile like '%9812300003'`) === 'Full Stack Python|Call-back')
check('All rows marked done', popup.props.LAST_ROW === '5', popup.props)
popup.props.LAST_ROW = '2'; popup.g.sendNewLeads(); check('Sending again makes no duplicate', sql(`select count(*) from leads where mobile like '%98123000%'`) === '2')
const demo = sheet(['Timestamp', 'What do you expect to learn from this demo class?', 'What is your main career goal?', 'Name ', 'WhatsApp Number ', 'Email Address  ', 'What is your current educational qualification?  ', 'Where did you hear about NaukriSala?  ', 'Please mention your previous work experience (all) and last drawn CTC '], [])
demo.g.setup(); demo.data.push(['5', '', '', 'Demo Person', '9812300004', 'd@example.com', 'Graduate', 'Instagram', 'Fresher']); demo.g.sendNewLeads()
check('Demo sign-up sheet (titles with extra spaces) works', sql(`select source||'|'||(notes like '%Instagram%') from leads where mobile like '%9812300004'`) === 'Counselling Form|true')
const bad = sheet(['Timestamp', 'Name', 'Phone number'], [], 'wrong'); bad.g.setup(); bad.data.push(['6', 'X Y', '9812300005']); let msg = ''; try { bad.g.sendNewLeads() } catch (e) { msg = e.message }
check('Wrong key: clear error, row kept for later', /did not accept the key/.test(msg) && bad.props.LAST_ROW === '1', [msg, bad.props])
process.exit(failed ? 1 : 0)
