import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { db, isCloudSqlConfigured } from "@/db/index.ts";
import { emailEvents, profiles, stores } from "@/db/schema.ts";
import type { Language } from "@/i18n/languages";

export type EmailDeliveryStatus =
  "sent" | "queued" | "delivered" | "bounced" | "suppressed" | "failed" | "not_configured";

export type EmailSendResult = {
  status: EmailDeliveryStatus;
  provider: string;
  providerMessageId?: string | null;
  error?: string;
};

type LocalizedContent = { subject: string; html: string; text: string };

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getEmailConfig() {
  const apiKey = process.env["RESEND_API_KEY"]?.trim();
  const from = process.env["EMAIL_FROM"]?.trim();
  const localCapture =
    process.env["LOCAL_EMAIL_CAPTURE"]?.trim().toLowerCase() === "true" &&
    process.env["NODE_ENV"] !== "production" &&
    !process.env["VITEST"];
  const appUrl = (
    process.env["APP_PUBLIC_URL"] ||
    process.env["APP_URL"] ||
    "http://localhost:3000"
  )
    .trim()
    .replace(/\/+$/, "");
  return {
    configured: Boolean(apiKey && from),
    localCapture,
    apiKey: apiKey ?? "",
    from: from ?? "",
    appUrl,
  };
}

export function isEmailProviderConfigured(): boolean {
  const cfg = getEmailConfig();
  return cfg.configured || cfg.localCapture;
}

function captureLocalDevEmail(params: {
  to: string;
  eventType: string;
  subject: string;
  html: string;
  text: string;
}): string | null {
  try {
    const captureDir = path.resolve(process.cwd(), "data", "dev-emails");
    fs.mkdirSync(captureDir, { recursive: true, mode: 0o700 });
    const safeType = params.eventType.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 48) || "email";
    const id = crypto.randomUUID().slice(0, 8);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const baseName = `${stamp}-${safeType}-${id}`;
    const htmlPath = path.resolve(captureDir, `${baseName}.html`);
    const metaPath = path.resolve(captureDir, `${baseName}.json`);
    if (
      !htmlPath.startsWith(captureDir + path.sep) ||
      !metaPath.startsWith(captureDir + path.sep)
    ) {
      return null;
    }
    fs.writeFileSync(htmlPath, params.html, { encoding: "utf8", mode: 0o600 });
    fs.writeFileSync(
      metaPath,
      JSON.stringify(
        {
          simulated: true,
          capturedAt: new Date().toISOString(),
          to: params.to,
          eventType: params.eventType,
          subject: params.subject,
          text: params.text,
        },
        null,
        2,
      ),
      { encoding: "utf8", mode: 0o600 },
    );
    console.info(`[email:local-capture] ${params.eventType} -> ${params.to} saved to data/dev-emails/${baseName}.html`);
    return `local-capture:${baseName}`;
  } catch (err) {
    console.error("[email:local-capture] failed to write preview file", err);
    return null;
  }
}

async function resolveLanguageForRecipient(email: string): Promise<Language> {
  if (!isCloudSqlConfigured() || process.env.VITEST) return "en";
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db
      .select({ preferredLanguage: profiles.preferredLanguage })
      .from(profiles)
      .where(eq(profiles.email, normalized))
      .limit(1);
    const lang = rows[0]?.preferredLanguage;
    if (lang === "am" || lang === "om" || lang === "en") return lang;
  } catch {
    /* default to English */
  }
  return "en";
}

async function recordEmailEvent(entry: {
  eventType: string;
  recipient: string;
  subject: string;
  status: EmailDeliveryStatus;
  provider: string;
  providerMessageId?: string | null;
  error?: string;
  metadata?: Record<string, unknown>;
}) {
  if (!isCloudSqlConfigured() || process.env.VITEST) return;
  const now = new Date().toISOString();
  try {
    await db.insert(emailEvents).values({
      id: crypto.randomUUID(),
      eventType: entry.eventType,
      recipient: entry.recipient.trim().toLowerCase(),
      subject: entry.subject,
      status: entry.status,
      provider: entry.provider,
      providerMessageId: entry.providerMessageId ?? null,
      error: entry.error ?? null,
      metadata: entry.metadata ?? {},
      createdAt: now,
      updatedAt: now,
    });
  } catch (err) {
    console.error("[email] failed to persist email_events record", err);
  }
}

