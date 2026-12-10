import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./types";
import type { MockFilter, MockQueryPayload } from "./mockStore.server";

interface StoredSession {
  access_token: string;
  user: {
    id: string;
    email: string;
    created_at: string;
    user_metadata?: Record<string, unknown>;
  };
}

// Keep bearer token strictly in JS memory (persistent session relies on HttpOnly cookie).
let memorySession: StoredSession | null = null;

type AuthListener = (event: string, session: StoredSession | null) => void;
const listeners = new Set<AuthListener>();

function emitAuth(event: string, session: StoredSession | null) {
  for (const cb of listeners) {
    try {
      cb(event, session);
    } catch {
      /* ignore */
    }
  }
}

async function callMock<T = unknown>(body: Record<string, unknown>): Promise<T> {
  if (typeof window === "undefined") {
    return { data: null, error: null } as T;
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (memorySession?.access_token) {
    headers["authorization"] = `Bearer ${memorySession.access_token}`;
  }
  const res = await fetch("/__mock_supabase", {
    method: "POST",
    credentials: "same-origin",
    headers,
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Could not read file."));
    reader.readAsDataURL(file);
  });
}

class MockQueryBuilder implements PromiseLike<{
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}> {
  private payload: MockQueryPayload;

  constructor(table: string) {
    this.payload = { table, action: "select", filters: [] };
  }

  select(columns = "*", opts?: { count?: "exact"; head?: boolean }) {
    this.payload.selectCols = columns;
    if (opts?.count) this.payload.count = opts.count;
    if (opts?.head) this.payload.head = opts.head;
    return this;
  }

  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.payload.action = "insert";
    this.payload.values = values;
    return this;
  }

  update(values: Record<string, unknown>) {
    this.payload.action = "update";
    this.payload.values = values;
    return this;
  }

  delete() {
    this.payload.action = "delete";
    return this;
  }

  eq(column: string, value: unknown) {
    this.payload.filters.push({ op: "eq", column, value } satisfies MockFilter);
    return this;
  }

  gte(column: string, value: unknown) {
    this.payload.filters.push({ op: "gte", column, value } satisfies MockFilter);
    return this;
  }

  in(column: string, value: unknown[]) {
    this.payload.filters.push({ op: "in", column, value } satisfies MockFilter);
    return this;
  }

  order(column: string, opts?: { ascending?: boolean }) {
    this.payload.order = { column, ascending: opts?.ascending ?? true };
    return this;
  }

  limit(n: number) {
    this.payload.limitCount = n;
    return this;
  }

  single() {
    this.payload.singleMode = "single";
    return this;
  }

  maybeSingle() {
    this.payload.singleMode = "maybeSingle";
    return this;
  }

  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?:
      | ((value: {
          data: unknown;
          error: { message: string } | null;
          count?: number | null;
        }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return callMock<{
      data: unknown;
      error: { message: string } | null;
      count?: number | null;
    }>({
      op: "query",
      payload: this.payload,
    }).then(onfulfilled, onrejected);
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<
    | {
        data: unknown;
        error: { message: string } | null;
        count?: number | null;
      }
    | TResult
  > {
    return this.then(undefined, onrejected) as Promise<
      | {
          data: unknown;
          error: { message: string } | null;
          count?: number | null;
        }
      | TResult
    >;
  }
}

export async function verifyMockRecoveryToken(token: string): Promise<boolean> {
  const res = await callMock<{
    data: { user: StoredSession["user"] | null; session: StoredSession | null };
    error: { message: string } | null;
  }>({ op: "auth.verifyRecoveryToken", token });
  if (!res.error && res.data?.session) {
    memorySession = res.data.session;
    emitAuth("PASSWORD_RECOVERY", memorySession);
    return true;
  }
  return false;
}

export async function verifyEmailToken(
  token: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/verify-email", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    session?: StoredSession;
    error?: string;
  };
  if (!res.ok || !json.ok) {
    return { ok: false, error: json.error || "Invalid or expired verification link." };
  }
  if (json.session) {
    memorySession = json.session;
    emitAuth("SIGNED_IN", memorySession);
  }
  return { ok: true };
}

function authRequestHeaders(): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (memorySession?.access_token) {
    headers["authorization"] = `Bearer ${memorySession.access_token}`;
  }
  return headers;
}

export async function exchangeFirebaseIdToken(
  idToken: string,
): Promise<{ ok: true } | { ok: false; error: string; code?: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/firebase", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    session?: StoredSession;
    error?: string;
    code?: string;
  };
  if (!res.ok || !json.ok || !json.session) {
    return {
      ok: false,
      error: json.error || "Could not complete Google sign-in.",
      ...(json.code ? { code: json.code } : {}),
    };
  }
  memorySession = json.session;
  emitAuth("SIGNED_IN", memorySession);
  return { ok: true };
}

export async function linkGoogleWithPasswordLogin(params: {
  email: string;
  password: string;
  idToken: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/link-google-login", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    session?: StoredSession;
    error?: string;
  };
  if (!res.ok || !json.ok || !json.session) {
    return { ok: false, error: json.error || "Could not link Google Sign-In." };
  }
  memorySession = json.session;
  emitAuth("SIGNED_IN", memorySession);
  return { ok: true };
}

