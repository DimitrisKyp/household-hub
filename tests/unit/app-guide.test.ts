// The app guide the AI assistant reads (lib/app-guide.ts): every button, field and page it names
// must be one the app really shows, so its how-tos stay true as the pages change.
import { describe, expect, it, vi } from "vitest";
import { MESSAGES } from "@/i18n/messages";
import { APP_GUIDE, guideLabels, labelPath, messageAt } from "@/lib/app-guide";
import { HELP_TOPICS } from "@/lib/assistant-shared";
import { translatedLabels } from "@/lib/services/assistant";

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));

const english = MESSAGES.en as unknown as Parameters<typeof labelPath>[0];

describe("APP_GUIDE", () => {
  it("has an entry for every topic", () => {
    for (const topic of HELP_TOPICS) expect(APP_GUIDE[topic].length).toBeGreaterThan(100);
  });

  it.each(HELP_TOPICS)("names only labels the app shows (%s)", topic => {
    const missing = guideLabels(APP_GUIDE[topic]).filter(label => !labelPath(english, label));
    expect(missing).toEqual([]);
  });
});

describe("translatedLabels", () => {
  it("gives the Greek for the guide's labels, and nothing for English", () => {
    const labels = translatedLabels(APP_GUIDE.dashboard, "el")!;
    const path = labelPath(english, "Add expense")!;
    expect(labels["Add expense"]).toBe(messageAt(MESSAGES.el as unknown as Parameters<typeof labelPath>[0], path));
    expect(labels["Add expense"]).not.toBe("Add expense");
    expect(translatedLabels(APP_GUIDE.dashboard, "en")).toBeUndefined();
  });
});
