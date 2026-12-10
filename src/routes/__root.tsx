import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { SearchX } from "lucide-react";

import appCss from "../styles.css?url";
import { StoreProvider } from "@/context/StoreContext";
import { RealtimeProvider } from "@/context/RealtimeContext";
import { AuthProvider } from "@/context/AuthContext";
import { I18nProvider, useI18n } from "@/i18n/I18nProvider";
import { CartProvider } from "@/context/CartContext";
import { WishlistProvider } from "@/context/WishlistContext";
import { ThemeProvider, themeBootScript } from "@/context/ThemeContext";
import { Toaster } from "@/components/ui/sonner";
import { EmptyState } from "@/components/common/EmptyState";
import { Button } from "@/components/ui/button";

// Preview only: shared code chunks can load before the live-reload helper; these no-op stubs keep them from crashing.
const devRefreshStub =
  "window.$RefreshReg$=window.$RefreshReg$||function(){};window.$RefreshSig$=window.$RefreshSig$||function(){return function(t){return t}};";

function NotFoundComponent() {
  const { t } = useI18n();
  return (
    <div className="container-page py-16">
      <EmptyState
        icon={SearchX}
        title={t("common.notFoundTitle")}
        text={t("common.notFoundText")}
        action={
          <Button asChild>
            <Link to="/">{t("common.backToStoreifly")}</Link>
          </Button>
        }
      />
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const { t } = useI18n();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          {t("common.errorTitle")}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("common.errorText")}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            {t("common.tryAgain")}
          </Button>
          <Button variant="outline" asChild>
            <a href="/">{t("common.goHome")}</a>
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Yosti Store — Everything You Love, All in One Place." },
      {
        name: "description",
        content:
          "Discover amazing products, explore different categories, and enjoy a seamless shopping experience with Yosti Store.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700&family=Outfit:wght@500;600;700;800&family=Noto+Sans+Ethiopic:wght@400;500;600;700;800&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        {import.meta.env.DEV && <script dangerouslySetInnerHTML={{ __html: devRefreshStub }} />}
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <I18nProvider>
            <StoreProvider>
              <RealtimeProvider>
                <CartProvider>
                  <WishlistProvider>
                    <Outlet />
                    <Toaster richColors closeButton position="top-right" />
                  </WishlistProvider>
                </CartProvider>
              </RealtimeProvider>
            </StoreProvider>
          </I18nProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
