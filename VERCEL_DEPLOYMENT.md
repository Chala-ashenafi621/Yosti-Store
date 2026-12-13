# Yosti Store — Vercel Deployment

## Deployment status

This is a full-stack TanStack Start application, not a static SPA. The React
application is server-rendered, and the same server entry handles TanStack
server functions, REST APIs, the Resend webhook, uploads, and SSE. Vite is the
build tool; Nitro currently builds a persistent `node-server` locally and now
selects its Vercel preset on Vercel. The Vercel runtime is Node.js 24, not Edge.

The existing application should **not** yet be treated as production-ready on
Vercel. Durable PostgreSQL-backed marketplace state is compatible with Functions,
but existing database migration history is unverified, live messaging depends on per-process memory,
uploads pass image bytes through the Function and store base64 in PostgreSQL,
and several transactional emails are launched without awaiting completion.

## Feature readiness

| Feature | Status | Evidence / remaining work |
| --- | --- | --- |
| React storefront, SSR routes, direct navigation | NEEDS CONFIGURATION | TanStack Start and Nitro SSR are configured; verify the Vercel preset build and deployed route refreshes. |
| Server APIs and server functions | NEEDS CONFIGURATION | Custom request handlers are compatible with Node Functions, but live Vercel routing has not been tested. |
| PostgreSQL persistence | NEEDS CONFIGURATION | Drizzle and `pg` are used; provision a managed PostgreSQL database and Vercel pooled/TLS endpoint. |
| Safe production migrations | NEEDS CONFIGURATION | A baseline migration now exists for an empty standalone PostgreSQL database. Existing databases without a Drizzle journal are rejected pending explicit schema/baseline review; historical Supabase migrations are not applicable. |
| Email/password auth, sessions, logout | NEEDS CONFIGURATION | Password hashes and sessions are persisted in PostgreSQL; production HTTPS, TLS, session and recovery secrets are enforced at runtime. |
| Admin bootstrap/recovery | NEEDS CONFIGURATION | Existing code seeds a known first-run owner account. A strong `ADMIN_RECOVERY_SECRET` is required before any public traffic; bootstrap the real admin through a trusted operator workflow. |
| Merchant approval and role checks | NEEDS CONFIGURATION | Server-side role and ownership checks exist; requires a migrated PostgreSQL database and real admin. |
| Google Sign-In | NEEDS CONFIGURATION | Firebase client configuration is present; authorize the production and preview domains in Firebase/Google settings and test the callback flow. |
| Resend delivery and webhooks | NEEDS CONFIGURATION | Resend REST and Svix verification code exist; configure API key, verified sender, webhook, and webhook secret. Delivery is not verified. |
| Product/store image uploads | BLOCKED for full upload support | Images are stored persistently in PostgreSQL `uploaded_images` as base64, not on local disk. A 5 MiB file is converted into a larger JSON request and may exceed Vercel Function request limits. Move uploads to direct, private object storage before relying on the existing 5 MiB limit. |
| Messaging, unread counts, receipts, moderation | NEEDS CONFIGURATION | Message data and permissions are PostgreSQL-backed. Cross-instance live events are not: SSE subscribers live in a process-local `Set`. Integrate a managed realtime broker before relying on live notifications. |
| Scheduled jobs | NOT TESTED / NONE FOUND | No active scheduled-job endpoint or Vercel Cron configuration was found. The legacy cron-auth helper is unused. |
| Production delivery of async emails | BLOCKED | Several `void send...()` calls may finish after a Function response and be terminated. Await them or enqueue them with a durable background service before relying on notifications. |

## Project and Vercel settings

1. Push the complete source to GitHub yourself; this preparation does not push or
   deploy anything.
2. In Vercel, create a project and import the GitHub repository.
3. Use the repository root as the Root Directory.
4. Use Node.js **24.x**. This matches the installed Firebase SDK engine
   requirements.
5. Set the Build Command to `npm run build`. The committed `bun.lock` is the
   repository's lockfile; allow Vercel to detect it for dependency installation.
