import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import type { SessionUser, UserRole } from "@/types/user";
import { supabase } from "@/integrations/supabase/client";
import {
  exchangeFirebaseIdToken,
  linkGoogleWithPasswordLogin,
} from "@/integrations/supabase/mockClient";
import { readAccount } from "@/services/accountService";
import { startSignup } from "@/lib/signup.functions";

type Result = {
  ok: boolean;
  error?: string;
  code?: string;
  pendingGoogleToken?: string;
  googleEmail?: string;
  user?: SessionUser | null;
  needsConfirmation?: boolean;
};
interface AuthState {
  ready: boolean;
  user: SessionUser | null;
  refresh: () => Promise<void>;
  login: (email: string, password: string) => Promise<Result>;
  loginWithGoogle: () => Promise<Result>;
  linkGoogleWithPassword: (email: string, password: string, idToken: string) => Promise<Result>;
  register: (data: {
    name: string;
    email: string;
    password: string;
    confirmPassword: string;
    role: UserRole;
  }) => Promise<Result>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthState | null>(null);

const friendlyAuthError = (message: string) => {
  if (/already registered|already been registered|already exists/i.test(message))
    return "An account with this email already exists. Log in or reset your password.";
  if (/invalid login credentials|invalid email or password/i.test(message))
    return "Invalid email or password.";
  if (/email not confirmed/i.test(message))
    return "Please confirm your email first — open the link we sent to your inbox.";
  if (/pwned|compromised|known to be weak/i.test(message))
    return "This password has appeared in a data breach. Please choose a different one.";
  return message;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = (
    router.options.context as { queryClient: import("@tanstack/react-query").QueryClient }
  ).queryClient;

  const refresh = useCallback(async () => {
    try {
      setUser(await readAccount());
    } catch {
      setUser(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      // Defer so auth provider finishes its own state update before we query again.
      setTimeout(() => {
        void refresh();
        void router.invalidate();
        if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
      }, 0);
    });
    return () => sub.subscription.unsubscribe();
  }, [refresh, router, queryClient]);

  const value: AuthState = {
    ready,
    user,
    refresh,
    login: async (email, password) => {
      const { loginSchema } = await import("@/services/authRules");
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      if (error) return { ok: false, error: friendlyAuthError(error.message) };
      const account = await readAccount();
      setUser(account);
      return { ok: true, user: account };
    },
    loginWithGoogle: async () => {
      try {
        const [{ signInWithPopup, signOut }, { auth, googleAuthProvider }] = await Promise.all([
          import("firebase/auth"),
          import("@/lib/firebase"),
        ]);
        const cred = await signInWithPopup(auth, googleAuthProvider);
        const idToken = await cred.user.getIdToken();
        const exchanged = await exchangeFirebaseIdToken(idToken);
        if (!exchanged.ok) {
          await signOut(auth).catch(() => undefined);
          return {
            ok: false,
            error: exchanged.error,
            code: exchanged.code,
            ...(exchanged.code === "ACCOUNT_LINK_REQUIRED"
              ? {
                  pendingGoogleToken: idToken,
                  googleEmail: cred.user.email ?? undefined,
                }
              : {}),
          };
        }
        const account = await readAccount();
        setUser(account);
        return { ok: true, user: account };
      } catch (err) {
        const code = (err as { code?: string })?.code ?? "";
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          return { ok: false, error: "Google sign-in was cancelled." };
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Could not sign in with Google right now.",
        };
      }
    },
    linkGoogleWithPassword: async (email, password, idToken) => {
      const { loginSchema } = await import("@/services/authRules");
      const parsed = loginSchema.safeParse({ email, password });
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
      const res = await linkGoogleWithPasswordLogin({
        email: parsed.data.email,
        password: parsed.data.password,
        idToken,
      });
      if (!res.ok) {
        return { ok: false, error: friendlyAuthError(res.error) };
      }
      const account = await readAccount();
      setUser(account);
      return { ok: true, user: account };
    },
    register: async (data) => {
      const { registrationSchema } = await import("@/services/authRules");
      const parsed = registrationSchema.safeParse(data);
      if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message };
      let outcome;
      try {
        outcome = await startSignup({ data: parsed.data });
      } catch {
        return { ok: false, error: "Could not connect. Please try again." };
      }
      if (!outcome.ok) return { ok: false, error: outcome.error };
      if (outcome.mode === "created") {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: parsed.data.email,
          password: parsed.data.password,
        });
        if (signInError) return { ok: false, error: friendlyAuthError(signInError.message) };
      } else {
        // Administrator requires email confirmation: the sign-up sends a confirmation link.
        const { data: result, error } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            emailRedirectTo: `${window.location.origin}/verify-email`,
            data: { display_name: parsed.data.name, role: parsed.data.role },
          },
        });
        if (error) return { ok: false, error: friendlyAuthError(error.message) };
        if (result.user?.identities?.length === 0)
          return {
            ok: false,
            error: "An account with this email already exists. Log in or reset your password.",
          };
        if (!result.session) return { ok: true, user: null, needsConfirmation: true };
      }
      const account = await readAccount();
      setUser(account);
      return { ok: true, user: account };
    },
    logout: async () => {
      await queryClient.cancelQueries();
      queryClient.clear();
      await supabase.auth.signOut();
      try {
        const [{ signOut }, { auth }] = await Promise.all([
          import("firebase/auth"),
          import("@/lib/firebase"),
        ]);
        await signOut(auth);
      } catch {
        /* ignore */
      }
      setUser(null);
      await navigate({ to: "/auth", replace: true });
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