export async function sendTransactionalEmail(params: {
  to: string;
  eventType: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}): Promise<EmailSendResult> {
  const recipient = params.to.trim().toLowerCase();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return { status: "failed", provider: "resend", error: "Invalid recipient email address." };
  }

  const cfg = getEmailConfig();
  if (!cfg.configured) {
    if (cfg.localCapture) {
      const captureId = captureLocalDevEmail({
        to: recipient,
        eventType: params.eventType,
        subject: params.subject,
        html: params.html,
        text: params.text,
      });
      await recordEmailEvent({
        eventType: params.eventType,
        recipient,
        subject: params.subject,
        status: "sent",
        provider: "local-capture",
        providerMessageId: captureId,
        metadata: { ...params.metadata, simulated: true },
      });
      return {
        status: "sent",
        provider: "local-capture",
        providerMessageId: captureId,
      };
    }

    const error = "Email provider not configured (RESEND_API_KEY and EMAIL_FROM are required).";
    await recordEmailEvent({
      eventType: params.eventType,
      recipient,
      subject: params.subject,
      status: "not_configured",
      provider: "none",
      error,
      metadata: params.metadata,
    });
    return { status: "not_configured", provider: "none", error };
  }

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
    };
    if (params.idempotencyKey) {
      headers["Idempotency-Key"] = params.idempotencyKey;
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers,
      body: JSON.stringify({
        from: cfg.from,
        to: [recipient],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    const payload = (await res.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
    };

    if (!res.ok) {
      const msg = payload.message || `Email provider returned HTTP ${res.status}`;
      const status: EmailDeliveryStatus = /suppressed|bounce|unsubscribed/i.test(msg)
        ? "suppressed"
        : "failed";
      await recordEmailEvent({
        eventType: params.eventType,
        recipient,
        subject: params.subject,
        status,
        provider: "resend",
        error: msg,
        metadata: params.metadata,
      });
      return { status, provider: "resend", error: msg };
    }

    const messageId = payload.id ?? null;
    await recordEmailEvent({
      eventType: params.eventType,
      recipient,
      subject: params.subject,
      status: "sent",
      provider: "resend",
      providerMessageId: messageId,
      metadata: params.metadata,
    });
    return { status: "sent", provider: "resend", providerMessageId: messageId };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Network error sending email.";
    await recordEmailEvent({
      eventType: params.eventType,
      recipient,
      subject: params.subject,
      status: "failed",
      provider: "resend",
      error,
      metadata: params.metadata,
    });
    return { status: "failed", provider: "resend", error };
  }
}

function wrapEmailLayout(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#0f1411;color:#f4f7f5;font-family:Arial,Helvetica,sans-serif;">
    <div style="max-width:560px;margin:0 auto;background:#171d19;border:1px solid #26312a;border-radius:16px;padding:28px;">
      <p style="margin:0 0 16px;font-size:13px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#1ed760;">Yosti Store</p>
      <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#ffffff;">${escapeHtml(title)}</h1>
      <div style="font-size:15px;line-height:1.6;color:#d0d8d3;">
        ${bodyHtml}
      </div>
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #26312a;font-size:12px;color:#8fa096;">
        Yosti Store Marketplace
      </p>
    </div>
  </body>
</html>`;
}

function buildMerchantEmailCopy(
  lang: Language,
  kind: "approved" | "rejected" | "suspended" | "reactivated",
  storeName: string,
  appUrl: string,
): LocalizedContent {
  const safeStore = escapeHtml(storeName);
  const dashUrl = `${appUrl}/merchant`;

  if (lang === "am") {
    const map: Record<typeof kind, { subject: string; lead: string; body: string }> = {
      approved: {
        subject: `Yosti Store: የነጋዴ መለያዎ (${storeName}) ጸድቋል`,
        lead: "መደብርዎ አሁን ክፍት ነው",
        body: `እንኳን ደስ አለዎት! <strong>${safeStore}</strong> በ Yosti Store ላይ ጸድቋል። አሁን ምርቶችን ማከል እና ትዕዛዞችን ማስተዳደር ይችላሉ።`,
      },
      rejected: {
        subject: `Yosti Store: የነጋዴ ማመልከቻዎ (${storeName}) ውድቅ ተደርጓል`,
        lead: "የነጋዴ ማመልከቻ ውሳኔ",
        body: `ለ <strong>${safeStore}</strong> ያቀረቡት የነጋዴ ማመልከቻ በዚህ ጊዜ አልጸደቀም። እንደ ደንበኛ መግዛትዎን መቀጠል ይችላሉ።`,
      },
      suspended: {
        subject: `Yosti Store: መደብርዎ (${storeName}) ታግዷል`,
        lead: "የመደብር መለያ ታግዷል",
        body: `የ <strong>${safeStore}</strong> መደብር በአስተዳዳሪው ታግዷል። ምርቶችዎ እስኪመለሱ ድረስ ለደንበኞች አይታዩም።`,
      },
      reactivated: {
        subject: `Yosti Store: መደብርዎ (${storeName}) እንደገና ነቅቷል`,
        lead: "መደብርዎ ተመልሷል",
        body: `የ <strong>${safeStore}</strong> መደብርዎ እንደገና ነቅቷል። ምርቶችዎ አሁን በ Yosti Store ላይ ይታያሉ።`,
      },
    };
    const item = map[kind];
    return {
      subject: item.subject,
      html: wrapEmailLayout(
        item.lead,
        `<p>${item.body}</p><p><a href="${escapeHtml(dashUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">Yosti Store</a></p>`,
      ),
      text: `${item.lead}\n\n${item.body.replace(/<[^>]+>/g, "")}\n\n${dashUrl}`,
    };
  }

  if (lang === "om") {
    const map: Record<typeof kind, { subject: string; lead: string; body: string }> = {
      approved: {
        subject: `Yosti Store: Herregni daldalaa keessan (${storeName}) mirkanaa'era`,
        lead: "Suuqii keessan amma banaadha",
        body: `Baga gammaddan! <strong>${safeStore}</strong> Yosti Store irratti mirkanaa'era. Amma oomisha dabaluu fi ajaja bulchuu dandeessu.`,
      },
      rejected: {
        subject: `Yosti Store: Iyyannoon daldalaa keessan (${storeName}) hin mirkanoofne`,
        lead: "Murtii iyyannoo daldalaa",
        body: `Iyyannoon daldalaa <strong>${safeStore}</strong> yeroo ammaa hin mirkanoofne. Akka maamilaatti bitachuu itti fufuu dandeessu.`,
      },
      suspended: {
        subject: `Yosti Store: Suuqiin keessan (${storeName}) dhorkameera`,
        lead: "Herregni suuqii dhorkameera",
        body: `Suuqiin keessan <strong>${safeStore}</strong> bulchaadhaan dhorkameera. Hangam deebi'ee banamutti oomishoonni keessan hin mul'atan.`,
      },
      reactivated: {
        subject: `Yosti Store: Suuqiin keessan (${storeName}) deebi'ee banameera`,
        lead: "Suuqiin keessan deebi'eera",
        body: `Suuqiin keessan <strong>${safeStore}</strong> amma deebi'ee banameera. Oomishoonni keessan Yosti Store irratti ni mul'atu.`,
      },
    };
    const item = map[kind];
    return {
      subject: item.subject,
      html: wrapEmailLayout(
        item.lead,
        `<p>${item.body}</p><p><a href="${escapeHtml(dashUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">Yosti Store</a></p>`,
      ),
      text: `${item.lead}\n\n${item.body.replace(/<[^>]+>/g, "")}\n\n${dashUrl}`,
    };
  }

  const map: Record<typeof kind, { subject: string; lead: string; body: string }> = {
    approved: {
      subject: `Yosti Store: Your merchant application (${storeName}) is approved`,
      lead: "Your store is now approved",
      body: `Congratulations! <strong>${safeStore}</strong> has been approved on Yosti Store. You can now add products and manage customer orders.`,
    },
    rejected: {
      subject: `Yosti Store: Update on your merchant application (${storeName})`,
      lead: "Merchant application not approved",
      body: `Your merchant application for <strong>${safeStore}</strong> was not approved at this time. You can continue shopping as a customer.`,
    },
    suspended: {
      subject: `Yosti Store: Your store (${storeName}) has been suspended`,
      lead: "Merchant store suspended",
      body: `Your store <strong>${safeStore}</strong> has been suspended by an administrator. Your products are hidden until your account is reactivated.`,
    },
    reactivated: {
      subject: `Yosti Store: Your store (${storeName}) is active again`,
      lead: "Merchant store reactivated",
      body: `Good news — your store <strong>${safeStore}</strong> is active again and visible on Yosti Store.`,
    },
  };
  const item = map[kind];
  return {
    subject: item.subject,
    html: wrapEmailLayout(
      item.lead,
      `<p>${item.body}</p><p><a href="${escapeHtml(dashUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">Open Merchant Dashboard</a></p>`,
    ),
    text: `${item.lead}\n\n${item.body.replace(/<[^>]+>/g, "")}\n\n${dashUrl}`,
  };
}

