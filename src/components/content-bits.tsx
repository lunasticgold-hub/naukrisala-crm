'use client'

import { ChevronLeft, ChevronRight, Clapperboard, Copy, Download, FileX2, GalleryHorizontalEnd, Image as ImageIcon, Smartphone } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { useRouter } from 'next/navigation'
import { clock, FORMATS, isOverdue, mb, STATUS, type Format, type Item, type Media } from '@/lib/content'
import { shortWhen } from '@/lib/leads'
import { useToast } from './client'
import { button, Pill } from './ui'

const ICON = { reel: Clapperboard, carousel: GalleryHorizontalEnd, static: ImageIcon, story: Smartphone }
export const FormatIcon = ({ f, size = 20 }: { f: Format; size?: number }) => { const I = ICON[f]; return <I size={size} strokeWidth={1.8} aria-label={FORMATS[f]} /> }
export const StatusPill = ({ s }: { s: Item['status'] }) => <Pill tone={STATUS[s].tone}>{STATUS[s].label}</Pill>
export const Due = ({ i }: { i: Pick<Item, 'status' | 'due_at'> }) => <span className={isOverdue(i) ? 'font-semibold text-bad' : ''}>{isOverdue(i) ? 'Overdue, was ' : 'Due '}{shortWhen(i.due_at)}</span>
export function CopyButton({ text, label, primary }: { text: string; label: string; primary?: boolean }) {
  const toast = useToast()
  return <button type="button" disabled={!text.trim()} onClick={async () => { try { await navigator.clipboard.writeText(text); toast({ ok: true, message: 'Copied.' }) } catch { toast({ ok: false, message: 'Could not copy. Select the text and copy it.' }) } }} className={button(primary ? 'primary' : 'secondary', 'sm')}><Copy size={16} /> {label}</button>
}

/** The video or slides. Files open through links that end after two hours. */
export function Preview({ media, cover, urls, format, player }: { media: Media[]; cover?: Media; urls: Record<string, string>; format: Format; player: RefObject<HTMLVideoElement | null> }) {
  const [at, setAt] = useState(0); const [tried, setTried] = useState(false); const [bad, setBad] = useState(false); const router = useRouter(); const strip = useRef<HTMLDivElement>(null)
  const list = [...media.filter((m) => m.kind !== 'cover')].sort((a, b) => a.pos - b.pos); const m = list[Math.min(at, list.length - 1)]
  useEffect(() => { setAt(0); setBad(false) }, [media.map((x) => x.id).join()]) // eslint-disable-line react-hooks/exhaustive-deps
  const url = m && urls[m.id]
  const lost = () => { if (!tried) { setTried(true); router.refresh() } else setBad(true) } // the link ended: get a new one, once
  const box = `mx-auto flex w-full items-center justify-center overflow-hidden rounded-xl bg-[#111] ${format === 'reel' || format === 'story' ? 'aspect-[9/16] max-h-[68dvh] lg:max-h-[calc(100dvh-13rem)]' : 'aspect-[4/5] max-h-[68dvh]'}`
  const style = { maxWidth: format === 'reel' || format === 'story' ? 'min(100%, calc(68dvh * 9 / 16))' : 'min(100%, calc(68dvh * 4 / 5))' }
  if (!m) return <div className={box} style={style}><p className="flex flex-col items-center gap-2 p-6 text-center text-sm text-white/70"><FormatIcon f={format} size={28} /> Nothing uploaded yet</p></div>
  if (m.status === 'removed' || !url || bad) return <div className={box} style={style}><p className="flex flex-col items-center gap-2 p-6 text-center text-sm text-white/80"><FileX2 size={28} aria-hidden /> {m.status === 'removed' ? 'This file was removed to save space. The text and reviews are kept.' : 'This file cannot be played here. Download it, or ask for an MP4 (H.264).'}</p></div>
  return (
    <div>
      <div className={box} style={style}>
        {m.kind === 'video' ? <video ref={player} key={m.id} src={url} poster={cover && cover.status === 'ready' ? urls[cover.id] : undefined} controls playsInline preload="metadata" onError={lost} className="size-full object-contain" />
          : <img key={m.id} src={url} alt={`${FORMATS[format]} image ${at + 1}`} onError={lost} className="size-full object-contain" />}
      </div>
      {list.length > 1 && <div className="mt-2 flex items-center justify-center gap-2">
        <button type="button" aria-label="Previous slide" disabled={at === 0} onClick={() => setAt(at - 1)} className={button('secondary', 'sm') + ' !px-2.5'}><ChevronLeft size={18} /></button>
        <span className="min-w-20 text-center text-sm font-semibold tabular-nums">Slide {at + 1} of {list.length}</span>
        <button type="button" aria-label="Next slide" disabled={at === list.length - 1} onClick={() => setAt(at + 1)} className={button('secondary', 'sm') + ' !px-2.5'}><ChevronRight size={18} /></button></div>}
      <div ref={strip} className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-muted">
        <span>{[m.width && `${m.width} × ${m.height}`, m.seconds && clock(m.seconds), mb(m.bytes)].filter(Boolean).join(' · ')}</span>
        <a href={`${url}&download=${encodeURIComponent(m.name)}`} className="inline-flex min-h-9 items-center gap-1 font-semibold text-blue-text"><Download size={14} /> Download</a>
        {cover?.status === 'ready' && urls[cover.id] && <a href={urls[cover.id]} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1 font-semibold text-blue-text"><ImageIcon size={14} /> Cover</a>}
      </div>
    </div>
  )
}
