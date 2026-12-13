# Local Development Setup on Ubuntu Linux

This guide walks through installing, configuring, and running **Yosti Store** from scratch on **Ubuntu Linux** (22.04 LTS / 24.04 LTS).

---

## 1. Required Software

Install the system packages and Node.js 24 LTS:

```bash
sudo apt update
sudo apt install -y git curl ca-certificates openssl postgresql postgresql-contrib
```

### Install Node.js 24 LTS (recommended via `nvm`)

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
source ~/.bashrc
nvm install 24
nvm use 24
node -v   # Should print v24.x.x
npm -v    # Should print 10.x.x or newer
```

*(If you already have Node.js 24.12+ installed system-wide, you can skip `nvm`.)*

### Ensure PostgreSQL Is Running

```bash
sudo systemctl enable --now postgresql
sudo systemctl status postgresql
```

---

## 2. Clone and Install Dependencies

```bash
git clone <your-repository-url> yosti-store
cd yosti-store
npm install
```

---

## 3. Prepare the Local PostgreSQL Database

Create a dedicated PostgreSQL user and database for local development (replace `your_local_db_password` with a strong password):

```bash
sudo -u postgres psql <<'SQL'
CREATE USER yosti_app WITH PASSWORD 'your_local_db_password';
CREATE DATABASE yosti_store OWNER yosti_app;
GRANT ALL PRIVILEGES ON DATABASE yosti_store TO yosti_app;
SQL
```

Verify you can connect over TCP (`127.0.0.1`):

```bash
PGPASSWORD='your_local_db_password' psql -h 127.0.0.1 -U yosti_app -d yosti_store -c "SELECT current_database(), current_user;"
```

*(For full schema, reset, and backup details, see [DATABASE_SETUP.md](./DATABASE_SETUP.md).)*

---

## 4. Configure Environment Variables (`.env`)

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Generate a 32-byte random `SESSION_SECRET`:

```bash
openssl rand -hex 32
```

Open `.env` in your editor and configure:

### Mandatory for Local PostgreSQL
```env
SQL_HOST=127.0.0.1
SQL_PORT=5432
SQL_USER=yosti_app
SQL_PASSWORD=your_local_db_password
SQL_DB_NAME=yosti_store
SQL_SSL=false
```

### Recommended Security & Local Email Settings
```env
SESSION_SECRET=<paste-the-64-hex-char-value-from-openssl>
APP_PUBLIC_URL=http://localhost:3000
LOCAL_EMAIL_CAPTURE=true
```

Leave `SUPABASE_*`, `RESEND_API_KEY`, and `ADMIN_RECOVERY_SECRET` empty unless you specifically want to connect those external features. Never commit `.env` to Git (`.gitignore` already excludes `.env` and `.env.*`).

---

## 5. Initialize the Local Database & Seed Development Data

Apply the checked-in baseline migration to a new local development database:

```bash
npm run db:migrate
```

The baseline migration is for an empty database only. Existing schemas without a
Drizzle migration journal are deliberately rejected until explicitly baselined.
`db:push` is for a new, disposable local database only; never use it on production.

Populate safe development data (10 categories, 6 stores including the main Yosti Store, 100+ products, 1 sample pending product for approval testing, demo orders, reviews, conversations, and notifications):

```bash
npm run db:seed
```

---

## 6. Create Your Local Administrator Account

Yosti Store does not hardcode production administrator passwords in source code. Set your local administrator account securely using the interactive CLI:

```bash
npm run db:create-admin
```

You will be prompted for:
1. Admin email address (for example, `admin@localhost.test` or your own email)
2. Display name (optional)
3. Password (hidden input; minimum 8 characters with uppercase, lowercase, and a number)

*(Alternatively, on an empty first-run database with `ADMIN_RECOVERY_SECRET` unset, you can visit `http://localhost:3000/forgot-password` and use the one-time **Claim Admin password** form.)*

---

## 7. Start, Access, Stop, and Restart the Application

Yosti Store uses **TanStack Start**, so the React frontend, SSR, `/api/*` endpoints, real-time SSE stream, and database layer all run together in **one unified Node.js server** on port `3000` locally. Vercel uses Nitro's Node Function preset; see `VERCEL_DEPLOYMENT.md` for its multi-instance limitations.