export async function sendMerchantStatusEmail(note: {
  id: string;
  recipient: string;
  kind: string;
  merchant_id: string;
}): Promise<EmailSendResult> {
  const kind = (
    note.kind === "approved" ||
    note.kind === "rejected" ||
    note.kind === "suspended" ||
    note.kind === "reactivated"
      ? note.kind
      : "approved"
  ) as "approved" | "rejected" | "suspended" | "reactivated";

  let storeName = "Yosti Store Merchant";
  if (isCloudSqlConfigured() && !process.env.VITEST) {
    try {
      const s = await db
        .select({ name: stores.name })
        .from(stores)
        .where(eq(stores.merchantId, note.merchant_id))
        .limit(1);
      if (s[0]?.name) storeName = s[0].name;
    } catch {
      /* fallback storeName */
    }
  }

  const lang = await resolveLanguageForRecipient(note.recipient);
  const { appUrl } = getEmailConfig();
  const content = buildMerchantEmailCopy(lang, kind, storeName, appUrl);
  return sendTransactionalEmail({
    to: note.recipient,
    eventType: `merchant.${kind}`,
    subject: content.subject,
    html: content.html,
    text: content.text,
    idempotencyKey: `merchant-note:${note.id}`,
    metadata: { merchantId: note.merchant_id, notificationId: note.id, kind },
  });
}

