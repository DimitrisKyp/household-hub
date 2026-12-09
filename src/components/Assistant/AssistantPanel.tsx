"use client";
// The AI assistant's window, open from the "Ask AI" button on every page (AssistantLauncher): a
// chat where the model answers questions about the household's money and about using the app,
// looking things up with read-only tools (/api/assistant). It stays mounted while moving between
// pages, so the conversation carries on; it's gone after a reload.
//
// - Optimistic: a question shows in the conversation at once, marked "Sending…" until the server
//   accepts it (its first event). If it fails before any answer, it stays there marked "Not sent",
//   with Retry and Remove, so nothing typed is lost.
// - Streaming: the answer is shown as it's written, and each lookup as it's made ("Looking up…").
// - Uncertainty: under each answer, what it's based on (the lookups, and when a search read only
//   some of the expenses it matched); a note when it looked nothing up, or stopped early.
// - A non-modal dialog: the page stays usable beside it. Escape closes it.
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Button from "@/components/ui/Button";
import { useTranslations } from "@/i18n/client";
import { CHAT_DAILY_LIMIT, MAX_QUESTION_LENGTH, type ChatError, type ChatEvent, type ChatSource } from "@/lib/assistant-shared";

type Question = { id: number; role: "user"; text: string; status: "sending" | "sent" | "failed"; error?: ChatError };
type Answer = {
  id: number;
  role: "assistant";
  text: string;
  sources: ChatSource[];
  status: "streaming" | "done" | "incomplete";
  /** It failed after part of the answer had arrived. */
  error?: ChatError;
};
type Message = Question | Answer;

export type AssistantPanelProps = {
  open: boolean;
  onClose: () => void;
  /** The window's id, for the button that opens it (aria-controls). */
  id: string;
  /** Its name as shown to people ("Gemini 3.5 Flash-Lite"). */
  modelLabel: string;
  /** Who gets the questions ("gemini", "anthropic"): the note on where the data goes. */
  provider: "gemini" | "anthropic";
  /** For the months and dates in the sources ("en-GB"). */
  dateLocale: string;
};

const SUGGESTIONS = ["thisMonth", "limits", "invite", "thisPage"] as const;

/** The conversation as the server takes it: each question that was answered, and its answer. */
function conversation(messages: Message[]) {
  const turns: { role: "user" | "assistant"; text: string }[] = [];
  messages.forEach((message, index) => {
    const next = messages[index + 1];
    if (message.role === "user" && message.status === "sent" && next?.role === "assistant" && next.text.trim()) {
      turns.push({ role: "user", text: message.text }, { role: "assistant", text: next.text });
    }
  });
  return turns;
}

