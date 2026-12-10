import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  BarChart3,
  ClipboardList,
  Clock,
  LayoutDashboard,
  MessageSquare,
  Package,
  ShieldX,
  Store,
  Tags,
  UserCog,
} from "lucide-react";
import { useI18n } from "@/i18n/I18nProvider";
import { RoleGuard } from "@/components/common/RoleGuard";
import { DashboardShell, type NavItem } from "@/components/dashboard/DashboardShell";
import { useAuth } from "@/context/AuthContext";
import { useStore } from "@/context/StoreContext";
import { useRealtime } from "@/context/RealtimeContext";

export const Route = createFileRoute("/_authenticated/merchant")({
  head: () => ({
    meta: [
      { title: "Merchant dashboard — Yosti Store" },
      { name: "description", content: "Manage your Yosti Store store, products and orders." },
      { property: "og:title", content: "Merchant dashboard — Yosti Store" },
      { property: "og:description", content: "Manage your store, products and orders." },
    ],
  }),
  component: MerchantLayout,
});

function MerchantGate() {
  const { user } = useAuth();
  const { merchants } = useStore();
  const { unreadMessageCount } = useRealtime();
  const { t } = useI18n();
  const liveMerchant = merchants.find((m) => m.id === user?.merchantId);
  const reviewStatus = liveMerchant?.reviewStatus ?? user?.reviewStatus;
  const approved = liveMerchant?.approved ?? user?.approved;
  const merchantStatus = liveMerchant?.status ?? user?.merchantStatus;

  const nav: NavItem[] = [
    { to: "/merchant", label: t("account.nav_overview"), icon: LayoutDashboard, exact: true },
    { to: "/merchant/products", label: t("account.nav_products"), icon: Package },
    { to: "/merchant/categories", label: t("account.nav_categories"), icon: Tags },
    { to: "/merchant/orders", label: t("account.nav_orders"), icon: ClipboardList },
    { to: "/merchant/store", label: t("account.nav_storeSettings"), icon: Store },
    { to: "/merchant/analytics", label: t("account.nav_analytics"), icon: BarChart3 },
    {
      to: "/messages",
      label: t("messaging.messages"),
      icon: MessageSquare,
      badge: unreadMessageCount,
    },
    { to: "/merchant/account", label: t("account.nav_accountSettings"), icon: UserCog },
  ];
  if (user && reviewStatus === "rejected") {
    return (
      <div className="container-page max-w-xl py-20 text-center">
        <ShieldX className="mx-auto h-12 w-12 text-destructive" />
        <h1 className="mt-4 text-2xl font-bold">{t("account.rejectedTitle")}</h1>
        <p className="mt-2 text-muted-foreground">{t("account.rejectedText")}</p>
      </div>
    );
  }
  if (user && !approved) {
    return (
      <div className="container-page max-w-xl py-20 text-center">
        <Clock className="mx-auto h-12 w-12 text-primary" />
        <h1 className="mt-4 text-2xl font-bold">{t("account.pendingTitle")}</h1>
        <p className="mt-2 text-muted-foreground">{t("account.pendingText")}</p>
      </div>
    );
  }
  if (user && merchantStatus === "suspended") {
    return (
      <div className="container-page max-w-xl py-20 text-center">
        <ShieldX className="mx-auto h-12 w-12 text-destructive" />
        <h1 className="mt-4 text-2xl font-bold">{t("account.suspendedTitle")}</h1>
        <p className="mt-2 text-muted-foreground">{t("account.suspendedText")}</p>
      </div>
    );
  }
  return (
    <DashboardShell title={t("account.merchant")} nav={nav}>
      <Outlet />
    </DashboardShell>
  );
}

function MerchantLayout() {
  return (
    <RoleGuard role="merchant">
      <MerchantGate />
    </RoleGuard>
  );
}
