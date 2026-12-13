const REQUIRED_DATABASE_SETTINGS = ["SQL_HOST", "SQL_USER", "SQL_PASSWORD", "SQL_DB_NAME"] as const;

export function getProductionConfigIssues(env: NodeJS.ProcessEnv = process.env): string[] {
  const issues: string[] = REQUIRED_DATABASE_SETTINGS.filter((name) => !env[name]?.trim());

  if ((env.SESSION_SECRET?.trim().length ?? 0) < 32) {
    issues.push("SESSION_SECRET (at least 32 characters)");
  }
  if ((env.ADMIN_RECOVERY_SECRET?.trim().length ?? 0) < 32) {
    issues.push("ADMIN_RECOVERY_SECRET (at least 32 characters)");
  }

  const publicUrl = env.APP_PUBLIC_URL?.trim();
  try {
    if (!publicUrl || new URL(publicUrl).protocol !== "https:") {
      issues.push("APP_PUBLIC_URL (HTTPS URL)");
    }
  } catch {
    issues.push("APP_PUBLIC_URL (HTTPS URL)");
  }

  const ssl = env.SQL_SSL?.trim().toLowerCase();
  if (ssl !== "true" && ssl !== "1" && ssl !== "require") {
    issues.push("SQL_SSL (TLS required)");
  }
  if (env.SQL_SSL_REJECT_UNAUTHORIZED?.trim().toLowerCase() === "false") {
    issues.push("SQL_SSL_REJECT_UNAUTHORIZED (certificate verification required)");
  }

  return issues;
}
