import { parsePhone } from './format'
import type { Lead } from './leads'

/** NaukriSala's own WhatsApp account. Staff check in WhatsApp that this one is active. */
export const SENDER = '+918120694235'
/** Longest link we trust to open with its text complete. Hindi and emoji take more room than English. */
export const MAX_LINK = 4000

export type Recipient = { ok: true; number: string; digits: string } | { ok: false; why: string }
/** The WhatsApp number if there is one, otherwise the mobile. The CRM stores Indian numbers only, so anything else must be corrected first. */
export function recipient(lead: Pick<Lead, 'whatsapp' | 'mobile'>): Recipient {
  const raw = lead.whatsapp?.trim() || lead.mobile?.trim()
  if (!raw) return { ok: false, why: 'This lead has no phone number. Add it in the lead’s details.' }
  const number = parsePhone(raw)
  if (!number) return { ok: false, why: `“${raw}” is not a clear 10-digit Indian mobile number. Correct it in the lead’s details.` }
  if (number === SENDER) return { ok: false, why: 'This is NaukriSala’s own WhatsApp number. Correct the lead’s number first.' }
  return { ok: true, number, digits: number.slice(1) }
}

/** The full WhatsApp address, not wa.me: that short link turns emoji into � on its way to WhatsApp. The text is encoded once. */
export function replyLink(digits: string, text: string) {
  const whole = text.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD') // half an emoji would stop the encoding
  return `https://api.whatsapp.com/send?phone=${digits}&text=${encodeURIComponent(whole)}`
}

const HELP: Record<string, string> = { '{name}': 'The lead has no usable name', '{course}': 'No course on this lead', '{date}': 'No date on this lead', '{time}': 'No time on this lead', '{payment_link}': 'Paste the payment link' }
export const missing = (text: string) => [...new Set(text.match(/\{[^{}\n]{1,40}\}/g) ?? [])].map((k) => ({ key: k, help: HELP[k.toLowerCase()] ?? 'Write this part yourself' }))

/** Fills an approved template from lead fields only. What the lead does not have stays as {placeholder}. */
export function fillReply(key: string, body: string, lead: Pick<Lead, 'full_name' | 'course' | 'demo_at' | 'next_follow_up_at'>, caller: string) {
  const full = lead.full_name.replace('[Sample] ', '').trim(), first = full.split(/\s+/)[0]
  const name = /^WhatsApp \d+$/.test(full) ? '' : first.replace(/\./g, '').length < 2 ? full : first
  const when = key.startsWith('demo') ? lead.demo_at : lead.next_follow_up_at    // a follow-up date must never be shown as the demo date
  const f = (o: Intl.DateTimeFormatOptions, l = 'en-GB') => (when ? new Intl.DateTimeFormat(l, { timeZone: 'Asia/Kolkata', ...o }).format(new Date(when)).replace(/\u202f/g, ' ') : '')
  const v: Record<string, string> = { name, caller: caller.split(' ')[0], course: lead.course && lead.course !== 'Not sure yet' ? lead.course : '', date: f({ day: 'numeric', month: 'long' }), time: f({ hour: 'numeric', minute: '2-digit' }, 'en-US') }
  return body.replace(/\{(name|caller|course|date|time)\}/g, (all, k: string) => v[k] || all)
}
