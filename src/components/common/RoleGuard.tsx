import { useEffect, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/context/AuthContext";
import { homeFor } from "@/services/accountService";
import type { UserRole } from "@/types/user";
import { useI18n } from "@/i18n/I18nProvider";

/**
 * Hides dashboards from accounts without the right role. This is only the visible
 * layer: the database itself refuses any change the account isn't allowed to make.
 */
export function RoleGuard({ role, children }: { role: UserRole; children: ReactNode }) {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const { t } = useI18n();
  const allowed = user?.role === role;

  useEffect(() => {
    if (!ready || allowed) return;
    if (user) toast.error(t("common.accessDenied"));
    void navigate({ to: user ? homeFor(user.role) : "/auth", replace: true });
  }, [ready, allowed, user, navigate]);

  if (!ready || !allowed)
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-muted-foreground">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> {t("common.checkingAccess")}
      </div>
    );
  return <>{children}</>;
}
