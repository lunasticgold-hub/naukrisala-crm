import { test } from 'node:test'
import assert from 'node:assert/strict'
import { answerFromPages, findQuote, matchOwner, summarize } from '../src/notes.mjs'

const team = [{ user_id: 'a', name: 'Abhigyan Rai' }, { user_id: 'r', name: 'Riya Caller' }, { user_id: 'r2', name: 'Riya Sharma' }, { user_id: 't', name: 'Tanisha Manager' }]
test('owner matching never guesses between two people', () => {
  assert.equal(matchOwner('Tanisha', team)?.user_id, 't')
  assert.equal(matchOwner('Riya', team), null)
  assert.equal(matchOwner('Riya Sharma', team)?.user_id, 'r2')
  assert.equal(matchOwner('not stated', team), null)
})
test('quotes must exist in the transcript', () => {
  const segs = [{ start: 4, text: 'Tanisha will share the fee sheet by Friday.' }]
  assert.equal(findQuote('tanisha will share the fee sheet', segs)?.start, 4)
  assert.equal(findQuote('somebody said something else', segs), null)
})
test('invented tasks are dropped, unsure owners flagged', async () => {
  const segs = [{ speaker: 'Speaker 1', start: 3, text: 'Batch 9 starts on 14 January.' }, { speaker: 'Speaker 2', start: 9, text: 'Tanisha will call the demo list by Friday.' }, { speaker: 'Speaker 1', start: 15, text: 'Fee sheet bhi share karna hai.' }]
  const r = await summarize({ title: 'Daily', team, today: '2026-12-23' }, segs, { stub: true })
  assert.equal(r.tasks.length, 2)
  assert.ok(!r.tasks.some((t) => t.title.includes('Invented')))
  assert.equal(r.tasks.find((t) => t.title.includes('fee'))?.owner_id ?? null, null)
})

test('Ask Brain answers only from given pages, with a citation, or says no answer', async () => {
  const pages = [{ id: 'p1', title: 'Calling script', body: 'Offer the free demo first. Then explain the fee only if asked.' }]
  const a = await answerFromPages({ question: 'How do I offer the demo?', pages }, { stub: true })
  assert.equal(a.answered, true); assert.deepEqual(a.citations, ['p1'])
  const b = await answerFromPages({ question: 'zebra leave policy', pages }, { stub: true })
  assert.equal(b.answered, false); assert.deepEqual(b.citations, [])
  const c = await answerFromPages({ question: 'anything', pages: [] }, { stub: true })
  assert.equal(c.answered, false)
})
