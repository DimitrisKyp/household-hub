// Per-user settings that don't belong in Better Auth's own `user` table.
import { check, customType, pgTable, text, timestamp, varchar } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { Locale } from "../../i18n/config";
import { user } from "./auth";

export const THEMES = ["system", "dark", "light"] as const;
export type Theme = (typeof THEMES)[number];

export const userPreference = pgTable(
  "user_preference",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    // "system" follows the device; the theme is also kept in a cookie so every page renders in it.
    // $type: the check constraints below guarantee these values, so queries get the narrow types.
    theme: varchar("theme", { length: 10 }).$type<Theme>().notNull().default("system"),
    // The UI language ("en", "el"); null follows the browser. Also kept in a cookie.
    locale: varchar("locale", { length: 5 }).$type<Locale>(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  t => [
    check("user_preference_theme_chk", sql`${t.theme} in ('system', 'dark', 'light')`),
    check("user_preference_locale_chk", sql`${t.locale} in ('en', 'el')`),
  ],
);

export type UserPreference = typeof userPreference.$inferSelect;

/** PostgreSQL bytea (binary) as a Node Buffer. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

export const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];

/**
 * A profile photo someone uploaded (Account page), shown instead of their Google picture or
 * initials. Small (resized in the browser to 256×256, at most 200 KB), so it lives in the database
 * rather than in a file store; /api/avatar/[userId] serves it to the people in their household.
 */
export const userAvatar = pgTable(
  "user_avatar",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    contentType: varchar("content_type", { length: 20 }).$type<AvatarType>().notNull(),
    data: bytea("data").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  t => [check("user_avatar_type_chk", sql`${t.contentType} in ('image/jpeg', 'image/png', 'image/webp')`)],
);
