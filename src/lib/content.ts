// Content Studio: types and words shared by the server and the screens.
export type CStatus = 'assigned' | 'in_progress' | 'submitted' | 'changes_requested' | 'production_approved' | 'final_approved' | 'scheduled' | 'published' | 'cancelled'
export type Format = 'reel' | 'carousel' | 'static' | 'story'
export type CRole = 'creator' | 'production' | 'final'
export type Item = {
  id: string; title: string; format: Format; platform: string; audience: string | null; takeaway: string | null; angle: string | null; cta: string | null; links: string[]; course: string | null; campaign: string | null
  priority: 'urgent' | 'high' | 'normal' | 'low'; due_at: string; publish_at: string | null; owner_id: string; assigner_id: string | null; status: CStatus; current_version: number; hook: string | null; visual: string | null
  published_platform: string | null; published_url: string | null; published_at: string | null; published_version: number | null; created_at: string; updated_at: string
}
export type Source = { claim: string; reference: string; credit: string }
export type Fields = { hook: string; script: string; ending: string; design: string; caption: string; hashtags: string[]; cta: string; cta_url: string; sources: Source[]; no_facts: boolean; visual: string; note: string; project_url: string; master_url: string }
export type Media = { id: string; item_id: string; kind: 'video' | 'image' | 'cover'; path: string; name: string; mime: string; bytes: number; width: number | null; height: number | null; seconds: number | null; pos: number; status: 'uploading' | 'ready' | 'removed'; in_draft: boolean; submitted: boolean }
export type Version = { item_id: string; n: number; fields: Fields; media: string[]; covers: string[]; cover: string | null; cover_by: string | null; cover_at: string | null; submitted_by: string | null; submitted_at: string; changes_by: string | null; changes_at: string | null; changes_note: string | null; production_by: string | null; production_at: string | null; final_by: string | null; final_at: string | null }
export type CComment = { id: string; n: number; parent_id: string | null; author_id: string | null; author_name: string; field: string; at_seconds: number | null; body: string; must_fix: boolean; fixed_at: string | null; created_at: string }
export type Check = { n: number; key: string; value: 'yes' | 'no' | 'na'; checked_by: string | null }
export type CEvent = { id: number; n: number | null; kind: string; detail: string | null; actor_name: string; created_at: string }

export const FORMATS: Record<Format, string> = { reel: 'Reel', carousel: 'Carousel', static: 'Static post', story: 'Story' }
export const PLATFORMS = ['Instagram', 'LinkedIn', 'YouTube', 'Facebook', 'WhatsApp', 'Other']
export const PRIORITY: Record<Item['priority'], string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' }
export const STATUS: Record<CStatus, { label: string; tone: 'blue' | 'green' | 'amber' | 'red' | 'grey' }> = {
  assigned: { label: 'Assigned', tone: 'grey' }, in_progress: { label: 'In progress', tone: 'grey' }, submitted: { label: 'Submitted for review', tone: 'blue' }, changes_requested: { label: 'Changes requested', tone: 'amber' },
  production_approved: { label: 'Production approved', tone: 'blue' }, final_approved: { label: 'Final approved', tone: 'green' }, scheduled: { label: 'Scheduled', tone: 'green' }, published: { label: 'Published', tone: 'green' }, cancelled: { label: 'Cancelled', tone: 'grey' },
}
export const CHECKS: [string, string][] = [['logo', 'Transparent NaukriSala logo, no white box'], ['no_captions', 'No burned-in captions or subtitles'], ['phone_clear', 'Text and graphics clear on a phone'], ['credits', 'Source credits correct on screen'], ['one_cta', 'One clear CTA']]
/** What a comment can point to. The label for "design" depends on the format. */
export const TARGETS: [string, string][] = [['video', 'Video'], ['cover', 'Cover'], ['hook', 'Hook'], ['script', 'Script'], ['ending', 'Ending'], ['design', 'Text on the design'], ['caption', 'Caption'], ['hashtags', 'Hashtags'], ['cta', 'CTA'], ['claim', 'Claim'], ['source', 'Source'], ['general', 'Overall']]
export const targetsFor = (f: Format) => TARGETS.filter(([k]) => (f === 'reel' ? k !== 'design' : f === 'story' ? !['script', 'ending', 'hook'].includes(k) : !['video', 'script', 'ending', ...(f === 'static' ? ['hook'] : [])].includes(k)))
export const targetLabel = (k: string) => TARGETS.find(([x]) => x === k)?.[1] ?? 'Overall'
export const designLabel = (f: Format) => (f === 'carousel' ? 'Text on each slide' : f === 'story' ? 'Text and stickers (poll, link…)' : 'Text on the image')
export const EMPTY: Fields = { hook: '', script: '', ending: '', design: '', caption: '', hashtags: [], cta: '', cta_url: '', sources: [], no_facts: false, visual: '', note: '', project_url: '', master_url: '' }
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
export const mb = (b: number) => (b < 1048576 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1048576).toFixed(1) + ' MB')

export const OPEN: CStatus[] = ['assigned', 'in_progress', 'changes_requested']
export const isOverdue = (i: Pick<Item, 'status' | 'due_at'>) => OPEN.includes(i.status) && new Date(i.due_at).getTime() < Date.now()
/** Who has to do something now, in one short line. */
export function nextStep(i: Item, me: { id: string; crole: CRole }, names: { owner: string; production: string; final: string }): { who: string; text: string; mine: boolean } {
  const s = i.status, you = (w: 'owner' | 'production' | 'final') => (w === 'owner' ? me.id === i.owner_id : me.crole === w)
  const r = (w: 'owner' | 'production' | 'final', text: string) => ({ who: you(w) ? 'You' : names[w], text, mine: you(w) })
  if (s === 'assigned' || s === 'in_progress') return r('owner', s === 'assigned' ? 'to start' : 'to finish and submit')
  if (s === 'changes_requested') return r('owner', 'to fix and submit again')
  if (s === 'submitted') return r('production', 'to check production')
  if (s === 'production_approved') return r('final', 'to give final approval')
  if (s === 'final_approved') return r('production', 'to plan and post it')
  if (s === 'scheduled') return r('production', 'to post it, then mark it published')
  return { who: '', text: s === 'published' ? 'Live' : 'Closed', mine: false }
}
/** Reads "#kyc aml, #careers" into clean tags without repeats. */
export function parseTags(raw: string): string[] {
  const out: string[] = []
  for (const w of raw.split(/[\s,#]+/)) { const t = w.replace(/[^\p{L}\p{N}\p{M}_]/gu, ''); if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase()) && out.length < 30) out.push(t) }
  return out
}
const STOP = new Set(['what', 'with', 'from', 'your', 'this', 'that', 'have', 'reel', 'post', 'about', 'explained', 'seconds', 'does', 'into', 'more', 'know', 'naukrisala', 'video'])
const words = (s: string) => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\p{M} ]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))
/** Older topics that look like this one, so ideas are not repeated by accident. */
export function similar<T extends { id: string; title: string; hook: string | null }>(title: string, list: T[], self?: string): T[] {
  const a = words(title); if (!a.size) return []
  return list.map((x) => { const b = words(x.title + ' ' + (x.hook ?? '')); const hit = [...a].filter((w) => b.has(w)).length; return { x, score: hit / a.size, hit } })
    .filter((r) => r.x.id !== self && (r.score >= 0.6 || r.hit >= 3)).sort((p, q) => q.score - p.score).slice(0, 3).map((r) => r.x)
}
