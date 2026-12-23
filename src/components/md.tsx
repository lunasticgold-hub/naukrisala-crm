import Link from 'next/link'
import { Fragment, type ReactNode } from 'react'

// Small, safe Markdown for Brain pages: headings, lists, checklists, tables, bold/italic/code, links. No raw HTML is ever rendered.
const safeUrl = (u: string) => (/^(https?:\/\/|mailto:|tel:|\/)/i.test(u) ? u : null)

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|`[^`]+`|\[[^\]]+\]\([^)\s]+\)|https?:\/\/[^\s)]+|\[\[[^\]]+\]\])/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const t = m[0], k = `${key}-${i++}`
    if (t.startsWith('**')) out.push(<strong key={k}>{t.slice(2, -2)}</strong>)
    else if (t.startsWith('[[')) out.push(<mark key={k} className="rounded bg-warn-bg px-0.5 text-ink">{t.slice(2, -2)}</mark>)
    else if (t.startsWith('`')) out.push(<code key={k} className="rounded bg-tint px-1 py-0.5 text-[0.9em]">{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) { const [, label, url] = t.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/) ?? []; const u = url && safeUrl(url); if (u?.startsWith('/') && /^\d+$/.test(label)) out.push(<Link key={k} href={u} aria-label={`Source ${label}`} className="mx-0.5 inline-flex min-w-5 -translate-y-0.5 items-center justify-center rounded-full bg-tint px-1.5 text-xs font-bold not-italic leading-5 text-blue-text">{label}</Link>); else out.push(u ? <a key={k} href={u} target={u.startsWith('/') ? undefined : '_blank'} rel="noreferrer" className="font-medium text-blue-text underline underline-offset-2">{label}</a> : label) }
    else if (t.startsWith('http')) out.push(<a key={k} href={t} target="_blank" rel="noreferrer" className="break-all font-medium text-blue-text underline underline-offset-2">{t}</a>)
    else out.push(<em key={k}>{t.slice(1, -1)}</em>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
/** For search snippets: shows [[match]] highlighted, nothing else. */
export const Snippet = ({ text }: { text: string }) => <>{text.split(/(\[\[[^\]]+\]\])/).map((p, i) => (p.startsWith('[[') ? <mark key={i} className="rounded bg-warn-bg px-0.5 text-ink">{p.slice(2, -2)}</mark> : <Fragment key={i}>{p}</Fragment>))}</>

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let i = 0, k = 0
  while (i < lines.length) {
    const l = lines[i]
    if (!l.trim()) { i++; continue }
    const h = l.match(/^(#{1,3})\s+(.*)$/)
    if (h) { const T = (['h2', 'h3', 'h4'] as const)[h[1].length - 1]; blocks.push(<T key={k++} className={h[1].length === 1 ? 'mt-6 text-xl font-bold' : h[1].length === 2 ? 'mt-5 text-lg font-semibold' : 'mt-4 font-semibold'}>{inline(h[2], k)}</T>); i++; continue }
    if (/^\s*[-*]\s+/.test(l)) {
      const items: ReactNode[] = []
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
        const t = lines[i].replace(/^\s*[-*]\s+/, ''); const box = t.match(/^\[( |x|X)\]\s+(.*)$/)
        items.push(box ? <li key={i} className="flex list-none items-start gap-2"><input type="checkbox" checked={box[1] !== ' '} readOnly aria-label={box[2]} className="mt-1 size-4 shrink-0" /><span>{inline(box[2], i)}</span></li> : <li key={i}>{inline(t, i)}</li>)
        i++
      }
      blocks.push(<ul key={k++} className="ml-5 list-disc space-y-1">{items}</ul>); continue
    }
    if (/^\s*\d+[.)]\s+/.test(l)) {
      const items: ReactNode[] = []
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(<li key={i}>{inline(lines[i].replace(/^\s*\d+[.)]\s+/, ''), i)}</li>); i++ }
      blocks.push(<ol key={k++} className="ml-5 list-decimal space-y-1">{items}</ol>); continue
    }
    if (/^\|.*\|\s*$/.test(l)) {
      const rows: string[][] = []
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) { if (!/^\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim())); i++ }
      blocks.push(<div key={k++} className="overflow-x-auto"><table className="w-full border-collapse text-sm"><tbody>{rows.map((r, ri) => <tr key={ri} className="border-b border-line">{r.map((c, ci) => ri === 0 ? <th key={ci} className="px-2 py-1.5 text-left font-semibold">{inline(c, ci)}</th> : <td key={ci} className="px-2 py-1.5 align-top">{inline(c, ci)}</td>)}</tr>)}</tbody></table></div>); continue
    }
    if (/^>\s?/.test(l)) { const q: string[] = []; while (i < lines.length && /^>\s?/.test(lines[i])) { q.push(lines[i].replace(/^>\s?/, '')); i++ } blocks.push(<blockquote key={k++} className="whitespace-pre-line border-l-4 border-blue pl-3 italic">{inline(q.join('\n'), k)}</blockquote>); continue }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|\s*[-*]\s+|\s*\d+[.)]\s+|\||>)/.test(lines[i])) { para.push(lines[i]); i++ }
    blocks.push(<p key={k++} className="whitespace-pre-line">{inline(para.join('\n'), k)}</p>)
  }
  return <div className="space-y-3 break-words leading-relaxed">{blocks}</div>
}
