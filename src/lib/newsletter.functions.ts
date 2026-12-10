import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const newsletterSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(255),
});

export type NewsletterOutcome =
  { ok: true; alreadySubscribed: boolean } | { ok: false; error: string };

/**
 * Subscribe an email address to Yosti Store product and marketplace updates.
 * Persisted in PostgreSQL (or test store during isolated unit tests).
 */
export const subscribeNewsletter = createServerFn({ method: "POST" })
  .inputValidator((input) => newsletterSchema.parse(input))
  .handler(async ({ data }): Promise<NewsletterOutcome> => {
    const { isPgStoreEnabled, pgSubscribeNewsletter } = await import("@/db/pgStore.server");
    if (isPgStoreEnabled()) {
      return pgSubscribeNewsletter(data.email);
    }
    const { subscribeMockNewsletter } = await import("@/integrations/supabase/mockStore.server");
    return subscribeMockNewsletter(data.email);
  });
