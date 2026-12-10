import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ShieldCheck } from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { statusLabel } from "@/i18n/helpers";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  exact?: boolean;
  includeSearch?: boolean;
  search?: Record<string, string>;
  badge?: number;
}

export function DashboardShell({
  title,
  nav,
  children,
}: {
  title: string;
  nav: NavItem[];
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="container-page grid gap-6 py-8 lg:grid-cols-[230px_1fr]">
      <aside className="lg:sticky lg:top-32 lg:self-start">
        <p className="mb-3 px-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </p>
        <nav className="flex gap-1 overflow-x-auto lg:flex-col">
          {nav.map((n) => (
            <Link
              key={`${n.to}:${JSON.stringify(n.search ?? {})}`}
              to={n.to}
              search={n.search as never}
              activeOptions={{ exact: n.exact ?? false, includeSearch: n.includeSearch ?? false }}
              className="flex items-center gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
              activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground" }}
            >
              <n.icon className="h-4 w-4 shrink-0" />
              <span className="flex-1 truncate">{n.label}</span>
              {typeof n.badge === "number" && n.badge > 0 && (
                <span className="tabular-nums inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-bold text-white">
                  {n.badge > 99 ? "99+" : n.badge}
                </span>
              )}
            </Link>
          ))}
        </nav>
        <p className="mt-6 hidden gap-2 rounded-lg bg-accent p-3 text-xs text-accent-foreground lg:flex">
          <ShieldCheck className="h-4 w-4 shrink-0" /> {t("common.dashboardNote")}
        </p>
      </aside>
      <section className="min-w-0">{children}</section>
    </div>
  );
}

export function PageTitle({
  title,
  sub,
  action,
}: {
  title: string;
  sub?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold">{title}</h1>
        {sub && <p className="text-sm text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
}: {
  label: string;
  value: string | number;
  icon: LucideIcon;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl border bg-card p-5 shadow-card">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{label}</p>
        <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-3 font-display text-2xl font-bold tabular-nums">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const { t } = useI18n();
  const tone: Record<string, string> = {
    active: "bg-success/15 text-success",
    delivered: "bg-success/15 text-success",
    shipped: "bg-primary-soft text-primary",
    processing: "bg-accent text-accent-foreground",
    approved: "bg-success/15 text-success",
    rejected: "bg-destructive/10 text-destructive",
    pending: "bg-highlight/20 text-foreground",
    draft: "bg-muted text-muted-foreground",
    cancelled: "bg-destructive/10 text-destructive",
    suspended: "bg-destructive/10 text-destructive",
    banned: "bg-destructive text-white",
  };
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone[status] ?? "bg-muted"}`}
    >
      {label ?? statusLabel(t, status)}
    </span>
  );
}
