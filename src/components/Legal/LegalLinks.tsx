// "Privacy policy · Terms of use": under the sign-in pages and on the Account page (there is no
// menu item for them).
import Link from "next/link";
import { getTranslations } from "@/i18n/server";

export default async function LegalLinks({ className = "" }: { className?: string }) {
  const t = await getTranslations("common");
  const link = "rounded px-1 text-slate-400 transition hover:text-slate-200 hover:underline";
  return (
    <nav aria-label={t("legal.label")} className={`flex justify-center gap-2 text-xs ${className}`}>
      <Link href="/privacy" className={link}>
        {t("legal.privacy")}
      </Link>
      <span aria-hidden="true" className="text-slate-600">
        ·
      </span>
      <Link href="/terms" className={link}>
        {t("legal.terms")}
      </Link>
    </nav>
  );
}
