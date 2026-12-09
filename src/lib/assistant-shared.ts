// The parts of the AI assistant (the chat open from every page) the browser needs too:
// limits, the events the route streams, and what an answer's sources look like. Kept apart from
// lib/assistant.ts so the page's JavaScript doesn't carry the prompt and zod.

/** Questions one household may ask per 24 hours. */
export const CHAT_DAILY_LIMIT = 40;
/** The longest question, in characters. */
export const MAX_QUESTION_LENGTH = 500;
/** Messages of the conversation sent with each question (the newest ones): older ones are forgotten. */
export const CHAT_HISTORY_MESSAGES = 12;

/** What can go wrong, as the keys of the messages the page shows (assistant.errors.<key>). */
export type ChatError = "busy" | "failed" | "refused" | "limit" | "invalid";

export const CHAT_TOOLS = ["spending_by_month", "find_expenses", "budget_overview", "app_help"] as const;
export type ChatToolName = (typeof CHAT_TOOLS)[number];

/**
 * One lookup the answer is based on, as shown under it. `read` and `matched` are for expense
 * searches: when fewer were read than matched, the answer rests on part of the data.
 */
export type ChatSource = {
  tool: ChatToolName;
  ok: boolean;
  /** Months "YYYY-MM" (spending_by_month) or dates "YYYY-MM-DD" (find_expenses). */
  from?: string;
  to?: string;
  text?: string;
  category?: string;
  /** The app guide's topic (app_help). */
  topic?: HelpTopic;
  read?: number;
  matched?: number;
};

/** The app guide's topics (lib/app-guide.ts): one per page, and the account and household basics. */
export const HELP_TOPICS = [
  "getting_started",
  "dashboard",
  "budget",
  "categories",
  "transactions",
  "insights",
  "goals",
  "reminders",
  "members",
  "account",
  "notifications",
] as const;
export type HelpTopic = (typeof HELP_TOPICS)[number];

/** The app's pages (paths) and their guide topics: the assistant is told which one the user is on. */
export const PAGE_TOPICS: Record<string, HelpTopic> = {
  "/": "dashboard",
  "/budget": "budget",
  "/categories": "categories",
  "/transactions": "transactions",
  "/insights": "insights",
  "/goals": "goals",
  "/reminders": "reminders",
  "/members": "members",
  "/account": "account",
};

/** The route's answer: one JSON line per event (application/x-ndjson). */
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "source"; source: ChatSource }
  /** "incomplete": it stopped before finishing (out of tokens). */
  | { type: "done"; status: "done" | "incomplete" }
  | { type: "error"; error: ChatError };
