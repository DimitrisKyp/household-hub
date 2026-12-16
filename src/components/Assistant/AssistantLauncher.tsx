"use client";
// The "Ask AI" button at the bottom right of every signed-in page, and the assistant's window it
// opens (AssistantPanel). The window's code is only downloaded the first time it's opened (or when
// the pointer comes near the button), and it then stays mounted, hidden when closed, so the
// conversation carries on from page to page.
import dynamic from "next/dynamic";
import { useId, useRef, useState } from "react";
import { useOffline } from "@/hooks/useOffline";
import { useTranslations } from "@/i18n/client";
import type { AssistantPanelProps } from "@/components/Assistant/AssistantPanel";

const loadPanel = () => import("@/components/Assistant/AssistantPanel");
const AssistantPanel = dynamic(loadPanel, { ssr: false });

type Props = Pick<AssistantPanelProps, "modelLabel" | "provider" | "dateLocale">;

export default function AssistantLauncher(props: Props) {
  const t = useTranslations("assistant");
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const offline = useOffline();

  function close() {
    setOpen(false);
    button.current?.focus();
  }

  // It can't answer offline, and its window may not be downloaded. Once opened it stays, to read.
  if (offline && !opened) return null;

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={opened ? panelId : undefined}
        aria-label={t("launcherLabel")}
        onPointerEnter={() => void loadPanel()}
        onFocus={() => void loadPanel()}
        onClick={() => {
          setOpened(true);
          setOpen(value => !value);
        }}
        className="bg-accent text-on-accent hover:bg-accent-hover fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold shadow-lg shadow-black/30"
      >
        <span aria-hidden="true">✦</span>
        {t("launcher")}
      </button>
      {opened ? <AssistantPanel {...props} id={panelId} open={open} onClose={close} /> : null}
    </>
  );
}
