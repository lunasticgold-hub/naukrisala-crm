# NaukriSala CRM

Leads, calls and team tasks in one place. Next.js, Tailwind CSS and Supabase, hosted on Vercel.

**Built so far: Phase 1** (login, team hierarchy, database permissions, app shell). Leads, calls, tasks and reports follow in Phases 2 to 5.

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
