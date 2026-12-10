## Architecture

- Marketplace data lives in the database and is read/written only through `src/services/*` and the context providers; row-level security and checked database functions are the real permission boundary.
- Browser storage is read only inside `useEffect` in the context providers, never during render, to avoid SSR hydration mismatches.
- The 100 seed products are stored once under a versioned key; bump the key only when the seed data shape changes, since bumping resets merchant edits to seed products.
- Routing uses TanStack Router (not React Router DOM); `RoleGuard` dashboard checks are UX only, the database enforces access.
- Merchant approve/reject goes only through the `reviewMerchant` server function -> `admin_review_merchant`, which returns a notification row only when the decision changes; one row per review round is what prevents duplicate decision emails.
- `merchants` uses column-level SELECT grants so owner emails stay private (admins read them via `admin_merchant_emails`); any new merchants column needs its own GRANT.
- The marketplace's main store is the single `stores.is_main` row; products keep their real `merchant_id` and are only displayed under the main store.
- Hosted auth keeps email confirmation ON; the admin's `app_settings.require_email_confirmation` decides per sign-up: off -> `startSignup` creates the account pre-confirmed (no email), on -> the browser calls `signUp`, which sends the link. Never re-enable hosted auto-confirm, or the admin switch stops working.
- Re-run `scripts/security-audit.ts` after changing policies, grants or permission functions.
- Database migrations start from an empty Drizzle set: this project's database schema predates Drizzle (tables, enums, RLS policies and grants exist with zero recorded migrations), so write every change as additive plain SQL in a new custom migration instead of regenerating schema from `drizzle/schema.ts`.