export default function AssistantPanel({ open, onClose, id, modelLabel, provider, dateLocale }: AssistantPanelProps) {
  const t = useTranslations("assistant");
  const pathname = usePathname();
  const titleId = useId();
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const nextId = useRef(1);
  const abort = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Signing out (the layout goes away) stops the request, and the server stops the model.
  useEffect(() => () => abort.current?.abort(), []);
  // Opening it puts the cursor in the question.
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  // Keep the newest message in view as the answer grows.
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [messages]);

  const busy = messages.some(message => message.status === "sending" || message.status === "streaming");

  const update = (id: number, change: (message: Message) => Message) =>
    setMessages(current => current.map(message => (message.id === id ? change(message) : message)));

  async function ask(text: string, before: Message[]) {
    const question = text.trim();
    if (!question || busy) return;
    const questionId = nextId.current++;
    const answerId = nextId.current++;
    // Optimistic: the question is in the conversation before the server has seen it.
    setMessages([
      ...before,
      { id: questionId, role: "user", text: question, status: "sending" },
      { id: answerId, role: "assistant", text: "", sources: [], status: "streaming" },
    ]);
    setAnnouncement(t("thinking"));
    // A suggestion's button goes away once asked: keep the focus in the window, on the next question.
    input.current?.focus();

    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    let answered = "";
    const accepted = () => update(questionId, message => ({ ...message, status: "sent" }) as Question);
    const fail = (error: ChatError) => {
      setAnnouncement("");
      if (answered.trim()) {
        // Part of the answer arrived: keep it, and say it broke off.
        update(answerId, message => ({ ...message, status: "incomplete", error }) as Answer);
      } else {
        // Nothing arrived: undo the answer, and mark the question as not sent (Retry, Remove).
        setMessages(current =>
          current
            .filter(message => message.id !== answerId)
            .map(
              (message): Message =>
                message.id === questionId && message.role === "user" ? { ...message, status: "failed", error } : message,
            ),
        );
      }
    };

    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [...conversation(before), { role: "user", text: question }], page: pathname }),
        signal: controller.signal,
      });
      if (!response.body || !response.headers.get("Content-Type")?.includes("ndjson")) return fail("failed");

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        // A stream is read one piece after another, in order: waiting in the loop is the point.
        // eslint-disable-next-line no-await-in-loop
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? ""; // the last one may be cut off; it's completed by the next piece
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as ChatEvent;
          if (event.type === "error") return fail(event.error);
          accepted();
          if (event.type === "delta") {
            answered += event.text;
            const text = answered;
            update(answerId, message => ({ ...message, text }));
          } else if (event.type === "source") {
            update(answerId, message => ({ ...message, sources: [...(message as Answer).sources, event.source] }) as Answer);
          } else {
            update(answerId, message => ({ ...message, status: event.status }) as Answer);
            setAnnouncement(t("ready"));
            return;
          }
        }
      }
      fail("failed"); // ended without finishing
    } catch {
      if (!controller.signal.aborted) fail("failed");
    }
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!draft.trim() || busy) return;
    const text = draft;
    setDraft("");
    void ask(text, messages);
  }

  // Enter sends; Shift+Enter starts a new line.
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  function retry(message: Question) {
    void ask(
      message.text,
      messages.filter(item => item.id !== message.id),
    );
  }

  function remove(message: Question) {
    setMessages(current => current.filter(item => item.id !== message.id));
    input.current?.focus();
  }

  function startOver() {
    abort.current?.abort();
    setMessages([]);
    setAnnouncement("");
    input.current?.focus();
  }

  const month = (value: string) =>
    new Intl.DateTimeFormat(dateLocale, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}-01T00:00:00Z`));
  const date = (value: string) =>
    new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

  /** A lookup in words: "Expenses matching “coffee” in Groceries, 1 Nov 2026 – 30 Nov 2026". */
  function sourceLabel(source: ChatSource) {
    if (source.tool === "spending_by_month") {
      if (!source.from || !source.to) return t("sources.spendingAny");
      return source.from === source.to
        ? t("sources.spendingMonth", { month: month(source.from) })
        : t("sources.spending", { from: month(source.from), to: month(source.to) });
    }
    if (source.tool === "budget_overview") return t("sources.budget");
    if (source.tool === "app_help") return t("sources.help", { topic: source.topic ? t(`topics.${source.topic}`) : "…" });
    const parts = [
      source.text ? t("sources.matching", { text: source.text }) : null,
      source.category ? t("sources.inCategory", { category: source.category }) : null,
      source.from || source.to
        ? t("sources.between", { from: source.from ? date(source.from) : "…", to: source.to ? date(source.to) : "…" })
        : t("sources.allTime"),
    ].filter(Boolean);
    return t("sources.expenses", { details: parts.join(", ") });
  }

  return (
    <div
      id={id}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      hidden={!open}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
      className="fixed inset-x-2 top-16 bottom-2 z-50 flex flex-col gap-3 rounded-2xl border border-white/10 bg-slate-900/95 p-4 text-white shadow-2xl shadow-black/40 backdrop-blur sm:inset-x-auto sm:top-auto sm:right-4 sm:bottom-20 sm:h-[min(40rem,calc(100dvh-7rem))] sm:w-[26rem]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-lg font-semibold">
            {t("title")}
          </h2>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            {t("subtitle")} {t(`dataNote.${provider}`)}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {messages.length ? (
            <Button type="button" variant="secondary" size="xs" onClick={startOver}>
              {t("clear")}
            </Button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("close")}
            className="rounded-lg border border-white/10 px-2 py-1 text-sm text-slate-300 hover:border-cyan-400/40 hover:text-white"
          >
            ✕
          </button>
        </div>
      </div>
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {messages.length ? (
        <div ref={log} className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <ol className="flex flex-col gap-3" aria-label={t("conversation")} aria-busy={busy}>
            {messages.map(message =>
              message.role === "user" ? (
                <li key={message.id} className="flex flex-col items-end gap-1">
                  <p
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
                      message.status === "failed" ? "border border-rose-400/40 bg-rose-400/10 text-rose-50" : "bg-cyan-500/15 text-white"
                    } ${message.status === "sending" ? "opacity-70" : ""}`}
                  >
                    <span className="sr-only">{t("you")} </span>
                    {message.text}
                  </p>
                  {message.status === "sending" ? <p className="text-xs text-slate-400">{t("sending")}</p> : null}
                  {message.status === "failed" ? (
                    <div className="flex flex-wrap items-center justify-end gap-2" role="alert">
                      <p className="text-xs text-rose-200">
                        {t("notSent")} {t(`errors.${message.error ?? "failed"}`, { limit: CHAT_DAILY_LIMIT })}
                      </p>
                      <Button type="button" variant="secondary" size="xs" onClick={() => retry(message)} disabled={busy}>
                        {t("retry")}
                      </Button>
                      <Button type="button" variant="secondary" size="xs" onClick={() => remove(message)}>
                        {t("remove")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ) : (
                <li key={message.id} className="flex flex-col items-start gap-1.5">
                  <div className="max-w-[92%] rounded-2xl bg-white/5 px-3 py-2 text-sm leading-6 text-slate-100">
                    <span className="sr-only">{t("assistant")} </span>
                    {message.text ? (
                      <span className="whitespace-pre-wrap">{message.text}</span>
                    ) : (
                      <span className="text-slate-400">
                        {message.sources.length
                          ? t("lookingUp", { what: sourceLabel(message.sources[message.sources.length - 1]) })
                          : t("thinking")}
                      </span>
                    )}
                    {message.status === "streaming" ? (
                      <span aria-hidden="true" className="ml-0.5 animate-pulse">
                        ▍
                      </span>
                    ) : null}
                  </div>

                  {message.status !== "streaming" ? (
                    <div className="flex max-w-[92%] flex-col gap-1 text-xs text-slate-400">
                      {message.sources.length ? (
                        <>
                          <p>{t("basedOn")}</p>
                          <ul className="flex flex-col gap-0.5" aria-label={t("basedOn")}>
                            {message.sources.map((source, index) => (
                              <li key={index} className={source.ok ? "" : "text-amber-200"}>
                                {source.ok ? "✓ " : "⚠ "}
                                {sourceLabel(source)}
                                {!source.ok ? ` (${t("sources.failed")})` : null}
                                {source.ok && source.matched !== undefined && source.read !== undefined ? (
                                  <span className={source.read < source.matched ? "text-amber-200" : ""}>
                                    {" "}
                                    {source.read < source.matched
                                      ? t("sources.partial", { read: source.read, matched: source.matched })
                                      : t("sources.found", { count: source.matched })}
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : message.status === "done" ? (
                        <p className="text-amber-200">{t("notChecked")}</p>
                      ) : null}
                      {message.status === "incomplete" ? (
                        <p className="text-amber-200" role={message.error ? "alert" : undefined}>
                          {message.error ? t(`errors.${message.error}`, { limit: CHAT_DAILY_LIMIT }) : t("cutOff")}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              ),
            )}
          </ol>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          <p className="text-sm text-slate-300">{t("empty")}</p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map(key => (
              <Button key={key} type="button" variant="secondary" size="xs" onClick={() => void ask(t(`suggestions.${key}`), messages)}>
                {t(`suggestions.${key}`)}
              </Button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={submit} className="flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-xs text-slate-300">
          {t("question")}
          <textarea
            ref={input}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            maxLength={MAX_QUESTION_LENGTH}
            rows={2}
            placeholder={t("placeholder")}
            className="resize-y rounded-lg border border-white/15 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500"
          />
        </label>
        <Button type="submit" size="sm" disabled={busy || !draft.trim()} pending={busy}>
          {busy ? t("answering") : t("send")}
        </Button>
      </form>
      <p className="text-xs text-slate-400">{t("disclaimer", { model: modelLabel })}</p>
    </div>
  );
}
