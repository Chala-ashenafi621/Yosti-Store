# Yosti Store Security & PostgreSQL Hardening Walkthrough

## # Security Summary

- **PostgreSQL & Drizzle ORM Migration:** Migrated all marketplace entities (21 tables across users, sessions, password/email tokens, roles, merchants, stores, categories, products, product reviews, orders, order items, order events, wishlists, newsletter subscribers, uploaded images, email events, and rate limits) to Cloud SQL PostgreSQL (`europe-west2`) using explicit `SQL_HOST` / `SQL_USER` / `SQL_PASSWORD` / `SQL_DB_NAME` credentials with lazy pool initialization and transaction-level advisory locking (`pg_advisory_xact_lock`) for safe idempotent startup seeding.
- **Persistent Password & Session Security:** Passwords are hashed using `bcrypt` (12 rounds) and also support verified constant-time (`crypto.timingSafeEqual`) `scrypt` verification for legacy hashes without ever resetting or overwriting existing passwords. Server-issued session cookies use `HttpOnly`, `SameSite=Lax`, and environment-aware `Secure` flags, with opaque random tokens hashed via SHA-256 in the database and signed with an HMAC-SHA256 secret persisted in `app_kv`.
- **Single-Use Tokens & Rate Limiting:** Password reset tokens and email confirmation tokens are hashed at rest, expire cleanly, and are consumed atomically inside database transactions using `DELETE ... RETURNING`. Rate limiting is backed by PostgreSQL (`rate_limits`) across login, registration, password reset, owner recovery, and newsletter signups.
- **Role-Based Access Control & Column Privacy:** Server handlers derive actor identity strictly from verified session cookies or Bearer tokens (and verified Firebase ID tokens with `email_verified === true` and `getUser` revocation checks, preserving existing roles and password hashes). Merchant owner email addresses are stripped from `merchants` select queries unless the requester is an authenticated administrator or the owning merchant user (`actorUserId` strictly checked non-null). Administrative RPCs (`admin_review_merchant`, `admin_set_merchant_active`, `admin_set_order_status`, `admin_upsert_category`, `admin_delete_category`, `manage_user_role`) verify admin authorization server-side.
- **Order Integrity & Concurrency Protection:** Checkout executes inside a single PostgreSQL transaction supporting `idempotency_key` deduplication, server-side product price/availability calculation, and atomic conditional stock decrement (`WHERE stock >= qty`), preventing double-billing and overselling under concurrent requests.
- **Upload & HTTP Boundary Protections:** Uploaded images (`product-images`) require active merchant or admin authorization, path traversal validation, and raw magic-byte inspection allowing only JPEG, PNG, GIF, and WebP (blocking SVG/HTML XSS payloads). Browser write endpoints enforce Same-Origin checks, transactional email templates HTML-escape interpolated content, Resend webhooks enforce Svix HMAC-SHA256 signature verification, and responses include `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin`.

## PoC Verification

All verification checks were executed against the live Cloud SQL PostgreSQL-backed preview server on port 3000 (and Vitest suite), using isolated temporary test records that were subsequently cleaned up without modifying existing accounts or catalog data:

1. **Merchant Email Column Privacy Verification (`merchants` query):**
   - Verified an unauthenticated `POST /__mock_supabase` query on `merchants` (`selectCols: "*"`) returns all 6 store records with the `email` property completely stripped (`MERCHANT_EMAIL_LEAKED: false`), including merchants with `owner_user_id = NULL`.
2. **Unauthenticated & Privilege Escalation Rejection:**
   - Verified unauthenticated requests to `orders`, `profiles`, `user_roles`, `app_settings`, and `email_events` return `[]`.
   - Verified customer-authenticated calls to `admin_upsert_category` fail with `Administrator access required.`, and customer upload attempts fail with `Only active merchants and administrators can upload photos.`
   - Verified cross-origin requests (`Origin: https://evil.example`) to `/__mock_supabase` return `HTTP 403 Forbidden`, and unsigned `POST /api/webhooks/resend` requests are rejected (`HTTP 503` / `HTTP 401`).
3. **Checkout Idempotency & Atomic Stock Verification:**
   - Placed two sequential `place_order` RPC requests using the same `_idempotency_key` for quantity `2` of an active product (`stock: 48`).
   - Verified both calls returned the identical order ID (`sameId: true`) and stock decremented cleanly once (`48 -> 46`).
4. **Automated Test Suite, Build, & Linter:**
   - Executed `npm test` (`vitest run`): all 5 test suites (21 tests) passed, covering multi-merchant order workflows, RBAC, bcrypt/scrypt password persistence across restarts, dynamic category validation, and full `en`/`am`/`om` localization parity.
   - Executed `compile_applet`, `lint_applet` (0 errors), and `NODE_ENV=production npm run build`.
