"use client";

// The household's own Enable Banking application (owner, on Finances): optional, and only shown when
// they choose to connect a bank. Without one: a short intro and "Set up bank connections", which opens
// the steps and the form. With one: its name, Change (the same form) and Remove. The server checks
// the details with Enable Banking before saving (services/bank.ts, saveBankCredentials).
import { useActionState, useState, useTransition } from "react";
import Button from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/ConfirmProvider";
import TextField, { FormError, FormSuccess } from "@/components/ui/Field";
import PendingSignal from "@/components/ui/PendingSignal";
import { useTranslations } from "@/i18n/client";
import { removeBankSetupAction, saveBankSetupAction, type BankSetupState } from "@/lib/actions/bank";

type BankSetupProps = {
  /** The address to register as a redirect URL in the application. */
  callbackUrl: string;
  /** The saved application's name, or null when the household has none. */
  appName: string | null;
};

export default function BankSetup({ callbackUrl, appName }: BankSetupProps) {
  const t = useTranslations("bank");
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [removing, startRemoving] = useTransition();
  const confirm = useConfirm();

  const remove = async () => {
    if (!(await confirm({ title: t("setup.removeConfirm"), confirmLabel: t("setup.remove") }))) return;
    startRemoving(async () => {
      const state = await removeBankSetupAction();
      setRemoveError(state.error ?? null);
      setSaved(null);
    });
  };

  if (open) {
    return (
      <SetupForm
        callbackUrl={callbackUrl}
        onCancel={() => setOpen(false)}
        onSaved={message => {
          setSaved(message);
          setOpen(false);
        }}
      />
    );
  }

  if (appName) {
    return (
      <div className="space-y-2">
        <FormSuccess message={saved ?? undefined} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{t("setup.using", { name: appName })}</span>
          <button type="button" onClick={() => setOpen(true)} className="text-cyan-300 hover:text-cyan-200">
            {t("setup.change")}
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            data-needs-connection
            onClick={remove}
            disabled={removing}
            aria-busy={removing || undefined}
            className={`text-rose-300 hover:text-rose-200 ${removing ? "is-pending cursor-wait" : ""}`}
          >
            {t("setup.remove")}
            {removing ? <PendingSignal /> : null}
          </button>
        </div>
        {removeError ? (
          <p role="alert" className="text-xs text-rose-300">
            {removeError}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-3 text-sm text-slate-300">
      <p>{t("setup.intro")}</p>
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        {t("setup.start")}
      </Button>
    </div>
  );
}

function SetupForm({ callbackUrl, onCancel, onSaved }: { callbackUrl: string; onCancel: () => void; onSaved: (message: string) => void }) {
  const t = useTranslations("bank");
  // Kept in state, so a failed save (React resets a form after its action) doesn't clear the key.
  const [privateKey, setPrivateKey] = useState("");
  const [copied, setCopied] = useState(false);
  const [state, formAction, pending] = useActionState(async (previous: BankSetupState, formData: FormData) => {
    const next = await saveBankSetupAction(previous, formData);
    if (next.success) onSaved(next.success);
    return next;
  }, {});
  const keyError = state.errors?.privateKey;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopied(true);
    } catch {
      // No clipboard (e.g. not allowed): the address is on screen to copy by hand.
    }
  };

  return (
    <div className="space-y-4 text-sm text-slate-300">
      <div>
        <h3 className="font-semibold text-white">{t("setup.stepsTitle")}</h3>
        <ol className="mt-2 list-decimal space-y-2 pl-5 leading-6">
          <li>
            {t("setup.step1")}{" "}
            <a href="https://enablebanking.com/" target="_blank" rel="noreferrer" className="text-cyan-300 hover:text-cyan-200">
              enablebanking.com
            </a>
          </li>
          <li>
            {t("setup.step2")}
            <span className="mt-1 flex flex-wrap items-center gap-2">
              <code className="border-line rounded-md border bg-slate-950/60 px-2 py-1 text-xs break-all text-slate-100">
                {callbackUrl}
              </code>
              <button type="button" onClick={copy} className="text-xs text-cyan-300 hover:text-cyan-200" aria-live="polite">
                {copied ? t("setup.copied") : t("setup.copy")}
              </button>
            </span>
          </li>
          <li>{t("setup.step3")}</li>
          <li>{t("setup.step4")}</li>
          <li>{t("setup.step5")}</li>
        </ol>
      </div>

      <form action={formAction} className="space-y-3" noValidate>
        <FormError message={state.error} />
        <TextField
          id="appId"
          label={t("setup.appId")}
          hint={t("setup.appIdHint")}
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          defaultValue={state.values?.appId}
          error={state.errors?.appId}
        />
        <div>
          <label htmlFor="privateKey" className="mb-1 block text-sm text-slate-300">
            {t("setup.privateKey")}
          </label>
          <textarea
            id="privateKey"
            value={privateKey}
            onChange={event => setPrivateKey(event.target.value)}
            name="privateKey"
            rows={5}
            autoComplete="off"
            spellCheck={false}
            placeholder="-----BEGIN PRIVATE KEY-----"
            aria-invalid={keyError ? true : undefined}
            aria-describedby={keyError ? "privateKey-error" : "privateKey-hint"}
            className={`rounded-control w-full border bg-slate-950/60 px-4 py-3 font-mono text-xs text-white transition outline-none placeholder:text-slate-500 focus:border-cyan-400 ${
              keyError ? "border-rose-400/70" : "border-line"
            }`}
          />
          {keyError ? (
            <p id="privateKey-error" className="mt-1 text-xs text-rose-300">
              {keyError}
            </p>
          ) : (
            <p id="privateKey-hint" className="mt-1 text-xs text-slate-500">
              {t("setup.privateKeyHint")}
            </p>
          )}
          <label className="mt-2 inline-block cursor-pointer text-xs text-cyan-300 hover:text-cyan-200">
            {t("setup.chooseFile")}
            <input
              type="file"
              accept=".pem,application/x-pem-file,text/plain"
              className="sr-only"
              onChange={async event => {
                const file = event.target.files?.[0];
                if (file) setPrivateKey(await file.text());
              }}
            />
          </label>
        </div>
        <p className="text-xs leading-5 text-slate-400">{t("setup.privacy")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>
            {t("setup.cancel")}
          </Button>
          <Button type="submit" size="sm" pending={pending}>
            {pending ? t("setup.saving") : t("setup.save")}
          </Button>
        </div>
      </form>
    </div>
  );
}
