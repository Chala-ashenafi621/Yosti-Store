# Database Setup & Management Guide (PostgreSQL on Ubuntu)

Yosti Store uses **PostgreSQL** with **Drizzle ORM** (`drizzle-orm`, `pg`, `drizzle-kit`). All 28 tables, indexes, foreign keys, and check constraints are defined in `src/db/schema.ts`.

---

## 1. PostgreSQL Requirements

- **PostgreSQL 15+** or **16+** (default on Ubuntu 24.04 is PostgreSQL 16; Ubuntu 22.04 uses PostgreSQL 14+, which also works cleanly — PostgreSQL 15+ is recommended).
- Standard TCP access on `127.0.0.1:5432` (or custom port via `SQL_PORT`).

### Install PostgreSQL on Ubuntu

```bash
sudo apt update
sudo apt install -y postgresql postgresql-contrib
sudo systemctl enable --now postgresql
```

---

## 2. Create the Local Database & User

Run the following as the `postgres` superuser to create a local application role and database:

```bash
sudo -u postgres psql <<'SQL'
CREATE USER yosti_app WITH PASSWORD 'choose_a_strong_local_password';
CREATE DATABASE yosti_store OWNER yosti_app;
GRANT ALL PRIVILEGES ON DATABASE yosti_store TO yosti_app;
\c yosti_store
GRANT ALL ON SCHEMA public TO yosti_app;
SQL
```

Configure `.env` with the matching credentials:

```env
SQL_HOST=127.0.0.1
SQL_PORT=5432
SQL_USER=yosti_app
SQL_PASSWORD=choose_a_strong_local_password
SQL_DB_NAME=yosti_store
SQL_SSL=false
```

*(If you prefer separate least-privilege runtime vs migration roles, also set `SQL_ADMIN_USER` and `SQL_ADMIN_PASSWORD` in `.env`. Otherwise `drizzle.config.ts` and `scripts/db-migrate.ts` automatically use `SQL_USER` and `SQL_PASSWORD`.)*

---

## 3. Schema & Migrations

### Migration Folders Explained
- **`src/db/schema.ts`**: Authoritative Drizzle PostgreSQL schema (28 tables: `users`, `sessions`, `reset_tokens`, `profiles`, `user_roles`, `categories`, `merchants`, `stores`, `products`, `product_reviews`, `orders`, `order_items`, `order_events`, `wishlists`, `app_settings`, `merchant_notifications`, `email_events`, `newsletter_subscribers`, `uploaded_images`, `rate_limits`, `notifications`, `conversations`, `conversation_participants`, `messages`, `message_reads`, `moderation_reports`, `moderation_actions`, `app_kv`).
- **`drizzle/pg/`**: Standalone PostgreSQL baseline migration generated from the current `src/db/schema.ts`, for an empty database. Existing schemas require an explicit migration-journal baseline before upgrades.
- **`drizzle/migrations/`**: Preserved historical Supabase-era SQL files (`0000`–`0004`) kept for reference only; do **not** run those against standalone local PostgreSQL because they reference Supabase `auth.users` and `service_role`.

### Fresh Database

```bash
npm run db:migrate
npm run db:seed
```

The initial migration creates the schema on an empty database. `db:seed` adds
fictional development data and must not be run against production by default.
`db:push` applies the schema directly and is only suitable for a new, disposable
local development database. Never use it against production.

### Migration State and Existing Databases

`npm run db:migrate` validates connection settings and applies reviewed files
from `drizzle/pg/`. It refuses to run when the migration set is missing or when
an existing schema has no Drizzle migration journal. It no longer falls back to
`drizzle-kit push`.

Before migrating an existing database, determine its actual schema and history,
take a restorable backup, and prepare a reviewed baseline/adoption plan. Do not
run historical Supabase migrations or `drizzle-kit push` against production.
No database was connected to or changed during the deployment preparation.

### Creating Future Schema Changes

1. Edit `src/db/schema.ts`.
2. Generate a new SQL migration:
   ```bash
   npm run db:generate -- --name describe_your_change
   ```
3. Apply reviewed migrations only after a backup:
   ```bash
   npm run db:migrate
   ```

---

## 4. Seeding Safe Development Data

```bash
npm run db:seed
```

`scripts/db-seed.ts` is **idempotent** (`ON CONFLICT DO NOTHING` / deterministic IDs) and **non-destructive** (never overwrites existing passwords or real accounts). It seeds:
- **10 Categories** (`electronics`, `fashion`, `shoes`, `watches`, `home`, `beauty`, `sports`, `gaming`, `books`, `bags`)
- **6 Stores & Merchants** (Main `Yosti Store` + 5 sample Ethiopian stores)
- **100 Approved Storefront Products** + **1 Pending Demo Product** (`prod-demo-pending-1`) for testing Admin Product Approval
- **2 Fictional Demo Customers** (`demo.customer1@example.test`, `demo.customer2@example.test` with `passwordHash: null` — no hardcoded passwords)
- **2 Sample Orders** (`ORD-DEMO-1001` delivered, `ORD-DEMO-1002` processing), **1 Sample Review**, **3 Sample Conversations** (`product_inquiry`, `customer_complaint`, `merchant_admin`), and **2 Sample Notifications**

### Creating Your Local Administrator Account

```bash
npm run db:create-admin
```

This prompts securely for an email and password (masked terminal input), hashes the password with `bcrypt` (`12` rounds), and assigns the `admin` role in PostgreSQL.

For headless/automated setup, you can pass environment variables temporarily:

```bash
ADMIN_INIT_EMAIL="admin@localhost.test" ADMIN_INIT_PASSWORD="YourStrongPassword123" npm run db:create-admin
```

---

## 5. Resetting the Local Development Database

To wipe all local tables, re-run migrations, and re-seed fresh development data:

```bash
npm run db:reset -- --confirm
```

Safety protections built into `scripts/db-reset.ts`:
- Refuses to run without `--confirm`.
- Refuses to run when `NODE_ENV=production`.
- Refuses to run against non-local database hosts (`SQL_HOST` other than `localhost`, `127.0.0.1`, or `::1`) unless `--allow-remote` is explicitly passed.

After resetting, run `npm run db:create-admin` again to set your local admin password.

---

## 6. Backup & Restore Guidance

### Create a Backup (`pg_dump`)

Custom binary archive (recommended, supports selective restore):
```bash
mkdir -p backups
PGPASSWORD='your_local_db_password' pg_dump -h 127.0.0.1 -U yosti_app -F c -f backups/yosti_store_$(date +%Y%m%d_%H%M%S).dump yosti_store
```

Plain SQL backup:
```bash
PGPASSWORD='your_local_db_password' pg_dump -h 127.0.0.1 -U yosti_app -f backups/yosti_store_$(date +%Y%m%d_%H%M%S).sql yosti_store
```

### Restore from Backup

From `.dump` archive into a clean database:
```bash
PGPASSWORD='your_local_db_password' pg_restore -h 127.0.0.1 -U yosti_app -d yosti_store --clean --if-exists backups/yosti_store_YYYYMMDD_HHMMSS.dump
```

From `.sql` file:
```bash
PGPASSWORD='your_local_db_password' psql -h 127.0.0.1 -U yosti_app -d yosti_store -f backups/yosti_store_YYYYMMDD_HHMMSS.sql
```
