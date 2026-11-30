// Turns a service's failure into what a form shows (FormState), in the reader's language.
// Server Actions are thin adapters: FormData → service → FormState. This is the shared last step.
import type { Translator, TranslationParams } from "@/i18n/translate";
import type { FieldErrors, FormState } from "@/lib/forms";
import type { ServiceFailure } from "@/lib/services/core";
import type { Message } from "@/lib/validation";

type Options<Values extends object> = {
  /** What was typed, to refill the form. */
  values?: Values;
  /** Adjusts a message's values before translating, e.g. formats an amount as money. */
  formatParams?: (params: TranslationParams) => TranslationParams;
  /** One-field forms (an inline "limit" box) show a single message for the whole form. */
  single?: boolean;
};

export function failureState<Values extends object>(
  t: Translator,
  failure: ServiceFailure,
  { values, formatParams = params => params, single = false }: Options<Values> = {},
): FormState<Values> {
  const translate = ({ key, params }: Message) => t(key, params && formatParams(params));
  if (failure.code === "invalid" && single) {
    const [first] = Object.values(failure.fieldErrors);
    return { error: first ? translate(first) : undefined, values };
  }
  if (failure.code === "invalid") {
    const errors: FieldErrors = {};
    for (const [name, message] of Object.entries(failure.fieldErrors)) errors[name] = translate(message);
    return { errors, values };
  }
  return { error: translate(failure.message), values };
}