6. Do not set a static Output Directory or SPA rewrite. Nitro's Vercel preset
   emits the Vercel Build Output API configuration, and TanStack Start handles
   server-rendered routes and refreshes.
7. No `vercel.json` is currently needed. Avoid adding Vercel rewrites that
   override Nitro's generated routing.
8. Set the Vercel Function region close to the PostgreSQL provider. The database
   region is not known yet, so no region is hard-coded.
9. Configure environment variables independently for Development, Preview, and
   Production as described below. Preview should use an isolated database and
   separate secrets; never point previews at production data.
10. Do not configure a build hook to run migrations or database seeding.

The server checks required production environment settings and returns HTTP 503
instead of silently using SQLite/mock persistence if those settings are absent.

## Environment variable reference

Set all database, session, admin recovery, and public URL variables in each
Vercel environment with **different credentials per database/environment**.
Never use `VITE_`/`NEXT_PUBLIC_` prefixes for private values.

| Variable | Purpose / source | Visibility | Vercel environments |
| --- | --- | --- | --- |
| `SQL_HOST` | Managed PostgreSQL pooled host from provider | Server-only | Development, Preview, Production |
| `SQL_PORT` | PostgreSQL pooled port; default `5432` | Server-only | All, if provider differs |
| `SQL_USER` | Restricted application database user | Server-only | All |
| `SQL_PASSWORD` | Application database password | Server-only | All |
| `SQL_DB_NAME` | Database name | Server-only | All |
| `SQL_SSL` | Set `true`/`require` for hosted PostgreSQL | Server-only | All; required in production |
| `SQL_SSL_REJECT_UNAUTHORIZED` | TLS certificate verification; do not set `false` | Server-only | All; verification required in production |
| `SQL_ADMIN_USER` | Optional separate migration operator user | Server-only | Only where migrations are deliberately run |
| `SQL_ADMIN_PASSWORD` | Optional migration operator password | Server-only | Only where migrations are deliberately run |
| `SESSION_SECRET` | HMAC session signing secret; generate with `openssl rand -hex 32` | Secret | All; unique per environment and at least 32 characters in production |
| `ADMIN_RECOVERY_SECRET` | Protects owner recovery and disables open first-run Admin claiming | Secret | All; unique strong value, required in production |
| `APP_PUBLIC_URL` | Canonical absolute app URL used to construct email/reset/order links | Server-only | All; production must be the final HTTPS domain |
| `APP_URL` | Legacy fallback for `APP_PUBLIC_URL`; do not use for new setup | Server-only | Unset |
| `RESEND_API_KEY` | Resend API key from the Resend dashboard | Secret | Production; Preview only with a test key |
| `EMAIL_FROM` | Verified sender, e.g. `Yosti Store <no-reply@your-verified-domain>` | Server-only | Production and configured Preview |
| `RESEND_WEBHOOK_SECRET` | Signing secret for the Resend webhook endpoint | Secret | Environments whose webhook is configured |
| `LOCAL_EMAIL_CAPTURE` | Local-only file capture; ignored in production | Server-only | Development only |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | Legacy integration path; not part of the standard PostgreSQL + custom-auth deployment | Server-only except publishable key | Leave unset for the deployment described here |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Legacy client-side Supabase configuration; Vite exposes these to browser bundles | Public | Leave unset for the deployment described here |
| `PORT` | Local Nitro Node server port | Server-only | Development only; Vercel supplies its listener |
| `AUTH_DB_PATH`, `USE_PG_FOR_TEST` | Local tests/SQLite override and PostgreSQL test selection | Server-only | Never set in Vercel |
| `ADMIN_INIT_EMAIL`, `ADMIN_INIT_NAME`, `ADMIN_INIT_PASSWORD` | One-off `db:create-admin` script inputs | Secret where applicable | Never set in Vercel; use only in a controlled operator shell |
| `INITIAL_ADMIN_PASSWORD`, `INITIAL_MERCHANT_PASSWORD` | Legacy `scripts/security-audit.ts` inputs | Secret | Only for that legacy audit; never set in Vercel |
| `LOVABLE_CRON_SECRET`, `LOVABLE_CRON_SECRET_PREVIOUS` | Legacy cron auth helper; no active endpoint uses them | Secret | Unset unless a future scheduled route is implemented |
| `NODE_ENV`, `VERCEL` | Set by the runtime/build platform | Platform-managed | Do not manually define |
| `VITEST` | Test runner flag | Test-only | Never set in Vercel |

