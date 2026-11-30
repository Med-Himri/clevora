# Putting Parcolia online

The steps, in order. Each step says **where** to click. Nothing here needs code changes:
everything is configured with environment variables and dashboards.

> Never paste keys or passwords in a chat, an issue or a commit. They go only into
> the Supabase, Vercel and GitHub settings pages named below.

---

## 1. Domains: one or two?

| Option | App (logins, agencies) | Public site (home, prices) | Variables |
|---|---|---|---|
| **A. One domain** (simplest) | `https://parcolia.com` | `https://parcolia.com` | `NEXT_PUBLIC_SITE_URL=https://parcolia.com`, `NEXT_PUBLIC_MARKETING_URL` empty |
| **B. Two domains** | `https://app.parcolia.com` | `https://parcolia.com` (+ `www`) | `NEXT_PUBLIC_SITE_URL=https://app.parcolia.com`, `NEXT_PUBLIC_MARKETING_URL=https://parcolia.com` |

With option B the app sends each page to the right domain automatically
(`src/lib/domains.ts`): `parcolia.com/login` → `app.parcolia.com/login`,
`app.parcolia.com/` → the dashboard, `www.parcolia.com` → `parcolia.com`.
You can start with A and move to B later: only the variables and the domains in Vercel change.

---

## 2. Supabase: two projects