export async function sendPasswordResetEmail(params: {
  email: string;
  resetPath: string;
  origin?: string;
}): Promise<EmailSendResult> {
  const lang = await resolveLanguageForRecipient(params.email);
  const baseUrl = (params.origin || getEmailConfig().appUrl).replace(/\/+$/, "");
  const resetUrl = params.resetPath.startsWith("http")
    ? params.resetPath
    : `${baseUrl}${params.resetPath}`;

  const copy: Record<Language, { subject: string; title: string; body: string; cta: string }> = {
    en: {
      subject: "Reset your Yosti Store password",
      title: "Password reset request",
      body: "Use the button below to set a new password for your Yosti Store account. This link expires in 15 minutes and can only be used once.",
      cta: "Reset Password",
    },
    am: {
      subject: "የ Yosti Store የይለፍ ቃልዎን ይቀይሩ",
      title: "የይለፍ ቃል መቀየሪያ ጥያቄ",
      body: "ለ Yosti Store መለያዎ አዲስ የይለፍ ቃል ለማስቀመጥ ከታች ያለውን ቁልፍ ይጠቀሙ። ይህ ሊንክ በ15 ደቂቃ ውስጥ ያልቃል።",
      cta: "የይለፍ ቃል ቀይር",
    },
    om: {
      subject: "Jecha iccitii Yosti Store keessan jijjiiraa",
      title: "Gaaffii jijjiirraa jecha iccitii",
      body: "Herrega Yosti Store keessaniif jecha iccitii haaraa kaa'uuf qabduu armaan gadii tuqaa. Geessituun kun daqiiqaa 15 keessatti ni dhuma.",
      cta: "Jecha Iccitii Jijjiiri",
    },
  };
  const c = copy[lang];
  return sendTransactionalEmail({
    to: params.email,
    eventType: "auth.password_reset",
    subject: c.subject,
    html: wrapEmailLayout(
      c.title,
      `<p>${escapeHtml(c.body)}</p><p><a href="${escapeHtml(resetUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">${escapeHtml(c.cta)}</a></p>`,
    ),
    text: `${c.title}\n\n${c.body}\n\n${resetUrl}`,
  });
}

