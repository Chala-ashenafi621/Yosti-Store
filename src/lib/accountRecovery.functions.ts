import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { passwordSchema } from "@/services/authRules";

const ADMIN_EMAIL = "chalaashenafi5@gmail.com";
const MERCHANT_EMAIL = "yosti829@gmail.com";

export type RecoveryStatus = {
  mode: "mock" | "supabase";
  canClaimAdmin: boolean;
  hasRecoverySecret: boolean;
  adminEmail: string;
  merchantEmail: string;
};

async function isPwned(password: string): Promise<boolean> {
  try {
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hex = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const res = await fetch(`https://api.pwnedpasswords.com/range/${hex.slice(0, 5)}`, {
      headers: { "Add-Padding": "true" },
    });
    if (!res.ok) return false;
    const suffix = hex.slice(5);
    return (await res.text())
      .split("\n")
      .some((line) => line.startsWith(suffix) && Number(line.split(":")[1]) > 0);
  } catch {
    return false;
  }
}

async function secretsMatch(provided: string, expected: string): Promise<boolean> {
  const { createHash, timingSafeEqual } = await import("node:crypto");
  const digest = (v: string) => createHash("sha256").update(v, "utf8").digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

function isSupabaseConfigured(): boolean {
  return Boolean(process.env["SUPABASE_URL"] && process.env["SUPABASE_SERVICE_ROLE_KEY"]);
}

async function resolveSupabaseOwnerUserId(target: "admin" | "merchant"): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (target === "admin") {
    const { data: roleRow } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "admin")
      .limit(1)
      .maybeSingle();
    if (roleRow?.user_id) return roleRow.user_id;
  } else {
    const { data: mainStore } = await supabaseAdmin
      .from("stores")
      .select("merchant_id")
      .eq("is_main", true)
      .limit(1)
      .maybeSingle();
    if (mainStore?.merchant_id) {
      const { data: mainMerchant } = await supabaseAdmin
        .from("merchants")
        .select("owner_user_id")
        .eq("id", mainStore.merchant_id)
        .maybeSingle();
      if (mainMerchant?.owner_user_id) return mainMerchant.owner_user_id;
    }
    const { data: roleRow } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "merchant")
      .limit(1)
      .maybeSingle();
    if (roleRow?.user_id) return roleRow.user_id;
  }

  const fallbackEmail = target === "admin" ? ADMIN_EMAIL : MERCHANT_EMAIL;
  const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  return list?.users.find((u) => u.email?.toLowerCase() === fallbackEmail)?.id ?? null;
}

async function syncSupabaseEmailRecords(userId: string, newEmail: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const normalized = newEmail.trim().toLowerCase();
  await supabaseAdmin.from("profiles").update({ email: normalized }).eq("id", userId);
  await supabaseAdmin.from("merchants").update({ email: normalized }).eq("owner_user_id", userId);
}

export const getRecoveryStatus = createServerFn({ method: "GET" }).handler(
  async (): Promise<RecoveryStatus> => {
    const hasRecoverySecret = Boolean(process.env["ADMIN_RECOVERY_SECRET"]?.trim());
    if (isSupabaseConfigured()) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const [adminId, merchantId] = await Promise.all([
        resolveSupabaseOwnerUserId("admin"),
        resolveSupabaseOwnerUserId("merchant"),
      ]);
      const [adminProf, merchantProf] = await Promise.all([
        adminId
          ? supabaseAdmin.from("profiles").select("email").eq("id", adminId).maybeSingle()
          : Promise.resolve({ data: null }),
        merchantId
          ? supabaseAdmin.from("profiles").select("email").eq("id", merchantId).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);
      return {
        mode: "supabase",
        canClaimAdmin: false,
        hasRecoverySecret,
        adminEmail: adminProf.data?.email ?? ADMIN_EMAIL,
        merchantEmail: merchantProf.data?.email ?? MERCHANT_EMAIL,
      };
    }
    const { isPgStoreEnabled, pgGetAdminRecoveryStatus } = await import("@/db/pgStore.server");
    if (isPgStoreEnabled()) {
      const status = await pgGetAdminRecoveryStatus();
      return { mode: "mock", ...status };
    }
    const { getMockAdminRecoveryStatus } = await import("@/integrations/supabase/mockStore.server");
    const status = getMockAdminRecoveryStatus();
    return {
      mode: "mock",
      ...status,
    };
  },
);

const recoverOwnerSchema = z
  .object({
    target: z.enum(["admin", "merchant"]),
    recoverySecret: z.string().optional(),
    newEmail: z
      .string()
      .trim()
      .email("Enter a valid email address.")
      .max(255)
      .optional()
      .or(z.literal("")),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "Passwords must match.",
    path: ["confirmPassword"],
  });

