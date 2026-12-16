// Shell for the logged-in app: side navigation beside the page, the top bar (what's left this
// month, the date, notifications, the profile and sign-out) above every page, and the AI assistant's
// "Ask AI" button (when an AI key is set). The assistant lives here, so its conversation carries on
// from page to page.
import AssistantLauncher from "@/components/Assistant/AssistantLauncher";
import LiveUpdates from "@/components/LiveUpdates";
import OfflineSupport from "@/components/Offline/OfflineSupport";
import SideNav, { MobileNav } from "@/components/SideNav";
import TopBar from "@/components/TopBar";
import { ConfirmProvider } from "@/components/ui/ConfirmProvider";
import { dateLocale } from "@/i18n/config";
import Messages from "@/i18n/MessagesProvider";
import { getLocale, getTranslations } from "@/i18n/server";
import { aiModel } from "@/lib/ai";
import { requireHousehold } from "@/lib/dal";
import { avatarUrl } from "@/lib/services/avatars";
import { can } from "@/lib/policy";
import { monthSummary } from "@/lib/services/recurring";
import { formatMoney } from "@/lib/format";
import { unreadNotificationCount } from "@/lib/services/notifications";
import type { Metadata } from "next";

// Signed-in pages are private: keep them out of search results.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({ children }: LayoutProps<"/">) {
  // Redirects to /sign-in (no valid session) or /onboarding (no household).
  const ctx = await requireHousehold();
  const { user, householdName, role, currency, timezone } = ctx;
  const [t, locale, { net }, unreadCount, uploadedPhoto] = await Promise.all([
    getTranslations("common"),
    getLocale(),
    monthSummary(ctx),
    unreadNotificationCount(ctx),
    avatarUrl(user.id),
  ]);
  const ai = aiModel();
  const dateLabel = new Intl.DateTimeFormat(dateLocale(locale), {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: timezone,
  }).format(new Date());

  return (
    <div className="flex h-full flex-row">
      {/* First thing a keyboard user reaches: jump past the navigation. */}
      <a
        href="#content"
        className="bg-accent text-on-accent sr-only z-50 rounded-full px-4 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        {t("skipToContent")}
      </a>
      {/* From md up: a column centred beside the page. Phones get the burger menu in the top bar. */}
      <aside className="relative z-40 hidden w-25 shrink-0 md:block">
        <div className="flex h-full items-center py-4 pr-0 pl-6">
          <SideNav />
        </div>
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <OfflineSupport />
        <header className="relative z-30 shrink-0 px-3 pt-3 text-white md:px-6">
          <Messages namespaces={["notifications"]}>
            <div className="flex items-center gap-2">
              <MobileNav />
              <div className="min-w-0 flex-1">
                <TopBar
                  balanceLabel={formatMoney(net, currency, locale)}
                  balanceNegative={net < 0}
                  dateLabel={dateLabel}
                  unreadCount={unreadCount}
                  currentUser={{ name: user.name, avatarUrl: uploadedPhoto ?? user.image ?? null, role, householdName }}
                />
              </div>
            </div>
          </Messages>
        </header>
        <section id="content" tabIndex={-1} className="min-h-0 flex-1 overflow-hidden outline-none">
          {/* "Are you sure?" questions (delete, remove) open in the app's own dialog. */}
          <ConfirmProvider>{children}</ConfirmProvider>
        </section>
      </div>
      <LiveUpdates />
      {ai && can(ctx.subject, "assistant.ask") ? (
        <Messages namespaces={["assistant"]}>
          <AssistantLauncher modelLabel={ai.label} provider={ai.provider} dateLocale={dateLocale(locale)} />
        </Messages>
      ) : null}
    </div>
  );
}