### Development Mode (with fast compilation)

Start the server:
```bash
npm run dev
```

Access the local website:
- Storefront: [http://localhost:3000](http://localhost:3000)
- Shop catalog: [http://localhost:3000/shop](http://localhost:3000/shop)
- Login / Register: [http://localhost:3000/auth](http://localhost:3000/auth)
- Admin Dashboard: [http://localhost:3000/admin](http://localhost:3000/admin)
- Merchant Dashboard: [http://localhost:3000/merchant](http://localhost:3000/merchant)
- Messages / Admin Complaints: [http://localhost:3000/messages](http://localhost:3000/messages)
- Health check: [http://localhost:3000/api/health](http://localhost:3000/api/health)

Stop the server:
- Press `Ctrl + C` in the terminal running `npm run dev`.

Restart the server:
- Stop with `Ctrl + C`, then run `npm run dev` again.

### Production-Like Local Build

```bash
npm run build
npm run start
```

This runs the compiled Nitro Node server (`.output/server/index.mjs`) on port `3000` (or the `PORT` configured in `.env`). Note that `LOCAL_EMAIL_CAPTURE` is automatically disabled when `NODE_ENV=production`.

---

## 8. Testing Auth, Emails, Messaging, and External Services Locally

### Local Email Testing (`LOCAL_EMAIL_CAPTURE=true` vs Resend)
- **Simulated local email capture (offline-safe)**: When `LOCAL_EMAIL_CAPTURE=true` (and `NODE_ENV` is not `production`) and `RESEND_API_KEY` is empty, Yosti Store writes rendered `.html` and `.json` email files into `data/dev-emails/` and logs the file path in your terminal. You can open those `.html` files in Firefox/Chrome to click:
  - Password reset links (`/reset-password?token=...`)
  - Email confirmation links (`/verify-email?token=...`)
  - Merchant approval/rejection notices
  - Product submission & approval/rejection alerts
  - Order update emails
- **Real email delivery**: Set `RESEND_API_KEY` and a verified `EMAIL_FROM` in `.env` (and set `LOCAL_EMAIL_CAPTURE=false` or leave it; Resend always takes precedence when `RESEND_API_KEY` and `EMAIL_FROM` are set).

### Google Sign-In (`firebase-applet-config.json`)
- Email/password login, registration, roles, orders, reviews, notifications, and messaging work **100% locally and offline** against Ubuntu PostgreSQL.
- **Google Sign-In** uses `firebase-applet-config.json` on the client and `firebase-admin` token verification on the server:
  - It requires **internet access** (Firebase Auth popup + Google public JWKS certificates).
  - Always access the site via `http://localhost:3000` (not `http://127.0.0.1:3000` or a custom LAN IP) unless you add that domain to Firebase Console -> **Authentication -> Settings -> Authorized domains**.
  - Existing email/password accounts are **not** silently linked on Google Sign-In; users are prompted to confirm their password once to link Google safely.

### What Works Fully Offline vs. Needs Internet

| Feature | Works Offline on Ubuntu? | Notes |
| --- | --- | --- |
| Product browsing, search, cart, checkout, orders | Yes | Local images in `public/images/`; seeded CDN thumbnails (`cdn.dummyjson.com`) need internet on first browser fetch, while merchant-uploaded images (`uploaded_images` table) work offline |
| Customer & merchant registration, login, password reset, RBAC | Yes | Powered by local PostgreSQL + `bcrypt` (`LOCAL_EMAIL_CAPTURE=true` captures reset/confirm links locally; HaveIBeenPwned breach check safely skips if offline) |
| Product approval & merchant approval workflows | Yes | Stored in PostgreSQL; email notifications captured locally or via Resend |
| Real-time messaging, Admin Complaint Inbox, SSE, unread badges | Yes | In-process SSE (`/api/events/stream`) + PostgreSQL |
| English, Amharic, Afaan Oromoo & Dark/Light mode | Yes | Bundled locale dictionaries (Google Fonts fall back cleanly to system fonts offline) |
| Google Sign-In | No (requires internet) | Requires Firebase Auth popup & Google certificate check; use `http://localhost:3000` |
| Real outbound email delivery | No (requires Resend API) | Use `LOCAL_EMAIL_CAPTURE=true` when developing offline |
