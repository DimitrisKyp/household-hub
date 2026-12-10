import type { Metadata } from "next";
import { LEGAL_UPDATED, LegalTitle } from "@/components/Legal/LegalDocument";
import TermsOfUse from "@/components/Legal/TermsOfUse";
import { dateLocale } from "@/i18n/config";
import { getLocale, getTranslations } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("pageTitle", { page: t("legal.terms") }) };
}

export default async function TermsPage() {
  const [locale, t] = await Promise.all([getLocale(), getTranslations("common")]);
  const date = new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    LEGAL_UPDATED,
  );
  return (
    <>
      <LegalTitle title={t("legal.terms")} updated={t("legal.updated", { date })} />
      <TermsOfUse locale={locale} />
    </>
  );
}
