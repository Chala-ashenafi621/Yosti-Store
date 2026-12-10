export interface RealtimeSubscriber {
  id: string;
  userId: string;
  role: "customer" | "merchant" | "admin";
  merchantId?: string | null;
  send: (event: string, data: unknown) => void;
}

const REGISTRY_KEY = "__yosti_realtime_subscribers__";

function getRegistry(): Set<RealtimeSubscriber> {
  const g = globalThis as Record<string, unknown>;
  if (!(g[REGISTRY_KEY] instanceof Set)) {
    g[REGISTRY_KEY] = new Set<RealtimeSubscriber>();
  }
  return g[REGISTRY_KEY] as Set<RealtimeSubscriber>;
}

export function subscribeRealtime(subscriber: RealtimeSubscriber): () => void {
  const registry = getRegistry();
  registry.add(subscriber);
  return () => {
    registry.delete(subscriber);
  };
}

export function publishToUsers(userIds: Iterable<string>, event: string, data: unknown): void {
  const targetSet = new Set(Array.from(userIds).filter(Boolean));
  if (targetSet.size === 0) return;
  for (const sub of getRegistry()) {
    if (targetSet.has(sub.userId)) {
      try {
        sub.send(event, data);
      } catch {
        getRegistry().delete(sub);
      }
    }
  }
}

export function publishToRoles(
  roles: Array<"customer" | "merchant" | "admin">,
  event: string,
  data: unknown,
): void {
  const roleSet = new Set(roles);
  for (const sub of getRegistry()) {
    if (roleSet.has(sub.role)) {
      try {
        sub.send(event, data);
      } catch {
        getRegistry().delete(sub);
      }
    }
  }
}

export function publishToAll(event: string, data: unknown): void {
  for (const sub of getRegistry()) {
    try {
      sub.send(event, data);
    } catch {
      getRegistry().delete(sub);
    }
  }
}
