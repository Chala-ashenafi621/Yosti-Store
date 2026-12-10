import type { SupabaseClient } from "@supabase/supabase-js";
import {
  executePgQuery,
  executePgRpc,
  getPgUserFromToken,
  getPgUserRole,
  pgCreateUser,
  isPgStoreEnabled,
} from "@/db/pgStore.server";
import type { Database } from "./types";
import {
  executeMockQuery,
  executeMockRpc,
  getMockDb,
  getUserFromToken,
  getUserRole,
  mockCreateUser,
  type MockFilter,
  type MockQueryPayload,
} from "./mockStore.server";

class MockServerQueryBuilder implements PromiseLike<{
  data: unknown;
  error: { message: string } | null;
  count?: number | null;
}> {
  private payload: MockQueryPayload;

  constructor(
    table: string,
    private actorUserId: string | null,
    private bypassRls: boolean,
  ) {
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
    if (isPgStoreEnabled()) {
      return executePgQuery(this.payload, this.actorUserId, this.bypassRls).then(
        onfulfilled,
        onrejected,
      );
    }
    const res = executeMockQuery(this.payload, this.actorUserId, this.bypassRls);
    return Promise.resolve(res).then(onfulfilled, onrejected);
  }
}

export function createMockServerClient(
  actorUserId: string | null,
  bypassRls = false,
): SupabaseClient<Database> {
  const client = {
    auth: {
      admin: {
        async createUser(params: {
          email: string;
          password: string;
          email_confirm?: boolean;
          user_metadata?: { display_name?: string; role?: string };
        }) {
          if (isPgStoreEnabled()) {
            return pgCreateUser({
              email: params.email,
              password: params.password,
              displayName: params.user_metadata?.display_name,
              role: params.user_metadata?.role,
              emailConfirm: params.email_confirm,
            });
          }
          return mockCreateUser({
            email: params.email,
            password: params.password,
            displayName: params.user_metadata?.display_name,
            role: params.user_metadata?.role,
          });
        },
      },
    },
    from(table: string) {
      return new MockServerQueryBuilder(table, actorUserId, bypassRls);
    },
    async rpc(fn: string, args?: Record<string, unknown>) {
      if (isPgStoreEnabled()) {
        return executePgRpc(fn, args, actorUserId, bypassRls);
      }
      return executeMockRpc(fn, args, actorUserId, bypassRls);
    },
  };

  return client as unknown as SupabaseClient<Database>;
}

export async function authenticatePgToken(token: string) {
  const user = await getPgUserFromToken(token);
  if (!user) return null;
  const role = await getPgUserRole(user.id);
  return {
    userId: user.id,
    claims: { sub: user.id, email: user.email, role },
    supabase: createMockServerClient(user.id, false),
  };
}

export function authenticateMockToken(token: string) {
  const user = getUserFromToken(token);
  if (!user) return null;
  const db = getMockDb();
  const role = getUserRole(db, user.id);
  return {
    userId: user.id,
    claims: { sub: user.id, email: user.email, role },
    supabase: createMockServerClient(user.id, false),
  };
}
