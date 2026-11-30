// The services layer: the only code that reads or changes the database (ESLint enforces it).
//
// Every service function follows the same steps, so each mutation is checked the same way:
//   1. authorize with the policy (lib/policy.ts) what the subject alone decides ("may they edit at all?"),
//      first, so a caller who may not act learns nothing about the data
//   2. validate the input with a Zod schema (lib/validation.ts)
//   3. load the resource it acts on, scoped to the caller's household, and authorize again with its
//      attributes where a rule needs them (the member being removed, whose notification it is...)
//   4. run the query (in a transaction when several rows must change together)
//   5. side effects: refresh cached pages, live updates for others, notifications
//
// Services return a ServiceResult for problems the user can fix or should hear about (invalid
// input, a row someone else just deleted) and throw for everything else (ForbiddenError, database
// failures). Messages are translation keys; the Server Action calling the service translates them.
import "server-only";
import type * as z from "zod";
import type { HouseholdContext } from "@/lib/dal";
import { fieldMessages, type FieldMessages, type Message } from "@/lib/validation";
import type { TranslationParams } from "@/i18n/translate";

/** Who is calling and in which household: what lib/dal.ts requireHousehold() returns. */
export type ServiceContext = HouseholdContext;

export type ServiceFailure =
  /** The input has problems, one message per field. */
  | { ok: false; code: "invalid"; fieldErrors: FieldMessages }
  /** The row is gone (or was never in this household: deliberately the same answer). */
  | { ok: false; code: "not_found"; message: Message }
  /** The change can't be made in the current state (name taken, category still in use...). */
  | { ok: false; code: "conflict"; message: Message }
  /** Input the app's own forms never send (a tampered hidden field): one message for the whole form. */
  | { ok: false; code: "bad_request"; message: Message };

export type ServiceResult<T = undefined> = { ok: true; data: T } | ServiceFailure;

export const ok = <T = undefined>(data?: T) => ({ ok: true, data }) as { ok: true; data: T };
export const invalid = (fieldErrors: FieldMessages): ServiceFailure => ({ ok: false, code: "invalid", fieldErrors });
export const notFound = (key: string, params?: TranslationParams): ServiceFailure => ({
  ok: false,
  code: "not_found",
  message: { key, params },
});
export const conflict = (key: string, params?: TranslationParams): ServiceFailure => ({
  ok: false,
  code: "conflict",
  message: { key, params },
});
export const badRequest = (key: string): ServiceFailure => ({ ok: false, code: "bad_request", message: { key } });

/**
 * Every problem at once: the schema's field errors plus those found by checking the database (a
 * category that isn't the household's...), so the form shows them all after one submit. null = none.
 * The schema's message wins when both found a problem with the same field.
 */
export function allFieldErrors(parsed: { ok: true } | ServiceFailure, databaseErrors: FieldMessages): ServiceFailure | null {
  const schemaErrors = !parsed.ok && parsed.code === "invalid" ? parsed.fieldErrors : {};
  const fieldErrors = { ...databaseErrors, ...schemaErrors };
  return Object.keys(fieldErrors).length || !parsed.ok ? invalid(fieldErrors) : null;
}

/** Runs `schema` on the input: the parsed data, or an "invalid" failure with a message per field. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): { ok: true; data: z.output<S> } | ServiceFailure {
  const result = schema.safeParse(input);
  return result.success ? { ok: true, data: result.data } : invalid(fieldMessages(result.error));
}
