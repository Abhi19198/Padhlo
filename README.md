# Padhlo

A single-page web app that gives Computer Science students interactive,
data-driven career roadmaps — Web Development, App Development, Data Science,
Cyber Security, AI & ML, Cloud, DevOps, Game Development, Blockchain and
UI/UX. Each roadmap has phases, resources, recommended channels/courses,
practice topics and project ideas, plus a quiz ("Path Finder") that recommends
a path, a per-topic outcome/practice/completion checklist on every roadmap,
bookmarks, feedback/broken-link reporting, and a "My Journey" dashboard with
real progress, saved items and a Continue Learning next step. Accounts
include email verification, password reset, profile settings, data export
and account deletion.

Pure HTML + CSS + vanilla JavaScript frontend with a Node.js + Express
backend. Local development/tests use SQLite; production is code-ready for
Neon Free PostgreSQL on Render Free with Brevo Free email. No build step and
no paid service is required by the code.

## Run it

Full app (frontend + backend — accounts and synced progress):

```bash
npm install
npm start
# open http://localhost:3000
```

Locally the server stores SQLite in `data/padhlo.db` (created on first run,
never committed). Production refuses SQLite/ephemeral storage unless
`PADHLO_ALLOW_SQLITE_IN_PRODUCTION=1` is explicitly set for a documented
non-production override; Render Free has no persistent disk, so production
must set `DATABASE_URL` to Neon PostgreSQL.

Key environment variables (see `.env.example` for the full template):

- `PORT` / `HOST` — Render provides `PORT`; the app binds `0.0.0.0`.
- `DATABASE_URL` — Neon PostgreSQL connection string (secret, owner-entered).
- `PADHLO_DB` / `PADHLO_DB_DRIVER` — local SQLite path/driver override.
- `APP_BASE_URL` (alias `PADHLO_APP_ORIGIN`) — **required in production**;
  public Render HTTPS origin used in verification/reset links, sitemap and
  robots. Production startup refuses a missing/non-HTTPS origin so reset
  links cannot be poisoned through a spoofed Host header.
- `EMAIL_TRANSPORT` — `memory` local/tests, `none` safe default, or `brevo`.
  Brevo also requires `BREVO_API_KEY` and a verified `EMAIL_FROM` sender;
  `EMAIL_FROM_NAME` defaults to `Padhlo`.
- `PADHLO_AUTH_RATE_LIMIT` — auth attempts per 15 minutes per IP, default 30.
- `PADHLO_FEEDBACK_RATE_LIMIT` — feedback reports per 15 minutes per IP, default 10.
- `PADHLO_TRUST_PROXY=1` — only behind Render's trusted HTTPS edge.
- `PADHLO_COOKIE_SECURE=1` — force Secure session cookies (production does).
- `SENTRY_DSN` — optional free Sentry Developer project; empty disables it.
- `PADHLO_LOG=0` — silence structured request logs.

Never commit a real `.env` or secret. No Render, Neon, Brevo or Sentry
account has been created by this code, and no real email delivery or inbox
placement has been verified yet. Brevo is implemented through its HTTP API
with mocked tests; it becomes live only after the owner verifies a sender,
enters secrets in Render, and tests delivery.

