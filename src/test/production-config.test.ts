import { describe, expect, it } from "vitest";
import { getProductionConfigIssues } from "@/lib/productionConfig.server";

const validProductionEnv: NodeJS.ProcessEnv = {
  SQL_HOST: "db.example.test",
  SQL_USER: "yosti_app",
  SQL_PASSWORD: "placeholder-only",
  SQL_DB_NAME: "yosti",
  SESSION_SECRET: "a".repeat(64),
  ADMIN_RECOVERY_SECRET: "b".repeat(64),
  APP_PUBLIC_URL: "https://store.example.test",
  SQL_SSL: "true",
};

describe("production deployment configuration", () => {
  it("accepts persistent, HTTPS-only PostgreSQL configuration with strong secrets", () => {
    expect(getProductionConfigIssues(validProductionEnv)).toEqual([]);
  });

  it("rejects local persistence, weak recovery secrets, non-HTTPS URLs, and unverified TLS", () => {
    const issues = getProductionConfigIssues({
      ...validProductionEnv,
      SQL_HOST: "",
      SESSION_SECRET: "short",
      ADMIN_RECOVERY_SECRET: "",
      APP_PUBLIC_URL: "http://localhost:3000",
      SQL_SSL: "false",
      SQL_SSL_REJECT_UNAUTHORIZED: "false",
    });

    expect(issues).toEqual(
      expect.arrayContaining([
        "SQL_HOST",
        "SESSION_SECRET (at least 32 characters)",
        "ADMIN_RECOVERY_SECRET (at least 32 characters)",
        "APP_PUBLIC_URL (HTTPS URL)",
        "SQL_SSL (TLS required)",
        "SQL_SSL_REJECT_UNAUTHORIZED (certificate verification required)",
      ]),
    );
  });
});
