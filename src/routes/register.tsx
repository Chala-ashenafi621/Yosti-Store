import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AuthScreen } from "@/components/auth/AuthScreen";

export const Route = createFileRoute("/register")({
  validateSearch: (s) => z.object({ role: z.enum(["customer", "merchant"]).optional() }).parse(s),
  head: () => ({
    meta: [
      { title: "Create account — Yosti Store" },
      {
        name: "description",
        content: "Register as a customer or merchant on Yosti Store with your own email address.",
      },
      { property: "og:title", content: "Create account — Yosti Store" },
      { property: "og:description", content: "Register as a customer or merchant on Yosti Store." },
    ],
  }),
  component: RegisterPage,
});

function RegisterPage() {
  const { role } = Route.useSearch();
  return (
    <AuthScreen key={role ?? "customer"} initialMode="register" initialRole={role ?? "customer"} />
  );
}
