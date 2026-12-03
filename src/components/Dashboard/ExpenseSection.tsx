"use client";

// Expense form + the slide-over breakdown it opens. Holds the drawer's open/closed state.
// The drawer's code is only downloaded the first time it's opened.
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";

const ExpenseBreakdownDrawer = dynamic(() => import("@/components/Dashboard/ExpenseBreakdownDrawer"), { ssr: false });
import ExpenseTrackerPanel from "@/components/Dashboard/ExpenseTrackerPanel";
import type { ExpenseBreakdownDrawerProps } from "@/components/Dashboard/ExpenseBreakdownDrawer";
import type { ExpenseTrackerPanelProps } from "@/components/Dashboard/ExpenseTrackerPanel";
import type { ExpenseListItem } from "@/hooks/usePendingExpenses";

type ExpenseSectionProps = Omit<ExpenseTrackerPanelProps, "onOpenBreakdown" | "recentExpenses"> &
  Pick<ExpenseBreakdownDrawerProps, "monthLabel" | "categoryTotals"> & {
    /** This month's expenses: the recent list and the breakdown's transactions. */
    expenses: ExpenseListItem[];
  };

export default function ExpenseSection({
  categories,
  members,
  currentUserId,
  today,
  firstDay,
  canEdit,
  monthLabel,
  categoryTotals,
  expenses,
  currency,
}: ExpenseSectionProps) {
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <ExpenseTrackerPanel
        categories={categories}
        members={members}
        currentUserId={currentUserId}
        today={today}
        firstDay={firstDay}
        canEdit={canEdit}
        onOpenBreakdown={() => {
          setOpened(true);
          setOpen(true);
        }}
        recentExpenses={expenses}
        currency={currency}
      />
      {opened ? (
        <ExpenseBreakdownDrawer
          isOpen={open}
          onClose={close}
          monthLabel={monthLabel}
          categoryTotals={categoryTotals}
          expenses={expenses}
          canEdit={canEdit}
        />
      ) : null}
    </>
  );
}
