// The parts of "Ask about your household" (the AI chat on Insights) the browser needs too:
// limits, the events the route streams, and what an answer's sources look like. Kept apart from
// lib/household-chat.ts so the page's JavaScript doesn't carry the prompt and zod.

/** Questions one household may ask per 24 hours. */
export const CHAT_DAILY_LIMIT = 40;
/** The longest question, in characters. */
export const MAX_QUESTION_LENGTH = 500;
/** Messages of the conversation sent with each question (the newest ones): older ones are forgotten. */
export const CHAT_HISTORY_MESSAGES = 12;

/** What can go wrong, as the keys of the messages the page shows (insights.chat.errors.<key>). */
export type ChatError = "busy" | "failed" | "refused" | "limit" | "invalid";

export const CHAT_TOOLS = ["spending_by_month", "find_expenses", "budget_overview"] as const;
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
  read?: number;
  matched?: number;
};

/** The route's answer: one JSON line per event (application/x-ndjson). */
export type ChatEvent =
  | { type: "delta"; text: string }
  | { type: "source"; source: ChatSource }
  /** "incomplete": it stopped before finishing (out of tokens). */
  | { type: "done"; status: "done" | "incomplete" }
  | { type: "error"; error: ChatError };
