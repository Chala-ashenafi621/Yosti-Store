# Yosti Store

A full-stack, multi-vendor e-commerce marketplace built with **React**, **TanStack Start**, **Tailwind CSS**, **Drizzle ORM**, and **PostgreSQL**, supporting **English**, **Amharic (`አማርኛ`)**, and **Afaan Oromoo** with dark and light themes.
https://yosti-store-977960940788.europe-west2.run.app/
---

## Main Features

- **Storefront & Discovery**: Category browsing, search, filtering, sorting, product detail pages, wishlist, and dark/light theme support.
- **Shopping Cart & Checkout**: Persistent shopping cart, stock validation, idempotent order placement, order tracking timeline, and pre-shipment stock restoration on cancellation.
- **Multi-Vendor Merchant Workflows**:
  - Merchant registration with admin approval/rejection and account suspension/reactivation.
  - Product creation and editing with mandatory **Admin Product Approval** (`pending` -> `approved` / `rejected`) before public storefront listing.
  - Merchant dashboard for inventory, order-item fulfillment, store profile, notifications, and messaging.
- **Customer Reviews**: Verified-purchase ratings and comments with admin review moderation.
- **Real-Time Messaging & Notifications**:
  - Server-Sent Events (SSE) live updates, persistent unread badges, and read receipts.
  - Customer-to-merchant product inquiries, merchant-to-admin support, and a Telegram-style **Admin Customer Complaint Inbox** with customer/store/product/order context.
  - Content reporting and moderation actions (hide/unhide messages, chat restrictions, account suspensions/bans).
- **Authentication & Security**:
  - Email/password authentication with **bcrypt** password hashing (`12` rounds; also verifies legacy `scrypt` hashes), persistent HMAC-SHA256 sessions stored hashed in PostgreSQL, and rate limiting.
  - Optional **Google Sign-In** (via Firebase Auth ID token verification) without silently overwriting or unlinking existing password credentials.
  - Server-enforced Role-Based Access Control (`customer`, `merchant`, `admin`).
- **Multilingual UI & Emails**: Full translations and localized transactional emails in **English (`en`)**, **Amharic (`am`)**, and **Afaan Oromoo (`om`)**.

---

## Technologies Used

- **Frontend**: React 19, TypeScript, TanStack Start, TanStack Router, TanStack Query, Tailwind CSS v4, Radix UI, Lucide Icons, Recharts
- **Backend**: TanStack Start SSR + Nitro (`node-server` locally, Vercel preset in Vercel builds), custom HTTP/REST/SSE handler (`src/server.ts`), Zod validation
- **Database**: PostgreSQL + Drizzle ORM (`drizzle-orm`, `pg`, `drizzle-kit`)
- **Auth & Security**: `bcryptjs`, Node `crypto` (HMAC-SHA256 JWT + SHA-256 session tokens), Firebase Client & Admin SDK (`firebase`, `firebase-admin`)
- **Email**: Resend REST API + optional non-production local file capture (`LOCAL_EMAIL_CAPTURE=true`)
- **Testing & Tooling**: Vitest, Testing Library (`jsdom`), ESLint, Prettier, TypeScript, `tsx`

---

## Project Architecture

Yosti Store runs as a **single unified full-stack Node.js process** on port `3000`:

```text
.
├── drizzle/
│   ├── pg/                  # Standalone PostgreSQL baseline migration for an empty database
│   └── migrations/          # Historical Supabase-era SQL migrations (reference only)
├── public/                  # Static assets (favicon, robots.txt, local product images)
├── scripts/
│   ├── db-migrate.ts        # Applies reviewed migrations; refuses implicit schema pushes
│   ├── db-seed.ts           # Seeds categories, merchants, 100 products, and safe demo data
│   ├── create-admin.ts      # Interactive/CLI script to create or update local Admin credentials
│   ├── db-reset.ts          # Development-only database reset (--confirm required)
│   └── security-audit.ts    # Legacy Supabase RLS audit script
├── src/
│   ├── components/          # UI primitives, layout shell, storefront, dashboard & chat components
│   ├── context/             # React state providers (Auth, Store, Cart, Wishlist, Realtime, Theme)
│   ├── data/                # Seed categories, sample merchants, and 100 catalog products
│   ├── db/                  # PostgreSQL pool (index.ts), Drizzle schema (schema.ts), pgStore.server.ts
│   ├── i18n/                # English (en), Amharic (am), Afaan Oromoo (om) locale bundles
│   ├── lib/                 # Server functions, emailService, realtime SSE, marketplaceServices
│   ├── routes/              # TanStack Router file-based pages (/shop, /admin, /merchant, /messages...)
│   ├── services/            # Client data/auth/cart/order/image services
│   └── server.ts            # Unified HTTP API, SSE stream, webhooks, uploads, and SSR entry
├── .env.example             # Documented environment variable template (no secrets)
├── LOCAL_SETUP.md           # Step-by-step Ubuntu Linux setup guide
├── DATABASE_SETUP.md        # PostgreSQL setup, migrations, seeding, reset, and backup guide
├── ARCHITECTURE.md          # Detailed system, auth, DB, messaging, and email architecture
└── TROUBLESHOOTING.md       # Common Ubuntu, DB, auth, email, and build fixes
```

