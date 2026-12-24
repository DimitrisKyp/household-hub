// Tables required by Better Auth (user accounts, sessions, logins, verification tokens).
// Field names (the JS keys) must match what Better Auth expects; column names are snake_case.
// Better Auth generates string ids, so these tables use `text` primary keys.
import { boolean, index, integer, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  // App-specific profile field (registered in Better Auth as an additional field).
  jobTitle: text("job_title"),
  ...timestamps,
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ...timestamps,
  },
  t => [index("session_user_id_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    // Hashed password for email/password sign-in (never plain text).
    password: text("password"),
    ...timestamps,
  },
  t => [index("account_user_id_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  t => [index("verification_identifier_idx").on(t.identifier)],
);

/**
 * Attempts counted for the limits in lib/throttle.ts, by lib/services/rate-limits.ts (not a Better Auth table). The key is a keyed
 * hash, so no email or IP address is stored. The daily job deletes rows whose window has ended.
 */
export const rateLimit = pgTable(
  "rate_limit",
  {
    key: varchar("key", { length: 64 }).primaryKey(),
    count: integer("count").notNull(),
    resetAt: timestamp("reset_at", { withTimezone: true }).notNull(),
  },
  t => [index("rate_limit_reset_at_idx").on(t.resetAt)],
);

export type User = typeof user.$inferSelect;
