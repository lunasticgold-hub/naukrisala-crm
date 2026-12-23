# NaukriSala CRM

Leads, calls and team tasks in one place. Next.js, Tailwind CSS and Supabase, hosted on Vercel.

**What it does:** leads (list, board, Lead 360, import, website form, round-robin), call queue with outcomes and WhatsApp templates, tasks with the Admin review gate, daily updates, team workflow, reports, meetings with recording, transcription, AI notes and proposed tasks, WhatsApp alerts, Gmail notes. Works on phone (installable, works offline) and laptop.

**Monthly cost: ₹0.** Everything runs on free plans and open-source software. See [Zero-cost architecture](#zero-cost-architecture).

Roles: **Admin → Manager → Caller**. There is no Team Lead role.

## Go live (about 20 minutes, no coding)

Keep every key and password inside Supabase and Vercel. Do not send them on WhatsApp, email or chat.

### 1. Supabase (database and login)
1. At supabase.com, create a new project. Region: **Mumbai (ap-south-1)**.
2. Open **SQL Editor** and run each file in `supabase/migrations`, in order. Do this once.
3. Set a one-time setup code: `insert into app.secrets values ('setup_code', extensions.crypt('YOUR-CODE', extensions.gen_salt('bf')));`
4. In **Authentication** settings, turn **off** "Allow new users to sign up". Only the Admin adds people.

### 2. GitHub (keeps the code)
Create a **private** repository and upload everything in this folder.

### 3. Vercel (puts it online)
1. Import the GitHub repository.
2. Add these environment variables, then deploy:

| Name | Where to get it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase, project settings, API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Same page, the anon or publishable key |
| `SITE_URL` | Your app address, for example `https://crm.naukrisala.in` |

3. In Supabase, **Authentication, URL Configuration**: set Site URL to your app address and add `https://YOUR-ADDRESS/auth/confirm` to Redirect URLs.

### 4. First Admin
Open your app address. It shows the setup screen while there is no Admin. Enter the one-time setup code, your name, email and password. The setup screen then closes for good.

## Add team members
**Settings, Team members, Add member.** Fill in name, login email, role, who they report to and daily targets. You get a temporary password, shown once. They choose their own password at first login.

Add Managers before the Callers who report to them. People are deactivated, never deleted, so their history stays.

## Forgot password
An Admin can reset anyone's password from **Team members**. The email link also exists, but Supabase's built-in email is only for testing. Connect your own email service (Supabase, Authentication, SMTP) before relying on it.

## Test users
**Settings, Sample data** adds one sample Manager and two sample Callers, marked with an amber "Sample" label. The same screen clears them.

## For developers
- `npm install`, copy `.env.example` to `.env.local`, `npm run dev`
- `npm run test:permissions` tests every role straight against the database API. Use a local or throwaway Supabase project with an empty database.
- `supabase/migrations`: tables, hierarchy rules, row-level security, audit log
- `src/lib/actions.ts`: everything that changes data
- `src/proxy.ts`: session refresh and idle logout (`SESSION_IDLE_HOURS`, default 72)

No Supabase server key is needed: adding people, resetting passwords and deactivating are done by protected database functions that check the caller is an active Admin.

## Team workspace (v2)

The CRM is now the whole team's workspace, not only the calling team's.

- **Hierarchy**: 3 roles (Admin, Manager, Member) plus departments and reporting lines. Someone can have two managers (Sneha and Divyanka report to Abhigyan and Tanisha) and dotted "coordinates with" lines (Tutor → Tanisha). Planned roles and "Owner TBC" appear on the org chart. Admin edits all of it in **Settings → Organisation** (audit-logged); the main manager stays in Settings → Team members.
- **Seeded people**: Tanisha, Vandana, Sneha, Divyanka and Kushagra have logins (usernames = first names). Their passwords were never shown to anyone: open Settings → Team members → **Get login** on each row to hand it over. Everyone sets their own password at first login.
- **Visibility** (enforced in the database): everyone sees the people directory, org chart, progress summaries, department boards, Brain, and the titles/status of teammates' tasks. Lead phone numbers stay with Calling, Managers and Admin. Finance/HR tasks marked private show only to the assignee, the person who gave it and Admin (plus HR for HR tasks); counts still add up. Manager feedback is private to the person, their managers and Admin.
- **Tasks**: comments with @mentions, links and files (Supabase Storage, 10 MB each), progress %, blocked with reason (managers + Admin are alerted after 24 hours), a Brain page per task, and a team board (drag on laptops). Admin tasks go live at once; others wait in the Review Queue, as before.
- **Progress**: People → Progress shows red/amber/green per person with the formula on screen, filters by department and reporting line, CSV export. Thresholds are in Settings → Organisation. A summary goes to Admin every Monday at 9 AM.
- **Brain**: SOPs, scripts, FAQs, decisions and meeting notes by department; instant search; **Ask Brain** answers with the free server's local AI only from Brain pages, with links to the sources. Without the free server it shows search results, clearly labelled. Members suggest edits; department leads, Managers and Admin publish. Every save is a version you can compare and restore. 8 starter pages were added as drafts for Admin to check and publish.
- **Schedule a call with Abhigyan**: Mon–Sat 3:00–5:30 PM and 9:00–11:30 PM by default (Settings → Call booking). Busy times on Abhigyan's Google Calendar are hidden and a Google Meet link is created once Google is connected (connect again once to grant the new "create events" permission); otherwise a Jitsi link is used. Reminders 1 hour and 10 minutes before, in-app and on WhatsApp.

## Delete, roles, call comments, Brain AI (v3)

- **Trash:** a deleted record is moved out of the live tables into `trash_items` with everything linked to it, so no list, report or AI answer can show it. Restore within 30 days; a nightly job removes older items. Permanent delete is Admin only (type DELETE). Everything is in the audit log. Settings → Data and Trash.
- **Sample data:** anything named `[Sample] ...` is marked `is_sample` by the database. Admin deletes all of it in one tap.
- **Roles:** Team progress, Departments and People are for Admin and Manager, enforced in the database. Members see their own progress and department. Finance numbers are Admin only, unless Admin adds a Manager to that department.
- **Call comments:** stored in `calls.note`. Required for Call Later, Not Interested, Enrolled Elsewhere and Converted. The caller can edit for 24 hours.
- **Brain AI:** `src/app/api/brain/chat` uses Groq's Free plan by default (no card, cannot charge). The key is read only from the server variable `GROQ_API_KEY` (Vercel → Settings → Environment Variables, Sensitive, Production, then redeploy). After that press "Test key and switch on" in Settings → Brain AI. Only the best matching Brain pages are sent, because the plan allows 8,000 tokens a minute. If one free model is full the next one answers; if all are full, Brain shows search results. Claude models stay available as a paid option with `ANTHROPIC_API_KEY` and a hard monthly cap. Models, prices and sizes: `src/lib/brain-ai.ts`.
- **Tests:** `node tests/workspace.mjs && node tests/v3.mjs` on a fresh local database; `node tests/mock-claude.mjs` is a local stand-in for the Claude API.

## Zero-cost architecture

```
 Phone / laptop (CRM web app, installable, offline queue)
        │
        ▼
 Vercel free ── CRM pages + server actions ──────────────► Google APIs (free quotas)
        │                                                    Calendar read, Gmail send
        ▼                                                    (Admin's own account, on his click)
 Supabase free ── database, logins, row-level security,
        │          queues: WhatsApp messages, transcription jobs,
        │          schedules (pg_cron): reminders, digests, retention, health
        ▲
        │ worker_* functions + worker key (no service key)
        │
 Free always-on server (Oracle Cloud Always Free ARM VM, or any always-on PC)
   ├─ Caddy ─ free HTTPS on <ip>.sslip.io
   ├─ worker (Node) ─ Baileys WhatsApp (linked device, QR / pairing code)
   │                 recordings in (Opus 32 kbps), retention deletion, backups
   ├─ faster-whisper ─ speech to text (English / Hindi / Hinglish)
   ├─ pyannote (optional) ─ who spoke when
   ├─ Ollama ─ local AI: summary, decisions, action items (strict JSON)
   └─ Jitsi Meet ─ free team meeting rooms
```

The CRM never waits for the free server. If it is down: in-app notifications still arrive, WhatsApp messages wait in the queue
(and can be sent by hand with one tap), recordings can be uploaded later. You get an alert after 15 minutes offline.

### What costs what

| Part | Plan | Monthly cost | Free limit to know |
|---|---|---|---|
| Vercel | Hobby | ₹0 | Personal/non-commercial use per Vercel terms; 100 GB transfer |
| Supabase | Free | ₹0 | 500 MB database, 1 GB storage; the project pauses after 7 days with no use |
| Oracle Cloud VM | Always Free (Ampere A1, 4 cores, 24 GB RAM, 200 GB disk) | ₹0 | Card needed to sign up (not charged); ARM shape may be "out of capacity" in a region: retry or use a home PC |
| Google Calendar + Gmail API | Free quota | ₹0 | Gmail sends about 500 emails/day from a normal account |
| WhatsApp (linked device) | Your own number | ₹0 | Low volume, internal only; risk of restriction if misused |
| Whisper, Ollama, Jitsi, Baileys, pyannote | Open source | ₹0 | Speed depends on the free server |

**Total: ₹0 a month.** Nothing switches to a paid service by itself. The optional "online AI fallback" is off by default and,
if turned on, may only point at a free-tier API you choose.

### Honest trade-offs
- Transcription on the free ARM server: a 1-hour meeting usually takes **30–60 minutes** (model `large-v3-turbo`). `medium`/`small` are faster and less accurate in Hindi.
- Local AI notes (qwen2.5 7B) are good, not perfect. Every task quotes the exact transcript line; unsure owner or deadline = "Needs Admin confirmation"; nothing goes live without your approval.
- No bot joins Google Meet, Zoom or Teams (their rules forbid unofficial bots). For those: **Record** in the CRM (laptop can capture the meeting tab's sound) or **upload** the recording/transcript.
- Team meetings use your own Jitsi rooms. Jibri (server-side recording) needs an x86 VM, so on the free ARM server the CRM records from the browser instead; speaker names come from pyannote (if enabled) or one-tap renaming, not per-person tracks.
- Linked-device WhatsApp can get a number restricted if it sends a lot or sends marketing. Use a separate number, keep it internal.

## Free server setup

About 30 minutes, once.

1. **CRM → Settings → Free server → Make server key.** Copy it (shown once). Keep it out of chat and WhatsApp.
2. **Create the free VM:** sign up at cloud.oracle.com (Always Free). Compute → Create instance → Ubuntu 22.04 → shape **VM.Standard.A1.Flex, 4 OCPU, 24 GB** → add your SSH key → Create.
   Then Networking → your VCN → Security list → add ingress rules: TCP 80, TCP 443, UDP 10000 from 0.0.0.0/0.
3. **On the VM** (SSH in):
   ```
   git clone https://github.com/lunasticgold-hub/naukrisala-crm && cd naukrisala-crm/worker/deploy
   bash setup.sh
   ```
   It asks for the publishable key (from Vercel settings, starts `sb_publishable_`) and the server key, makes a free HTTPS name
   (`worker.<your-ip>.sslip.io`, `meet.<your-ip>.sslip.io`), starts Jitsi, the worker, Ollama and Caddy, and downloads the AI model (~4.7 GB).
4. In the CRM, **Settings → Free server** shows **Online** within a minute.
5. **Optional speaker names:** make a free account at huggingface.co, accept the terms of `pyannote/speaker-diarization-3.1`,
   create a read token, put it in `worker/deploy/.env` as `HF_TOKEN=`, then `docker compose build --build-arg DIARIZE=1 && docker compose up -d`.

Using a home PC instead: install Docker, then run the same `setup.sh` on Ubuntu/WSL. The PC must stay on, and ports 80/443 must reach it (or use the VM).

### Connect WhatsApp (QR)
CRM → Settings → WhatsApp → **Free: linked WhatsApp** → **Connect WhatsApp**. On the phone that will send alerts: WhatsApp → Settings →
Linked devices → Link a device → scan. On a phone only, choose **Pairing code** and type the 8-letter code instead. It stays linked
after restarts (session encrypted with `SESSION_SECRET`, also backed up encrypted to the database). **Disconnect** unlinks at once.
Add each person's WhatsApp number in **Team → ⋮ → WhatsApp number**; people without a number get in-app alerts only.

### Meetings, recording, transcription
- **Team meeting:** Meetings → **Start team meeting** → share the Jitsi link → on the meeting page tap **Record** → "Online meeting sound".
- **Google Meet / Zoom / Teams:** if Google is connected, your calendar meetings show under Meetings with **Record / Upload notes**. Record live, or upload the platform's recording (up to 1 GB) or transcript (`.vtt`, `.srt`, `.txt`).
- The free server compresses audio to Opus 32 kbps mono (~14 MB/hour), transcribes it, writes notes, and puts proposed tasks in the **Review Queue**.
- **Remove Note Taker** (this meeting / series / pause all) stops a running recording within about 5 seconds; keep the part so far or discard it.
- **Send notes:** from your Gmail (after connecting Google), one email per person with only their own approved tasks, only when you tap Send. Or open in your mail app.
- **Retention:** Settings → Note taker → delete recordings after N days (default 180, minimum 7). Deletions are listed in the deletion log.

### Google connection (Calendar + Gmail, free)
1. console.cloud.google.com → new project → enable **Gmail API** and **Google Calendar API**.
2. OAuth consent screen → External → add your Gmail as test user → **Publish app** (so the sign-in does not expire every 7 days; Google shows an "unverified app" notice to you, which is expected for a private app).
3. Credentials → OAuth client ID → Web → redirect URI `https://naukrisala-crm.vercel.app/api/google/callback`.
4. Vercel → project → Settings → Environment Variables: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Redeploy.
5. CRM → Settings → Note taker → **Connect Google account**.

### Website leads
Settings → Website leads → **Make key**, then use the form code shown there (or the Google Sheet script). The endpoint
`/api/leads` works with nobody logged in, checks the key in the database, ignores bots that fill the hidden `website` field,
limits each IP to 15 posts in 10 minutes, never creates a duplicate mobile number, and accepts an `idempotency_key` so a retried
post is not counted twice. Leads added in the app without internet wait on the phone and are sent on reconnect.

### WhatsApp replies sent by hand
Lead page (or Call queue) → **Prepare WhatsApp reply**. The CRM fills the draft and opens WhatsApp's own chat link with the lead's number; the person checks the account (+91 81206 94235) and taps Send in WhatsApp, then **Mark as sent manually**. History shows only "WhatsApp draft opened" and "Sent · staff confirmed", once per draft; the lead's stage and last contact do not change. The draft text stays in that browser and never reaches the database. Tests: `node tests/wa-reply.mts`.

### WhatsApp chat intake
WhatsApp chats screen: **Paste chat** works now; the official connection (Coexistence through a Meta partner, steps in Settings → WhatsApp) sends events to `wa-dispatch`. `src/lib/wa-classify.ts` sorts chats by word rules (English, Hindi, Hinglish; no AI, no outside service); its copy in `supabase/functions/wa-dispatch/classify.ts` must be identical. Only a clear admissions enquiry finds or creates a lead. Staff decisions are locked. History import is off. No code can answer a customer. Tests: `node tests/whatsapp.mts`.

### Create account
The login page has **Create account** (switch: Settings → Team members → Anyone can create an account). A new person can log in but has no team profile, so every table and function stays closed until Admin adds them to a department. Tests: `node tests/signup.mjs`.

### Backup and restore
- **WhatsApp session:** saved encrypted on the server and in the database every day. Restore needs the same `SESSION_SECRET`: keep a copy of `worker/deploy/.env` somewhere safe (not in chat).
- **Recordings and settings:** `bash worker/deploy/backup.sh` makes a dated archive; copy it off the server with `scp`. Restore: `docker compose down`, unpack into `worker/deploy`, `docker compose up -d`.
- Notes, transcripts and tasks live in Supabase (part of its own backups).

### Health and troubleshooting
Settings → Free server shows WhatsApp, transcription queue, local AI, Jitsi, disk and last check-in. Logs: `cd worker/deploy && docker compose logs -f worker`.
If the QR expires, tap Connect again. If a job fails three times, the meeting shows the error and you can upload again.
