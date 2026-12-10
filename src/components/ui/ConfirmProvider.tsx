"use client";

// "Are you sure?" in the app's own dialog (ui/Modal) instead of the browser's confirm(): styled like
// the rest of the app, translated, and the same in every browser. The app shell wraps every page in
// <ConfirmProvider>; components ask with useConfirm() (a Promise<boolean>) or, for a form whose
// submit must be confirmed first, useConfirmSubmit().
import { createContext, use, useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { useTranslations } from "@/i18n/client";

export type ConfirmOptions = {
  /** The question, e.g. "Delete Groceries?". */
  title: string;
  /** More about what happens, under the question. */
  description?: string;
  /** The button that goes ahead, e.g. "Delete". */
  confirmLabel: string;
  /** "danger" (default) for deleting and removing. */
  tone?: "danger" | "primary";
};

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("common");
  // The last question stays set while the dialog closes, so its text doesn't vanish mid-way.
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  // The answer for the question being shown; answered once (the dialog's close event follows).
  const resolver = useRef<((answer: boolean) => void) | null>(null);

  const confirm = useCallback<Confirm>(next => {
    resolver.current?.(false);
    setOptions(next);
    setOpen(true);
    return new Promise<boolean>(resolve => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOpen(false);
  };

  return (
    <ConfirmContext value={confirm}>
      {children}
      <Modal open={open} onClose={() => answer(false)} title={options?.title ?? ""} description={options?.description} placement="center">
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" size="sm" onClick={() => answer(false)}>
            {t("confirm.cancel")}
          </Button>
          <Button variant={options?.tone === "primary" ? "primary" : "danger"} size="sm" data-confirm onClick={() => answer(true)}>
            {options?.confirmLabel}
          </Button>
        </div>
      </Modal>
    </ConfirmContext>
  );
}

/**
 * Asks a question in the confirmation dialog. Outside the app shell (component tests render one
 * component on its own) there's no dialog, so it falls back to the browser's confirm().
 */
export function useConfirm(): Confirm {
  const confirm = use(ConfirmContext);
  return confirm ?? (async options => window.confirm(options.title));
}

/** Forms that were confirmed and are being submitted again: their next submit goes through. */
const approved = new WeakSet<HTMLFormElement>();

/**
 * onSubmit for a form that should ask first: `<form action={…} onSubmit={confirmSubmit({ … })}>`.
 * The submit is held back, and sent again (with the same button) once the person confirms.
 */
export function useConfirmSubmit() {
  const confirm = useConfirm();
  return (options: ConfirmOptions) => (event: FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    if (approved.has(form)) {
      approved.delete(form);
      return;
    }
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    void confirm(options).then(ok => {
      if (!ok || !form.isConnected) return;
      approved.add(form);
      form.requestSubmit(submitter);
    });
  };
}
