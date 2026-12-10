import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import GoogleSignIn from "@/components/Auth/GoogleSignIn";
import SignUpForm from "@/components/Auth/SignUpForm";
import Messages from "@/i18n/MessagesProvider";
import { getTranslations } from "@/i18n/server";
import { googleSignInEnabled } from "@/lib/auth";
import { getSession } from "@/lib/dal";

export async function generateMetadata(): Promise<Metadata> {
  const [t, common] = await Promise.all([getTranslations("auth"), getTranslations("common")]);
  return { title: common("pageTitle", { page: t("meta.signUp") }) };
}

export default async function SignUpPage() {
  if (await getSession()) redirect("/");
  const [t, common] = await Promise.all([getTranslations("auth"), getTranslations("common")]);

  return (
    <Messages namespaces={["auth"]}>
      <h1 className="text-2xl font-semibold">{t("signUpPage.title")}</h1>
      <p className="mt-1 mb-6 text-sm text-slate-400">{t("signUpPage.intro")}</p>
      {googleSignInEnabled ? <GoogleSignIn /> : null}
      <SignUpForm />
      <p className="mt-4 text-center text-xs text-slate-400">
        {t("signUpPage.legal")}{" "}
        <Link href="/terms" className="text-cyan-300 hover:text-cyan-200">
          {common("legal.terms")}
        </Link>
        {" · "}
        <Link href="/privacy" className="text-cyan-300 hover:text-cyan-200">
          {common("legal.privacy")}
        </Link>
      </p>
    </Messages>
  );
}
