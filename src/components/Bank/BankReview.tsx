"use client";

// The money gone out of the connected accounts, waiting to become expenses (or be dismissed).
import { useState } from "react";
import ImportReview, { type Option } from "@/components/Transactions/ImportReview";
import { ImportDone } from "@/components/Transactions/StatementImport";
import { useTranslations } from "@/i18n/client";
import { dismissBankAction, importBankAction } from "@/lib/actions/bank";
import type { ImportResult, PreviewRow } from "@/lib/services/statement-import";

type BankReviewProps = {
  rows: PreviewRow[];
  otherCategoryId: string;
  categories: Option[];
  members: Option[];
  currentUserId: string;
  currency: string;
};

export default function BankReview(props: BankReviewProps) {
  const t = useTranslations("bank");
  const [result, setResult] = useState<ImportResult | null>(null);
  // The list comes from the server: after an import or a dismissal it's sent again, shorter.
  const version = props.rows.map(row => row.key).join();
  if (result) return <ImportDone result={result} onAnother={() => setResult(null)} anotherLabel={t("review.backToList")} />;
  return <ImportReview key={version} {...props} importAction={importBankAction} onImported={setResult} dismissAction={dismissBankAction} />;
}
