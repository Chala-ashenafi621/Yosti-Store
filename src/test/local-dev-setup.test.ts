import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { getPgPort, getPgSslConfig } from "@/db/index.ts";
import { sendTransactionalEmail } from "@/lib/emailService.server";

describe("Local Ubuntu development readiness", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("parses SQL_PORT and SQL_SSL safely with local-friendly defaults", () => {
    delete process.env.SQL_PORT;
    delete process.env.SQL_SSL;
    expect(getPgPort()).toBe(5432);
    expect(getPgSslConfig()).toBe(false);

    process.env.SQL_PORT = "5433";
    process.env.SQL_SSL = "require";
    expect(getPgPort()).toBe(5433);
    expect(getPgSslConfig()).toEqual({ rejectUnauthorized: true });
  });

  it("captures transactional emails locally when LOCAL_EMAIL_CAPTURE=true in non-production, and blocks capture in production", async () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    delete process.env.VITEST;
    process.env.NODE_ENV = "development";
    process.env.LOCAL_EMAIL_CAPTURE = "true";

    const res = await sendTransactionalEmail({
      to: "local-dev@example.test",
      eventType: "auth.password_reset",
      subject: "Local Dev Reset Test",
      html: "<p>Reset link</p>",
      text: "Reset link",
    });

    expect(res.status).toBe("sent");
    expect(res.provider).toBe("local-capture");
    expect(res.providerMessageId).toMatch(/^local-capture:/);

    const baseName = String(res.providerMessageId).replace(/^local-capture:/, "");
    const htmlPath = path.resolve(process.cwd(), "data", "dev-emails", `${baseName}.html`);
    const metaPath = path.resolve(process.cwd(), "data", "dev-emails", `${baseName}.json`);
    try {
      expect(fs.existsSync(htmlPath)).toBe(true);
      expect(fs.existsSync(metaPath)).toBe(true);
    } finally {
      if (fs.existsSync(htmlPath)) fs.unlinkSync(htmlPath);
      if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath);
    }

    process.env.NODE_ENV = "production";
    const prodRes = await sendTransactionalEmail({
      to: "local-dev@example.test",
      eventType: "auth.password_reset",
      subject: "Prod Reset Test",
      html: "<p>Reset link</p>",
      text: "Reset link",
    });
    expect(prodRes.status).toBe("not_configured");
    expect(prodRes.provider).toBe("none");
  });

  it("includes standard PostgreSQL Drizzle migration SQL without Supabase-only roles", () => {
    const sqlPath = path.resolve(process.cwd(), "drizzle", "pg", "0000_initial_yosti_schema.sql");
    expect(fs.existsSync(sqlPath)).toBe(true);
    const sqlText = fs.readFileSync(sqlPath, "utf8");
    for (const table of [
      '"users"',
      '"products"',
      '"orders"',
      '"conversations"',
      '"messages"',
      '"notifications"',
    ]) {
      expect(sqlText).toContain(table);
    }
    expect(sqlText).not.toContain("auth.users");
    expect(sqlText).not.toContain("service_role");
  });

  it("excludes .env secrets and dev artifacts in .gitignore and documents variables in .env.example", () => {
    const gitignore = fs.readFileSync(path.resolve(process.cwd(), ".gitignore"), "utf8");
    expect(gitignore).toContain(".env\n");
    expect(gitignore).toContain("!.env.example");
    expect(gitignore).toContain("data/dev-emails/");

    const envExample = fs.readFileSync(path.resolve(process.cwd(), ".env.example"), "utf8");
    for (const key of [
      "SQL_HOST=",
      "SQL_PORT=",
      "SQL_USER=",
      "SQL_PASSWORD=",
      "SQL_DB_NAME=",
      "SESSION_SECRET=",
      "LOCAL_EMAIL_CAPTURE=",
      "RESEND_API_KEY=",
      "EMAIL_FROM=",
      "APP_PUBLIC_URL=",
    ]) {
      expect(envExample).toContain(key);
    }
  });
});
