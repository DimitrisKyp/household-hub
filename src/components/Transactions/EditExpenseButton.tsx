"use client";

// Edit on a Transactions row: a dialog with the expense's saved values. The Server Action
// (updateExpenseAction) checks everything again; on success the dialog closes and the page refreshes.
import { useActionState, useState } from "react";
import Button from "@/components/ui/Button";
import TextField, { FormError, SelectField } from "@/components/ui/Field";
import Modal from "@/components/ui/Modal";
import { useTranslations } from "@/i18n/client";
import { updateExpenseAction, type ExpenseFormState } from "@/lib/actions/expenses";
import { NO_EXPENSE_TITLE } from "@/lib/format";

export type EditableExpense = {
  id: string;
  title: string;
  /** The amount as a plain number string ("45.5"), as the form sends it. */
  amount: string;
  spentOn: string;
  categoryId: string;
  paidByUserId: string | null;
  paidByName: string | null;
};

export type EditOptions = {
  categories: { id: string; name: string; isArchived: boolean }[];
  members: { userId: string; name: string }[];
  /** Today in the household's time zone: the latest date. */
  today: string;
  /** The earliest date this person may pick (closed months before it), or null for no limit. */
  firstDay: string | null;
};

/** label: the expense's name, for the button's accessible name. */
export default function EditExpenseButton({ expense, label, options }: { expense: EditableExpense; label: string; options: EditOptions }) {
  const t = useTranslations("transactions");
  const [open, setOpen] = useState(false);
  // A new form (fresh values, no old errors) each time the dialog opens.
  const [opened, setOpened] = useState(0);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpened(count => count + 1);
          setOpen(true);
        }}
        aria-label={t("table.editItem", { title: label })}
        className="rounded-lg border border-white/10 px-2 py-1 text-xs text-slate-400 transition hover:border-cyan-400/50 hover:text-cyan-200"
      >
        {t("table.edit")}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("edit.title")} description={label} placement="center">
        {open ? <EditExpenseForm key={opened} expense={expense} options={options} onDone={() => setOpen(false)} /> : null}
      </Modal>
    </>
  );
}

function EditExpenseForm({ expense, options, onDone }: { expense: EditableExpense; options: EditOptions; onDone: () => void }) {
  const t = useTranslations("transactions");
  const [state, formAction, pending] = useActionState(async (previous: ExpenseFormState, formData: FormData) => {
    const next = await updateExpenseAction(previous, formData);
    if (next.success) onDone();
    return next;
  }, {});
  // After a failed save, show what was typed; otherwise the saved values.
  const values = state.values ?? {
    title: expense.title === NO_EXPENSE_TITLE ? "" : expense.title,
    amount: expense.amount,
    spentOn: expense.spentOn,
    categoryId: expense.categoryId,
    paidByUserId: expense.paidByUserId ?? "",
  };
  // Archived categories can't be picked, except the one the expense already has.
  const categories = options.categories.filter(item => !item.isArchived || item.id === expense.categoryId);
  // A payer who has left the household stays selectable for the expenses they paid.
  const formerPayer =
    expense.paidByUserId && !options.members.some(member => member.userId === expense.paidByUserId)
      ? { userId: expense.paidByUserId, name: expense.paidByName ?? "?" }
      : null;
  const members = formerPayer ? [...options.members, formerPayer] : options.members;
  const prefix = `edit-${expense.id}`;

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input type="hidden" name="expenseId" value={expense.id} />
      <div className="sm:col-span-2">
        <FormError message={state.error} />
      </div>
      <div className="sm:col-span-2">
        <TextField
          id={`${prefix}-title`}
          name="title"
          label={t("edit.description")}
          maxLength={120}
          defaultValue={values.title}
          error={state.errors?.title}
        />
      </div>
      <TextField
        id={`${prefix}-amount`}
        name="amount"
        label={t("edit.amount")}
        inputMode="decimal"
        defaultValue={values.amount}
        error={state.errors?.amount}
      />
      <TextField
        id={`${prefix}-date`}
        name="spentOn"
        label={t("edit.date")}
        type="date"
        max={options.today}
        // Only a hint for the date picker: the server checks the closed months itself.
        min={options.firstDay ?? undefined}
        defaultValue={values.spentOn}
        error={state.errors?.spentOn}
      />
      <SelectField
        id={`${prefix}-category`}
        name="categoryId"
        label={t("edit.category")}
        defaultValue={values.categoryId}
        error={state.errors?.categoryId}
      >
        {categories.map(item => (
          <option key={item.id} value={item.id}>
            {item.isArchived ? t("edit.archived", { name: item.name }) : item.name}
          </option>
        ))}
      </SelectField>
      <SelectField
        id={`${prefix}-payer`}
        name="paidByUserId"
        label={t("edit.paidBy")}
        defaultValue={values.paidByUserId ?? ""}
        error={state.errors?.paidByUserId}
      >
        <option value="">{t("edit.notSet")}</option>
        {members.map(member => (
          <option key={member.userId} value={member.userId}>
            {member.name}
          </option>
        ))}
      </SelectField>
      <div className="flex justify-end gap-2 pt-2 sm:col-span-2">
        <Button type="button" variant="secondary" size="sm" onClick={onDone}>
          {t("edit.cancel")}
        </Button>
        <Button type="submit" size="sm" pending={pending}>
          {pending ? t("edit.saving") : t("edit.save")}
        </Button>
      </div>
    </form>
  );
}