`firebase-applet-config.json` contains Firebase **client** configuration used by
the browser, not an Admin private key. Restrict its API key in Google Cloud,
enable the required Firebase Authentication providers, and add every deployed
hostname under Firebase Authentication's Authorized domains. Do not add a
service-account JSON file or private key to the repository.

The full local template is [.env.example](./.env.example). It contains only
placeholders and local-development defaults.

## PostgreSQL and migrations

- The application uses PostgreSQL through `pg` and Drizzle; it does not use a
  hosted Supabase database by default. Choose a managed PostgreSQL service with
  TLS and a serverless-compatible connection pooler. Configure the pooler's
  host/user/password/database in `SQL_*`. Vercel instances each have a small
  pool (2 connections); provider-side pooling is still required at scale.
- Use a separate, least-privilege application role and a separate migration
  operator role. Restrict network access to the provider's supported ingress
  mechanism. Do not expose a database URL/credential to the browser.
- The custom PostgreSQL schema relies on server-side application authorization;
  the current standalone Drizzle schema has no PostgreSQL RLS policies. The
  archived `drizzle/migrations/` files are Supabase-era migrations and are not
  suitable for this standalone PostgreSQL deployment.
- **Do not run `npm run db:push` on production.** The checked-in
  `drizzle/pg/0000_initial_yosti_schema.sql` baseline applies to an empty
  database. Existing databases without a migration journal need a reviewed
  baseline/adoption plan before migration tracking can safely begin.
- The migration file was generated from the current Drizzle schema, but no
  database connection, migration, seed, or data operation was run. Before
  applying any future migration: take a provider backup, inspect the SQL,
  rehearse against a restored copy, and obtain explicit approval.
- Do not run `db:seed` against production by default: its purpose is development
  sample data. `ensurePgSeeded()` also initializes default owner/catalog data on
  first use; review that data and perform admin bootstrap before public traffic.
- `/api/health` is only a liveness response. It does not verify database
  connectivity or migration state.

## Authentication and authorization

- Customer/merchant passwords, reset tokens, and session hashes are persisted in
  PostgreSQL. Session cookies are HttpOnly and get Secure attributes on HTTPS.
- Set a unique `SESSION_SECRET` and a strong `ADMIN_RECOVERY_SECRET` before
  routing public traffic. The code creates a known first-run Admin account; the
  recovery secret prevents anonymous claiming, but a real administrator must
  still be initialized and tested privately.
- The server checks roles, merchant ownership, order visibility, conversation
  participation, and moderation permissions. The UI role guards are not the
  authorization boundary.
- Google Sign-In exchanges Firebase ID tokens for application sessions. Add
  Production and Preview hostnames to Firebase Authorized domains and verify
  Google OAuth consent/provider settings. The existing email/password account
  linking flow requires password proof.
- Keep the legacy Supabase variables unset unless the app is deliberately
  migrated to that auth/data architecture. Setting them changes the integration
  path and is not an equivalent substitute for the current PostgreSQL bridge.

## Email, uploads, messaging, and jobs

### Resend

1. Verify the sender domain and required DNS records in Resend.
2. Add `RESEND_API_KEY` and `EMAIL_FROM` as server-only Vercel variables.
3. Configure the Resend webhook to `https://<production-domain>/api/webhooks/resend`
   and copy its Svix signing secret to `RESEND_WEBHOOK_SECRET`.
4. Test password reset, registration confirmation, merchant approval/rejection,
   product approval, and customer order notifications using test accounts.
5. Confirm delivery and bounce events in Resend and `email_events`. No live
   provider configuration or delivery test has been performed here.

Templates are localized for English, Amharic, and Afaan Oromoo. However, some
event-triggered emails are currently fire-and-forget; add durable queuing or
await delivery before depending on those messages in serverless production.

### Product images

