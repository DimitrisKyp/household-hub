"use client";

// Loads the page's server data again (e.g. after another service failed), showing progress.
import { useRouter } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import { useTranslations } from "@/i18n/client";

export default function RetryButton({ children }: { children?: ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const t = useTranslations("errors");
  return (
    <Button pending={pending} data-needs-connection onClick={() => startTransition(() => router.refresh())} variant="secondary" size="xs">
      {children ?? t("tryAgain")}
    </Button>
  );
}
