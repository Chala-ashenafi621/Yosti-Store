// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inArray, like, or } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import serverEntry from "@/server";
import { adminAuth } from "@/lib/firebase-admin";
import {
  createPasswordResetTokenForEmail,
  getMockDb,
  getUserFromToken,
  handleMockSupabaseRequest,
  mockCreateUser,
  mockSignInWithPassword,
  resetMockDbForTest,
  verifyPasswordResetToken,
} from "@/integrations/supabase/mockStore.server";
import {
  getPgUserRole,
  isPgStoreEnabled,
  pgCreatePasswordResetTokenForEmail,
  pgCreateUser,
  pgFindUserByEmail,
  pgSignInWithPassword,
} from "@/db/pgStore.server";
import { db } from "@/db";
import { profiles, rateLimits, resetTokens, sessions, userRoles, users } from "@/db/schema";

describe("Authentication persistence, Google Sign-In & account linking", () => {
  it("isolates recovery sessions in mockStore until password reset is completed", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yosti-recovery-isolation-"));
    const dbPath = path.join(tmpDir, "auth.db");
    try {
      process.env.AUTH_DB_PATH = dbPath;
      resetMockDbForTest();
      getMockDb();

      const email = "recovery-isolation@example.com";
      const initialPassword = "Initial!Password1";
      const created = await mockCreateUser({
        email,
        password: initialPassword,
        displayName: "Recovery Isolation",
        role: "customer",
      });
      expect(created.error).toBeNull();

      const { rawToken } = createPasswordResetTokenForEmail(email);
      expect(rawToken).toBeTruthy();

      const verified = verifyPasswordResetToken(rawToken!);
      expect(verified.error).toBeNull();
      const recoveryToken = verified.data.session!.access_token;

      // Recovery token cannot access general queries or getUser
      expect(getUserFromToken(recoveryToken)).toBeNull();
      const getUserRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${recoveryToken}`,
          },
          body: JSON.stringify({ op: "auth.getUser" }),
        }),
      );
      expect(((await getUserRes.json()) as { data: { user: unknown } }).data.user).toBeNull();

      // Recovery token can ONLY complete auth.updateUser
      const newPassword = "Updated!Recovery2";
      const updateRes = await handleMockSupabaseRequest(
        new Request("http://127.0.0.1:3000/__mock_supabase", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${recoveryToken}`,
          },
          body: JSON.stringify({ op: "auth.updateUser", password: newPassword }),
        }),
      );
      expect(((await updateRes.json()) as { error: unknown }).error).toBeNull();

      // After completing reset, recovery restriction is cleared
      expect(getUserFromToken(recoveryToken)?.email).toBe(email);
      expect((await mockSignInWithPassword(email, initialPassword)).error?.message).toBe(
        "Invalid email or password.",
      );
      expect((await mockSignInWithPassword(email, newPassword)).error).toBeNull();
    } finally {
      delete process.env.AUTH_DB_PATH;
      resetMockDbForTest();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);

  it.skipIf(!isPgStoreEnabled())(
    "enforces email/password persistence, explicit Google linking, recovery isolation, and seeded roles on PostgreSQL",
    async () => {
      const suffix = crypto.randomBytes(6).toString("hex");
      const pwEmail = `vitest-pw-${suffix}@example.com`;
      const googleOnlyEmail = `vitest-g-${suffix}@example.com`;
      const googleUidForPwUser = `firebase-uid-pw-${suffix}`;
      const googleUidOnly = `firebase-uid-only-${suffix}`;
      const createdEmails = [pwEmail, googleOnlyEmail];

      const verifySpy = vi.spyOn(adminAuth, "verifyIdToken").mockImplementation(async (tok) => {
        if (tok === `tok-match-pw-${suffix}`) {
          return {
            uid: googleUidForPwUser,
            email: pwEmail,
            email_verified: true,
            name: "PW Linked User",
            firebase: { sign_in_provider: "google.com" },
          } as never;
        }
        if (tok === `tok-google-only-${suffix}`) {
          return {
            uid: googleUidOnly,
            email: googleOnlyEmail,
            email_verified: true,
            name: "Google Only User",
            firebase: { sign_in_provider: "google.com" },
          } as never;
        }
        if (tok === `tok-unverified-${suffix}`) {
          return {
            uid: `uid-unverified-${suffix}`,
            email: `unverified-${suffix}@example.com`,
            email_verified: false,
            firebase: { sign_in_provider: "google.com" },
          } as never;
        }
        throw new Error("Invalid ID token");
      });

      const cleanupRateKeys = [
        "login:local",
        "signup:local",
        "google-auth:local",
        "link-google-login:local",
        "reset:local",
      ];

      try {
        // 0. Non-destructive verification of existing seeded Admin & Merchant accounts
        const adminRow = await pgFindUserByEmail("chalaashenafi5@gmail.com");
        const merchantRow = await pgFindUserByEmail("yosti829@gmail.com");
        expect(adminRow).toBeTruthy();
        expect(merchantRow).toBeTruthy();
        expect(adminRow!.password_hash).toBeTruthy();
        expect(merchantRow!.password_hash).toBeTruthy();
        expect(await getPgUserRole(adminRow!.id)).toBe("admin");
        expect(await getPgUserRole(merchantRow!.id)).toBe("merchant");

        const adminHashBefore = adminRow!.password_hash;
        const merchantHashBefore = merchantRow!.password_hash;
        // Failed login attempts must reject cleanly and NEVER overwrite existing password hashes
        expect(
          (await pgSignInWithPassword("chalaashenafi5@gmail.com", "DefinitelyWrong!99")).error
            ?.message,
        ).toBe("Invalid email or password.");
        expect(
          (await pgSignInWithPassword("yosti829@gmail.com", "DefinitelyWrong!99")).error?.message,
        ).toBe("Invalid email or password.");
        expect((await pgFindUserByEmail("chalaashenafi5@gmail.com"))!.password_hash).toBe(
          adminHashBefore,
        );
        expect((await pgFindUserByEmail("yosti829@gmail.com"))!.password_hash).toBe(
          merchantHashBefore,
        );

        // 1. Register user with email & password -> original password hash persists across login/logout/duplicates
        const originalPw = "Persist!Pass123";
        const created = await pgCreateUser({
          email: pwEmail,
          password: originalPw,
          displayName: "PW Shopper",
          role: "customer",
          emailConfirm: true,
        });
        expect(created.error).toBeNull();
        const userBefore = await pgFindUserByEmail(pwEmail);
        expect(userBefore?.password_hash).toBeTruthy();
        expect(userBefore?.uid).toBeNull();
        const originalHash = userBefore!.password_hash;

        // Duplicate registration must fail without mutating hash
        const dup = await pgCreateUser({
          email: pwEmail,
          password: "Other!Password999",
          displayName: "Attacker",
          role: "customer",
        });
        expect(dup.error?.message).toBe("User already registered");
        expect((await pgFindUserByEmail(pwEmail))?.password_hash).toBe(originalHash);

        // Repeated login + logout + refresh preserves hash
        const loginRes1 = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/__mock_supabase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({
              op: "auth.signInWithPassword",
              email: pwEmail,
              password: originalPw,
            }),
          }),
          undefined,
          undefined,
        );
        const loginJson1 = (await loginRes1.json()) as {
          error: unknown;
          data: {
            session: { access_token: string; user: { user_metadata: Record<string, unknown> } };
          };
        };
        expect(loginJson1.error).toBeNull();
        expect(loginJson1.data.session.user.user_metadata.has_password).toBe(true);
        expect(loginJson1.data.session.user.user_metadata.google_linked).toBe(false);
        expect((await pgFindUserByEmail(pwEmail))?.password_hash).toBe(originalHash);

        // 2. Unlinked password account attempting Google Sign-In MUST NOT silently link or log in
        const unlinkedGoogleAttempt = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/firebase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({ idToken: `tok-match-pw-${suffix}` }),
          }),
          undefined,
          undefined,
        );
        expect(unlinkedGoogleAttempt.status).toBe(409);
        const attemptJson = (await unlinkedGoogleAttempt.json()) as {
          ok: boolean;
          code?: string;
        };
        expect(attemptJson.ok).toBe(false);
        expect(attemptJson.code).toBe("ACCOUNT_LINK_REQUIRED");
        expect(unlinkedGoogleAttempt.headers.get("set-cookie")).toBeNull();
        expect((await pgFindUserByEmail(pwEmail))?.uid).toBeNull();
        expect((await pgFindUserByEmail(pwEmail))?.password_hash).toBe(originalHash);

        // Unverified Google email rejected
        const unverifiedAttempt = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/firebase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({ idToken: `tok-unverified-${suffix}` }),
          }),
          undefined,
          undefined,
        );
        expect(unverifiedAttempt.status).toBe(403);

        // 3. Explicit linking rejects wrong password, succeeds with valid password & preserves passwordHash + role
        const wrongLink = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/link-google-login", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({
              email: pwEmail,
              password: "Wrong!Password1",
              idToken: `tok-match-pw-${suffix}`,
            }),
          }),
          undefined,
          undefined,
        );
        expect(wrongLink.status).toBe(401);
        expect((await pgFindUserByEmail(pwEmail))?.uid).toBeNull();

        const validLink = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/link-google-login", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({
              email: pwEmail,
              password: originalPw,
              idToken: `tok-match-pw-${suffix}`,
            }),
          }),
          undefined,
          undefined,
        );
        expect(validLink.status).toBe(200);
        const linkedJson = (await validLink.json()) as {
          ok: boolean;
          session: { access_token: string; user: { user_metadata: Record<string, unknown> } };
        };
        expect(linkedJson.ok).toBe(true);
        expect(linkedJson.session.user.user_metadata.has_password).toBe(true);
        expect(linkedJson.session.user.user_metadata.google_linked).toBe(true);

        const afterLinkRow = await pgFindUserByEmail(pwEmail);
        expect(afterLinkRow?.uid).toBe(googleUidForPwUser);
        expect(afterLinkRow?.password_hash).toBe(originalHash);
        expect(await getPgUserRole(afterLinkRow!.id)).toBe("customer");

        // Linked user can now sign in with Google repeatedly without altering passwordHash
        const googleResAfterLink = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/firebase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({ idToken: `tok-match-pw-${suffix}` }),
          }),
          undefined,
          undefined,
        );
        expect(googleResAfterLink.status).toBe(200);
        expect((await pgFindUserByEmail(pwEmail))?.password_hash).toBe(originalHash);
        // Original password still works seamlessly
        expect((await pgSignInWithPassword(pwEmail, originalPw)).error).toBeNull();

        // /api/auth/methods returns accurate flags, and unlink requires current password
        const methodsRes = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/methods", {
            method: "GET",
            headers: {
              host: "127.0.0.1:3000",
              authorization: `Bearer ${linkedJson.session.access_token}`,
            },
          }),
          undefined,
          undefined,
        );
        expect(await methodsRes.json()).toEqual({
          ok: true,
          hasPassword: true,
          googleLinked: true,
        });

        const unlinkBadPw = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/unlink-google", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${linkedJson.session.access_token}`,
            },
            body: JSON.stringify({ currentPassword: "Wrong!Password1" }),
          }),
          undefined,
          undefined,
        );
        expect(unlinkBadPw.status).toBe(401);

        const unlinkOk = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/unlink-google", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${linkedJson.session.access_token}`,
            },
            body: JSON.stringify({ currentPassword: originalPw }),
          }),
          undefined,
          undefined,
        );
        expect(unlinkOk.status).toBe(200);
        expect((await pgFindUserByEmail(pwEmail))?.uid).toBeNull();
        expect((await pgFindUserByEmail(pwEmail))?.password_hash).toBe(originalHash);

        // Authenticated /api/auth/link-google requires current password and preserves hash
        const authLinkBadPw = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/link-google", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${linkedJson.session.access_token}`,
            },
            body: JSON.stringify({
              idToken: `tok-match-pw-${suffix}`,
              currentPassword: "Wrong!Password1",
            }),
          }),
          undefined,
          undefined,
        );
        expect(authLinkBadPw.status).toBe(401);

        const authLinkMismatchEmail = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/link-google", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${linkedJson.session.access_token}`,
            },
            body: JSON.stringify({
              idToken: `tok-google-only-${suffix}`,
              currentPassword: originalPw,
            }),
          }),
          undefined,
          undefined,
        );
        expect(authLinkMismatchEmail.status).toBe(403);

        const authLinkOk = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/link-google", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${linkedJson.session.access_token}`,
            },
            body: JSON.stringify({
              idToken: `tok-match-pw-${suffix}`,
              currentPassword: originalPw,
            }),
          }),
          undefined,
          undefined,
        );
        expect(authLinkOk.status).toBe(200);
        expect((await pgFindUserByEmail(pwEmail))?.uid).toBe(googleUidForPwUser);
        expect((await pgFindUserByEmail(pwEmail))?.password_hash).toBe(originalHash);

        // 4. Google-only user creation -> cannot unlink Google until setting password -> set-password works once
        const gSignin1 = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/firebase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({ idToken: `tok-google-only-${suffix}` }),
          }),
          undefined,
          undefined,
        );
        expect(gSignin1.status).toBe(200);
        const gJson1 = (await gSignin1.json()) as {
          ok: boolean;
          session: {
            access_token: string;
            user: { id: string; user_metadata: Record<string, unknown> };
          };
        };
        expect(gJson1.session.user.user_metadata.has_password).toBe(false);
        expect(gJson1.session.user.user_metadata.google_linked).toBe(true);

        // Cannot unlink Google while hasPassword === false
        const unlinkBlocked = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/unlink-google", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${gJson1.session.access_token}`,
            },
            body: JSON.stringify({ currentPassword: "Anything1!" }),
          }),
          undefined,
          undefined,
        );
        expect(unlinkBlocked.status).toBe(400);

        // Set initial password works cleanly
        const addedPw = "AddedGoogle!Pass7";
        const setPwRes = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/set-password", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${gJson1.session.access_token}`,
            },
            body: JSON.stringify({ newPassword: addedPw }),
          }),
          undefined,
          undefined,
        );
        expect(setPwRes.status).toBe(200);

        // Cannot overwrite password via /api/auth/set-password a second time
        const setPwAgain = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/set-password", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${gJson1.session.access_token}`,
            },
            body: JSON.stringify({ newPassword: "Another!Pass999" }),
          }),
          undefined,
          undefined,
        );
        expect(setPwAgain.status).toBe(409);

        // Returning Google user + password login both work without duplicates
        expect((await pgSignInWithPassword(googleOnlyEmail, addedPw)).error).toBeNull();
        const gSignin2 = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/firebase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({ idToken: `tok-google-only-${suffix}` }),
          }),
          undefined,
          undefined,
        );
        expect(gSignin2.status).toBe(200);

        // 5. PG Recovery session isolation & explicit password reset flow
        const { rawToken } = await pgCreatePasswordResetTokenForEmail(pwEmail);
        expect(rawToken).toBeTruthy();
        const verifyRes = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/__mock_supabase", {
            method: "POST",
            headers: { "content-type": "application/json", host: "127.0.0.1:3000" },
            body: JSON.stringify({ op: "auth.verifyRecoveryToken", token: rawToken }),
          }),
          undefined,
          undefined,
        );
        const verifyJson = (await verifyRes.json()) as {
          error: unknown;
          data: { session: { access_token: string } };
        };
        expect(verifyJson.error).toBeNull();
        const recoveryAccess = verifyJson.data.session.access_token;

        // Recovery session cannot call /api/auth/methods or auth.getUser
        const blockedMethods = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/api/auth/methods", {
            method: "GET",
            headers: { host: "127.0.0.1:3000", authorization: `Bearer ${recoveryAccess}` },
          }),
          undefined,
          undefined,
        );
        expect(blockedMethods.status).toBe(401);

        // Before submitting new password, original password still works
        expect((await pgSignInWithPassword(pwEmail, originalPw)).error).toBeNull();

        // Completing reset updates password and promotes session
        const recoveredPw = "FinalReset!Pass88";
        const completeReset = await serverEntry.fetch(
          new Request("http://127.0.0.1:3000/__mock_supabase", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              host: "127.0.0.1:3000",
              authorization: `Bearer ${recoveryAccess}`,
            },
            body: JSON.stringify({ op: "auth.updateUser", password: recoveredPw }),
          }),
          undefined,
          undefined,
        );
        expect(((await completeReset.json()) as { error: unknown }).error).toBeNull();
        expect((await pgSignInWithPassword(pwEmail, originalPw)).error?.message).toBe(
          "Invalid email or password.",
        );
        expect((await pgSignInWithPassword(pwEmail, recoveredPw)).error).toBeNull();
      } finally {
        verifySpy.mockRestore();
        const testUsers = await db
          .select({ id: users.id })
          .from(users)
          .where(inArray(users.email, createdEmails));
        const testIds = testUsers.map((u) => u.id);
        if (testIds.length > 0) {
          await db.delete(sessions).where(inArray(sessions.userId, testIds));
          await db.delete(resetTokens).where(inArray(resetTokens.userId, testIds));
          await db.delete(userRoles).where(inArray(userRoles.userId, testIds));
          await db.delete(profiles).where(inArray(profiles.id, testIds));
          await db.delete(users).where(inArray(users.id, testIds));
        }
        await db
          .delete(rateLimits)
          .where(
            or(inArray(rateLimits.key, cleanupRateKeys), like(rateLimits.key, "link-google:%")),
          );
      }
    },
    30_000,
  );
});