export async function linkGoogleToCurrentAccount(params: {
  idToken: string;
  currentPassword?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/link-google", {
    method: "POST",
    credentials: "same-origin",
    headers: authRequestHeaders(),
    body: JSON.stringify(params),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: StoredSession["user"];
    error?: string;
  };
  if (!res.ok || !json.ok) {
    return { ok: false, error: json.error || "Could not link Google Sign-In." };
  }
  if (json.user && memorySession) {
    memorySession = { ...memorySession, user: json.user };
    emitAuth("USER_UPDATED", memorySession);
  }
  return { ok: true };
}

export async function unlinkGoogleFromCurrentAccount(
  currentPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/unlink-google", {
    method: "POST",
    credentials: "same-origin",
    headers: authRequestHeaders(),
    body: JSON.stringify({ currentPassword }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: StoredSession["user"];
    error?: string;
  };
  if (!res.ok || !json.ok) {
    return { ok: false, error: json.error || "Could not unlink Google Sign-In." };
  }
  if (json.user && memorySession) {
    memorySession = { ...memorySession, user: json.user };
    emitAuth("USER_UPDATED", memorySession);
  }
  return { ok: true };
}

export async function setInitialPassword(
  newPassword: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/set-password", {
    method: "POST",
    credentials: "same-origin",
    headers: authRequestHeaders(),
    body: JSON.stringify({ newPassword }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    user?: StoredSession["user"];
    error?: string;
  };
  if (!res.ok || !json.ok) {
    return { ok: false, error: json.error || "Could not set password." };
  }
  if (json.user && memorySession) {
    memorySession = { ...memorySession, user: json.user };
    emitAuth("USER_UPDATED", memorySession);
  }
  return { ok: true };
}

export async function fetchAuthMethods(): Promise<
  { ok: true; hasPassword: boolean; googleLinked: boolean } | { ok: false; error: string }
> {
  if (typeof window === "undefined") {
    return { ok: false, error: "Client environment required." };
  }
  const res = await fetch("/api/auth/methods", {
    method: "GET",
    credentials: "same-origin",
    headers: authRequestHeaders(),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    hasPassword?: boolean;
    googleLinked?: boolean;
    error?: string;
  };
  if (!res.ok || !json.ok) {
    return { ok: false, error: json.error || "Could not load sign-in methods." };
  }
  return {
    ok: true,
    hasPassword: Boolean(json.hasPassword),
    googleLinked: Boolean(json.googleLinked),
  };
}

export function createMockBrowserClient(): SupabaseClient<Database> {
  const client = {
    auth: {
      async getSession() {
        if (memorySession) {
          return { data: { session: memorySession }, error: null };
        }
        const res = await callMock<{
          data: { session: StoredSession | null };
          error: { message: string } | null;
        }>({ op: "auth.getSession" });
        memorySession = res.data?.session ?? null;
        return { data: { session: memorySession }, error: null };
      },
      async getUser() {
        const res = await callMock<{
          data: { user: StoredSession["user"] | null };
          error: { message: string } | null;
        }>({ op: "auth.getUser" });
        if (!res.data?.user) {
          memorySession = null;
          return { data: { user: null }, error: null };
        }
        return res;
      },
      onAuthStateChange(cb: AuthListener) {
        listeners.add(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listeners.delete(cb);
              },
            },
          },
        };
      },
      async signInWithPassword(creds: { email: string; password: string }) {
        const res = await callMock<{
          data: { user: StoredSession["user"] | null; session: StoredSession | null };
          error: { message: string } | null;
        }>({ op: "auth.signInWithPassword", ...creds });
        if (!res.error && res.data?.session) {
          memorySession = res.data.session;
          emitAuth("SIGNED_IN", memorySession);
        }
        return res;
      },
      async signUp(params: {
        email: string;
        password: string;
        options?: { data?: { display_name?: string; role?: string } };
      }) {
        const res = await callMock<{
          data: { user: StoredSession["user"] | null; session: StoredSession | null };
          error: { message: string } | null;
        }>({
          op: "auth.signUp",
          email: params.email,
          password: params.password,
          displayName: params.options?.data?.display_name ?? "",
          role: params.options?.data?.role ?? "customer",
        });
        if (!res.error && res.data?.session) {
          memorySession = res.data.session;
          emitAuth("SIGNED_IN", memorySession);
        }
        return res;
      },
      async signOut() {
        await callMock({ op: "auth.signOut" });
        memorySession = null;
        emitAuth("SIGNED_OUT", null);
        return { error: null };
      },
      async updateUser(attrs: { password?: string; current_password?: string }) {
        const res = await callMock<{
          data: { user: StoredSession["user"] | null };
          error: { message: string } | null;
        }>({ op: "auth.updateUser", ...attrs });
        if (!res.error) {
          if (res.data?.user && memorySession) {
            memorySession = { ...memorySession, user: res.data.user };
          }
          emitAuth("USER_UPDATED", memorySession);
        }
        return res;
      },
      async resetPasswordForEmail(email: string) {
        return callMock({ op: "auth.resetPasswordForEmail", email });
      },
    },
    from(table: string) {
      return new MockQueryBuilder(table);
    },
    rpc(fn: string, args?: Record<string, unknown>) {
      return callMock({ op: "rpc", fn, args });
    },
    storage: {
      from(_bucket: string) {
        return {
          async upload(path: string, file: Blob) {
            const dataUrl = await fileToDataUrl(file);
            return callMock({ op: "storage.upload", path, dataUrl });
          },
          async createSignedUrl(path: string) {
            return callMock({ op: "storage.createSignedUrl", path });
          },
        };
      },
    },
  };

  return client as unknown as SupabaseClient<Database>;
}
