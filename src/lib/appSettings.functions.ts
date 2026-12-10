import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type AppSettings = { requireEmailConfirmation: boolean; updatedAt: string };

export type EmailProviderOverview = {
  configured: boolean;
  recentEvents: {
    id: string;
    event_type: string;
    recipient: string;
    subject: string;
    status: string;
    provider: string;
    error: string | null;
    created_at: string;
  }[];
};

/** Admin only (enforced by row-level security / server RBAC on app_settings). */
export const getAppSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<AppSettings | null> => {
    const { data } = await context.supabase
      .from("app_settings")
      .select("require_email_confirmation, updated_at")
      .maybeSingle();
    return data
      ? { requireEmailConfirmation: data.require_email_confirmation, updatedAt: data.updated_at }
      : null;
  });

export const setEmailConfirmationRequired = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ required: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("app_settings")
      .update({
        require_email_confirmation: data.required,
        updated_at: new Date().toISOString(),
        updated_by: context.userId,
      })
      .eq("id", true)
      .select("require_email_confirmation");
    if (error || !rows?.length)
      return { ok: false as const, error: "Administrator access required." };
    return { ok: true as const };
  });

/** Admin only: returns factual email provider status and recent transactional email delivery logs. */
export const getEmailOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<EmailProviderOverview | null> => {
    const { data: roles } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);
    if (!roles?.some((r) => r.role === "admin")) return null;

    const { isEmailProviderConfigured } = await import("@/lib/emailService.server");
    const configured = isEmailProviderConfigured();
    const { data: events } = await (
      context.supabase as unknown as {
        from: (table: string) => {
          select: (cols: string) => Promise<{
            data: EmailProviderOverview["recentEvents"] | null;
          }>;
        };
      }
    )
      .from("email_events")
      .select("id, event_type, recipient, subject, status, provider, error, created_at");

    return {
      configured,
      recentEvents: Array.isArray(events) ? events : [],
    };
  });
