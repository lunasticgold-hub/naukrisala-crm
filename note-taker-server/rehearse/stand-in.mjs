// A full rehearsal inside the real, locked containers: a stand-in Google Meet and a stand-in CRM in one small program.
// It proves that the bot starts, asks to join, waits, is admitted, hears speech, leaves and hands over text. Test machines only.
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'

let asked = null, admitted = false, spoken = 0, left = false, joined = false, over = false
const seen = [], texts = []
const page = `<!doctype html><html lang=en><body><main id=m></main><script>
const m=document.getElementById('m'),api=(p,b)=>fetch(p,{method:'POST',body:JSON.stringify(b||{})}).catch(()=>{});let mic=true,cam=true,on=false;
m.innerHTML='<h1>What\\'s your name?</h1><input type=text jsname=x aria-label="Your name"><button id=mic aria-label="Turn off microphone">m</button><button id=cam aria-label="Turn off camera">c</button><button id=ask><span>Ask to join</span></button>';
document.getElementById('mic').onclick=e=>{mic=false;e.target.setAttribute('aria-label','Turn on microphone')};document.getElementById('cam').onclick=e=>{cam=false;e.target.setAttribute('aria-label','Turn on camera')};
document.getElementById('ask').onclick=()=>{const name=document.querySelector('input').value;api('/_asked',{name,mic,cam});m.innerHTML='<p>Asking to be let in...</p>';setInterval(async()=>{const s=await(await fetch('/_state')).json();if(s.admitted&&!on){on=true;call(name)}},700)}
function call(name){m.innerHTML='<div data-participant-id=p0 aria-label="'+name+'"><span data-self-name="'+name+'" class=notranslate>'+name+'</span></div><div data-participant-id=p1 id=p1 aria-label="Asha Test"><span class=notranslate>Asha Test</span></div><div role=toolbar><button aria-label="Share screen">s</button><button aria-label="Leave call">x</button></div>';
document.querySelector('[aria-label="Leave call"]').onclick=()=>{api('/_left');m.innerHTML='<p>You left the meeting</p>'};play()}
async function play(){const ctx=new AudioContext(),d=ctx.createMediaStreamDestination(),a=document.createElement('audio');a.srcObject=d.stream;a.autoplay=true;document.body.append(a);a.play();
await new Promise(r=>setTimeout(r,5000));for(const f of['1','2']){const b=await ctx.decodeAudioData(await(await fetch('/voice/'+f)).arrayBuffer());const s=ctx.createBufferSource();s.buffer=b;s.connect(d);p1.classList.add('Oaajhc');s.start();await new Promise(r=>s.onended=r);p1.classList.remove('Oaajhc');await new Promise(r=>setTimeout(r,1500))}api('/_spoken')}
</script></body></html>`

function crm(p) {
  if (p.status && seen.at(-1) !== p.status) { seen.push(p.status); console.log('state:', p.status, p.why ?? '') }
  for (const s of p.segs ?? []) { texts.push(s); console.log('text:', s.speaker, '|', s.text) }
  if (p.status === 'done') { finish(p.why); return { cmd: null, wait: 2 } }
  if (!joined && p.health?.at) { joined = true; console.log('health:', JSON.stringify(p.health)); return { cmd: 'join', run: 'r1', url: 'http://localhost:8443/meet', name: 'NaukriSala Notes', words: [], wait: 2 } }
  if (spoken && Date.now() - spoken > 8000 && !left) return { cmd: 'leave', run: 'r1', wait: 2 }
  return { cmd: null, wait: 2 }
}
function finish(why) {
  if (over) return; over = true
  const said = texts.map((t) => t.text).join(' ').toLowerCase()
  const ok = { asked: asked?.name === 'NaukriSala Notes', muted: asked?.mic === false && asked?.cam === false, waited: seen.includes('lobby'), listened: seen.includes('listening'), left, words: /meeting|student|batch|january/.test(said), speaker: texts.some((t) => t.speaker === 'Asha Test') }
  const pass = Object.values(ok).every(Boolean)
  console.log(`REHEARSAL ${pass ? 'PASS' : 'FAIL'}`, JSON.stringify({ why, ...ok })); setTimeout(() => process.exit(pass ? 0 : 1), 3000)
}
createServer((q, r) => {
  let b = ''; q.on('data', (c) => { b += c }); q.on('end', () => {
    const u = q.url.split('?')[0], j = (o) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(o)) }
    if (u === '/rest/v1/rpc/note_bot_sync') return j(crm(JSON.parse(b).p))
    if (u === '/_state') return j({ admitted })
    if (u === '/_asked') { asked = JSON.parse(b); console.log('asked to join:', b); setTimeout(() => { admitted = true }, 6000); return j({}) }
    if (u === '/_spoken') { spoken = Date.now(); return j({}) }
    if (u === '/_left') { left = true; return j({}) }
    if (u.startsWith('/voice/')) { const f = new URL(`./voice/${u.slice(7).replace(/\W/g, '')}.wav`, import.meta.url); if (existsSync(f)) return r.end(readFileSync(f)) }
    r.setHeader('content-type', 'text/html'); r.end(page)
  })
}).listen(8443, '127.0.0.1')
setTimeout(() => { console.log('took too long; states:', seen.join(' > ')); finish('timeout') }, 15 * 60_000)