Create them on [supabase.com/dashboard](https://supabase.com/dashboard), region **Europe (Frankfurt or Paris)** — the app's server functions run in Paris (`"regions": ["cdg1"]` in `vercel.json`), so every page talks to a database a few milliseconds away. Keep both in Europe: a database far from the functions makes every page slow.

The projects:

- `parcolia-staging`: tests, previews. Fake data only.
- `parcolia-prod`: real agencies.

For **each** project, write down (in a password manager, not in a file of the repo):
the *project ref* (the `xxxx` in `https://xxxx.supabase.co`), the database password,
the `anon` key and the `service_role` key (Project Settings → API).

### 2.1 Tables (migrations)

Migrations are applied by GitHub (step 4). The first time, you can also do it by hand:

```bash
npx supabase login
npx supabase link --project-ref <prod ref>
npx supabase db push --remote
```

**Never** run `supabase db reset` or `seed.sql` on an online project.

### 2.2 Auth settings (each project)

Authentication → URL Configuration:

- **Site URL**: the app URL (`https://app.parcolia.com` or `https://parcolia.com`; staging: the Vercel staging URL).
- **Redirect URLs**: `https://app.parcolia.com/**` (and `https://parcolia.com/**` if option A).
  Staging: `https://*-<your-vercel-team>.vercel.app/**` for previews.

Authentication → Emails → Templates: for *Confirm signup*, *Reset password*, *Magic link*
and *Change email*, paste the HTML of `supabase/templates/confirmation.html`,
`recovery.html`, `magic_link.html`, `email_change.html`. Each template is already in
French, Arabic and English (it uses the language the user chose). Suggested subjects:
« Confirmez votre e-mail · Parcolia », « Nouveau mot de passe · Parcolia »,
« Votre lien de connexion · Parcolia », « Confirmez votre nouvel e-mail · Parcolia ».

Authentication → Emails → SMTP Settings: turn on **custom SMTP** with Resend (step 3).

Authentication → Multi-Factor: TOTP **enabled** (two-step login in Mon compte).

Authentication → Rate limits: keep the defaults; the app has its own limits too.

### 2.3 Storage

Storage → Settings: global file size limit **10 MB**. The buckets and their rules are created
by the migrations (`agency-logos` public, `agency-docs` private, every path starts with the agency id).

### 2.4 Database

- Project Settings → Database → **Connection pooling**: on (default). The app talks to
  Supabase over HTTPS, so it needs no pool settings; the nightly backup uses the
  *session pooler* string.
- When you move to **Pro**: Database → Backups → turn on **Point-in-Time Recovery**.
- Nightly encrypted backup to GitHub: see `docs/RESTORE.md` (secrets `SUPABASE_DB_URL`, `BACKUP_PASSPHRASE`).

### 2.5 Limits

Free plan: 500 MB database, 1 GB files, 50 000 monthly active users, 5 GB egress.
- The `/platform` page shows database, files and active users against the limits.
- The daily job emails every platform admin at **80 %** and **95 %**.
- Egress is not visible from the database: Organization → Usage, and on Pro set a
  **spend cap** or usage alerts there.
- On Pro, set `SUPABASE_LIMIT_DB_MB=8192`, `SUPABASE_LIMIT_STORAGE_GB=100`, `SUPABASE_LIMIT_MAU=100000` in Vercel.

---

## 3. Emails from no-reply@parcolia.com (Brevo)

1. [brevo.com](https://www.brevo.com) → Settings → **Senders, Domains & Dedicated IPs** → Domains → **Add a domain** `parcolia.com`.
2. Brevo shows DNS records (Brevo code, DKIM, DMARC, SPF). Add each one in **Namecheap →
   Domain List → parcolia.com → Manage → Advanced DNS → Add new record**, exactly as shown
   (Namecheap's *Host* field takes only the left part: `mail._domainkey`, `_dmarc`, `@`).
   Keep a single SPF `TXT` on `@` (merge if another one already exists).
3. Wait for **Authenticated**, then Senders → **Add a sender**: `Parcolia`, `no-reply@parcolia.com`.
4. Settings → **SMTP & API** → SMTP: note the **Login** (`…@smtp-brevo.com`) and **generate an SMTP key**
   (the SMTP key, not the API key). Use them twice:
   - Supabase → Authentication → Emails → **SMTP Settings**: host `smtp-relay.brevo.com`, port `587`,
     user = the Login, password = the SMTP key, sender `no-reply@parcolia.com`, name `Parcolia`.
   - Vercel variables: `SMTP_HOST=smtp-relay.brevo.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`
     (587 upgrades to TLS), `SMTP_USER=<Login>`, `SMTP_PASSWORD=<SMTP key>`,
     `EMAIL_FROM="Parcolia <no-reply@parcolia.com>"`, then redeploy.
5. Test: invite a staff member with a Gmail address and check "Show original": SPF, DKIM and DMARC must say **PASS**.
   Free plan: 300 emails a day.

---

## 4. GitHub: CI and migrations

Workflows in `.github/workflows/`:

| File | When | What |
|---|---|---|
| `ci.yml` | every pull request and push to `main` | lint, types, translations, unit tests, RLS tests on a local Supabase, build, Playwright at 375 / 768 / 1280 px |
| `db-deploy.yml` | push to `main` → **staging**; tag `v*` → **production**; or the **Run workflow** button (choose production or staging) | `supabase db push` (never the seed) |
| `backup.yml` | every night | encrypted dump of production |

GitHub → Settings → Secrets and variables → Actions → **New repository secret**:
`SUPABASE_ACCESS_TOKEN` (supabase.com/dashboard/account/tokens), `STAGING_PROJECT_REF`,
`STAGING_DB_PASSWORD`, `PRODUCTION_PROJECT_REF`, `PRODUCTION_DB_PASSWORD`,
`SUPABASE_DB_URL`, `BACKUP_PASSPHRASE`.

GitHub → Settings → Environments → **production** → *Required reviewers*: add yourself, so
every production migration waits for your click.

GitHub → Settings → Branches → rule on `main`: *Require status checks* → `CI`.

**Only one Supabase project (no staging)?** Set `SUPABASE_ACCESS_TOKEN`, `PRODUCTION_PROJECT_REF`
and `PRODUCTION_DB_PASSWORD`, then after each update that changes the database: GitHub →
Actions → **Deploy database migrations** → **Run workflow** → `production` → Run. Until the
migrations are applied, the new features answer « Cette fonction n'est pas encore activée sur le serveur ».

**Releasing**: merge to `main` (staging gets the migrations), check staging, then
create a release with a tag like `v1.0.0` (production gets the migrations), and promote
the deployment in Vercel (step 5).

---

## 5. Vercel

1. [vercel.com/new](https://vercel.com/new) → import the GitHub repository → framework **Next.js**.
2. Project → Settings → Environment Variables. Use **Production** for the prod Supabase and
   **Preview** for staging. Every variable is explained in `.env.example`:

   | Variable | Production | Preview |
   |---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | prod project | staging project |
   | `NEXT_PUBLIC_SITE_URL` | app URL | staging URL |
   | `NEXT_PUBLIC_MARKETING_URL` | option B only | empty |
   | `SMTP_*`, `EMAIL_FROM` | Resend | Resend |
   | `CRON_SECRET` | a long random string | another one |
   | `GROQ_API_KEY` (assistant, free models with fallback) or `ANTHROPIC_API_KEY` | yes | optional |
   | `PARCOLIA_*` (legal, bank, privacy) | yes | yes |
   | `NEXT_PUBLIC_SUPPORT_WHATSAPP`, `NEXT_PUBLIC_CNDP_NUMBER` | yes | — |
   | `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | yes | DSN only |

   Never set `AI_PROVIDER`, `PARCOLIA_DEV_UI`, `RATE_LIMIT_EXEMPT_IPS` or `GPS_ALLOW_PRIVATE` on Vercel (tests only; the last one is also ignored when `VERCEL=1`).
3. Settings → Domains: add `app.parcolia.com` (option B) and/or `parcolia.com` and `www.parcolia.com`;
   create the DNS records Vercel shows (`CNAME` for `app`/`www`, `A` for the apex).
4. Settings → Git: production branch `main`. Pull requests get preview URLs automatically.
5. Analytics → **Enable Web Analytics** (no cookies; the app already includes it).
6. The daily job (`vercel.json`, 07:00 UTC) sends alerts, creates monthly recurring charges
   and checks Supabase usage. Vercel adds the `CRON_SECRET` header itself.

### 5.1 Deploy to another Vercel account

If the Vercel project lives in an account that is not linked to this GitHub
repository, do NOT use « Import Third-Party Git Repository »: it makes a copy of
the code in that account's GitHub, and the copy never gets the updates. Instead,
GitHub deploys it (`.github/workflows/vercel-deploy.yml`), after CI passed on `main`:

1. In the other Vercel account: **Add New → Project** → any template or an empty
   project named `parcolia` (or reuse the existing one and, in Settings → Git,
   **Disconnect** the copied repository).
2. That project: Settings → Environment Variables (the table in step 5 above), Settings →
   Functions → Region **fra1**, Node.js **22.x**, Deployment Protection → Vercel
   Authentication **Only Preview Deployments**.
3. Copy three values:
   - **VERCEL_TOKEN**: Account Settings → Tokens → Create (scope: that account).
   - **VERCEL_ORG_ID**: Settings (of the account/team) → General → « Team ID » (or « Your ID »).
   - **VERCEL_PROJECT_ID**: Project → Settings → General → « Project ID ».
4. GitHub → `Med-Himri/clevora` → Settings → Secrets and variables → Actions →
   New repository secret, for each of the three.
5. GitHub → Actions → **Deploy to Vercel** → Run workflow (first time). After that,
   every push to `main` that passes CI is deployed by itself.

---

## 6. Monitoring

- **Sentry**: create a Next.js project, copy the DSN to `NEXT_PUBLIC_SENTRY_DSN`. With
  `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` set, each Vercel build creates a
  release named after the git commit and uploads source maps (then deletes them from the site).
  No personal data is sent (`src/lib/monitoring.ts`).
- **Vercel Analytics**: page views and Web Vitals, cookieless.
- **Supabase usage**: `/platform` + the 80 % / 95 % emails (section 2.5).

---

## 7. Demo agency on production

```bash
# .env.production.local (ignored by git): prod NEXT_PUBLIC_SUPABASE_URL,
# SUPABASE_SERVICE_ROLE_KEY and DEMO_PASSWORD
npm run demo:create
```

It creates **one** agency "Agence Démo" (8 cars, 15 fake clients, 3 months of activity,
credits) with `demo@parcolia.ma` (admin) and `demo-staff@parcolia.ma` (staff). It refuses to
run if the agency already exists and never touches other agencies.

## 8. Your owner account (Parcolia console)

1. Sign up normally on the site with your email and a strong password.
2. On your computer, with the PRODUCTION keys in `.env.production.local`:
   ```bash
   npm run platform:admin -- you@example.com --prod
   ```
3. Log in: you land on `/platform` (Tableau de bord, Agences, Utilisateurs, Paiements, Forfaits).
   If you also run an agency, use the user menu → « Espace Parcolia ».
4. Turn on two-step login in « Mon compte ». Add other Parcolia admins from /platform/users.

Next: the launch checklist in `docs/LAUNCH.md`.
