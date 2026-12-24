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
- **Brain**: SOPs, scripts, FAQs, decisions and meeting notes by department; instant search; **Ask Brain** answers with a free AI (Groq) only from Brain pages, with links to the sources. Without it, it shows search results, clearly labelled. Members suggest edits; department leads, Managers and Admin publish. Every save is a version you can compare and restore. 8 starter pages were added as drafts for Admin to check and publish.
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
 Phone / laptop (CRM web app, installable, offline queue; records and cuts meeting audio)
        │
        ▼
 Vercel free ── CRM pages + server actions ──► Google APIs (Calendar, Gmail on his click)
        │                                  └──► Groq free plan (Brain answers, speech to text, meeting notes)
        ▼
 Supabase free ── database, logins, row-level security, private files,
                  schedules (pg_cron): reminders, digests, retention, wakes the note taker
```

Nothing needs a server of our own. If the free AI is down or a limit is full, recordings wait and continue by themselves.

### What costs what

| Part | Plan | Monthly cost | Free limit to know |
|---|---|---|---|
| Vercel | Hobby | ₹0 | Personal/non-commercial use per Vercel terms; 100 GB transfer |
| Supabase | Free | ₹0 | 500 MB database, 1 GB storage; the project pauses after 7 days with no use |
| Groq (speech to text, notes, Brain) | Free plan, no card | ₹0 | 30 min of sound an hour and 2 hours a day per speech model; 100 requests a day per text model |
| Google Calendar + Gmail API | Free quota | ₹0 | Gmail sends about 500 emails/day from a normal account |
| WhatsApp alerts to staff | Sent by hand, one tap | ₹0 | Automatic alerts need the official API |

**Total: ₹0 a month.** Nothing switches to a paid service by itself.

### Honest trade-offs
- Meeting sound and transcripts go to Groq, an outside company. Tell everyone before recording.
- Free speech recognition mishears words, more so in Hindi/Hinglish, and does not show who spoke. Every task quotes the exact line; an unclear owner or deadline is marked "Needs Admin confirmation"; nothing goes live without approval.
- No bot joins Google Meet, Zoom or Teams. **Record** in the CRM (a laptop can capture the meeting tab's sound) or **upload** the recording/transcript.

## Meetings, recording, notes (Groq, no server)

- The browser records in 10-minute parts (Opus, 32 kbps) and saves each part to the private bucket `recordings` while the meeting runs. Uploaded files are cut into the same parts inside the browser (`mediabunny`, MPL-2.0); video never leaves the device.
- After **Stop**, the database wakes `/api/notes/run` once a minute while a job waits (one-time key, `app.notes_tick`). `src/lib/notes-run.ts` takes one small step at a time: each part → Groq Whisper, then the notes → a Groq chat model, then the result. Every step is saved. On "limit reached" it tries the next free model, then waits as long as Groq says.
- The Groq key is only in Vercel (`GROQ_API_KEY`). The database knows only a hash of a value derived from it. After changing the key: Settings → Brain AI → Test key.
- Every proposed task must quote the transcript and waits in the **Review Queue**. The transcript does not show who spoke.
- Audio is deleted after N days (Settings → Note taker), or oldest first above 700 MB, by `app.recordings_sweep` and the edge function `recordings-clean`.
- Free limits per speech model (Dec 2026): 30 minutes of sound an hour, 2 hours a day; 25 MB a file.
- Tests: `node tests/notes.mts` (needs the local stack).

## Content Studio
- `/content` (My content, Production review or Final review, by role), `/content/<id>`. Tables `content_*`, migration 0023. `content_items` is the source of truth; its row in `tasks` only mirrors status and deadline (trigger `content_to_task`), and changes to that task outside Content Studio are refused.
- Owner = a Member. Production approval = Manager. Final approval = Admin. Drafts and unsubmitted files are visible to the owner only. Submissions are fixed versions; approvals and comments belong to one version.
- Files: private bucket `content`, 50 MB each (free storage limit), uploaded in 6 MB pieces (`tus-js-client`, MIT) and opened by two-hour links. Free storage is 1 GB for everything: Library shows the use, Admin can remove old versions of published posts there.
- Nothing is posted by the CRM. Reminders: `app.content_tick`, every 10 minutes, once per event (`app.content_notices`).
- Job Alerts (migration 0027): the shared daily queue for the website's WhatsApp job alerts. Rules in `src/lib/job-alerts.ts` are those of the website's `tools/send_job_alerts.py`; change both together. Server only: `src/lib/job-alerts-server.ts`, routes in `src/app/api/job-alerts` and `src/app/api/cron/job-alerts`.
  - Vercel env (Production and Preview): `SUPABASE_NS_URL`, `SUPABASE_NS_SERVICE_KEY` (the WEBSITE's project), `CRON_SECRET`. After changing `CRON_SECRET`, the Admin opens Job Alerts once.
  - Before `job_alert_settings.live_from` only the test signup is queued. Never run the old digest on or after that day.
  - Undo: switch the permission off for everyone (Settings, Team) and remove the cron from `vercel.json`. Send history stays in the website's `ns_job_alert_sends`.
  - Tests: `node tests/job-alerts.mts` (local stack plus a stand-in for the website's database).
- Undo a finished task (migration 0026): `task_undo` puts back the status and progress kept in `tasks.done_from`. Test: `node tests/undo.mts` after `tests/workspace.mjs`.
- Reels (migration 0025): two covers (`content_media.pos` 1 and 2, `content_versions.covers`), one chosen by either reviewer with `content_cover_pick`; video at least 1080 wide, hashtags required, and an optional link to the full-quality file (`fields.master_url`) because storage takes 50 MB per file.
- Tests: `node tests/content.mts` after `tests/workspace.mjs`.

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

### Backup and health
Notes, transcripts and tasks live in Supabase (part of its own backups). If a meeting's notes fail, its page shows the reason and **Try again**.