export const recoverOwnerAccount = createServerFn({ method: "POST" })
  .inputValidator((input) => recoverOwnerSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const configuredSecret = process.env["ADMIN_RECOVERY_SECRET"]?.trim();
    const nextEmail = data.newEmail?.trim().toLowerCase() || undefined;

    if (await isPwned(data.newPassword)) {
      return {
        ok: false,
        error: "This password has appeared in a data breach. Please choose a different one.",
      };
    }

    if (configuredSecret) {
      if (!data.recoverySecret || !(await secretsMatch(data.recoverySecret, configuredSecret))) {
        return { ok: false, error: "Invalid recovery secret." };
      }
    } else {
      if (isSupabaseConfigured() || data.target !== "admin") {
        return {
          ok: false,
          error: "Set ADMIN_RECOVERY_SECRET in environment secrets to recover this account.",
        };
      }
    }

    if (isSupabaseConfigured()) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const userId = await resolveSupabaseOwnerUserId(data.target);
      if (!userId) {
        return { ok: false, error: "Account not found." };
      }
      const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        ...(nextEmail ? { email: nextEmail, email_confirm: true } : {}),
        password: data.newPassword,
      });
      if (updateErr) {
        return { ok: false, error: updateErr.message };
      }
      if (nextEmail) {
        await syncSupabaseEmailRecords(userId, nextEmail);
      }
      return { ok: true };
    }

    const {
      isPgStoreEnabled,
      pgGetAdminRecoveryStatus,
      pgResolveExistingOwnerUserId,
      pgUpdateUserCredentialsById,
    } = await import("@/db/pgStore.server");

    if (isPgStoreEnabled()) {
      if (!configuredSecret) {
        const status = await pgGetAdminRecoveryStatus();
        if (!status.canClaimAdmin) {
          return {
            ok: false,
            error:
              "Admin password is already set. Log in as Admin or configure ADMIN_RECOVERY_SECRET.",
          };
        }
      }
      const userId = await pgResolveExistingOwnerUserId(data.target);
      if (!userId) {
        return { ok: false, error: "Account not found." };
      }
      return pgUpdateUserCredentialsById(userId, { email: nextEmail, password: data.newPassword });
    }

    const { getMockAdminRecoveryStatus, resolveExistingOwnerUserId, updateUserCredentialsById } =
      await import("@/integrations/supabase/mockStore.server");

    if (!configuredSecret) {
      const status = getMockAdminRecoveryStatus();
      if (!status.canClaimAdmin) {
        return {
          ok: false,
          error:
            "Admin password is already set. Log in as Admin or configure ADMIN_RECOVERY_SECRET.",
        };
      }
    }

    const userId = resolveExistingOwnerUserId(data.target);
    if (!userId) {
      return { ok: false, error: "Account not found." };
    }
    return updateUserCredentialsById(userId, { email: nextEmail, password: data.newPassword });
  });

const adminUpdateCredentialsSchema = z
  .object({
    userId: z.string().min(1).max(100),
    email: z
      .string()
      .trim()
      .email("Enter a valid email address.")
      .max(255)
      .optional()
      .or(z.literal("")),
    newPassword: passwordSchema.optional().or(z.literal("")),
    confirmPassword: z.string().optional().or(z.literal("")),
  })
  .refine((d) => !d.newPassword || d.newPassword === d.confirmPassword, {
    message: "Passwords must match.",
    path: ["confirmPassword"],
  })
  .refine((d) => Boolean(d.email?.trim() || d.newPassword), {
    message: "Provide a new email address or a new password.",
    path: ["newPassword"],
  });

/** Authenticated Admin only: update a user's login email and/or password securely. */
export const adminResetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => adminUpdateCredentialsSchema.parse(input))
  .handler(async ({ data, context }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!roles?.some((r) => r.role === "admin")) {
      return { ok: false, error: "Administrator access required." };
    }

    const nextEmail = data.email?.trim().toLowerCase() || undefined;
    const nextPassword = data.newPassword || undefined;

    if (nextPassword && (await isPwned(nextPassword))) {
      return {
        ok: false,
        error: "This password has appeared in a data breach. Please choose a different one.",
      };
    }

    if (isSupabaseConfigured()) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
        ...(nextEmail ? { email: nextEmail, email_confirm: true } : {}),
        ...(nextPassword ? { password: nextPassword } : {}),
      });
      if (error) return { ok: false, error: error.message };
      if (nextEmail) {
        await syncSupabaseEmailRecords(data.userId, nextEmail);
      }
      return { ok: true };
    }

    const { isPgStoreEnabled, pgUpdateUserCredentialsById } = await import("@/db/pgStore.server");
    if (isPgStoreEnabled()) {
      return pgUpdateUserCredentialsById(data.userId, {
        email: nextEmail,
        password: nextPassword,
      });
    }

    const { updateUserCredentialsById } = await import("@/integrations/supabase/mockStore.server");
    return updateUserCredentialsById(data.userId, {
      email: nextEmail,
      password: nextPassword,
    });
  });

/** Authenticated Admin only: generate a single-use 15-minute reset link for any account. */
export const adminCreateUserResetLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ email: z.string().email() }).parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; resetPath?: string } | { ok: false; error: string }> => {
      const { data: roles } = await context.supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", context.userId);
      if (!roles?.some((r) => r.role === "admin")) {
        return { ok: false, error: "Administrator access required." };
      }

      if (isSupabaseConfigured()) {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: linkData, error } = await supabaseAdmin.auth.admin.generateLink({
          type: "recovery",
          email: data.email,
        });
        if (error) return { ok: false, error: error.message };
        return { ok: true, resetPath: linkData.properties?.action_link };
      }

      const { isPgStoreEnabled, pgCreatePasswordResetTokenForEmail } =
        await import("@/db/pgStore.server");
      if (isPgStoreEnabled()) {
        const { rawToken } = await pgCreatePasswordResetTokenForEmail(data.email);
        if (!rawToken) return { ok: false, error: "Account not found." };
        return { ok: true, resetPath: `/reset-password?token=${rawToken}` };
      }

      const { createPasswordResetTokenForEmail } =
        await import("@/integrations/supabase/mockStore.server");
      const { rawToken } = createPasswordResetTokenForEmail(data.email);
      if (!rawToken) return { ok: false, error: "Account not found." };
      return { ok: true, resetPath: `/reset-password?token=${rawToken}` };
    },
  );
