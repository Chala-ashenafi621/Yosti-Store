import { supabase } from "@/integrations/supabase/client";
import type { SessionUser, UserRole } from "@/types/user";
import { isLanguage } from "@/i18n/languages";

export async function readAccount(): Promise<SessionUser | null> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) return null;
  const [profile, roles, merchant] = await Promise.all([
    supabase
      .from("profiles")
      .select("display_name,created_at,preferred_language")
      .eq("id", user.id)
      .single(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
    supabase
      .from("merchants")
      .select("id,approved,status,review_status")
      .eq("owner_user_id", user.id)
      .maybeSingle(),
  ]);
  if (profile.error || roles.error)
    throw new Error("Could not load your account. Please try again.");
  const role: UserRole = roles.data?.some((r) => r.role === "admin")
    ? "admin"
    : roles.data?.some((r) => r.role === "merchant")
      ? "merchant"
      : "customer";
  return {
    id: user.id,
    email: user.email ?? "",
    name: profile.data?.display_name ?? "",
    role,
    merchantId: merchant.data?.id,
    approved: merchant.data?.approved,
    merchantStatus: merchant.data?.status,
    reviewStatus: merchant.data?.review_status as SessionUser["reviewStatus"],
    createdAt: profile.data?.created_at ?? user.created_at,
    preferredLanguage: isLanguage(profile.data?.preferred_language)
      ? profile.data.preferred_language
      : null,
    hasPassword:
      typeof user.user_metadata?.has_password === "boolean"
        ? user.user_metadata.has_password
        : undefined,
    googleLinked: Boolean(user.user_metadata?.google_linked),
  };
}
export async function countCustomers() {
  const { count } = await supabase
    .from("user_roles")
    .select("id", { count: "exact", head: true })
    .eq("role", "customer");
  return count ?? 0;
}

/** Where each role lands after signing in. */
export function homeFor(role: UserRole | undefined) {
  return role === "admin" ? "/admin" : role === "merchant" ? "/merchant" : "/";
}