---

## Prerequisites (Ubuntu Linux)

- **Node.js** `24.x` LTS (Firebase SDK dependencies require Node `24.12+`) and **npm**
- **PostgreSQL** `15+` or `16+` running locally (or accessible over TCP)
- **Git** and **OpenSSL** (for generating `SESSION_SECRET`)

---

## Quick Start (Ubuntu)

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Create your local PostgreSQL user and database** (see [DATABASE_SETUP.md](./DATABASE_SETUP.md) for details):
   ```bash
   sudo -u postgres psql -c "CREATE USER yosti_app WITH PASSWORD 'choose_a_strong_local_password';"
   sudo -u postgres psql -c "CREATE DATABASE yosti_store OWNER yosti_app;"
   ```

3. **Configure `.env`**:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set at minimum:
   - `SQL_HOST=127.0.0.1`
   - `SQL_DB_NAME=yosti_store`
   - `SQL_USER=yosti_app`
   - `SQL_PASSWORD=<the password you chose above>`
   - `SESSION_SECRET=$(openssl rand -hex 32)`
   - `LOCAL_EMAIL_CAPTURE=true` (recommended for offline local email testing)

4. **Run database migrations and seed development data**:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```
   This migration applies to an empty database. Existing schemas without a
   Drizzle migration journal are deliberately rejected until explicitly
   baselined. `db:push` is for disposable local development only.

5. **Create your local administrator account**:
   ```bash
   npm run db:create-admin
   ```

6. **Start the development server**:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Available Commands

| Command | Purpose |
| --- | --- |
| `npm install` | Install all frontend, backend, and database dependencies |
| `npm run dev` | Start unified frontend + backend development server on `http://localhost:3000` |
| `npm run build` | Build production bundle into `.output/` |
| `npm run start` | Run the compiled production server (`node .output/server/index.mjs`) |
| `npm run db:migrate` | Apply reviewed PostgreSQL migrations; refuses existing unbaselined schemas |
| `npm run db:push` | Push `src/db/schema.ts` to a new local development database only; never use for production |
| `npm run db:generate` | Generate a new SQL migration from `src/db/schema.ts` |
| `npm run db:seed` | Seed categories, merchants, 100+ products, and safe fictional demo activity |
| `npm run db:create-admin` | Securely create or update a local administrator account |
| `npm run db:reset -- --confirm` | Reset local development database, re-migrate, and re-seed |
| `npm test` | Run the Vitest unit, security, i18n, and UI test suite |
| `npm run lint` | Run ESLint across the repository |

---

## Production Deployment

The application selects Nitro's Vercel preset on Vercel and targets Node.js 24.
Production PostgreSQL, secure recovery configuration, Firebase domains, Resend,
large-file storage, and cross-instance messaging still need setup. See
[VERCEL_DEPLOYMENT.md](./VERCEL_DEPLOYMENT.md) for the architecture assessment,
environment-variable matrix, deployment steps, and known blockers. Do not treat
the app as production-ready until those blockers are resolved.

## Testing & Verification

```bash
npm test
npm run lint
npm run build
```

To run PostgreSQL-backed integration tests against your local PostgreSQL instance (only use a dedicated test/dev database):

```bash
USE_PG_FOR_TEST=1 npx vitest run src/test/pg-store-features.test.ts src/test/auth-persistence-google.test.ts
```

---

## Detailed Guides

- [LOCAL_SETUP.md](./LOCAL_SETUP.md) — Complete Ubuntu Linux installation & startup guide
- [DATABASE_SETUP.md](./DATABASE_SETUP.md) — PostgreSQL initialization, migrations, seeding, reset, and backups
- [ARCHITECTURE.md](./ARCHITECTURE.md) — Full-stack technical architecture and security boundaries
- [TROUBLESHOOTING.md](./TROUBLESHOOTING.md) — Fixes for DB, auth, email, port, and build issues
- [VERCEL_DEPLOYMENT.md](./VERCEL_DEPLOYMENT.md) — Vercel deployment assessment and instructions
