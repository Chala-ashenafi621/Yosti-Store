import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  ClipboardList,
  FolderTree,
  LayoutDashboard,
  MessageSquare,
  MessageSquareWarning,
  Package,
  Settings,
  Store,
  Users,
} from "lucide-react";
import { RoleGuard } from "@/components/common/RoleGuard";
import { DashboardShell, type NavItem } from "@/components/dashboard/DashboardShell";
import { useRealtime } from "@/context/RealtimeContext";
import { useI18n } from "@/i18n/I18nProvider";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "Admin dashboard — Yosti Store" },
      {
        name: "description",
        content: "Manage merchants, stores, categories, products, users and orders on Yosti Store.",
      },
      { property: "og:title", content: "Admin dashboard — Yosti Store" },
      { property: "og:description", content: "Manage the Yosti Store marketplace." },
    ],
  }),
  component: AdminLayout,
});

function AdminLayout() {
  const { t } = useI18n();
  const { unreadMessageCount, unreadComplaintCount } = useRealtime();
  const nav: NavItem[] = [
    { to: "/admin", label: t("account.nav_overview"), icon: LayoutDashboard, exact: true },
    { to: "/admin/merchants", label: t("account.nav_merchantsStores"), icon: Store },
    { to: "/admin/categories", label: t("account.nav_categories"), icon: FolderTree },
    { to: "/admin/products", label: t("account.nav_products"), icon: Package },
    { to: "/admin/orders", label: t("account.nav_orders"), icon: ClipboardList },
    { to: "/admin/users", label: t("account.nav_users"), icon: Users },
    {
      to: "/messages",
      search: { tab: "complaints" },
      label: t("messaging.sectionComplaints"),
      icon: MessageSquareWarning,
      exact: true,
      includeSearch: true,
      badge: unreadComplaintCount,
    },
    {
      to: "/messages",
      label: t("messaging.messages"),
      icon: MessageSquare,
      exact: true,
      includeSearch: true,
      badge: unreadMessageCount,
    },
    { to: "/admin/settings", label: t("account.nav_settings"), icon: Settings },
  ];
  return (
    <RoleGuard role="admin">
      <DashboardShell title={t("account.administrator")} nav={nav}>
        <Outlet />
      </DashboardShell>
    </RoleGuard>
  );
}
