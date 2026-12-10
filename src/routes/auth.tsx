import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AuthScreen } from "@/components/auth/AuthScreen";

export const Route = createFileRoute("/auth")({
  validateSearch: (s) =>
    z
      .object({
        redirect: z.string().optional(),
        mode: z.enum(["login", "register"]).optional(),
        role: z.enum(["customer", "merchant"]).optional(),
      })
      .parse(s),
  head: () => ({
    meta: [
      { title: "Yosti Store — Log in or create your account" },
      {
        name: "description",
        content:
          "Sign in to Yosti Store, Ethiopia's multi-vendor marketplace, or create a free customer or merchant account.",
      },
      { property: "og:title", content: "Yosti Store — Log in or create your account" },
      {
        property: "og:description",
        content: "Sign in or create a free customer or merchant account on Yosti Store.",
      },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const { redirect, mode, role } = Route.useSearch();
  return (
    <AuthScreen
      key={`${mode ?? "login"}-${role ?? "customer"}`}
      initialMode={mode ?? "login"}
      redirect={redirect}
      initialRole={role ?? "customer"}
    />
  );
}
