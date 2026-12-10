import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AuthScreen } from "@/components/auth/AuthScreen";

export const Route = createFileRoute("/login")({
  validateSearch: (s) => z.object({ redirect: z.string().optional() }).parse(s),
  head: () => ({
    meta: [
      { title: "Log in — Yosti Store" },
      {
        name: "description",
        content: "Log in to your Yosti Store account to shop, sell or manage the marketplace.",
      },
      { property: "og:title", content: "Log in — Yosti Store" },
      { property: "og:description", content: "Log in to your Yosti Store account." },
    ],
  }),
  component: Login,
});

function Login() {
  const { redirect } = Route.useSearch();
  return <AuthScreen initialMode="login" redirect={redirect} />;
}