export async function sendPasswordChangedEmail(params: {
  email: string;
}): Promise<EmailSendResult> {
  const lang = await resolveLanguageForRecipient(params.email);
  const { appUrl } = getEmailConfig();
  const loginUrl = `${appUrl}/auth`;

  const copy: Record<Language, { subject: string; title: string; body: string; cta: string }> = {
    en: {
      subject: "Your Yosti Store password was updated",
      title: "Password changed",
      body: "This is a confirmation that your Yosti Store account password was updated. If you did not make this change, reset your password immediately or contact support.",
      cta: "Open Yosti Store",
    },
    am: {
      subject: "የ Yosti Store የይለፍ ቃልዎ ተቀይሯል",
      title: "የይለፍ ቃል ተቀይሯል",
      body: "የ Yosti Store መለያዎ የይለፍ ቃል በተሳካ ሁኔታ መቀየሩን እናረጋግጣለን። ይህን ለውጥ እርስዎ ካላደረጉት ወዲያውኑ የይለፍ ቃልዎን ይቀይሩ።",
      cta: "Yosti Store ን ይክፈቱ",
    },
    om: {
      subject: "Jechi iccitii Yosti Store keessan jijjiirameera",
      title: "Jechi iccitii jijjiirameera",
      body: "Jechi iccitii herrega Yosti Store keessanii akka jijjiirame mirkaneessina. Jijjiirama kana isin yoo hin goone ta'e hatattamaan jecha iccitii keessan jijjiiraa.",
      cta: "Yosti Store Bani",
    },
  };
  const c = copy[lang];
  return sendTransactionalEmail({
    to: params.email,
    eventType: "auth.password_changed",
    subject: c.subject,
    html: wrapEmailLayout(
      c.title,
      `<p>${escapeHtml(c.body)}</p><p><a href="${escapeHtml(loginUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">${escapeHtml(c.cta)}</a></p>`,
    ),
    text: `${c.title}\n\n${c.body}\n\n${loginUrl}`,
  });
}

export async function sendRegistrationConfirmationEmail(params: {
  email: string;
  name: string;
  confirmPath: string;
  origin?: string;
}): Promise<EmailSendResult> {
  const lang = await resolveLanguageForRecipient(params.email);
  const baseUrl = (params.origin || getEmailConfig().appUrl).replace(/\/+$/, "");
  const confirmUrl = params.confirmPath.startsWith("http")
    ? params.confirmPath
    : `${baseUrl}${params.confirmPath}`;

  const copy: Record<Language, { subject: string; title: string; body: string; cta: string }> = {
    en: {
      subject: "Confirm your Yosti Store email address",
      title: "Confirm your account",
      body: `Hello ${params.name || "there"}, please confirm your email address to activate your Yosti Store account.`,
      cta: "Confirm Email",
    },
    am: {
      subject: "የ Yosti Store ኢሜልዎን ያረጋግጡ",
      title: "መለያዎን ያረጋግጡ",
      body: `ሰላም ${params.name || ""}፣ የ Yosti Store መለያዎን ለማንቃት እባክዎ ኢሜልዎን ያረጋግጡ።`,
      cta: "ኢሜል አረጋግጥ",
    },
    om: {
      subject: "Imeelii keessan Yosti Store mirkaneessaa",
      title: "Herrega keessan mirkaneessaa",
      body: `Akkam ${params.name || ""} — herrega keessan Yosti Store hojiirra oolchuuf imeelii keessan mirkaneessaa.`,
      cta: "Imeelii Mirkaneessi",
    },
  };
  const c = copy[lang];
  return sendTransactionalEmail({
    to: params.email,
    eventType: "auth.email_confirmation",
    subject: c.subject,
    html: wrapEmailLayout(
      c.title,
      `<p>${escapeHtml(c.body)}</p><p><a href="${escapeHtml(confirmUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">${escapeHtml(c.cta)}</a></p>`,
    ),
    text: `${c.title}\n\n${c.body}\n\n${confirmUrl}`,
  });
}

