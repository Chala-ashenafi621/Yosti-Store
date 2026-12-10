import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type ReviewOutcome =
  | { ok: true; changed: false }
  | { ok: true; changed: true; email: "sent" | "suppressed" | "failed" | "not_configured" }
  | { ok: false; error: string };

/**
 * Admin approves or rejects a merchant application. The database decides (and enforces) who may
 * do this; a repeat of the same decision changes nothing and sends no second email.
 */
export const reviewMerchant = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z
      .object({
        merchantId: z.string().min(1).max(100),
        decision: z.enum(["approved", "rejected"]),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<ReviewOutcome> => {
    const { data: notificationId, error } = await context.supabase.rpc("admin_review_merchant", {
      _merchant_id: data.merchantId,
      _decision: data.decision,
    });
    if (error) {
      console.error("[merchant-review] update failed", error.message);
      return {
        ok: false,
        error: /administrator/i.test(error.message)
          ? "Administrator access required."
          : /not found/i.test(error.message)
            ? "Merchant not found."
            : "Could not update the merchant.",
      };
    }
    if (!notificationId) return { ok: true, changed: false };

    const { data: note } = await context.supabase
      .from("merchant_notifications")
      .select("id, recipient, kind, merchant_id")
      .eq("id", notificationId)
      .single();
    const { notifyMerchantDecision } = await import("./merchantEmail.server");
    const email = note
      ? await notifyMerchantDecision(note)
      : { status: "failed" as const, error: "Notification record not found." };
    await context.supabase
      .from("merchant_notifications")
      .update({
        status: email.status,
        error: email.error ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", notificationId);
    return { ok: true, changed: true, email: email.status };
  });
