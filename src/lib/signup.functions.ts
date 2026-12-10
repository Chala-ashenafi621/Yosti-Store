import { createServerFn } from "@tanstack/react-start";
import { registrationSchema } from "@/services/authRules";

export type SignupOutcome =
  { ok: true; mode: "created" } | { ok: true; mode: "confirm" } | { ok: false; error: string };

const MAX_SIGNUPS_PER_10_MIN = 30;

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
    return false; // never block sign-up because the breach check is unreachable
  }
}

/**
 * Public sign-up entry point. When the administrator has turned email confirmation OFF, the account
 * is created already confirmed (no email is sent). When it is ON, this returns mode "confirm" and the
 * browser signs up normally, which sends the confirmation email.
 */
export const startSignup = createServerFn({ method: "POST" })
  .inputValidator((input) => registrationSchema.parse(input))
  .handler(async ({ data }): Promise<SignupOutcome> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { count } = await supabaseAdmin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .gte("created_at", since);
    if ((count ?? 0) >= MAX_SIGNUPS_PER_10_MIN)
      return {
        ok: false,
        error: "Too many sign-ups right now. Please try again in a few minutes.",
      };
    if (await isPwned(data.password))
      return {
        ok: false,
        error: "This password has appeared in a data breach. Please choose a different one.",
      };

    const { data: required, error: settingError } = await supabaseAdmin.rpc(
      "signup_requires_email_confirmation",
    );
    if (settingError) {
      console.error("[signup] setting read failed", settingError.message);
      return { ok: false, error: "Sign-up is temporarily unavailable. Please try again." };
    }
    if (required) return { ok: true, mode: "confirm" };

    const { error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { display_name: data.name, role: data.role },
    });
    if (error) {
      if (/already|exists|registered/i.test(error.message))
        return {
          ok: false,
          error: "An account with this email already exists. Log in or reset your password.",
        };
      console.error("[signup] create failed", error.message);
      return { ok: false, error: "Could not create your account. Please try again." };
    }
    return { ok: true, mode: "created" };
  });