export async function sendOrderNotificationEmail(params: {
  orderId: string;
  recipient: string;
  customerName: string;
  status: string;
  total: number;
}): Promise<EmailSendResult> {
  const lang = await resolveLanguageForRecipient(params.recipient);
  const { appUrl } = getEmailConfig();
  const orderUrl = `${appUrl}/orders/${encodeURIComponent(params.orderId)}`;
  const copy: Record<Language, { subject: string; title: string; body: string; cta: string }> = {
    en: {
      subject: `Yosti Store Order ${params.orderId} — ${params.status}`,
      title: `Order ${params.orderId} update`,
      body: `Hello ${params.customerName}, your order ${params.orderId} (total ETB ${params.total.toLocaleString("en-US")}) is now marked as: ${params.status}.`,
      cta: "View Order",
    },
    am: {
      subject: `Yosti Store ትዕዛዝ ${params.orderId} — ${params.status}`,
      title: `የትዕዛዝ ${params.orderId} ሁኔታ`,
      body: `ሰላም ${params.customerName}፣ የትዕዛዝ ቁጥር ${params.orderId} (ጠቅላላ ETB ${params.total.toLocaleString("en-US")}) ሁኔታው "${params.status}" ሆኗል።`,
      cta: "ትዕዛዝ ይመልከቱ",
    },
    om: {
      subject: `Yosti Store Ajaja ${params.orderId} — ${params.status}`,
      title: `Haala ajaja ${params.orderId}`,
      body: `Akkam ${params.customerName}, ajajni keessan ${params.orderId} (walumaa galatti ETB ${params.total.toLocaleString("en-US")}) amma haala "${params.status}" irra jira.`,
      cta: "Ajaja Ilaali",
    },
  };
  const c = copy[lang];
  return sendTransactionalEmail({
    to: params.recipient,
    eventType: `order.${params.status}`,
    subject: c.subject,
    html: wrapEmailLayout(
      c.title,
      `<p>${escapeHtml(c.body)}</p><p><a href="${escapeHtml(orderUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">${escapeHtml(c.cta)}</a></p>`,
    ),
    text: `${c.title}\n\n${c.body}\n\n${orderUrl}`,
    metadata: { orderId: params.orderId, status: params.status },
  });
}

export async function sendAdminProductSubmissionEmail(params: {
  recipient: string;
  merchantName: string;
  productName: string;
  productId: string;
  submittedAt: string;
  origin?: string;
}): Promise<EmailSendResult> {
  const baseUrl = (params.origin || getEmailConfig().appUrl).replace(/\/+$/, "");
  const reviewUrl = `${baseUrl}/admin/products`;
  const subject = `Yosti Store: New product awaiting approval — ${params.productName}`;
  const submittedLabel = new Date(params.submittedAt).toUTCString();
  const bodyText = `Merchant "${params.merchantName}" submitted a new product "${params.productName}" on ${submittedLabel} for admin review.`;
  return sendTransactionalEmail({
    to: params.recipient,
    eventType: "product.submitted_for_approval",
    subject,
    html: wrapEmailLayout(
      "Product pending approval",
      `<p><strong>${escapeHtml(params.merchantName)}</strong> submitted <strong>${escapeHtml(params.productName)}</strong> on ${escapeHtml(submittedLabel)}.</p><p><a href="${escapeHtml(reviewUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">Review Pending Products</a></p>`,
    ),
    text: `${bodyText}\n\n${reviewUrl}`,
    idempotencyKey: `prod-sub-admin:${params.productId}:${params.recipient}:${params.submittedAt}`,
    metadata: { productId: params.productId, merchantName: params.merchantName },
  });
}