Static only (no backend — the app still works, but login is unavailable
and journey progress stays in the browser's localStorage):

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Static-only mode must be served from the site root because clean routes such
as `/roadmaps/web-development` use root-relative assets. Account features
still require the Node server.

## API

All `/api/*` routes return JSON. Browser authentication uses an opaque
server-side session in the HttpOnly `padhlo_session` cookie (14-day expiry,
`SameSite=Lax`, `Secure` in production). Only a SHA-256 hash of the session
token is stored. State-changing authenticated requests must also send the
`padhlo_csrf` double-submit cookie value as the `X-CSRF-Token` header.
The previous JWT/Bearer browser login has been removed; frontend JavaScript
does not store a session token in `localStorage`.

| Method & path | What it does |
| --- | --- |
| `POST /api/auth/signup` | `{ name, email, password }` (password ≥ 8 chars); creates account + session and queues verification email |
| `POST /api/auth/login` | `{ email, password }`; rotates any presented session and creates a new one |
| `POST /api/auth/logout` | Revokes the current server-side session and clears cookies |
| `GET /api/auth/me` | The logged-in user, including email-verification status |
| `POST /api/auth/verify-email` | Consume a hashed, 24-hour, single-use verification token |
| `POST /api/auth/resend-verification` | Generic non-enumerating resend response |
| `POST /api/auth/forgot-password` | Generic non-enumerating reset-email response |
| `POST /api/auth/reset-password` | Consume a hashed, 45-minute, single-use reset token; revokes all sessions |
| `POST /api/auth/change-password` | Check current password, update it, revoke other sessions and rotate this session |
| `GET /api/me/profile` / `PATCH /api/me/profile` | Read/update profile name |
| `GET /api/me/export` | Download profile, quiz attempts, roadmaps, topic progress, bookmarks and account-linked feedback as JSON |
| `DELETE /api/me` | Delete account and saved progress after password confirmation |
| `GET /api/journey` | `{ visited: [roadmap ids] }` for the logged-in user |
| `POST /api/journey` | `{ visited: [roadmap ids] }` — unknown ids are dropped, duplicates removed |
| `GET /api/health/live` / `GET /api/health/ready` | Liveness / database readiness |
| `POST /api/quiz-attempts` | Save a Path Finder result; sets the recommended roadmap |
| `GET /api/quiz-attempts` | The user's saved quiz attempts, newest first |
| `GET /api/dashboard` | Recommended roadmap, per-roadmap progress, totals, Continue Learning next topic |
| `PUT /api/me/roadmaps/:roadmapId` | Start/pause/complete a roadmap |
| `PUT /api/me/roadmaps/:roadmapId/topics/:topicId` | `{ status: completed \| in_progress \| not_started }` — idempotent |
| `POST /api/me/progress/merge` | Merge guest visited/completed topics, quiz result and bookmarks after login (union only) |
| `POST /api/feedback` | Public rate-limited `{ type, message, pageUrl?, roadmapId?, resourceId? }`; no personal data required; linked to account when logged in |
| `GET /api/me/bookmarks` | List saved roadmap/resource bookmarks |
| `POST /api/me/bookmarks` | Save `{ resourceId }` (`roadmap:<id>` for a roadmap, stable resource id otherwise) |
| `POST /api/me/bookmarks/merge` | Merge guest bookmarks after login (union only) |
| `DELETE /api/me/bookmarks/:resourceId` | Remove a bookmark |

Roadmap/topic ids are validated server-side against `data.js`; every roadmap
step carries a stable `topicId`. Responses carry an `X-Request-Id` header,
auth endpoints are rate-limited, and clearly cross-site browser writes are
rejected.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html` | App shell, SEO/social metadata, skip link and search combobox |
| `favicon.svg`, `og-image.svg`, `site.webmanifest` | Icon, share image and install metadata |
| `robots.txt` | Static crawler rules; the Node server also serves dynamic robots/sitemap with the real origin |
| `.env.example`, `render.yaml` | Free-only env template and Render Free blueprint (secrets are `sync: false`) |
| `Dockerfile`, `.dockerignore` | Platform-neutral non-root container with healthcheck |
| `scripts/migrate.js` | Versioned SQLite/PostgreSQL migrations (`npm run migrate`) |
| `scripts/backup-db.js`, `scripts/restore-db.js` | SQLite backup/restore with integrity checks |
| `scripts/backup-postgres.js`, `scripts/restore-postgres.js` | Weekly Neon `pg_dump` backup and guarded restore drill |
| `scripts/check-links.js` | Manual broken-link review for roadmap resources |
| `data.js` | All content: the 10 skills, roadmaps, links (`skillsData`) |
| `script.js` | The app engine: routing, rendering, search, quiz, journey, server-backed auth |
| `style.css` | All styling (dark neon theme) |
| `server/server.js` | Express app: static files + `/api/*` routes |
| `server/db.js` | Async dual adapter: Neon PostgreSQL via `DATABASE_URL` in production, SQLite locally; versioned migrations for users, sessions, auth tokens, journey, quiz attempts, roadmaps, topic progress and bookmarks |
| `server/auth.js` | bcrypt password hashing, opaque cookie sessions, CSRF and cross-site write checks |
| `server/email.js` | Memory/none transports locally plus Brevo HTTP API transport for production |
| `server/observability.js` | Optional dependency-light Sentry reporter, disabled without `SENTRY_DSN` |
| `data/padhlo.db` | SQLite database (created at runtime, gitignored) |
| `docs/BETA_CHECKLIST.md` | Owner-gated free-stack setup, deploy checks and 10–20 student beta script |
| `docs/TECHNICAL_REPORT.md` | Architecture overview |
| `docs/TECH_DEEP_DIVE.md` | Why each technology choice was made |
| `tests/` | Node tests — see below |

## Tests

```bash
npm test        # node --test on the files in tests/ (Node 22.5+; npm install first)
```

- `tests/data.test.js` — validates `data.js`: 10 skills, unique ids, every
  required field present, no dead `#` links, all links `https://`, valid and
  distinct theme colours, 3 roadmap phases per skill, quiz keywords present,
  and a stable globally-unique `topicId` on every roadmap step.
- `tests/site.test.js` — static checks: referenced files exist, no leftover
  old branding, no hard-coded credentials, clean routes, accessibility/SEO/
  deployment files, CSS coverage, and fonts loaded in `index.html`.
- `tests/smoke.test.js` — renders the app in jsdom (home page, clean and
  legacy roadmap routes, topic/resource search, difficulty filter, modal
  Escape/focus return, quiz recommendation) and checks the DOM. Skipped automatically if
  `jsdom` is not installed; to run it locally: `npm install --no-save jsdom`
  (dev-only, not needed for CI).
- `tests/api.test.js` — boots the real server on an ephemeral port with a
  throwaway SQLite file and in-memory email transport. It exercises cookie
  sessions/rotation/revocation, CSRF, verification/reset token expiry and
  single-use behaviour, non-enumeration, profile/export/deletion, quiz and
  topic progress, guest merge, feedback validation/rate limiting, bookmarks,
  health/security headers and auth rate limiting.
- `tests/free-stack.test.js` — mocked Brevo success/rejection/timeout,
  database/email config validation, Neon TLS/pool settings, migration
  coverage, Render blueprint safety, Sentry payload sanitization and
  PostgreSQL backup/restore guards. No network or real provider is used.
- `tests/postgres.integration.test.js` — real PostgreSQL migration and
  account/progress flow, only when `TEST_DATABASE_URL` points to a
  throwaway database. CI provides a free PostgreSQL service container;
  locally it is skipped when the variable is unset.

## How it works

- **Routing:** clean shareable routes are `/roadmaps/<id>`, `/journey`,
  `/news`, `/path-finder`, `/profile`, `/privacy`, `/terms`,
  `/forgot-password`, `/reset-password` and `/verify-email`. Legacy
  `?skill=<id>` and `?page=<page>` URLs still work and are upgraded in the
  browser to the clean route. Back/forward works via `history.pushState` +
  `popstate`. The server serves dynamic `/robots.txt` and `/sitemap.xml`
  using `PADHLO_APP_ORIGIN` or the request origin; no production domain is
  invented in the repo.
- **Search and content:** search covers roadmap titles/descriptions, topics,
  outcomes, practice tasks, resources, channels, courses, practice topics,
  projects and careers, with keyboard navigation and a difficulty filter on
  the home page. Every topic has an outcome, estimated minutes, practice
  task and completion criteria. Roadmap week/hour estimates and
  prerequisites are guidance, not deadlines or job-market claims. Resources
  carry stable ids; Free/Paid/Hindi/English tags appear only when metadata
  is known, otherwise the tag is omitted. Sprint 5 reviewed all 41 resource
  links on 2026-12-23 and the checker reported 41 ok, 0 need review after
  replacing two bot-blocked Udemy links with verified free resources and
  adding a GET fallback for sites that reject HEAD. Re-run
  `npm run check:links` immediately before beta; it makes real network
  requests and is deliberately not part of `npm test`/CI.
- **Accessibility/mobile:** skip link, semantic roadmap/journey/news links,
  labelled search combobox, modal Escape/focus trap/focus return, visible
  focus, 44px touch targets, offline status banner, reduced-motion support,
  and reduced particles/tilt/continuous effects on mobile/coarse pointers.
- **Data:** everything renders from the single `skillsData` array in
  `data.js`. To add a skill, add one object — the UI adapts automatically.
- **Progress & login:** real progress is completed topics, not page visits.
  Each roadmap step has a checkbox; guests keep completion on the device
  (`padhlo_completed_topics`) and their quiz result in `padhlo_quiz_result`.
  Guest bookmarks use `padhlo_bookmarks`. On login progress, quiz result and
  bookmarks merge into the account (`POST /api/me/progress/merge`, union
  only — completed topics are never downgraded), after which progress syncs
  to the server and follows the user across devices. Visited roadmaps
  (`padhlo_visited`, `GET/POST /api/journey`) remain as the exploration log.
  The login session is an HttpOnly cookie; legacy `padhlo_token` and
  `padhlo_user` browser keys are removed on load.
- **Tech Pulse:** fetches from the public `ok.surf` news API
  (`https://ok.surf/api/v1/cors/news-feed`) with no key. If that third-party
  service is down or unreachable, the page shows an offline state with a
  retry button — the rest of the app keeps working.

## Security notes

- Passwords are hashed with bcrypt (bcryptjs) and never stored or returned
  in plain text. There is no hard-coded or backdoor account.
- Sessions are opaque random tokens stored only as SHA-256 hashes in the database.
  The raw session token is sent in an HttpOnly, SameSite=Lax cookie and is
  marked Secure in production. Sessions rotate on login/password change and
  are revoked on logout, password reset and account deletion.
- Authenticated state changes require a double-submit CSRF token. Clearly
  cross-site browser writes are rejected using Origin/Fetch Metadata checks.
- Verification tokens expire after 24 hours; reset tokens after 45 minutes.
  Both are stored hashed, are single-use, and a new link invalidates older
  unused links for the same purpose. Forgot-password and resend-verification
  responses do not reveal whether an email exists.
- The server never serves `server/`, `data/` (the SQLite file), `.git`,
  `tests/` or `node_modules/` — requests to those paths get 404.
- Feedback is public but rate-limited, validated, honeypot-protected and
  covered by the same cross-site write rejection as other API writes. It
  requires no name/email. Logged-in reports are included in account export;
  account deletion anonymises linked reports so link/bug fixes can continue.
  Resolved reports should be deleted/anonymised in maintenance, targeting
  within 90 days after resolution.
- Security headers (CSP with `script-src 'self'`, `X-Content-Type-Options`,
  frame denial, Referrer/Permissions policy, HSTS on HTTPS/production) are
  set on every response; `/api/*` responses are `Cache-Control: no-store`.
  Static serving is allowlist-only, so repo files, scripts, docs and local
  backups are not public. Auth/feedback endpoints are rate-limited, and
  user/third-party strings are HTML-escaped before insertion; news
  links/images must be `https:` URLs. Feedback page URLs strip sensitive
  query keys such as account-action tokens before storage, and only the
  latest 100 quiz attempts per account are retained.
- The news feed is still third-party content; it is escaped and
  URL-validated, but treat the source itself as untrusted.
- No secrets, API keys or credentials are stored in this repo.

## Free-stack deployment readiness (Render + Neon + Brevo)

The code is ready for the researched free stack, but **nothing is live yet**.
`render.yaml` defines a Render **Free** Node web service
(`npm ci` build, `npm run migrate && npm start`, health check
`/api/health/ready`, `autoDeploy: false`). Secrets use `sync: false`, so the
owner enters them in Render; they are never committed.

See `docs/BETA_CHECKLIST.md` for the full owner-gated checklist, beta test
script, success metrics and rollback/backup drill.

Owner-only setup, in order:

1. Create/verify free Render, Neon and Brevo accounts. Stop and re-check if
   any step asks for a card or paid plan — that breaks the free-only rule.
2. In Neon, create the free PostgreSQL project/database and copy its
   connection string. Verify current storage/compute/scale-to-zero limits.
3. In Brevo, verify a sender email and create an API key. Verify current
   free sending limits. Without a custom domain, deliverability can be
   weaker, so closed-beta inbox tests are mandatory.
4. Authorize GitHub in Render, create the Blueprint/web service from
   `render.yaml`, and confirm the instance type still says **Free**.
5. Enter `DATABASE_URL`, `BREVO_API_KEY` and `EMAIL_FROM` in Render. Set
   `APP_BASE_URL` to the assigned `https://...onrender.com` URL. Optionally
   add a free Sentry `SENTRY_DSN`.
6. Approve the first deploy, then verify `/api/health/ready`, signup,
   verification email inbox placement, password reset, topic progress after
   a restart, and that no paid resource was created.

Free-tier warnings: Render Free sleeps after inactivity (first request can
be slow) and has no persistent disk; Neon Free has storage/compute quotas
and scale-to-zero; Brevo Free has sending limits and sender/domain
restrictions. Re-verify all limits at signup time — free tiers change.

## Database migrations

```bash
npm run migrate
# Production: DATABASE_URL='postgresql://...' npm run migrate
```

Migrations are versioned in `schema_migrations`, applied under a PostgreSQL
advisory lock, and safe to run repeatedly. Render runs them on every start
before the server. Local SQLite schema creation records the same versions.

## Backup and restore

### Neon PostgreSQL (production)

Run a weekly backup from the owner's machine with the free PostgreSQL
client tools installed. The connection string stays in the environment and
is never printed:

```bash
DATABASE_URL='postgresql://...' npm run backup:pg
# Restore drill into a throwaway Neon branch/database first:
DATABASE_URL='postgresql://...throwaway...' npm run restore:pg -- backups/padhlo-....dump --force
```

Restore replaces objects in the target database, so `--force` is required
and drills must use a throwaway database. After a drill, run
`npm run migrate` and the health/signup/progress smoke checks. Store dumps
outside Git and outside the app directory. A backup is only trustworthy
after a restore has been tested. Also verify what point-in-time restore /
branching the current Neon Free plan actually includes before relying on it.

### SQLite (local only)

```bash
npm run backup
npm run restore -- backups/my-backup.db --force
```

SQLite restore verifies integrity, keeps a timestamped copy of the previous
database, and refuses to run without `--force`. Stop the server first.

## Container (optional, local/free)

```bash
docker build -t padhlo .
docker run --rm -p 3000:3000 \
  -e DATABASE_URL='postgresql://...' \
  -e EMAIL_TRANSPORT=none \
  padhlo
```

The image runs as the non-root `node` user, runs migrations, binds
`0.0.0.0:$PORT`, health-checks `/api/health/ready`, and shuts down
gracefully on SIGTERM/SIGINT (closing the PostgreSQL pool). For a purely
local SQLite container, set `NODE_ENV=development` and mount `/app/data`;
do not use that mode for public production data.

## Observability

Structured JSON request logs include request id, method, path, status and
duration — never bodies, cookies or tokens. If `SENTRY_DSN` is set, unhandled
errors are reported to Sentry with only error type/message, request id,
method and path. Verify the current free Sentry Developer limits first.
Uptime monitoring (for example a free monitor hitting
`/api/health/ready`) still needs owner signup/configuration. No analytics
that collect personal data are included.

## CI

`.github/workflows/ci.yml` runs `npm ci`, `npm run check` and `npm test` on
Node 22 for pushes and pull requests to `main`, with a throwaway PostgreSQL
service container so the PostgreSQL integration test runs in CI. Note:
automation pushing workflow files through the GitHub API previously returned
`403 Resource not accessible by integration` (the GitHub App lacked the
Workflows permission), so if the workflow does not appear on GitHub after
this branch is pushed, add the file manually in the GitHub web UI with the
same content.

## Production status and remaining gates

Sprints 4–5 make the code **free-stack and closed-beta ready**, not live.
Implemented locally: Neon/PostgreSQL support with migrations, Brevo email
transport, Render blueprint, production SQLite refusal, graceful shutdown,
PostgreSQL backup/restore scripts, optional Sentry reporting, topic
outcome/practice/completion guidance, resource metadata/bookmarks,
feedback/broken-link reporting and `docs/BETA_CHECKLIST.md`.

Still owner-gated before any public launch:

- Render/Neon/Brevo signup, login/OTP, GitHub authorization, Brevo sender
  verification, secret entry, no-card confirmation and deploy approval.
- Real Brevo inbox tests, Neon quota/sleep checks, Render cold-start check,
  backup restore drill against a throwaway Neon database/branch.
- Closed beta with real students, real-device/browser visual verification,
  uptime alerts, and a final human content/link recheck immediately before
  inviting beta users.

Privacy and terms pages describe the current development status and should
be reviewed again before public launch.

**Free-only constraint (owner decision):** for now everything must stay
free — no paid domain, hosting, database, email, analytics or tool, and no
card/payment step. If a provider asks for a card or paid plan, stop and
re-verify alternatives instead of upgrading.

## Contributing

Keep changes small and content-only where possible: fix/add links in
`data.js` (with a real, reachable URL — never `#`), keep the visual theme
consistent, and run `npm test` before opening a PR.
