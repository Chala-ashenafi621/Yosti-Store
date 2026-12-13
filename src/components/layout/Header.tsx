import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  CheckCheck,
  Heart,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  Search,
  ShoppingCart,
  User,
  LayoutDashboard,
  X,
  Sun,
  Moon,
  ChevronDown,
} from "lucide-react";
import { BrandMark, Wordmark } from "@/components/brand/BrandMark";
import { useTheme } from "@/context/ThemeContext";
import { useCart } from "@/context/CartContext";
import { useWishlist } from "@/context/WishlistContext";
import { useAuth } from "@/context/AuthContext";
import { useRealtime } from "@/context/RealtimeContext";
import { useI18n } from "@/i18n/I18nProvider";
import { categoryName, roleLabel } from "@/i18n/helpers";
import { LanguageMenu } from "@/components/common/LanguageSelector";
import { useStore } from "@/context/StoreContext";
import { formatDate } from "@/utils/format";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function Logo() {
  const { t } = useI18n();
  return (
    <Link
      to="/"
      className="flex shrink-0 items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t("common.homeLabel")}
    >
      <BrandMark className="h-8 w-8 sm:h-9 sm:w-9" />
      <Wordmark className="text-base sm:text-xl" />
    </Link>
  );
}

function Badge({ n, urgent = false }: { n: number; urgent?: boolean }) {
  if (n <= 0) return null;
  return (
    <span
      className={`tabular-nums absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold shadow-sm ${
        urgent ? "bg-destructive text-white" : "bg-primary text-primary-foreground"
      }`}
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

export function Header() {
  const theme = useTheme();
  const cart = useCart();
  const wish = useWishlist();
  const { user, logout } = useAuth();
  const {
    notifications,
    unreadNotificationCount,
    unreadMessageCount,
    markNotificationRead,
    markAllNotificationsRead,
    dismissNotification,
  } = useRealtime();
  const { categories } = useStore();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setOpen(false);
    navigate({ to: "/shop", search: { q: q.trim() || undefined } });
  };

  const iconBtn =
    "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground/90 transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10 sm:w-10";

  const navLinkClass =
    "whitespace-nowrap shrink-0 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground";

  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/88 backdrop-blur-xl supports-[backdrop-filter]:bg-background/75">
      <div className="container-page flex h-16 items-center gap-3 sm:gap-4">
        <button
          type="button"
          className="-ml-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-muted lg:hidden"
          aria-label={open ? t("common.closeMenu") : t("common.openMenu")}
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>

        <Logo />

        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-5 pl-2 lg:flex xl:gap-6"
        >
          <Link to="/" className={navLinkClass}>
            {t("common.navHome")}
          </Link>
          <Link to="/shop" className={navLinkClass}>
            {t("common.navShop")}
          </Link>
          <Link to="/" hash="categories" className={navLinkClass}>
            {t("common.navCategories")}
          </Link>
          <Link to="/" hash="about" className={navLinkClass}>
            {t("common.navAbout")}
          </Link>
          <Link to="/" hash="contact" className={navLinkClass}>
            {t("common.navContact")}
          </Link>
        </nav>

        <form
          onSubmit={submit}
          className="relative ml-auto hidden w-full max-w-[230px] flex-1 md:block xl:max-w-xs"
          role="search"
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={t("common.searchProducts")}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("common.searchPlaceholderShort")}
            className="h-9 rounded-full border-border/70 bg-secondary/80 pl-9 text-sm transition focus-visible:bg-background"
          />
        </form>

        <div className="ml-auto flex items-center gap-1 sm:gap-1.5 md:ml-0">
          <div className="hidden sm:block">
            <LanguageMenu />
          </div>

          <Button
            size="icon"
            variant="ghost"
            className="h-9 w-9 shrink-0 rounded-full sm:h-10 sm:w-10"
            title={theme.dark ? t("common.switchToLight") : t("common.switchToDark")}
            aria-label={theme.dark ? t("common.switchToLight") : t("common.switchToDark")}
            onClick={theme.toggle}
          >
            {theme.dark ? (
              <Sun className="h-4 w-4 sm:h-5 sm:w-5" />
            ) : (
              <Moon className="h-4 w-4 sm:h-5 sm:w-5" />
            )}
          </Button>

          {user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className={iconBtn} aria-label={t("messaging.notifications")}>
                  <Bell className="h-5 w-5" />
                  <Badge n={unreadNotificationCount} urgent />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 sm:w-96 p-0">
                <div className="flex items-center justify-between border-b px-3.5 py-2.5">
                  <span className="text-sm font-semibold">{t("messaging.notifications")}</span>
                  {unreadNotificationCount > 0 && (
                    <button
                      type="button"
                      onClick={() => void markAllNotificationsRead()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      {t("messaging.markAllRead")}
                    </button>
                  )}
                </div>
                <div className="max-h-80 overflow-y-auto divide-y">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-muted-foreground">
                      {t("messaging.noNotifications")}
                    </p>
                  ) : (
                    notifications.slice(0, 20).map((n) => (
                      <div
                        key={n.id}
                        className={`group relative flex items-start gap-2.5 px-3.5 py-2.5 transition hover:bg-muted/60 ${
                          n.isRead ? "opacity-80" : "bg-primary/5"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.isRead) void markNotificationRead(n.id);
                            if (n.link) void navigate({ to: n.link as never });
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                            {!n.isRead && (
                              <span
                                aria-hidden="true"
                                className="inline-block h-2 w-2 shrink-0 rounded-full bg-destructive"
                              />
                            )}
                            <span className="truncate">{n.title}</span>
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                            {n.body}
                          </p>
                          <p className="mt-1 text-[11px] text-muted-foreground/80">
                            {formatDate(n.createdAt)}
                          </p>
                        </button>
                        <button
                          type="button"
                          aria-label={t("messaging.dismissNotification")}
                          onClick={(e) => {
                            e.stopPropagation();
                            void dismissNotification(n.id);
                          }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:bg-muted hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {user && (
            <Link
              to="/messages"
              search={{ conversation: undefined, tab: undefined }}
              className={iconBtn}
              aria-label={t("messaging.messages")}
            >
              <MessageSquare className="h-5 w-5" />
              <Badge n={unreadMessageCount} urgent />
            </Link>
          )}

          {user && (
            <Link
              to="/wishlist"
              className={cnWishlist(iconBtn)}
              aria-label={t("common.wishlistCount", { count: wish.items.length })}
            >
              <Heart className="h-5 w-5" />
              <Badge n={wish.items.length} />
            </Link>
          )}

          <Link
            to="/cart"
            className={iconBtn}
            aria-label={t("common.cartCount", { count: cart.totalQuantity })}
          >
            <ShoppingCart className="h-5 w-5" />
            <Badge n={cart.totalQuantity} />
          </Link>

          {user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border/70 bg-secondary/80 px-2.5 text-sm font-semibold text-foreground transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-10 sm:px-3"
                  aria-label={t("common.account")}
                >
                  <User className="h-4 w-4 text-primary" />
                  <span className="hidden max-w-[96px] truncate whitespace-nowrap xl:inline">
                    {user.name.split(" ")[0]}
                  </span>
                  <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:inline" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  {user.name}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {roleLabel(t, user.role)}
                  </span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {user.role === "admin" && (
                  <DropdownMenuItem asChild>
                    <Link to="/admin">
                      <LayoutDashboard className="mr-2 h-4 w-4" />
                      {t("common.adminDashboard")}
                    </Link>
                  </DropdownMenuItem>
                )}
                {user.role === "merchant" && (
                  <DropdownMenuItem asChild>
                    <Link to="/merchant">
                      <LayoutDashboard className="mr-2 h-4 w-4" />
                      {t("common.merchantDashboard")}
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/profile">
                    <User className="mr-2 h-4 w-4" />
                    {t("common.myProfile")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/orders">
                    <Package className="mr-2 h-4 w-4" />
                    {t("common.myOrders")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/messages" search={{ conversation: undefined, tab: undefined }}>
                    <MessageSquare className="mr-2 h-4 w-4" />
                    <span className="flex-1">{t("messaging.messages")}</span>
                    {unreadMessageCount > 0 && (
                      <span className="tabular-nums ml-2 rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {unreadMessageCount}
                      </span>
                    )}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to="/wishlist">
                    <Heart className="mr-2 h-4 w-4" />
                    {t("common.wishlist")}
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => {
                    void logout();
                  }}
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  {t("common.logOut")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <>
              <div className="hidden items-center gap-2 pl-1 sm:flex">
                <Button
                  asChild
                  variant="ghost"
                  size="sm"
                  className="h-9 whitespace-nowrap shrink-0 rounded-full px-3.5 font-semibold"
                >
                  <Link to="/auth">{t("common.logIn")}</Link>
                </Button>
                <Button
                  asChild
                  size="sm"
                  className="h-9 whitespace-nowrap shrink-0 rounded-full px-4 font-semibold"
                >
                  <Link to="/register">{t("common.register")}</Link>
                </Button>
              </div>
              <Link to="/auth" className={`${iconBtn} sm:hidden`} aria-label={t("common.logIn")}>
                <User className="h-5 w-5" />
              </Link>
            </>
          )}
        </div>
      </div>

      {open && (
        <div className="border-t border-border/70 bg-background/95 backdrop-blur-xl lg:hidden">
          <div className="container-page space-y-4 py-4">
            <form onSubmit={submit} className="relative" role="search">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={t("common.searchProducts")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={t("common.searchPlaceholderShort")}
                className="rounded-full bg-secondary pl-10"
              />
            </form>

            <nav
              aria-label="Mobile navigation"
              className="grid grid-cols-2 gap-1.5 text-sm font-medium"
            >
              <Link
                to="/"
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 transition hover:bg-muted"
              >
                {t("common.navHome")}
              </Link>
              <Link
                to="/shop"
                onClick={() => setOpen(false)}
                className="rounded-xl bg-primary-soft px-3 py-2.5 font-semibold text-primary"
              >
                {t("common.navShop")}
              </Link>
              <Link
                to="/"
                hash="categories"
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 transition hover:bg-muted"
              >
                {t("common.navCategories")}
              </Link>
              <Link
                to="/"
                hash="about"
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 transition hover:bg-muted"
              >
                {t("common.navAbout")}
              </Link>
              <Link
                to="/"
                hash="contact"
                onClick={() => setOpen(false)}
                className="rounded-xl px-3 py-2.5 transition hover:bg-muted"
              >
                {t("common.navContact")}
              </Link>
              <div className="flex items-center px-1 sm:hidden">
                <LanguageMenu />
              </div>
            </nav>

            <div className="border-t border-border/60 pt-3">
              <p className="mb-2 px-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                {t("common.navCategories")}
              </p>
              <div className="grid grid-cols-2 gap-1.5 text-sm">
                {categories.slice(0, 6).map((c) => (
                  <Link
                    key={c.id}
                    to="/shop"
                    search={{ category: c.id }}
                    onClick={() => setOpen(false)}
                    className="truncate rounded-lg px-3 py-2 text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    {categoryName(t, c.id, c.name)}
                  </Link>
                ))}
              </div>
            </div>

            {user ? (
              <div className="grid grid-cols-2 gap-2 border-t border-border/60 pt-3 text-sm">
                {user.role === "admin" && (
                  <Link
                    to="/admin"
                    onClick={() => setOpen(false)}
                    className="rounded-xl px-3 py-2 font-medium hover:bg-muted"
                  >
                    {t("common.adminDashboard")}
                  </Link>
                )}
                {user.role === "merchant" && (
                  <Link
                    to="/merchant"
                    onClick={() => setOpen(false)}
                    className="rounded-xl px-3 py-2 font-medium hover:bg-muted"
                  >
                    {t("common.merchantDashboard")}
                  </Link>
                )}
                <Link
                  to="/profile"
                  onClick={() => setOpen(false)}
                  className="rounded-xl px-3 py-2 hover:bg-muted"
                >
                  {t("common.myProfile")}
                </Link>
                <Link
                  to="/orders"
                  onClick={() => setOpen(false)}
                  className="rounded-xl px-3 py-2 hover:bg-muted"
                >
                  {t("common.myOrders")}
                </Link>
                <Link
                  to="/messages"
                  search={{ conversation: undefined, tab: undefined }}
                  onClick={() => setOpen(false)}
                  className="flex items-center justify-between rounded-xl px-3 py-2 hover:bg-muted"
                >
                  <span>{t("messaging.messages")}</span>
                  {unreadMessageCount > 0 && (
                    <span className="tabular-nums rounded-full bg-destructive px-1.5 py-0.5 text-[10px] font-bold text-white">
                      {unreadMessageCount}
                    </span>
                  )}
                </Link>
                <Link
                  to="/wishlist"
                  onClick={() => setOpen(false)}
                  className="rounded-xl px-3 py-2 hover:bg-muted"
                >
                  {t("common.wishlist")}
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    void logout();
                  }}
                  className="rounded-xl px-3 py-2 text-left text-destructive hover:bg-muted"
                >
                  {t("common.logOut")}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 border-t border-border/60 pt-3">
                <Button
                  asChild
                  variant="outline"
                  className="rounded-full"
                  onClick={() => setOpen(false)}
                >
                  <Link to="/auth">{t("common.logIn")}</Link>
                </Button>
                <Button asChild className="rounded-full" onClick={() => setOpen(false)}>
                  <Link to="/register">{t("common.register")}</Link>
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

function cnWishlist(base: string) {
  return `${base} hidden sm:flex`;
}
