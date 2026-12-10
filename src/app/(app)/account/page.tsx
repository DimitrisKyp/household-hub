import type { Metadata } from "next";
import Link from "next/link";
import ChangePasswordForm from "@/components/Account/ChangePasswordForm";
import HouseholdSettingsForm from "@/components/Account/HouseholdSettingsForm";
import LegalLinks from "@/components/Legal/LegalLinks";
import LanguageForm from "@/components/Account/LanguageForm";
import PhotoForm from "@/components/Account/PhotoForm";
import ProfileForm from "@/components/Account/ProfileForm";
import SessionsList, { type SessionItem } from "@/components/Account/SessionsList";
import ThemeForm from "@/components/Account/ThemeForm";
import Panel from "@/components/Panel";
import { dateLocale, LOCALE_NAMES, LOCALES } from "@/i18n/config";
import Messages from "@/i18n/MessagesProvider";
import { getLocale, getTranslations } from "@/i18n/server";
import { getSession, requireHousehold } from "@/lib/dal";
import { can } from "@/lib/policy";
import { CURRENCIES, currentTheme, THEMES, timezones } from "@/lib/preferences";
import { avatarUrl } from "@/lib/services/avatars";
import { listMySessions } from "@/lib/services/sessions";
import { describeUserAgent, displayIp } from "@/lib/user-agent";
import { buttonClasses } from "@/components/ui/Button";

export async function generateMetadata(): Promise<Metadata> {
  const [t, common] = await Promise.all([getTranslations("account"), getTranslations("common")]);
  return { title: common("pageTitle", { page: t("metaTitle") }) };
}

export default async function AccountPage() {
  const ctx = await requireHousehold();
  const { user, householdName, role, currency, timezone, subject } = ctx;
  const [theme, locale, t, common, current, uploadedPhoto] = await Promise.all([
    currentTheme(),
    getLocale(),
    getTranslations("account"),
    getTranslations("common"),
    getSession(),
    avatarUrl(user.id),
  ]);
  const canManageHousehold = can(subject, "household.update");

  // Signed-in devices, each described in the reader's language and the household's timezone.
  const day = new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "short", year: "numeric", timeZone: timezone });
  const sessions: SessionItem[] = (await listMySessions(ctx, current?.session.id ?? "")).map(item => {
    const { browser, os } = describeUserAgent(item.userAgent);
    const unknown = t("sessions.unknown");
    return {
      id: item.id,
      current: item.current,
      label: os ? t("sessions.device", { browser: browser ?? unknown, os }) : (browser ?? unknown),
      detail: [
        t("sessions.signedIn", { date: day.format(item.createdAt) }),
        t("sessions.lastActive", { date: day.format(item.lastActiveAt) }),
        displayIp(item.ipAddress),
      ]
        .filter(Boolean)
        .join(" · "),
    };
  });

  return (
    <Messages namespaces={["account"]}>
      <div className="h-full overflow-y-auto px-3 pt-3 pb-20 text-white md:px-6">
        <main className="mx-auto flex w-full max-w-none flex-col gap-3">
          {/* A slim heading: the top bar above already shows whose account this is. */}
          <div className="flex flex-col gap-2 px-1 sm:flex-row sm:items-center sm:justify-between">
            <h1 className="text-lg font-semibold tracking-tight md:text-2xl">
              <span className="mr-3 text-sm font-semibold tracking-[0.35em] text-cyan-300 uppercase">{t("eyebrow")}</span>
              {t("heading")}
            </h1>
            {/* The privacy policy and terms sit here, not under the panels: the page fits a laptop screen. */}
            <div className="flex flex-wrap items-center gap-3">
              <LegalLinks />
              <Link href="/" className={buttonClasses({ variant: "secondary", size: "pill", className: "w-fit shrink-0" })}>
                {t("backToDashboard")}
              </Link>
            </div>
          </div>

          {/* Wide screens: three columns, so the whole page fits on one screen without scrolling. */}
          <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
            <div className="flex flex-col gap-3">
              <Panel
                title={t("profile.title")}
                subtitle={t("profile.subtitle", { household: householdName, role: common(`roles.${role}`) })}
              >
                <div className="space-y-4">
                  <PhotoForm name={user.name} photoUrl={uploadedPhoto ?? user.image ?? null} uploaded={Boolean(uploadedPhoto)} />
                  <ProfileForm name={user.name} email={user.email} />
                </div>
              </Panel>
              <Panel title={t("appearance.title")} subtitle={t("appearance.subtitle")}>
                <div className="space-y-4">
                  <LanguageForm locale={locale} options={LOCALES.map(value => ({ value, label: LOCALE_NAMES[value] }))} />
                  <ThemeForm theme={theme} options={THEMES.map(value => ({ value, label: t(`appearance.themes.${value}`) }))} />
                </div>
              </Panel>
            </div>
            <div className="flex flex-col gap-3">
              {canManageHousehold ? (
                <Panel title={t("household.title")} subtitle={t("household.subtitle")}>
                  <HouseholdSettingsForm
                    household={{ name: householdName, currency, timezone }}
                    currencies={CURRENCIES}
                    timezones={timezones()}
                  />
                </Panel>
              ) : null}
              <Panel title={t("sessions.title")} subtitle={t("sessions.subtitle")}>
                <SessionsList sessions={sessions} />
              </Panel>
            </div>
            <Panel title={t("password.title")} subtitle={t("password.subtitle")}>
              <ChangePasswordForm />
            </Panel>
          </div>
        </main>
      </div>
    </Messages>
  );
}