export async function sendProductApprovalDecisionEmail(params: {
  recipient: string;
  merchantName: string;
  productName: string;
  productId: string;
  decision: "approved" | "rejected";
  note?: string | null;
}): Promise<EmailSendResult> {
  const lang = await resolveLanguageForRecipient(params.recipient);
  const { appUrl } = getEmailConfig();
  const url = `${appUrl}/merchant/products`;
  const noteBlock = params.note ? `<p>Admin note: ${escapeHtml(params.note)}</p>` : "";
  const copy: Record<Language, { subject: string; title: string; body: string; cta: string }> = {
    en: {
      subject:
        params.decision === "approved"
          ? `Yosti Store: "${params.productName}" is now approved`
          : `Yosti Store: "${params.productName}" requires changes`,
      title: params.decision === "approved" ? "Product approved" : "Product not approved",
      body:
        params.decision === "approved"
          ? `Your product "${params.productName}" has been approved and is now live in Yosti Store.`
          : `Your product "${params.productName}" was not approved during admin review.`,
      cta: "View My Products",
    },
    am: {
      subject:
        params.decision === "approved"
          ? `Yosti Store: "${params.productName}" ጸድቋል`
          : `Yosti Store: "${params.productName}" አልጸደቀም`,
      title: params.decision === "approved" ? "ምርት ጸድቋል" : "ምርት አልጸደቀም",
      body:
        params.decision === "approved"
          ? `ምርትዎ "${params.productName}" ጸድቆ አሁን በ Yosti Store ውስጥ ለደንበኞች ታይቷል።`
          : `ምርትዎ "${params.productName}" በአስተዳዳሪ ግምገማ አልጸደቀም።`,
      cta: "ምርቶቼን ይመልከቱ",
    },
    om: {
      subject:
        params.decision === "approved"
          ? `Yosti Store: "${params.productName}" mirkanaa'era`
          : `Yosti Store: "${params.productName}" hin mirkanoofne`,
      title: params.decision === "approved" ? "Oomishni mirkanaa'era" : "Oomishni hin mirkanoofne",
      body:
        params.decision === "approved"
          ? `Oomishni keessan "${params.productName}" mirkanaa'ee amma Yosti Store irratti mul'ata.`
          : `Oomishni keessan "${params.productName}" gamaaggama bulchaatiin hin mirkanoofne.`,
      cta: "Oomisha Koo Ilaali",
    },
  };
  const c = copy[lang];
  return sendTransactionalEmail({
    to: params.recipient,
    eventType: `product.${params.decision}`,
    subject: c.subject,
    html: wrapEmailLayout(
      c.title,
      `<p>${escapeHtml(c.body)}</p>${noteBlock}<p><a href="${escapeHtml(url)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">${escapeHtml(c.cta)}</a></p>`,
    ),
    text: `${c.title}\n\n${c.body}${params.note ? `\n\nNote: ${params.note}` : ""}\n\n${url}`,
    metadata: { productId: params.productId, decision: params.decision },
  });
}

export async function sendCustomerNewProductEmail(params: {
  recipient: string;
  customerName: string;
  merchantName: string;
  productName: string;
  productId: string;
  price: number;
}): Promise<EmailSendResult> {
  const lang = await resolveLanguageForRecipient(params.recipient);
  const { appUrl } = getEmailConfig();
  const productUrl = `${appUrl}/product/${encodeURIComponent(params.productId)}`;
  const copy: Record<Language, { subject: string; title: string; body: string; cta: string }> = {
    en: {
      subject: `New arrival from ${params.merchantName}: ${params.productName}`,
      title: "New product published on Yosti Store",
      body: `Hi ${params.customerName || "there"}, ${params.merchantName} just published "${params.productName}" for ETB ${params.price.toLocaleString("en-US")}.`,
      cta: "View Product",
    },
    am: {
      subject: `አዲስ ምርት ከ ${params.merchantName}: ${params.productName}`,
      title: "አዲስ ምርት በ Yosti Store ላይ ታትሟል",
      body: `ሰላም ${params.customerName || ""}፣ ${params.merchantName} "${params.productName}" በ ETB ${params.price.toLocaleString("en-US")} አዲስ አውጥቷል።`,
      cta: "ምርቱን ይመልከቱ",
    },
    om: {
      subject: `Oomisha haaraa ${params.merchantName} irraa: ${params.productName}`,
      title: "Oomishni haaraan Yosti Store irratti maxxanfameera",
      body: `Akkam ${params.customerName || ""} — ${params.merchantName} "${params.productName}" gatii ETB ${params.price.toLocaleString("en-US")}n dhiheesseera.`,
      cta: "Oomisha Ilaali",
    },
  };
  const c = copy[lang];
  return sendTransactionalEmail({
    to: params.recipient,
    eventType: "product.customer_published",
    subject: c.subject,
    html: wrapEmailLayout(
      c.title,
      `<p>${escapeHtml(c.body)}</p><p><a href="${escapeHtml(productUrl)}" style="display:inline-block;margin-top:12px;padding:10px 20px;background:#1ed760;color:#07140b;text-decoration:none;border-radius:999px;font-weight:700;">${escapeHtml(c.cta)}</a></p>`,
    ),
    text: `${c.title}\n\n${c.body}\n\n${productUrl}`,
    idempotencyKey: `cust-prod-pub:${params.productId}:${params.recipient}`,
    metadata: { productId: params.productId, merchantName: params.merchantName },
  });
}
