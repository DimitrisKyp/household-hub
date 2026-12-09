"use server";

// Server Actions for importing a bank statement. The work is in lib/services/statement-import.ts;
// these adapt the upload and translate the messages ("transactions" namespace).
import { getTranslations } from "@/i18n/server";
import { requireHousehold } from "@/lib/dal";
import type { StatementMapping } from "@/lib/statement-import";
import { importStatement, previewStatement, type ImportResult, type StatementPreview } from "@/lib/services/statement-import";

export type PreviewState = { preview: StatementPreview; error?: undefined } | { preview?: undefined; error: string };
export type ImportState = { result: ImportResult; error?: undefined } | { result?: undefined; error: string };

/** formData: "file", and optionally "mapping" (JSON) to correct the columns. */
export async function previewStatementAction(formData: FormData): Promise<PreviewState> {
  const ctx = await requireHousehold();
  const t = await getTranslations("transactions");
  const file = formData.get("file");
  if (!(file instanceof File)) return { error: t("import.errors.empty") };
  let mapping: StatementMapping | null = null;
  const rawMapping = formData.get("mapping");
  if (typeof rawMapping === "string" && rawMapping) {
    try {
      mapping = JSON.parse(rawMapping) as StatementMapping;
    } catch {
      return { error: t("import.errors.badMapping") };
    }
  }
  const result = await previewStatement(ctx, file, mapping);
  if (!result.ok) return { error: result.code === "invalid" ? t("import.errors.invalid") : t(result.message.key, result.message.params) };
  return { preview: result.data };
}

export async function importStatementAction(input: unknown): Promise<ImportState> {
  const ctx = await requireHousehold();
  const [result, t] = await Promise.all([importStatement(ctx, input), getTranslations("transactions")]);
  if (!result.ok) return { error: result.code === "invalid" ? t("import.errors.invalid") : t(result.message.key, result.message.params) };
  return { result: result.data };
}
