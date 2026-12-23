/** Google Apps Script that sends every new row of a lead sheet to the CRM. The key is read from Script Properties, never from the code. */
export const sheetSync = (endpoint: string) => `// NaukriSala: sends every NEW row of this sheet to the CRM.
// 1. Project Settings (gear) > Script Properties > add CRM_KEY and paste your key as the value.
// 2. Choose "setup" above and press Run once. Allow the permissions. Old rows are not sent.
const CRM = '${endpoint}'

function setup() {
  if (!PropertiesService.getScriptProperties().getProperty('CRM_KEY')) throw new Error('Add CRM_KEY in Project Settings > Script Properties first.')
  const ss = SpreadsheetApp.getActive()
  ScriptApp.getProjectTriggers().forEach((t) => { if (t.getHandlerFunction() === 'sendNewLeads') ScriptApp.deleteTrigger(t) })
  ScriptApp.newTrigger('sendNewLeads').forSpreadsheet(ss).onFormSubmit().create()
  ScriptApp.newTrigger('sendNewLeads').timeBased().everyMinutes(5).create()
  PropertiesService.getScriptProperties().setProperty('LAST_ROW', String(ss.getSheets()[0].getLastRow()))
  console.log('Ready. New rows go to the CRM from now on.')
}

function sendNewLeads() {
  const lock = LockService.getScriptLock()
  if (!lock.tryLock(20000)) return
  try {
    const props = PropertiesService.getScriptProperties(), sheet = SpreadsheetApp.getActive().getSheets()[0]
    const key = props.getProperty('CRM_KEY'), last = sheet.getLastRow()
    let done = Math.min(Number(props.getProperty('LAST_ROW') || last), last)
    if (last <= done) { props.setProperty('LAST_ROW', String(done)); return }
    const cols = sheet.getLastColumn(), heads = sheet.getRange(1, 1, 1, cols).getDisplayValues()[0].map((h) => h.trim().toLowerCase())
    const rows = sheet.getRange(done + 1, 1, last - done, cols).getDisplayValues()
    for (const row of rows) {
      const get = (...names) => { for (const n of names) { const i = heads.indexOf(n); if (i >= 0 && row[i].trim()) return row[i].trim() } return '' }
      const extra = [['Message', 'message'], ['Profile', 'current profile', 'what is your current status?'], ['Experience', 'total work experience', 'please mention your previous work experience (all) and last drawn ctc'],
        ['Graduation year', 'graduation year'], ['Education', 'what is your current educational qualification?'], ['Heard from', 'where did you hear about naukrisala?'], ['Contact by', 'preferred contact method']]
        .map(([label, ...n]) => [label, get(...n)]).filter((x) => x[1]).map((x) => x.join(': ')).join('\\n')
      const mobile = get('whatsapp number', 'phone number', 'mobile number', 'mobile', 'phone'), name = get('name', 'full name')
      if (mobile && name) {
        const r = UrlFetchApp.fetch(CRM, { method: 'post', contentType: 'application/json', headers: { 'x-api-key': key }, muteHttpExceptions: true, payload: JSON.stringify({
          full_name: name.slice(0, 80), mobile: mobile, email: get('email', 'email address'), course: get('course', 'program of interest'), notes: extra, source_url: get('page url'),
          source: get('source').toLowerCase().indexOf('call back') >= 0 ? 'Call-back' : heads.indexOf('page url') >= 0 ? 'Website Popup' : heads.some((h) => h.indexOf('demo class') >= 0) ? 'Demo Sign-up' : 'Counselling Form',
          idempotency_key: (get('timestamp') + '|' + mobile).slice(0, 80) }) })
        const code = r.getResponseCode()
        if (code === 401) throw new Error('The CRM did not accept the key. Make a new key in the CRM and update CRM_KEY.')
        if (code === 429 || code >= 500) return          // tried again in 5 minutes
        if (code >= 400) console.warn('Row ' + (done + 1) + ' skipped: ' + r.getContentText())
      }
      done++; props.setProperty('LAST_ROW', String(done))
    }
  } finally { lock.releaseLock() }
}
`
