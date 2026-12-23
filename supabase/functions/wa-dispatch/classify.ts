/**
 * Sorts a WhatsApp conversation by fixed word rules (English, Hindi, Hinglish). No AI and no outside service.
 * The chat is only ever compared with these lists, so nothing written in a message can change the rules or trigger an action.
 * The same file runs in the CRM (Paste chat) and in the wa-dispatch function (connected number).
 */
export type Category = 'admissions' | 'student' | 'jobs' | 'partner' | 'unclear'
export type ChatMsg = { body: string; kind?: string; at?: string | null; direction?: 'in' | 'out' }
export type Evidence = { quote: string; why: string; at: string | null }
export type Result = { category: Category; confidence: number; needs_review: boolean; reason: string | null; course: string | null; topics: string[]; summary: string; evidence: Evidence[]; spam: boolean }

type Rule = [RegExp, number, string]
// Weight 2: enough by itself. Weight 1: only a hint.
const RULES: Record<Exclude<Category, 'unclear'>, Rule[]> = {
  admissions: [
    [/\b(fees?|fess|charges?|cost|price|kitne? (ka|ki|ke|paise|lagenge|lagega)|kitna (paisa|lagega))\b|फीस|फ़ीस|शुल्क|कितने पैसे|कितना खर्च/, 2, 'fees'],
    [/\b(admission|enrol+(ment)?|register|registration|join (the|this|your)? ?(course|batch|class|program(me)?)|(course|batch) join|join kar(na|ni)|admission lena)\b|एडमिशन|दाखिला|प्रवेश लेना|जॉइन करना/, 2, 'admission'],
    [/\b(eligib(le|ility)|qualification (needed|required|kya)|kaun kar sakta|can i do (this|the)|(graduate|graduation|b\.?com|b\.?a|b\.?sc|mba|fresher|12th)[^.?!]{0,40}(apply|eligible|kar sakt[ai]|can i|join))\b|योग्यता|कर सकता हूँ|कर सकती हूँ/, 2, 'eligibility'],
    [/\b(demo|free class|trial class)\b|डेमो/, 2, 'demo'],
    [/\b(counsel+ing|counsel+or|guidance|career advice)\b|काउंसलिंग/, 2, 'counselling'],
    [/\b(syllabus|curriculum|course (details?|info(rmation)?|duration|content|ke bare|ki jankari|ki details?)|details? (of|about|for) (the |this |your )?(course|program(me)?)|(which|what|kaun ?sa|konsa) courses?|courses? (chahiye|karna|karni|karne|available|offer)|(want|wanna|like|interested)[^.?!]{0,30}(course|learn|training|program(me)?)|(course|training) (me|mein) interest)\b|कोर्स (के बारे|करना|की जानकारी|चाहिए)|सीखना (है|चाहता|चाहती)/, 2, 'course details'],
    [/\b((new|next|upcoming|agla|nay[ai]) batch|batch (kab|start|starting|date)|when (does|will|is) (the )?(next |new )?(batch|course|class))\b|बैच कब|नया बैच|कोर्स कब/, 2, 'batch'],
    [/\b(kar sakt[aie] (hai|hu|hoon|hun|hain)[^.?!]{0,20}(course|training|join)|(join|course|training)[^.?!]{0,20}kar sakt[aie]|(online|offline)[^.?!]{0,20}(course|class|training)|(course|class|training)[^.?!]{0,20}(online|offline))\b/, 2, 'course details'],
    [/\b(emi|instal+ments?|scholarship|discount)\b|किस्त/, 1, 'payment options'],
    [/\b(courses?|training|program(me)?|interested|batch)\b|कोर्स|ट्रेनिंग|बैच/, 1, 'course'],
  ],
  student: [
    [/\b(my|meri|mera|mere|our|hamari|aaj ki|today'?s?|kal ki) (class(es)?|batch|attendance|trainer|teacher|assignment|recordings?|certificate|session)\b|मेरी (क्लास|अटेंडेंस|उपस्थिति)|मेरा (बैच|सर्टिफिकेट)|आज की क्लास/, 2, 'their class'],
    [/\b(attendance|absent|leave application|assignment|homework|recordings?|recorded (class|session)|class (link|cancel+ed|recording)|(link|access)[^.?!]{0,25}(not working|nahi|nhi|expired|issue)|(can'?t|cannot|unable to|not able to) (join|access|open|log ?in)|login (problem|issue|nahi|nhi))\b|अटेंडेंस|उपस्थिति|क्लास का लिंक|लिंक नहीं|रिकॉर्डिंग|असाइनमेंट/, 2, 'class help'],
    [/\b(i am|i'm|main|mai|mein) (an? )?(already |existing |current )?(enrolled|student|learner)\b|\balready (enrolled|joined|paid|taken admission)\b|\b(enrolled|joined) (in|hu|hoon|hun|kiya)\b|\bbatch ?(no\.?|number)? ?[1-9]\d? (ka|ki|student|me hu|mein hu|se hu)\b|पहले से एनरोल|मैं (आपका )?(स्टूडेंट|छात्र)/, 2, 'already enrolled'],
    [/\b((i|maine|main ne|we)( have| had|'ve)? (already )?(paid|submitted) |(fees?|payment) (paid|de di|jama|kar di|done|submitted|bhar di)|payment (done|complete|successful)|(not|haven'?t|didn'?t|nahi|nhi) (yet )?(received|got|get|mila|mili)[^.?!]{0,25}(access|link|class|batch|login)|trainer (did ?n[o']t|not|nahi|nhi))\b|फीस (जमा|भर दी|दे दी)|पेमेंट कर दि?या/, 2, 'has paid or has classes'],
  ],
  jobs: [
    [/\b((koi|any|some) (job )?openings?|openings? (hai|for|in|available)|work as (an? )?\w+|(vacancy|hiring) (hai|open|chal)|share (the |a )?job|job link)\b/, 2, 'job'],
    [/\b(vacanc(y|ies)|job openings?|any openings?|hiring for|job (hai|chahiye|available|vacancy|update|post|role|description|apply|application|ke liye)|jobs? (in|for|at)|looking for (an? )?(job|work|opportunity)|need (an? )?job|naukri|nokri|walk[- ]?in)\b|नौकरी|वैकेंसी|भर्ती/, 2, 'job'],
    [/\b(interview|resume|cv|bio ?data|shortlist(ed)?|offer letter|placement (update|status|drive|kab)|application status|applied (for|on|to))\b|इंटरव्यू|रिज्यूमे|प्लेसमेंट कब/, 2, 'interview or application'],
    [/\b(jobs?|placements?|salary|package)\b|प्लेसमेंट|सैलरी/, 1, 'job'],
  ],
  partner: [
    [/\b(partnership|partner with|collaborat(e|ion)|collab|tie[- ]?up|b2b|vendor|agency|reseller|affiliate|franchise|sponsor(ship)?|campus drive|mou)\b|साझेदारी/, 2, 'partnership'],
    [/\b((we|our company|hum) (are |is )?(hiring|recruiting|looking (for|to hire))|hire (your|from you)|(candidates?|freshers|students) (chahiye|required|needed)|recruiter|hr (from|at|of)|talent acquisition|(do you |you )?need (an? )?(trainer|faculty|tutor)|our (company|organisation|organization|firm|client))\b|हमारी कंपनी/, 2, 'employer'],
    [/\b(i am|i'm|main) (an? )?(\w+ ){0,3}(trainer|faculty|tutor)\b|\b((trainer|faculty|tutor|teaching|internship|intern) (job|position|role|opening|vacancy|profile)|teach (at|with|for) (you|naukrisala)|join your team|work (with|at|for) (you|your (team|company)|naukrisala)|apply(ing)? for (an? |the )?(trainer|faculty|tutor|intern|internship))\b|ट्रेनर (हूँ|हूं)/, 2, 'trainer or applicant'],
  ],
}
const SPAM = /\b(lottery|crypto|bitcoin|forex|betting|casino|loan (approved|offer)|instant loan|earn (rs\.?|₹|\$)? ?\d+[^.?!]{0,20}(daily|per day)|earn (daily|money) (from|online)|work from home[^.?!]{0,20}earn|you (have )?won|congratulations you|seo services?|bulk sms|increase your followers|buy followers|kyc (expired|suspended|blocked)|click (here|this link|below))\b/
const REFUSE = /\b(not interested|no longer interested|nahi chahiye|nhi chahiye|nahi karna|nhi karna|don'?t (want|need|message|contact)|do not (message|contact)|stop messaging|unsubscribe|wrong number)\b|नहीं चाहिए|नहीं करना|रुचि नहीं/
// "Job after the course?" is a question before admission, not a job enquiry.
const JOB_FROM_COURSE = /(after|post|baad|ke bad|complet\w+|with|from|milegi|milega|guarantee\w*|assur\w*|assist\w*|support|provide|dete|देते|बाद|मिलेगी|मिलेगा|गारंटी)/
const COURSES: [RegExp, string][] = [[/\baml\b|\bkyc\b|anti[- ]money|एएमएल|केवाईसी/, 'AML & KYC'], [/\bsap\b|\bfico\b/, 'SAP FICO'], [/\bservice ?now\b/, 'ServiceNow'], [/\bdata science\b|\bartificial intelligence\b|\bmachine learning\b|डेटा साइंस/, 'Data Science & AI'], [/\bstom\b|\bsecurities trade\b/, 'STOM'],
  [/\bpower ?bi\b/, 'Power BI'], [/\bdata analy(st|tics|sis)\b|डेटा एनालि/, 'Data Analyst'], [/\bworkday\b/, 'Workday'], [/\bpython\b|पाइथन/, 'Full Stack Python'], [/\bjava\b|जावा/, 'Full Stack Java'], [/\b(software|manual|automation) testing\b|\bselenium\b/, 'Software Testing'],
  [/\binvestment bank(ing)?\b|\bib operations?\b/, 'IB Operations'], [/\bweb dev(elopment|eloper)?\b/, 'Web Development'], [/(^|\s)\.net\b|\bdot ?net\b/, '.NET']]
export const CATEGORY: Record<Category, string> = { admissions: 'Admissions enquiry', student: 'Existing student support', jobs: 'Jobs or placement', partner: 'Recruitment or partnership', unclear: 'Unclear or unrelated' }

const clean = (t: string) => t.normalize('NFKC').toLowerCase().replace(/[’‘`]/g, "'").replace(/naukri ?sala(\.in)?|नौकरीसाला|नौकरी साला/g, ' ').replace(/https?:\/\/\S+/g, ' link ').replace(/\s+/g, ' ').trim()
const isFile = (m: ChatMsg) => Boolean(m.kind && !['text', 'button', 'interactive'].includes(m.kind)) || /^\s*(\[(photo|video|voice message|file|sticker|location|contact card)[^\]]*\]|<media omitted>|<attached: [^>]+>)\s*$/i.test(m.body)
const clip = (t: string) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > 160 ? s.slice(0, 157) + '…' : s }

/** messages: oldest first. enrolled: the linked contact is already an enrolled learner in the CRM. courses: names that exist in the CRM. */
export function classify(messages: ChatMsg[], o: { enrolled?: boolean; courses?: string[] } = {}): Result {
  const inbound = messages.filter((m) => (m.direction ?? 'in') === 'in').slice(-12), texts = inbound.filter((m) => !isFile(m) && m.body.trim())
  const none = (reason: string | null, review: boolean, summary: string, evidence: Evidence[] = [], spam = false): Result => ({ category: 'unclear', confidence: 0, needs_review: review, reason, course: null, topics: [], summary, evidence, spam })
  if (!inbound.length) return none(null, false, 'No incoming message yet.')
  if (!texts.length) return none('Only an attachment, no text', true, 'Sent an attachment without text.')
  const score = { admissions: 0, student: 0, jobs: 0, partner: 0 }, ev: (Evidence & { cat: keyof typeof score; w: number })[] = [], topics = new Set<string>(), found = new Set<string>(), seen = new Set<string>()
  let last = ''
  for (const m of texts) {
    const t = clean(m.body); last = t
    for (const cat of Object.keys(RULES) as (keyof typeof score)[]) for (const [re, w, why] of RULES[cat]) {
      if (!re.test(t)) continue
      if (cat === 'jobs' && JOB_FROM_COURSE.test(t) && (/\b(course|training|batch|class)\b|कोर्स/.test(t) || (w === 1 && score.admissions >= 2))) { if (!seen.has('a:job')) { seen.add('a:job'); score.admissions += 1; ev.push({ cat: 'admissions', w: 1, why: 'job after the course', quote: clip(m.body), at: m.at ?? null }); topics.add('job after the course') } continue }
      if (cat === 'student' && why === 'class help' && /\bdemo\b|डेमो/.test(t)) continue               // a demo link is for someone still deciding
      if (cat === 'jobs' && RULES.partner.some(([p, pw]) => pw === 2 && p.test(t))) continue               // "we are hiring", "trainer job"
      if (seen.has(cat + why)) continue
      seen.add(cat + why); score[cat] += w; ev.push({ cat, w, why, quote: clip(m.body), at: m.at ?? null }); if (cat === 'admissions' && why !== 'course') topics.add(why)
    }
    for (const [re, name] of COURSES) if (re.test(t) && (!o.courses || o.courses.includes(name))) found.add(name)
  }
  const all = clean(texts.map((m) => m.body).join(' . '))
  if (SPAM.test(all) && score.student < 2) return none('Looks like spam', false, 'Looks like spam or advertising.', [{ quote: clip(texts.find((m) => SPAM.test(clean(m.body)))?.body ?? texts[0].body), why: 'spam wording', at: null }], true)
  if (seen.has('studenthas paid or has classes') && score.admissions <= 3) score.admissions = 0           // they already paid: not a new enquiry
  if (o.enrolled && score.student) score.student += 1
  if (o.enrolled && score.student >= 2 && score.admissions <= 2) score.admissions = 0                      // their own batch or fee
  const list = [...found], single = list.length === 1 ? list[0] : null
  const rank = (Object.entries(score) as [keyof typeof score, number][]).sort((a, b) => b[1] - a[1]), [cat, top] = rank[0], [cat2, second] = rank[1]
  const pick = (c: string) => ev.filter((e) => e.cat === c).sort((a, b) => b.w - a.w).slice(0, 3).map(({ quote, why, at }) => ({ quote, why, at }))
  if (REFUSE.test(last)) return { ...none('Says they are not interested, or wrong number', true, 'Says they are not interested, or this is a wrong number.'), evidence: [{ quote: clip(texts[texts.length - 1].body), why: 'refusal', at: texts[texts.length - 1].at ?? null }] }
  if (!top) {
    const longest = texts.reduce((a, b) => (b.body.length > a.body.length ? b : a))
    if (single) return { ...none('Names a course but asks nothing yet', true, `Mentioned ${single}. No question yet.`), evidence: [{ quote: clip(texts.find((m) => COURSES.some(([re, c]) => c === single && re.test(clean(m.body))))!.body), why: 'course name', at: null }] }
    if (clean(longest.body).replace(/[^\p{L}\p{M}\p{N} ]/gu, ' ').split(' ').filter(Boolean).length >= 5) return none('The rules did not understand this message', true, 'Wrote something the rules do not know.', [{ quote: clip(longest.body), why: 'not understood', at: longest.at ?? null }])
    return none(null, false, 'No clear request yet.')
  }
  const mixed = second >= 2 || (second === 1 && top === 1), words = cat === 'admissions' ? [...topics].join(', ') : [...new Set(ev.filter((e) => e.cat === cat).map((e) => e.why))].join(', ')
  const confidence = mixed ? 0.5 : top >= 3 ? 0.9 : top === 2 ? 0.8 : 0.4
  const about = single ? ` for ${single}` : list.length > 1 ? `. Courses mentioned: ${list.join(', ')}` : ''
  const summary = { admissions: `Asked about ${words || 'a course'}${about}.`, student: `Student needs help: ${words}.`, jobs: `Asked about: ${words}.`, partner: `Contact about: ${words}.` }[cat]
  return { category: cat, confidence, needs_review: confidence < 0.7, reason: mixed ? `Mixed: ${CATEGORY[cat]} and ${CATEGORY[cat2]}` : confidence < 0.7 ? 'Not enough to be sure' : null,
    course: cat === 'admissions' || score.admissions >= 2 ? single : null, topics: [...topics], summary, evidence: mixed ? [...pick(cat).slice(0, 2), ...pick(cat2).slice(0, 2)] : pick(cat), spam: false }
}

/** Reads text copied or exported from WhatsApp. Lines without a date and name belong to the message above. */
export function parsePaste(raw: string): { sender: string; at: string | null; body: string }[] {
  const text = raw.replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/[\u202f\u00a0]/g, ' ').replace(/\r/g, '').slice(0, 60000), out: { sender: string; at: string | null; body: string }[] = []
  const D = '(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{2,4})', T = '(\\d{1,2}):(\\d{2})(?::\\d{2})? ?([ap]\\.?m\\.?)?'
  const forms = [new RegExp(`^\\[${D},? ${T}\\] ([^:]{1,60}): ?(.*)$`, 'i'), new RegExp(`^${D},? ${T} - ([^:]{1,60}): ?(.*)$`, 'i')]
  const copied = new RegExp(`^\\[${T},? ${D}\\] ([^:]{1,60}): ?(.*)$`, 'i'), system = new RegExp(`^(\\[?${D},? ${T}\\]?( -)? )[^:]*$`, 'i')
  const iso = (d: string, m: string, y: string, h: string, min: string, ap?: string) => {
    let hh = Number(h) % (ap ? 12 : 24); if (ap && /^p/i.test(ap)) hh += 12
    let day = Number(d), mon = Number(m); if (mon > 12) [day, mon] = [mon, day]
    const t = new Date(`${y.length === 2 ? '20' + y : y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${min}:00+05:30`); return Number.isNaN(t.getTime()) || t.getTime() > Date.now() + 864e5 ? null : t.toISOString()
  }
  for (const line of text.split('\n')) {
    const a = forms.map((f) => line.match(f)).find(Boolean), b = a ? null : line.match(copied)
    if (a) out.push({ at: iso(a[1], a[2], a[3], a[4], a[5], a[6]), sender: a[7].trim(), body: a[8] })
    else if (b) out.push({ at: iso(b[4], b[5], b[6], b[1], b[2], b[3]), sender: b[7].trim(), body: b[8] })
    else if (system.test(line)) continue
    else if (out.length) out[out.length - 1].body += '\n' + line
    else if (line.trim()) out.push({ sender: '', at: null, body: line })
  }
  return out.map((m) => ({ ...m, body: m.body.trim().slice(0, 4000) })).filter((m) => m.body && !/^(messages and calls are end-to-end encrypted|this message was deleted|you deleted this message)/i.test(m.body)).slice(-200)
}
