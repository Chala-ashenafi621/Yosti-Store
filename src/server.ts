import "./lib/error-capture";

if (!process.env.VITEST) {
  try {
    process.loadEnvFile?.();
  } catch {
    // Ignore when .env is absent (for example, cloud platforms injecting env vars directly).
  }
}

import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { getProductionConfigIssues } from "./lib/productionConfig.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

function isAllowedSameOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const expectedHost =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host;
  try {
    return new URL(origin).host === expectedHost;
  } catch {
    return false;
  }
}

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  if (!headers.has("X-Content-Type-Options")) {
    headers.set("X-Content-Type-Options", "nosniff");
  }
  if (!headers.has("Referrer-Policy")) {
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function verifyResendWebhookSignature(rawBody: string, headers: Headers, secret: string): boolean {
  const msgId = headers.get("svix-id")?.trim();
  const timestamp = headers.get("svix-timestamp")?.trim();
  const signatureHeader = headers.get("svix-signature")?.trim();
  if (!msgId || !timestamp || !signatureHeader) return false;

  const tsNum = Number(timestamp);
  if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
    return false;
  }

  const secretKey = secret.startsWith("whsec_")
    ? Buffer.from(secret.slice(6), "base64")
    : Buffer.from(secret, "utf8");
  const signedPayload = `${msgId}.${timestamp}.${rawBody}`;
  const expectedSig = crypto
    .createHmac("sha256", secretKey)
    .update(signedPayload, "utf8")
    .digest("base64");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  for (const part of signatureHeader.split(" ")) {
    const [, sigValue] = part.split(",", 2);
    if (!sigValue) continue;
    const sigBuf = Buffer.from(sigValue, "utf8");
    if (sigBuf.length === expectedBuf.length && crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return true;
    }
  }
  return false;
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      if (process.env.NODE_ENV === "production") {
        const issues = getProductionConfigIssues(process.env);
        if (issues.length > 0) {
          console.error(`[deployment-config] Missing or unsafe settings: ${issues.join(", ")}`);
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "Production server configuration is incomplete." },
              { status: 503 },
            ),
          );
        }
      }

      const url = new URL(request.url);

      if (url.pathname === "/api/health" && request.method === "GET") {
        return withSecurityHeaders(Response.json({ ok: true }));
      }

      if (url.pathname.startsWith("/api/uploads/") && request.method === "GET") {
        const objectPath = decodeURIComponent(url.pathname.slice("/api/uploads/".length));
        if (!objectPath || objectPath.includes("..") || objectPath.startsWith("/")) {
          return withSecurityHeaders(new Response("Not Found", { status: 404 }));
        }
        const { isPgStoreEnabled, getPgUploadedImage } = await import("./db/pgStore.server");
        if (isPgStoreEnabled()) {
          const img = await getPgUploadedImage(objectPath);
          if (!img) return withSecurityHeaders(new Response("Not Found", { status: 404 }));
          const b64Idx = img.dataUrl.indexOf("base64,");
          if (b64Idx === -1) return withSecurityHeaders(new Response("Not Found", { status: 404 }));
          const bytes = Buffer.from(img.dataUrl.slice(b64Idx + 7), "base64");
          return withSecurityHeaders(
            new Response(bytes, {
              status: 200,
              headers: {
                "content-type": img.mimeType,
                "cache-control": "private, max-age=3600",
                "x-content-type-options": "nosniff",
              },
            }),
          );
        }
      }

      if (url.pathname === "/api/auth/firebase" && request.method === "POST") {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const body = (await request.json().catch(() => ({}))) as { idToken?: unknown };
        const idToken = typeof body.idToken === "string" ? body.idToken : "";
        const {
          isPgStoreEnabled,
          checkPgRateLimit,
          pgSignInWithFirebaseIdToken,
          buildPgSessionCookie,
        } = await import("./db/pgStore.server");
        if (!isPgStoreEnabled()) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "PostgreSQL authentication backend is not configured." },
              { status: 503 },
            ),
          );
        }
        const ip =
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          request.headers.get("x-real-ip") ||
          "local";
        if (await checkPgRateLimit(`google-auth:${ip}`, 30, 5 * 60 * 1000)) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "Too many sign-in attempts. Please wait a few minutes." },
              { status: 429 },
            ),
          );
        }
        const res = await pgSignInWithFirebaseIdToken(idToken);
        if (!res.ok) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: res.error, ...(res.code ? { code: res.code } : {}) },
              { status: res.status },
            ),
          );
        }
        return withSecurityHeaders(
          Response.json(
            {
              ok: true,
              user: res.user,
              session: { access_token: res.accessToken, token_type: "bearer", user: res.user },
            },
            { headers: { "set-cookie": buildPgSessionCookie(request, res.accessToken) } },
          ),
        );
      }

      if (url.pathname === "/api/auth/methods" && request.method === "GET") {
        const { isPgStoreEnabled, extractPgTokenFromRequest, getPgUserFromToken } =
          await import("./db/pgStore.server");
        if (isPgStoreEnabled()) {
          const token = extractPgTokenFromRequest(request);
          const actor = await getPgUserFromToken(token);
          if (!actor) {
            return withSecurityHeaders(
              Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
            );
          }
          return withSecurityHeaders(
            Response.json({
              ok: true,
              hasPassword: Boolean(actor.password_hash),
              googleLinked: Boolean(actor.uid),
            }),
          );
        }
        const { extractMockTokenFromRequest, getUserFromToken } =
          await import("./integrations/supabase/mockStore.server");
        const token = extractMockTokenFromRequest(request);
        const actor = getUserFromToken(token);
        if (!actor) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
          );
        }
        return withSecurityHeaders(
          Response.json({
            ok: true,
            hasPassword: Boolean(actor.password_hash),
            googleLinked: false,
          }),
        );
      }

      if (url.pathname === "/api/auth/link-google" && request.method === "POST") {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const {
          isPgStoreEnabled,
          extractPgTokenFromRequest,
          getPgUserFromToken,
          checkPgRateLimit,
          pgLinkGoogleToAuthenticatedUser,
        } = await import("./db/pgStore.server");
        if (!isPgStoreEnabled()) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "PostgreSQL authentication backend is not configured." },
              { status: 503 },
            ),
          );
        }
        const token = extractPgTokenFromRequest(request);
        const actor = await getPgUserFromToken(token);
        if (!actor) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
          );
        }
        const ip =
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          request.headers.get("x-real-ip") ||
          "local";
        if (await checkPgRateLimit(`link-google:${ip}:${actor.id}`, 15, 5 * 60 * 1000)) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "Too many attempts. Please wait a few minutes." },
              { status: 429 },
            ),
          );
        }
        const body = (await request.json().catch(() => ({}))) as {
          idToken?: unknown;
          currentPassword?: unknown;
        };
        const res = await pgLinkGoogleToAuthenticatedUser({
          actorUserId: actor.id,
          idToken: typeof body.idToken === "string" ? body.idToken : "",
          currentPassword:
            typeof body.currentPassword === "string" ? body.currentPassword : undefined,
        });
        if (!res.ok) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: res.error }, { status: res.status }),
          );
        }
        return withSecurityHeaders(Response.json({ ok: true, user: res.user }));
      }

      if (url.pathname === "/api/auth/link-google-login" && request.method === "POST") {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const {
          isPgStoreEnabled,
          checkPgRateLimit,
          pgLinkGoogleWithPasswordLogin,
          buildPgSessionCookie,
        } = await import("./db/pgStore.server");
        if (!isPgStoreEnabled()) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "PostgreSQL authentication backend is not configured." },
              { status: 503 },
            ),
          );
        }
        const ip =
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          request.headers.get("x-real-ip") ||
          "local";
        if (await checkPgRateLimit(`link-google-login:${ip}`, 15, 5 * 60 * 1000)) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "Too many attempts. Please wait a few minutes." },
              { status: 429 },
            ),
          );
        }
        const body = (await request.json().catch(() => ({}))) as {
          email?: unknown;
          password?: unknown;
          idToken?: unknown;
        };
        const res = await pgLinkGoogleWithPasswordLogin({
          email: typeof body.email === "string" ? body.email : "",
          password: typeof body.password === "string" ? body.password : "",
          idToken: typeof body.idToken === "string" ? body.idToken : "",
        });
        if (!res.ok) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: res.error }, { status: res.status }),
          );
        }
        return withSecurityHeaders(
          Response.json(
            {
              ok: true,
              user: res.user,
              session: { access_token: res.accessToken, token_type: "bearer", user: res.user },
            },
            { headers: { "set-cookie": buildPgSessionCookie(request, res.accessToken) } },
          ),
        );
      }

      if (url.pathname === "/api/auth/unlink-google" && request.method === "POST") {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const {
          isPgStoreEnabled,
          extractPgTokenFromRequest,
          getPgUserFromToken,
          pgUnlinkGoogleFromUser,
        } = await import("./db/pgStore.server");
        if (!isPgStoreEnabled()) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "PostgreSQL authentication backend is not configured." },
              { status: 503 },
            ),
          );
        }
        const token = extractPgTokenFromRequest(request);
        const actor = await getPgUserFromToken(token);
        if (!actor) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
          );
        }
        const body = (await request.json().catch(() => ({}))) as { currentPassword?: unknown };
        const res = await pgUnlinkGoogleFromUser({
          actorUserId: actor.id,
          currentPassword: typeof body.currentPassword === "string" ? body.currentPassword : "",
        });
        if (!res.ok) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: res.error }, { status: res.status }),
          );
        }
        return withSecurityHeaders(Response.json({ ok: true, user: res.user }));
      }

      if (url.pathname === "/api/auth/set-password" && request.method === "POST") {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const {
          isPgStoreEnabled,
          extractPgTokenFromRequest,
          getPgUserFromToken,
          pgSetInitialPasswordForUser,
        } = await import("./db/pgStore.server");
        if (!isPgStoreEnabled()) {
          return withSecurityHeaders(
            Response.json(
              { ok: false, error: "PostgreSQL authentication backend is not configured." },
              { status: 503 },
            ),
          );
        }
        const token = extractPgTokenFromRequest(request);
        const actor = await getPgUserFromToken(token);
        if (!actor) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
          );
        }
        const body = (await request.json().catch(() => ({}))) as { newPassword?: unknown };
        const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
        const res = await pgSetInitialPasswordForUser({
          actorUserId: actor.id,
          newPassword,
        });
        if (!res.ok) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: res.error }, { status: res.status }),
          );
        }
        return withSecurityHeaders(Response.json({ ok: true, user: res.user }));
      }

      if (url.pathname === "/api/auth/verify-email" && request.method === "POST") {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const body = (await request.json().catch(() => ({}))) as { token?: unknown };
        const rawToken = typeof body.token === "string" ? body.token : "";
        const { isPgStoreEnabled, pgVerifyEmailToken, buildPgSessionCookie } =
          await import("./db/pgStore.server");
        if (!isPgStoreEnabled()) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Verification is unavailable." }, { status: 503 }),
          );
        }
        const res = await pgVerifyEmailToken(rawToken);
        if (!res.ok) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: res.error }, { status: 400 }),
          );
        }
        return withSecurityHeaders(
          Response.json(
            {
              ok: true,
              user: res.user,
              session: { access_token: res.accessToken, token_type: "bearer", user: res.user },
            },
            { headers: { "set-cookie": buildPgSessionCookie(request, res.accessToken) } },
          ),
        );
      }

      if (url.pathname === "/api/webhooks/resend" && request.method === "POST") {
        const webhookSecret = process.env["RESEND_WEBHOOK_SECRET"]?.trim();
        if (!webhookSecret) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Webhook secret not configured." }, { status: 503 }),
          );
        }
        const rawBody = await request.text();
        if (!verifyResendWebhookSignature(rawBody, request.headers, webhookSecret)) {
          return withSecurityHeaders(new Response("Invalid signature", { status: 401 }));
        }
        const payload = JSON.parse(rawBody) as {
          type?: string;
          data?: { email_id?: string };
        };
        const emailId = payload.data?.email_id;
        if (emailId && payload.type) {
          const nextStatus =
            payload.type === "email.delivered"
              ? "delivered"
              : payload.type === "email.bounced"
                ? "bounced"
                : payload.type === "email.complained"
                  ? "suppressed"
                  : null;
          if (nextStatus) {
            const { db } = await import("./db/index");
            const { emailEvents } = await import("./db/schema");
            await db
              .update(emailEvents)
              .set({ status: nextStatus, updatedAt: new Date().toISOString() })
              .where(eq(emailEvents.providerMessageId, emailId));
          }
        }
        return withSecurityHeaders(Response.json({ ok: true }));
      }

      if (url.pathname === "/api/events/stream" && request.method === "GET") {
        const { resolveActorFromRequest } = await import("./lib/marketplaceServices.server");
        const { subscribeRealtime } = await import("./lib/realtime.server");
        const actor = await resolveActorFromRequest(request, url);
        if (!actor) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
          );
        }
        const encoder = new TextEncoder();
        let cleanup: (() => void) | null = null;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const sendChunk = (chunk: string) => {
              try {
                controller.enqueue(encoder.encode(chunk));
              } catch {
                cleanup?.();
              }
            };
            const unsubscribe = subscribeRealtime({
              id: crypto.randomUUID(),
              userId: actor.userId,
              role: actor.role,
              send: (event, data) => {
                sendChunk(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
              },
            });
            const heartbeat = setInterval(() => {
              sendChunk(`: ping ${Date.now()}\n\n`);
            }, 25_000);
            cleanup = () => {
              clearInterval(heartbeat);
              unsubscribe();
            };
            request.signal.addEventListener("abort", () => {
              cleanup?.();
              try {
                controller.close();
              } catch {
                /* closed */
              }
            });
            sendChunk(
              `event: ready\ndata: ${JSON.stringify({ userId: actor.userId, role: actor.role })}\n\n`,
            );
          },
          cancel() {
            cleanup?.();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache, no-transform",
            connection: "keep-alive",
            "x-content-type-options": "nosniff",
          },
        });
      }

      if (
        url.pathname.startsWith("/api/notifications") ||
        url.pathname.startsWith("/api/messages") ||
        url.pathname.startsWith("/api/moderation") ||
        url.pathname.startsWith("/api/admin/moderation") ||
        url.pathname === "/api/stats/merchants"
      ) {
        if (request.method !== "GET" && !isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const {
          resolveActorFromRequest,
          listNotificationsForUser,
          markNotificationReadForUser,
          markAllNotificationsReadForUser,
          dismissNotificationForUser,
          updateNotificationPreferencesForUser,
          bootstrapMessagingForUser,
          openOrGetConversationForUser,
          getConversationMessagesForUser,
          sendConversationMessageForUser,
          markConversationReadForUser,
          getAdminMerchantSalesStats,
          submitModerationReportForUser,
          getAdminModerationOverview,
          performAdminModerationAction,
        } = await import("./lib/marketplaceServices.server");

        const actor = await resolveActorFromRequest(request, url);
        if (!actor) {
          return withSecurityHeaders(
            Response.json({ ok: false, error: "Not authenticated." }, { status: 401 }),
          );
        }

        const sendResult = <T>(
          res: { ok: true; data: T } | { ok: false; status: number; error: string },
        ) =>
          res.ok
            ? withSecurityHeaders(Response.json({ ok: true, data: res.data }))
            : withSecurityHeaders(
                Response.json({ ok: false, error: res.error }, { status: res.status }),
              );

        if (url.pathname === "/api/notifications" && request.method === "GET") {
          return sendResult(await listNotificationsForUser(actor));
        }
        if (url.pathname === "/api/notifications/read-all" && request.method === "POST") {
          return sendResult(await markAllNotificationsReadForUser(actor));
        }
        if (url.pathname === "/api/notifications/preferences" && request.method === "PATCH") {
          const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
          return sendResult(await updateNotificationPreferencesForUser(actor, body));
        }
        const notifReadMatch = url.pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
        if (notifReadMatch && request.method === "POST") {
          return sendResult(
            await markNotificationReadForUser(actor, decodeURIComponent(notifReadMatch[1]!)),
          );
        }
        const notifDismissMatch = url.pathname.match(/^\/api\/notifications\/([^/]+)\/dismiss$/);
        if (notifDismissMatch && request.method === "POST") {
          return sendResult(
            await dismissNotificationForUser(actor, decodeURIComponent(notifDismissMatch[1]!)),
          );
        }

        if (url.pathname === "/api/messages/bootstrap" && request.method === "GET") {
          return sendResult(await bootstrapMessagingForUser(actor));
        }
        if (url.pathname === "/api/messages/conversations/open" && request.method === "POST") {
          const body = (await request.json().catch(() => ({}))) as {
            type?: unknown;
            merchantId?: unknown;
            productId?: unknown;
            orderId?: unknown;
          };
          return sendResult(
            await openOrGetConversationForUser(actor, {
              type: String(body.type ?? "") as
                "merchant_admin" | "merchant_general" | "customer_complaint" | "product_inquiry",
              merchantId: typeof body.merchantId === "string" ? body.merchantId : undefined,
              productId: typeof body.productId === "string" ? body.productId : undefined,
              orderId: typeof body.orderId === "string" ? body.orderId : undefined,
            }),
          );
        }
        const convGetMatch = url.pathname.match(/^\/api\/messages\/conversations\/([^/]+)$/);
        if (convGetMatch && request.method === "GET") {
          return sendResult(
            await getConversationMessagesForUser(actor, decodeURIComponent(convGetMatch[1]!)),
          );
        }
        const convSendMatch = url.pathname.match(
          /^\/api\/messages\/conversations\/([^/]+)\/messages$/,
        );
        if (convSendMatch && request.method === "POST") {
          const body = (await request.json().catch(() => ({}))) as { body?: unknown };
          return sendResult(
            await sendConversationMessageForUser(
              actor,
              decodeURIComponent(convSendMatch[1]!),
              typeof body.body === "string" ? body.body : "",
            ),
          );
        }
        const convReadMatch = url.pathname.match(/^\/api\/messages\/conversations\/([^/]+)\/read$/);
        if (convReadMatch && request.method === "POST") {
          return sendResult(
            await markConversationReadForUser(actor, decodeURIComponent(convReadMatch[1]!)),
          );
        }

        if (url.pathname === "/api/stats/merchants" && request.method === "GET") {
          return sendResult(await getAdminMerchantSalesStats(actor));
        }

        if (url.pathname === "/api/moderation/reports" && request.method === "POST") {
          const body = (await request.json().catch(() => ({}))) as {
            targetUserId?: unknown;
            conversationId?: unknown;
            messageId?: unknown;
            reason?: unknown;
            details?: unknown;
          };
          return sendResult(
            await submitModerationReportForUser(actor, {
              targetUserId: typeof body.targetUserId === "string" ? body.targetUserId : undefined,
              conversationId:
                typeof body.conversationId === "string" ? body.conversationId : undefined,
              messageId: typeof body.messageId === "string" ? body.messageId : undefined,
              reason: typeof body.reason === "string" ? body.reason : "",
              details: typeof body.details === "string" ? body.details : "",
            }),
          );
        }
        if (url.pathname === "/api/admin/moderation" && request.method === "GET") {
          return sendResult(await getAdminModerationOverview(actor));
        }
        if (url.pathname === "/api/admin/moderation/action" && request.method === "POST") {
          const body = (await request.json().catch(() => ({}))) as {
            actionType?: unknown;
            targetUserId?: unknown;
            messageId?: unknown;
            reportId?: unknown;
            reason?: unknown;
            durationHours?: unknown;
          };
          return sendResult(
            await performAdminModerationAction(actor, {
              actionType: String(body.actionType ?? "") as
                | "suspend_user"
                | "ban_user"
                | "restrict_chat"
                | "lift_restriction"
                | "hide_message"
                | "unhide_message"
                | "dismiss_report"
                | "resolve_report",
              targetUserId: typeof body.targetUserId === "string" ? body.targetUserId : undefined,
              messageId: typeof body.messageId === "string" ? body.messageId : undefined,
              reportId: typeof body.reportId === "string" ? body.reportId : undefined,
              reason: typeof body.reason === "string" ? body.reason : undefined,
              durationHours:
                typeof body.durationHours === "number" ? body.durationHours : undefined,
            }),
          );
        }

        return withSecurityHeaders(new Response("Not Found", { status: 404 }));
      }

      if (
        url.pathname === "/__mock_supabase" &&
        request.method === "POST" &&
        !process.env["SUPABASE_URL"]
      ) {
        if (!isAllowedSameOrigin(request, url)) {
          return withSecurityHeaders(new Response("Forbidden", { status: 403 }));
        }
        const { isPgStoreEnabled, handlePgSupabaseRequest } = await import("./db/pgStore.server");
        if (isPgStoreEnabled()) {
          return withSecurityHeaders(await handlePgSupabaseRequest(request));
        }
        const { handleMockSupabaseRequest } =
          await import("./integrations/supabase/mockStore.server");
        return withSecurityHeaders(await handleMockSupabaseRequest(request));
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return withSecurityHeaders(
        new Response(renderErrorPage(), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
      );
    }
  },
};
