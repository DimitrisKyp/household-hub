// Household finance tables. Every finance row belongs to exactly one household,
// and access is decided by the user's role in `household_member`.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { user } from "./auth";

// ── Shared helpers ───────────────────────────────────────────────────────────

const id = () => uuid("id").primaryKey().defaultRandom();

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// Money is stored as exact numeric(12,2) and read back as a JS number.
const money = (name: string) => numeric(name, { precision: 12, scale: 2, mode: "number" });

const householdId = () =>
  uuid("household_id")
    .notNull()
    .references(() => household.id, { onDelete: "cascade" });

// ── Enums ────────────────────────────────────────────────────────────────────

// owner: the main account holder (exactly one per household) — manages members and settings.
// editor: invited member who can create and edit finance data.
// viewer: read-only access.
export const memberRole = pgEnum("member_role", ["owner", "editor", "viewer"]);
export const recurringType = pgEnum("recurring_type", ["income", "expense"]);
export const frequency = pgEnum("frequency", ["weekly", "monthly", "yearly"]);
export const goalStatus = pgEnum("goal_status", ["active", "paused", "completed", "cancelled"]);
// What a task is about, for the filters on the Reminders page.
export const taskKind = pgEnum("task_kind", [
  "vehicle",
  "documents",
  "subscriptions",
  "warranties",
  "bills",
  "returns",
  "prescriptions",
  "free_trials",
  "other",
]);
// How often a task comes back once it's done (null = just once).
export const taskRepeat = pgEnum("task_repeat", ["daily", "weekly", "monthly", "yearly"]);

// ── Households and membership ────────────────────────────────────────────────

export const household = pgTable("household", {
  id: id(),
  name: varchar("name", { length: 100 }).notNull(),
  currency: varchar("currency", { length: 3 }).notNull().default("EUR"),
  timezone: varchar("timezone", { length: 64 }).notNull().default("Europe/Athens"),
  ...timestamps,
});

