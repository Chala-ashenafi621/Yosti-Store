# Troubleshooting Guide (Ubuntu Local Development)

---

## 1. Missing or Ignored Environment Variables

**Symptom**: The app uses SQLite fallback (`data/yosti-store.db`), or `npm run db:migrate` prints `Missing PostgreSQL connection settings`.

**Fixes**:
1. Confirm `.env` exists in the project root (not `.env.example`):
   ```bash
   ls -la .env
   ```
2. Ensure all four mandatory PostgreSQL variables are non-empty in `.env`:
   ```env
   SQL_HOST=127.0.0.1
   SQL_USER=yosti_app
   SQL_PASSWORD=your_password
   SQL_DB_NAME=yosti_store
   ```
3. Restart the server (`Ctrl + C`, then `npm run dev`) after editing `.env`.

---

## 2. Database Connection Failures on Ubuntu

### `ECONNREFUSED 127.0.0.1:5432`
PostgreSQL is not running or is listening on a different port.
```bash
sudo systemctl status postgresql
sudo systemctl start postgresql
ss -tlnp | grep 5432
```
If PostgreSQL uses a non-default port (e.g. `5433`), set `SQL_PORT=5433` in `.env`.

### `password authentication failed for user "..."` or `Peer authentication failed`
1. Verify the password and role exist in PostgreSQL:
   ```bash
   sudo -u postgres psql -c "\du"
   ```
2. Always use `SQL_HOST=127.0.0.1` or `localhost` in `.env` so PostgreSQL uses TCP (`scram-sha-256` / `md5`) rather than Unix socket `peer` authentication.
3. If needed, reset the local role password:
   ```bash
   sudo -u postgres psql -c "ALTER USER yosti_app WITH PASSWORD 'new_local_password';"
   ```
   Then update `SQL_PASSWORD` in `.env`.

### `permission denied for schema public` (PostgreSQL 15+)
PostgreSQL 15+ revokes `CREATE` on `public` from non-owners by default:
```bash
sudo -u postgres psql -d yosti_store -c "ALTER DATABASE yosti_store OWNER TO yosti_app; GRANT ALL ON SCHEMA public TO yosti_app;"
```

### `drizzle-kit` fails mentioning `auth.users` or `service_role`
Make sure you run `npm run db:migrate` (which uses `drizzle/pg/`), **not** the legacy files in `drizzle/migrations/`.

---

## 3. Port 3000 Conflicts

**Symptom**: `Error: listen EADDRINUSE: address already in use 0.0.0.0:3000`.

**Fix**: Find and stop the process using port `3000`:
```bash
lsof -i :3000
# or
sudo fuser -k 3000/tcp
```
For production builds (`npm run start`), you can also change the port by setting `PORT=3001` in `.env` (keep `APP_PUBLIC_URL=http://localhost:3001` in sync).

---

## 4. Authentication Configuration Errors

### `Invalid email or password.` on first local login
- No default admin password is hardcoded in source code. Run:
  ```bash
  npm run db:create-admin
  ```
- Or visit `http://localhost:3000/forgot-password` on an unclaimed database (`ADMIN_RECOVERY_SECRET` blank) to set the initial admin password.

### `Please confirm your email first`
An admin enabled **Require email confirmation** in Admin Settings:
- If testing offline, ensure `LOCAL_EMAIL_CAPTURE=true` is in `.env`, then open the captured `.html` email in `data/dev-emails/` and click the confirmation link (`/verify-email?token=...`).

### Google Sign-In fails with `auth/unauthorized-domain` or popup errors
- Access the app via `http://localhost:3000` (not `127.0.0.1:3000`), because `localhost` is authorized by default in Firebase Authentication while raw IPs typically are not.
- Google Sign-In requires an active internet connection.
- If the browser blocks popups, allow popups for `localhost:3000`.

### `ACCOUNT_LINK_REQUIRED` when using Google Sign-In
This is intentional security behavior: an email/password account already exists for that email, so Google cannot overwrite or auto-link without verifying ownership. Enter your account password when prompted to link Google safely.

---

## 5. Email Configuration Problems

### Password reset or approval emails do not arrive locally
- By default, if `RESEND_API_KEY` and `EMAIL_FROM` are empty, Yosti Store records `status = 'not_configured'` in `email_events`.
- **For offline local testing**: set `LOCAL_EMAIL_CAPTURE=true` in `.env` (works when `NODE_ENV` is not `production`), restart `npm run dev`, trigger the flow, and open the generated `.html` file in `data/dev-emails/`.
- **For real email delivery**: set valid `RESEND_API_KEY` and verified domain `EMAIL_FROM` in `.env` and restart the server.

---

## 6. Dependency Installation Errors

- **Wrong Node.js version**: Check `node -v`. Use Node.js `22.x` LTS (`nvm install 22 && nvm use 22`).
- **`tsx: command not found`**: Run `npm install` inside the project root (`tsx` is in `devDependencies`) and execute commands via `npm run ...` rather than calling global binaries.
- **Corrupted `node_modules`**:
  ```bash
  rm -rf node_modules
  npm install
  ```

---

## 7. Build & TypeScript Errors

- **Missing generated route tree (`routeTree.gen.ts`)**: Run `npm run build` or `npm run dev` once so TanStack Router regenerates `src/routeTree.gen.ts`, then re-run `npm run lint`.
- **Stale `.output` or `.vinxi` cache**:
  ```bash
  rm -rf .output .vinxi dist
  npm run build
  ```
- **Build runs out of memory on low-RAM VMs**:
  ```bash
  NODE_OPTIONS="--max-old-space-size=4096" npm run build
  ```
