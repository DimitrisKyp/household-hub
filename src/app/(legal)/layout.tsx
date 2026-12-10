// The privacy policy and terms of use: public pages (src/proxy.ts), readable signed in or not, in a
// single readable column without the app's navigation.
import Link from "next/link";
import LanguageSwitch from "@/components/LanguageSwitch";
import LegalLinks from "@/components/Legal/LegalLinks";
import { getTranslations } from "@/i18n/server";

export default async function LegalLayout({ children }: LayoutProps<"/">) {
  const t = await getTranslations("common");
  return (
    <div className="flex h-full overflow-y-auto px-4 py-10">
      <main className="mx-auto w-full max-w-3xl">
        <p className="mb-6 text-center">
          <Link href="/" className="text-sm font-semibold tracking-[0.35em] text-cyan-300 uppercase hover:text-cyan-200">
            Household Hub
          </Link>
        </p>
        <article className="rounded-2xl border border-white/10 bg-white/5 p-6 text-sm shadow-2xl shadow-black/30 sm:p-8 sm:text-base">
          {children}
        </article>
        <div className="mt-4 space-y-3">
          <p className="text-center text-sm">
            <Link href="/" className="text-cyan-300 hover:text-cyan-200">
              {t("legal.home")}
            </Link>
          </p>
          <LegalLinks />
          <LanguageSwitch />
        </div>
      </main>
    </div>
  );
}
