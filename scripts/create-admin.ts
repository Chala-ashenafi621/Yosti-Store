import crypto from "node:crypto";
import readline from "node:readline";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createPool, db, isCloudSqlConfigured } from "@/db/index.ts";
import { ensurePgSeeded, hashPassword } from "@/db/pgStore.server.ts";
import { profiles, sessions, userRoles, users } from "@/db/schema.ts";
import { passwordSchema } from "@/services/authRules.ts";

try {
  process.loadEnvFile?.();
} catch {
  // Ignore when .env does not exist.
}

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

function promptVisible(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return promptVisible(question);
  }
  return new Promise((resolve) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    const onData = (ch: string) => {
      if (ch === "\n" || ch === "\r" || ch === "\u0004") {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(value);
      } else if (ch === "\u0003") {
        stdin.setRawMode(Boolean(wasRaw));
        process.stdout.write("\n");
        process.exit(130);
      } else if (ch === "\u007f" || ch === "\b") {
        if (value.length > 0) value = value.slice(0, -1);
      } else {
        value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  if (!isCloudSqlConfigured()) {
    console.error(
      "PostgreSQL environment variables are not configured. Copy .env.example to .env and set SQL_HOST, SQL_USER, SQL_PASSWORD, and SQL_DB_NAME.",
    );
    process.exit(1);
  }

  const pool = createPool();
  try {
    const check = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'users'
      ) AS exists`,
    );
    if (!check.rows[0]?.exists) {
      console.error('Database tables do not exist yet. Run "npm run db:migrate" first.');
      process.exit(1);
    }

    await ensurePgSeeded();

    const rawEmail =
      parseArg("--email") ||
      process.env.ADMIN_INIT_EMAIL ||
      (await promptVisible("Admin email address: "));
    const emailParsed = z
      .string()
      .trim()
      .email("Enter a valid email address.")
      .max(255)
      .safeParse(rawEmail);
    if (!emailParsed.success) {
      console.error(emailParsed.error.issues[0]?.message ?? "Invalid email.");
      process.exit(1);
    }
    const email = emailParsed.data.toLowerCase();

    let displayName =
      parseArg("--name") ||
      process.env.ADMIN_INIT_NAME ||
      (process.stdin.isTTY ? await promptVisible("Admin display name (optional): ") : "");
    if (!displayName) {
      displayName = email.split("@")[0] || "Local Admin";
    }

    const rawPassword =
      process.env.ADMIN_INIT_PASSWORD ||
      (await promptHidden("Admin password (min 8 chars, upper+lower+number): "));
    const pwParsed = passwordSchema.safeParse(rawPassword);
    if (!pwParsed.success) {
      console.error(pwParsed.error.issues[0]?.message ?? "Password does not meet complexity rules.");
      process.exit(1);
    }

    if (!process.env.ADMIN_INIT_PASSWORD && process.stdin.isTTY) {
      const confirm = await promptHidden("Confirm password: ");
      if (confirm !== rawPassword) {
        console.error("Passwords did not match.");
        process.exit(1);
      }
    }

    const passwordHash = await hashPassword(pwParsed.data);
    const now = new Date().toISOString();

    await db.transaction(async (tx) => {
      const existing = await tx
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1);

      let userId: string;
      if (existing[0]) {
        userId = existing[0].id;
        await tx
          .update(users)
          .set({
            passwordHash,
            emailVerified: true,
            accountStatus: "active",
            suspendedUntil: null,
            banReason: null,
          })
          .where(eq(users.id, userId));
        await tx.delete(sessions).where(eq(sessions.userId, userId));
      } else {
        userId = crypto.randomUUID();
        await tx.insert(users).values({
          id: userId,
          email,
          passwordHash,
          displayName,
          emailVerified: true,
          accountStatus: "active",
          createdAt: now,
        });
        await tx.insert(profiles).values({
          id: userId,
          displayName,
          email,
          createdAt: now,
          preferences: {},
          preferredLanguage: "en",
        });
      }

      const existingAdminRole = await tx
        .select({ id: userRoles.id })
        .from(userRoles)
        .where(and(eq(userRoles.userId, userId), eq(userRoles.role, "admin")))
        .limit(1);

      if (!existingAdminRole[0]) {
        await tx.insert(userRoles).values({
          id: crypto.randomUUID(),
          userId,
          role: "admin",
        });
      }
    });

    console.log(`Local administrator account ready for ${email}.`);
    console.log("Log in at http://localhost:3000/auth using the password you just set.");
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Failed to configure local admin:", err instanceof Error ? err.message : err);
  process.exit(1);
});
