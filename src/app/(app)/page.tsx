import { Suspense } from "react";
import BankBalancesPanel from "@/components/Dashboard/BankBalancesPanel";
import ExpenseSection from "@/components/Dashboard/ExpenseSection";
import MarketPanel from "@/components/Dashboard/MarketPanel";
import MarketPanelSkeleton from "@/components/Dashboard/MarketPanelSkeleton";
import GoalsRemindersPanel from "@/components/Dashboard/GoalsRemindersPanel";
import HeroSection from "@/components/Dashboard/HeroSection";
import Messages from "@/i18n/MessagesProvider";
import { getLocale, getTranslations } from "@/i18n/server";
import { requireHousehold } from "@/lib/dal";
import { categorySpending, goalView } from "@/lib/calculations";
import { expenseName, formatDay, formatMoney, formatMonth, NO_EXPENSE_TITLE, todayIn } from "@/lib/format";
import { can, firstOpenDay } from "@/lib/policy";
import { reminderBadge } from "@/lib/reminders";
import { bankOverview, pendingBankCount } from "@/lib/services/bank";
import { listCategories } from "@/lib/services/categories";
import { listGoals } from "@/lib/services/goals";
import { listMembers } from "@/lib/services/members";
import { monthSummary } from "@/lib/services/recurring";
import { upcomingReminders } from "@/lib/services/reminders";

const DASHBOARD_GOALS = 4;

export default async function DashboardPage() {
  const ctx = await requireHousehold();
  const { user, subject, currency, timezone } = ctx;
  const canEdit = can(subject, "expense.create");
  const locale = await getLocale();
  const money = (amount: number) => formatMoney(amount, currency, locale);
  const today = todayIn(timezone);
  // The date picker's earliest day. Asks the policy rather than checking the role here: if the day
  // before the open months is allowed (it is for the owner), there's no limit.
  const openFrom = firstOpenDay(today);
  const dayBeforeOpen = new Date(Date.parse(`${openFrom}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const firstDay = can(subject, "expense.createOn", { householdId: subject.householdId, spentOn: dayBeforeOpen }) ? null : openFrom;

  // This month's numbers are shared with the top bar (see the layout), which shows what's left.
  const [
    { month, recurring, expenses, totals, spent, net },
    categories,
    goals,
    members,
    reminders,
    remindersT,
    banks,
    bankPending,
    dashboardT,
  ] = await Promise.all([
    monthSummary(ctx),
    listCategories(ctx),
    listGoals(ctx),
    canEdit ? listMembers(ctx) : [],
    upcomingReminders(ctx, today),
    getTranslations("reminders"),
    bankOverview(ctx),
    canEdit ? pendingBankCount(ctx) : 0,
    getTranslations("dashboard"),
  ]);
  const savingsRate = totals.income ? Math.max(0, Math.round((net / totals.income) * 100)) : 0;

  const categoryTotals = categorySpending(categories, expenses).map(item => ({
    ...item,
    spentLabel: money(item.spent),
    limitLabel: item.limit === null ? null : money(item.limit),
  }));
  const expenseRows = expenses.map(item => ({
    id: item.id,
    // Without a description the expense goes by its category, which then isn't repeated below it.
    title: expenseName(item.title, item.categoryName),
    amountLabel: money(item.amount),
    detail: [formatDay(item.spentOn, locale), item.title === NO_EXPENSE_TITLE ? null : item.categoryName, item.paidByName]
      .filter(Boolean)
      .join(" · "),
    canDelete: item.canDelete,
  }));
  const goalRows = goals
    .filter(item => item.status === "active")
    .slice(0, DASHBOARD_GOALS)
    .map(item => goalView(item, { currency, today, locale }));

  const reminderRows = reminders.map(item => ({
    key: `${item.kind}-${item.id}`,
    title: item.title,
    badge: reminderBadge(item, remindersT, (date: string) => formatDay(date, locale)),
    amountLabel: item.amount ? money(item.amount) : null,
  }));

  const monthLabel = formatMonth(month.start, locale);

  return (
    <Messages namespaces={["dashboard"]}>
      {/* From lg up the dashboard fits the screen: no page scroll, long lists scroll inside their
          panel. Smaller screens scroll the page as usual. */}
      <div className="h-full overflow-y-auto px-3 pt-3 pb-20 text-white md:px-6 lg:overflow-hidden">
        <main className="mx-auto flex w-full flex-col gap-4 lg:h-full">
          <HeroSection
            monthLabel={monthLabel}
            incomeLabel={money(totals.income)}
            spentLabel={money(spent)}
            billsLabel={money(totals.expenses)}
            netLabel={money(net)}
            savingsRate={savingsRate}
            incomeSourcesCount={recurring.filter(item => item.type === "income").length}
          />

          <section className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[1.4fr_0.9fr] lg:grid-rows-1">
            <div className="flex flex-col lg:min-h-0">
              <ExpenseSection
                categories={categories.map(({ id, name }) => ({ id, name }))}
                members={members.map(({ userId, name }) => ({ userId, name }))}
                currentUserId={user.id}
                today={today}
                firstDay={firstDay}
                canEdit={canEdit}
                monthLabel={monthLabel}
                categoryTotals={categoryTotals}
                expenses={expenseRows}
                currency={currency}
              />
            </div>

            <div className="flex flex-col gap-4 lg:min-h-0">
              {banks.length ? <BankBalancesPanel connections={banks} pending={bankPending} t={dashboardT} locale={locale} /> : null}
              <GoalsRemindersPanel goals={goalRows} reminders={reminderRows} />
              {/* Other services: streamed separately, so they never hold up the rest of the page. */}
              <Suspense fallback={<MarketPanelSkeleton />}>
                <MarketPanel currency={currency} timezone={timezone} />
              </Suspense>
            </div>
          </section>
        </main>
      </div>
    </Messages>
  );
}
