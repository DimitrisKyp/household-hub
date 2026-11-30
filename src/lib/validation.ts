// Zod building blocks for service input. Every schema describes the input as a form sends it
// (strings) and the output as the service uses it (numbers, dates, enums), so one schema gives:
// - runtime validation on the server (never trust what a browser sends),
// - the TypeScript types of both sides: z.input<typeof schema> for forms, z.output<...> for services.
//
// Error messages are translation keys in the feature's message namespace (e.g. "actions.amountInvalid"
// in "dashboard"): services stay language-free and the Server Action translates for the reader.
import * as z from "zod";
import type { TranslationParams } from "@/i18n/translate";
import { isOneOf, parseAmount, parseDate } from "@/lib/forms";

/** A message for the user: a translation key and its values. */
export type Message = { key: string; params?: TranslationParams };
/** One message per form field, e.g. { amount: { key: "actions.amountInvalid" } }. */
export type FieldMessages = Record<string, Message>;

/** Trimmed text up to `max` characters; "" is allowed unless `required` (the message for empty) is given. */
export function text({ max, tooLong, required }: { max: number; tooLong: string; required?: string }) {
  const base = z.string().trim();
  return (required ? base.min(1, { error: required }) : base).max(max, { error: tooLong });
}

// A field turned into a value by `toValue`, or reported with `error` when it returns null.
// Optional fields are handled here too ("" → null) rather than with z.union: when every branch
// of a union fails, Zod reports one generic "Invalid input" and the field's own message is lost.
function parsedField<T>(toValue: (raw: string) => T | null, error: string, optional: true): z.ZodType<T | null, string>;
function parsedField<T>(toValue: (raw: string) => T | null, error: string, optional?: false): z.ZodType<T, string>;
function parsedField<T>(toValue: (raw: string) => T | null, error: string, optional = false) {
  return z.string().transform((raw, ctx) => {
    if (optional && raw === "") return null;
    const value = toValue(raw);
    if (value === null) {
      ctx.issues.push({ code: "custom", message: error, input: raw });
      return z.NEVER;
    }
    return value;
  });
}

type AmountOptions = { allowZero?: boolean; allowNegative?: boolean };

/** A money amount as typed ("12,50", "1,250.00") → number with at most 2 decimals. */
export const money = (error: string, options?: AmountOptions) => parsedField(raw => parseAmount(raw, options), error);

/** Like money(), but "" → null (an optional amount). */
export const optionalMoney = (error: string, options?: AmountOptions) => parsedField(raw => parseAmount(raw, options), error, true);

/** A real calendar date "YYYY-MM-DD". */
export const isoDate = (error: string) => parsedField(parseDate, error);

/** Like isoDate(), but "" → null (an optional date). */
export const optionalIsoDate = (error: string) => parsedField(parseDate, error, true);

/** One of a fixed list of values (a <select>), narrowed to that union type. */
export const oneOf = <T extends string>(options: readonly T[], error: string) =>
  parsedField(raw => (isOneOf(options, raw) ? raw : null), error);

/** Like oneOf(), but "" → null (nothing chosen). */
export const optionalOneOf = <T extends string>(options: readonly T[], error: string) =>
  parsedField(raw => (isOneOf(options, raw) ? raw : null), error, true);

/** Zod's issues as one message per field (the first problem found for each). */
export function fieldMessages(error: z.ZodError): FieldMessages {
  const messages: FieldMessages = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "form");
    if (messages[field]) continue;
    // Length limits pass their number along, for messages like "Use at most {max} characters."
    const params =
      issue.code === "too_big" ? { max: Number(issue.maximum) } : issue.code === "too_small" ? { min: Number(issue.minimum) } : undefined;
    messages[field] = { key: issue.message, params };
  }
  return messages;
}
