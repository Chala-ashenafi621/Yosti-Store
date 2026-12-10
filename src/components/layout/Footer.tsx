import { Link } from "@tanstack/react-router";
import { Logo } from "./Header";
import { useAuth } from "@/context/AuthContext";
import { useI18n } from "@/i18n/I18nProvider";

export function Footer() {
  const { user } = useAuth();
  const { t } = useI18n();
  const linkClass = "text-muted-foreground transition-colors hover:text-foreground";

  return (
    <footer className="mt-20 border-t border-border/70 bg-secondary/50">
      <div className="container-page grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1fr_1fr]">
        <div className="space-y-3.5">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
            {t("common.footerTagline")}
          </p>
        </div>

        <div>
          <h3 className="mb-3.5 text-xs font-semibold uppercase tracking-wider text-foreground">
            {t("common.shoppingSection")}
          </h3>
          <ul className="space-y-2.5 text-sm">
            <li>
              <Link to="/shop" className={linkClass}>
                {t("common.allProducts")}
              </Link>
            </li>
            <li>
              <Link to="/" hash="categories" className={linkClass}>
                {t("common.navCategories")}
              </Link>
            </li>
            <li>
              <Link to="/shop" search={{ sort: "newest" }} className={linkClass}>
                {t("shop.newArrivals")}
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="mb-3.5 text-xs font-semibold uppercase tracking-wider text-foreground">
            {t("common.account")}
          </h3>
          <ul className="space-y-2.5 text-sm">
            {!user && (
              <>
                <li>
                  <Link to="/auth" className={linkClass}>
                    {t("common.logIn")}
                  </Link>
                </li>
                <li>
                  <Link to="/register" className={linkClass}>
                    {t("common.register")}
                  </Link>
                </li>
              </>
            )}
            <li>
              <Link to="/profile" className={linkClass}>
                {t("common.myAccount")}
              </Link>
            </li>
            <li>
              <Link to="/orders" className={linkClass}>
                {t("common.myOrders")}
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="mb-3.5 text-xs font-semibold uppercase tracking-wider text-foreground">
            {t("common.businessSection")}
          </h3>
          <ul className="space-y-2.5 text-sm">
            <li>
              <Link to="/register" search={{ role: "merchant" }} className={linkClass}>
                {t("common.becomeMerchant")}
              </Link>
            </li>
            <li>
              <Link to="/merchant" className={linkClass}>
                {t("common.merchantDashboard")}
              </Link>
            </li>
            {user?.role === "admin" && (
              <li>
                <Link to="/admin" className={linkClass}>
                  {t("common.adminDashboard")}
                </Link>
              </li>
            )}
          </ul>
        </div>

        <div>
          <h3 className="mb-3.5 text-xs font-semibold uppercase tracking-wider text-foreground">
            {t("common.supportSection")}
          </h3>
          <ul className="space-y-2.5 text-sm">
            <li>
              <Link to="/" hash="about" className={linkClass}>
                {t("common.aboutUs")}
              </Link>
            </li>
            <li>
              <Link to="/" hash="contact" className={linkClass}>
                {t("common.contactUs")}
              </Link>
            </li>
            <li>
              <Link to="/" hash="why-yosti" className={linkClass}>
                {t("common.helpCenter")}
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-border/60 py-5">
        <div className="container-page flex flex-col items-center justify-between gap-2 text-xs text-muted-foreground sm:flex-row">
          <p>{t("common.yostiCopyright")}</p>
          <p>{t("common.footerTagline")}</p>
        </div>
      </div>
    </footer>
  );
}