Current product/store images are persisted in the PostgreSQL `uploaded_images`
table as data URLs and served by `/api/uploads/*`. This does not depend on a
local filesystem, but stores binary data as base64 in the database, and uploads
are sent through the application Function. The UI allows files up to 5 MiB;
base64 and JSON overhead can exceed Vercel Function request-size limits. Set up
private object storage with authorized direct uploads and migrate the upload and
signed-URL code before enabling full-size production uploads. Preserve current
`sb:<path>` references during migration; do not rewrite or delete existing
records without a backfill plan.

### Messaging and notifications

PostgreSQL persists conversations, messages, participants, reads, notifications,
and moderation. The SSE endpoint is authenticated and participant events are
filtered, but the publisher/subscriber registry is a process-local `Set`. On
Vercel, a send may execute on a different Function instance than a connected
subscriber. Choose and configure a managed broker (for example, Ably or a
Redis-based pub/sub service), add server-side authorization for private
channels, and test reconnect/read-receipt/unread behavior. This is a real
integration task, not a static rewrite; no broker has been configured.

No active scheduled jobs were found. If jobs are added, use Vercel Cron or a
durable queue and implement an authenticated idempotent handler; do not start a
long-running worker in the Function.

## Build, deployment, and post-deployment checks

1. Review the migration baseline against the selected database and resolve the
   object-storage, realtime, and async-email blockers before advertising full
   production readiness.
2. Confirm the Vercel build uses Node 24 and Nitro's Vercel preset. The frontend
   build is `npm run build`; no static output-directory override is needed.
3. Configure environment values separately for Development, Preview, and
   Production. Use isolated preview data and secrets.
4. Connect a custom domain and set the matching `APP_PUBLIC_URL` to its HTTPS
   origin. Add the domain to Firebase Authorized domains.
5. Apply only a reviewed migration plan to the intended managed database. Never
   run development reset/seed scripts against production.
6. After deploying, check:
   - `GET /api/health` returns `200` (liveness only).
   - A direct refresh of `/shop`, `/login`, a product URL, and an authorized
     dashboard produces the expected SSR route rather than a 404.
   - PostgreSQL connectivity and schema with provider tooling/`SELECT 1`; do not
     infer database readiness from `/api/health`.
   - New test-account registration, login, session persistence, secure logout,
     reset email, and reset-token expiry.
   - Google Sign-In and account-linking behavior on the final HTTPS domain.
   - Admin-only, merchant ownership, order privacy, and private conversation
     access with separate test roles.
   - Resend delivery and a valid/invalid signed webhook.
   - Image upload/download using the final object store (after that integration).
   - Live messages across separate Function instances (after broker integration).
7. Review Vercel Function logs, database logs, Resend events, and rate-limit
   behavior. Do not include real customer data in test runs.

## Troubleshooting

- **503 “Production server configuration is incomplete”**: verify SQL host/user/
  password/database, TLS verification, HTTPS `APP_PUBLIC_URL`, and strong
  session and Admin recovery secrets in the active Vercel environment.
- **Database connection timeouts/exhausted connections**: use the managed
  provider's pooled endpoint, reduce workload concurrency, and place the
  Function region close to the database.
- **Build uses the Node server output instead of Vercel Functions**: confirm the
  Vercel build environment is active and `VERCEL` is set during `npm run build`;
  do not override the Nitro output directory.
- **Missing tables or migration error**: verify whether the database is empty or
  has an existing schema without a Drizzle journal. Review and baseline existing
  schemas separately; do not substitute `drizzle-kit push`.
- **Google popup/callback rejected**: add the exact Production/Preview hostnames
  to Firebase Authorized domains and check Google OAuth provider settings.
- **Emails show as `not_configured` or `failed`**: verify Resend key, sender
  domain, webhook signing secret, and provider event logs. A configured key is
  not proof of inbox delivery.
- **Live messages or unread counts go stale**: cross-instance SSE delivery is
  not currently supported; finish the managed broker integration.
- **Image uploads fail near the size limit**: current base64 requests can exceed
  Function body limits; use direct object storage rather than increasing limits.