export const householdMember = pgTable(
  "household_member",
  {
    id: id(),
    householdId: householdId(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("editor"),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  t => [
    uniqueIndex("household_member_household_user_uq").on(t.householdId, t.userId),
    index("household_member_user_idx").on(t.userId),
    // The database itself guarantees a household can never have two owners.
    uniqueIndex("household_member_one_owner_uq")
      .on(t.householdId)
      .where(sql`${t.role} = 'owner'`),
  ],
);

export const invite = pgTable(
  "invite",
  {
    id: id(),
    householdId: householdId(),
    email: varchar("email", { length: 255 }).notNull(),
    role: memberRole("role").notNull().default("editor"),
    // Only a hash of the invite token is stored; the raw token lives in the emailed link.
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: text("invited_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedByUserId: text("accepted_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ...timestamps,
  },
  t => [
    // Invites can never grant ownership.
    check("invite_role_not_owner_chk", sql`${t.role} <> 'owner'`),
    // At most one open invite per email per household.
    uniqueIndex("invite_open_email_uq")
      .on(t.householdId, sql`lower(${t.email})`)
      .where(sql`${t.acceptedAt} is null and ${t.revokedAt} is null`),
  ],
);

// ── Budgeting ────────────────────────────────────────────────────────────────

// One category list shared by day-to-day expenses, recurring bills and budgets.
export const category = pgTable(
  "category",
  {
    id: id(),
    householdId: householdId(),
    name: varchar("name", { length: 50 }).notNull(),
    // Planned spending per month for this category; null = no budget set.
    monthlyLimit: money("monthly_limit"),
    isArchived: boolean("is_archived").notNull().default(false),
    ...timestamps,
  },
  t => [
    uniqueIndex("category_household_name_uq").on(t.householdId, sql`lower(${t.name})`),
    check("category_monthly_limit_chk", sql`${t.monthlyLimit} is null or ${t.monthlyLimit} >= 0`),
  ],
);

export const expense = pgTable(
  "expense",
  {
    id: id(),
    householdId: householdId(),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => category.id, { onDelete: "restrict" }),
    title: varchar("title", { length: 120 }).notNull(),
    notes: text("notes"),
    amount: money("amount").notNull(),
    spentOn: date("spent_on").notNull(),
    paidByUserId: text("paid_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Set for expenses imported from a bank statement: a fingerprint of the bank's transaction
     *  (lib/statement-import.ts), so importing the same statement again adds nothing twice. */
    importKey: varchar("import_key", { length: 64 }),
    ...timestamps,
  },
  t => [
    check("expense_amount_chk", sql`${t.amount} > 0`),
    // NULLs never clash in a unique index, so expenses added by hand aren't affected.
    uniqueIndex("expense_household_import_key_idx").on(t.householdId, t.importKey),
    // Monthly reports filter on (household, date range), e.g. spent_on >= '2026-11-01'.
    index("expense_household_spent_on_idx").on(t.householdId, t.spentOn),
    index("expense_category_idx").on(t.categoryId),
    // Deleting a user sets these to null (ON DELETE SET NULL), which has to find every row pointing at
    // them. PostgreSQL doesn't index foreign key columns by itself: without these, that's a full scan
    // of the biggest table per column (about 1 s at 2 million rows, see `npm run db:explain`).
    index("expense_paid_by_user_idx").on(t.paidByUserId),
    index("expense_created_by_user_idx").on(t.createdByUserId),
  ],
);

// Salary, side income, rent, subscriptions — anything that repeats.
export const recurringItem = pgTable(
  "recurring_item",
  {
    id: id(),
    householdId: householdId(),
    type: recurringType("type").notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    amount: money("amount").notNull(),
    categoryId: uuid("category_id").references(() => category.id, { onDelete: "set null" }),
    // Whose income / who usually pays.
    memberUserId: text("member_user_id").references(() => user.id, { onDelete: "set null" }),
    frequency: frequency("frequency").notNull().default("monthly"),
    dayOfMonth: integer("day_of_month"),
    startsOn: date("starts_on").notNull(),
    endsOn: date("ends_on"),
    isActive: boolean("is_active").notNull().default(true),
    // Payment reminders for bills (lib/reminders.ts). due_on is the first due date: later ones
    // follow from it by `frequency`. null = no reminder. paid_through is the latest due date
    // marked as paid, so the next one is the first due date after it.
    dueOn: date("due_on"),
    paidThrough: date("paid_through"),
    // Also remind this many days before the due date (0 = only on the day).
    remindDaysBefore: integer("remind_days_before").notNull().default(3),
    ...timestamps,
  },
  t => [
    check("recurring_item_amount_chk", sql`${t.amount} > 0`),
    check("recurring_item_day_chk", sql`${t.dayOfMonth} is null or ${t.dayOfMonth} between 1 and 31`),
    check("recurring_item_dates_chk", sql`${t.endsOn} is null or ${t.endsOn} >= ${t.startsOn}`),
    check("recurring_item_remind_days_chk", sql`${t.remindDaysBefore} between 0 and 30`),
    index("recurring_item_household_idx").on(t.householdId, t.type, t.isActive),
  ],
);

// ── Tasks ────────────────────────────────────────────────────────────────────

// Things to do for the house ("renew the car insurance"), by a date and optionally for one member.
// A repeating task isn't finished when it's done: its due date moves on to the next one.
export const task = pgTable(
  "task",
  {
    id: id(),
    householdId: householdId(),
    title: varchar("title", { length: 120 }).notNull(),
    kind: taskKind("kind").notNull().default("other"),
    // Set = a bill to pay (shown with its amount, "Paid" instead of "Done"); null = just a reminder.
    amount: money("amount"),
    // Always set: every task has a date, so every task gets its reminder (and a place on the calendar).
    dueOn: date("due_on").notNull(),
    // Done moves due_on on by this much (lib/reminders.ts, occurrence).
    repeat: taskRepeat("repeat"),
    remindDaysBefore: integer("remind_days_before").notNull().default(1),
    // Who should do it; null = anyone (owner and editors get the reminder).
    assigneeUserId: text("assignee_user_id").references(() => user.id, { onDelete: "set null" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneByUserId: text("done_by_user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  t => [
    check("task_remind_days_chk", sql`${t.remindDaysBefore} between 0 and 30`),
    check("task_amount_chk", sql`${t.amount} is null or ${t.amount} > 0`),
    index("task_household_open_idx").on(t.householdId, t.doneAt),
  ],
);

// ── Bank connections ─────────────────────────────────────────────────────────

// A consent at one bank (through Enable Banking, lib/enable-banking.ts) to read its accounts. It
// runs out after some months (valid_until); then it's reconnected, which makes a new one. A consent
// the bank ended early (withdrawn in e-banking) has ended_at set.
export const bankConnection = pgTable(
  "bank_connection",
  {
    id: id(),
    householdId: householdId(),
    /** Enable Banking's session id: what every later request for these accounts goes through. */
    sessionId: text("session_id").notNull().unique(),
    bankName: varchar("bank_name", { length: 120 }).notNull(),
    bankCountry: varchar("bank_country", { length: 2 }).notNull(),
    validUntil: timestamp("valid_until", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /** The last sync's problem (a short code, e.g. "ASPSP_RATE_LIMIT_EXCEEDED"); null when it went fine. */
    lastError: varchar("last_error", { length: 120 }),
    ...timestamps,
  },
  t => [index("bank_connection_household_idx").on(t.householdId), index("bank_connection_created_by_user_idx").on(t.createdByUserId)],
);

// One account at a connected bank, with its balance at the last sync. Reconnecting the bank moves
// the account to the new connection (found by account_key), so its history stays.
export const bankAccount = pgTable(
  "bank_account",
  {
    id: id(),
    householdId: householdId(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => bankConnection.id, { onDelete: "cascade" }),
    /** Enable Banking's id for the account in this connection (changes on reconnect). */
    uid: text("uid").notNull(),
    /** Stays the same across connections: the bank's identification hash, or the IBAN. */
    accountKey: varchar("account_key", { length: 128 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    /** Like "GR16 •••• 7890": the full number isn't kept. */
    maskedIban: varchar("masked_iban", { length: 40 }),
    currency: varchar("currency", { length: 3 }).notNull().default("EUR"),
    /** Can be negative (an overdraft). null until the bank sends one. */
    balance: money("balance"),
    balanceAt: timestamp("balance_at", { withTimezone: true }),
    /** The last day read in full: the next sync starts a week before it (lib/bank-sync.ts). */
    syncedThrough: date("synced_through"),
    ...timestamps,
  },
  t => [
    uniqueIndex("bank_account_household_key_uq").on(t.householdId, t.accountKey),
    index("bank_account_connection_idx").on(t.connectionId),
  ],
);

// Money going out of a connected account, waiting to be reviewed on the Bank page. Importing it
// makes an expense with the same import_key (so a statement import of the same days doesn't add it
// twice); dismissing it keeps it out of the list. Either way handled_at is set.
export const bankTransaction = pgTable(
  "bank_transaction",
  {
    id: id(),
    householdId: householdId(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => bankAccount.id, { onDelete: "cascade" }),
    /** lib/bank-sync.ts readBankTransactions: the same at every sync. */
    key: varchar("key", { length: 64 }).notNull(),
    bookedOn: date("booked_on").notNull(),
    description: varchar("description", { length: 500 }).notNull(),
    amount: money("amount").notNull(),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    ...timestamps,
  },
  t => [
    check("bank_transaction_amount_chk", sql`${t.amount} > 0`),
    uniqueIndex("bank_transaction_household_key_uq").on(t.householdId, t.key),
    // The review list: a household's transactions still waiting.
    index("bank_transaction_pending_idx")
      .on(t.householdId, t.bookedOn)
      .where(sql`${t.handledAt} is null`),
    index("bank_transaction_account_idx").on(t.accountId),
  ],
);

// A household's own Enable Banking application (lib/enable-banking.ts): its id, and its private key
// encrypted with BANK_CREDENTIALS_SECRET (lib/secret-box.ts), so a copy of the database alone can't
// read anyone's bank. One per household, set by the owner on Finances; without it, no bank connections.
export const bankCredential = pgTable("bank_credential", {
  householdId: uuid("household_id")
    .primaryKey()
    .references(() => household.id, { onDelete: "cascade" }),
  appId: varchar("app_id", { length: 100 }).notNull(),
  /** The application's name at Enable Banking, shown on Finances. */
  appName: varchar("app_name", { length: 200 }).notNull(),
  /** AES-256-GCM: "v1.<iv>.<tag>.<ciphertext>", base64url. */
  privateKeyEncrypted: text("private_key_encrypted").notNull(),
  createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
  ...timestamps,
});

// ── Goals ────────────────────────────────────────────────────────────────────

export const goal = pgTable(
  "goal",
  {
    id: id(),
    householdId: householdId(),
    name: varchar("name", { length: 120 }).notNull(),
    note: text("note"),
    targetAmount: money("target_amount").notNull(),
    targetDate: date("target_date"),
    status: goalStatus("status").notNull().default("active"),
    ownerUserId: text("owner_user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  t => [check("goal_target_amount_chk", sql`${t.targetAmount} > 0`), index("goal_household_status_idx").on(t.householdId, t.status)],
);

// Money put towards (or taken back from) a goal. Progress = sum(amount) / target_amount,
// so it is always derived from real history and never stored separately.
export const goalContribution = pgTable(
  "goal_contribution",
  {
    id: id(),
    goalId: uuid("goal_id")
      .notNull()
      .references(() => goal.id, { onDelete: "cascade" }),
    amount: money("amount").notNull(),
    contributedOn: date("contributed_on").notNull(),
    note: text("note"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  t => [check("goal_contribution_amount_chk", sql`${t.amount} <> 0`), index("goal_contribution_goal_idx").on(t.goalId)],
);

// ── Notifications ────────────────────────────────────────────────────────────

// In-app messages: budget alerts, goal reminders, invite updates.
export const notification = pgTable(
  "notification",
  {
    id: id(),
    householdId: householdId(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 40 }).notNull(),
    // English text, kept for notifications created before `data` existed.
    title: varchar("title", { length: 160 }).notNull(),
    body: text("body"),
    // The values the message is built from (names, amounts...), so it's shown in each
    // reader's language. See renderNotification in lib/notification-messages.ts.
    data: jsonb("data"),
    link: text("link"),
    // Stops scheduled jobs from sending the same alert twice,
    // e.g. "budget:<categoryId>:2026-11:90".
    dedupeKey: varchar("dedupe_key", { length: 200 }),
    readAt: timestamp("read_at", { withTimezone: true }),
    // When it went out by email (reminders only). null = not emailed yet: the daily job keeps
    // trying for a while, so an email that failed once (mail server down, settings wrong) still goes out.
    emailedAt: timestamp("emailed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    uniqueIndex("notification_user_dedupe_uq").on(t.userId, t.dedupeKey),
    index("notification_user_unread_idx").on(t.userId, t.readAt),
    // Only the reminders still waiting for their email: stays tiny however big the table gets.
    index("notification_email_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.type} = 'reminder' AND ${t.emailedAt} IS NULL`),
    // For deleting a household (ON DELETE CASCADE): the second-biggest table, and the fastest growing.
    index("notification_household_idx").on(t.householdId),
  ],
);

// ── AI month summaries ───────────────────────────────────────────────────────

// Every month summary written by the language model (lib/month-summary.ts), kept rather than
// overwritten: the newest one per month and language is shown; the rows of the last day are
// the household's daily limit; and the token counts are a record of what it cost.
export const monthSummary = pgTable(
  "month_summary",
  {
    id: id(),
    householdId: householdId(),
    // The 1st of the month it's about.
    month: date("month").notNull(),
    // The language it's written in ("en", "el").
    locale: varchar("locale", { length: 5 }).notNull(),
    // What the model wrote, checked and with its references turned into ids (MonthSummaryContent).
    content: jsonb("content").notNull(),
    // SHA-256 of the data it was written from: the same data again is answered from here, for free.
    dataHash: varchar("data_hash", { length: 64 }).notNull(),
    model: varchar("model", { length: 64 }).notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // The newest one for a month and language. Also serves the daily count (by household_id).
  t => [index("month_summary_lookup_idx").on(t.householdId, t.month, t.locale, t.createdAt)],
);

// One question asked of the AI assistant (the chat open from every page, lib/assistant.ts).
// Not the conversation (that stays in the browser): only who asked, when, and what it cost, for the
// household's daily limit and a record of the tokens used.
export const aiChatTurn = pgTable(
  "ai_chat_turn",
  {
    id: id(),
    householdId: householdId(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    model: varchar("model", { length: 64 }).notNull(),
    // Requests to the model for this question (1 + the rounds of tool calls).
    steps: integer("steps").notNull(),
    toolCalls: integer("tool_calls").notNull(),
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // The daily count: the household's questions of the last 24 hours.
  t => [index("ai_chat_turn_household_idx").on(t.householdId, t.createdAt)],
);

// ── Row types ────────────────────────────────────────────────────────────────
// Inferred from the tables above, so they can never drift from the database.
// `$inferSelect` = a row as read; `$inferInsert` = what an insert accepts (defaults optional).

export type MemberRole = (typeof memberRole.enumValues)[number];
export type RecurringType = (typeof recurringType.enumValues)[number];
export type Frequency = (typeof frequency.enumValues)[number];
export type GoalStatus = (typeof goalStatus.enumValues)[number];
export type TaskKind = (typeof taskKind.enumValues)[number];
export type TaskRepeat = (typeof taskRepeat.enumValues)[number];

export type Household = typeof household.$inferSelect;
export type HouseholdMember = typeof householdMember.$inferSelect;
export type Invite = typeof invite.$inferSelect;
export type Category = typeof category.$inferSelect;
export type NewCategory = typeof category.$inferInsert;
export type Expense = typeof expense.$inferSelect;
export type NewExpense = typeof expense.$inferInsert;
export type RecurringItem = typeof recurringItem.$inferSelect;
export type NewRecurringItem = typeof recurringItem.$inferInsert;
export type Task = typeof task.$inferSelect;
export type NewTask = typeof task.$inferInsert;
export type BankConnection = typeof bankConnection.$inferSelect;
export type BankAccount = typeof bankAccount.$inferSelect;
export type Goal = typeof goal.$inferSelect;
export type GoalContribution = typeof goalContribution.$inferSelect;
export type Notification = typeof notification.$inferSelect;
export type NewNotification = typeof notification.$inferInsert;
