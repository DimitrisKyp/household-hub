"use client";
// "Ask about your household" on the Insights page: a chat where the AI model answers questions about
// the household's money, looking the numbers up with read-only tools (/api/insights/chat).
//
// - Optimistic: a question shows in the conversation at once, marked "Sending…" until the server
//   accepts it (its first event). If it fails before any answer, it stays there marked "Not sent",
//   with Retry and Remove, so nothing typed is lost.
// - Streaming: the answer is shown as it's written, and each lookup as it's made ("Looking up…").
// - Uncertainty: under each answer, what it's based on (the lookups, and when a search read only
//   some of the expenses it matched); a note when it looked nothing up, or stopped early.
// The conversation lives in this component only: it's gone after leaving the page, by design.
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Button from "@/components/ui/Button";
import { useTranslations } from "@/i18n/client";
import { CHAT_DAILY_LIMIT, MAX_QUESTION_LENGTH, type ChatError, type ChatEvent, type ChatSource } from "@/lib/household-chat-shared";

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

type Props = {
  /** Its name as shown to people ("Gemini 3.5 Flash-Lite"). */
  modelLabel: string;
  /** For the months and dates in the sources ("en-GB"). */
  dateLocale: string;
};

const SUGGESTIONS = ["thisMonth", "biggest", "limits"] as const;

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

export default function AskHousehold({ modelLabel, dateLocale }: Props) {
  const t = useTranslations("insights");
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const nextId = useRef(1);
  const abort = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  // Leaving the page stops the request (and the server stops the model).
  useEffect(() => () => abort.current?.abort(), []);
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
    setAnnouncement(t("chat.thinking"));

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
      const response = await fetch("/api/insights/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: [...conversation(before), { role: "user", text: question }] }),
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
            setAnnouncement(t("chat.ready"));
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

  const month = (value: string) =>
    new Intl.DateTimeFormat(dateLocale, { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${value}-01T00:00:00Z`));
  const date = (value: string) =>
    new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${value}T00:00:00Z`));

  /** A lookup in words: "Expenses matching “coffee” in Groceries, 1 Nov 2026 – 30 Nov 2026". */
  function sourceLabel(source: ChatSource) {
    if (source.tool === "spending_by_month") {
      if (!source.from || !source.to) return t("chat.sources.spendingAny");
      return source.from === source.to
        ? t("chat.sources.spendingMonth", { month: month(source.from) })
        : t("chat.sources.spending", { from: month(source.from), to: month(source.to) });
    }
    if (source.tool === "budget_overview") return t("chat.sources.budget");
    const parts = [
      source.text ? t("chat.sources.matching", { text: source.text }) : null,
      source.category ? t("chat.sources.inCategory", { category: source.category }) : null,
      source.from || source.to
        ? t("chat.sources.between", { from: source.from ? date(source.from) : "…", to: source.to ? date(source.to) : "…" })
        : t("chat.sources.allTime"),
    ].filter(Boolean);
    return t("chat.sources.expenses", { details: parts.join(", ") });
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="sr-only" role="status">
        {announcement}
      </p>

      {messages.length ? (
        <div ref={log} className="max-h-[32rem] overflow-y-auto rounded-xl border border-white/10 bg-slate-950/40 p-3">
          <ol className="flex flex-col gap-3" aria-label={t("chat.conversation")} aria-busy={busy}>
            {messages.map(message =>
              message.role === "user" ? (
                <li key={message.id} className="flex flex-col items-end gap-1">
                  <p
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
                      message.status === "failed" ? "border border-rose-400/40 bg-rose-400/10 text-rose-50" : "bg-cyan-500/15 text-white"
                    } ${message.status === "sending" ? "opacity-70" : ""}`}
                  >
                    <span className="sr-only">{t("chat.you")} </span>
                    {message.text}
                  </p>
                  {message.status === "sending" ? <p className="text-xs text-slate-400">{t("chat.sending")}</p> : null}
                  {message.status === "failed" ? (
                    <div className="flex flex-wrap items-center justify-end gap-2" role="alert">
                      <p className="text-xs text-rose-200">
                        {t("chat.notSent")} {t(`chat.errors.${message.error ?? "failed"}`, { limit: CHAT_DAILY_LIMIT })}
                      </p>
                      <Button type="button" variant="secondary" size="xs" onClick={() => retry(message)} disabled={busy}>
                        {t("chat.retry")}
                      </Button>
                      <Button type="button" variant="secondary" size="xs" onClick={() => remove(message)}>
                        {t("chat.remove")}
                      </Button>
                    </div>
                  ) : null}
                </li>
              ) : (
                <li key={message.id} className="flex flex-col items-start gap-1.5">
                  <div className="max-w-[92%] rounded-2xl bg-white/5 px-3 py-2 text-sm leading-6 text-slate-100">
                    <span className="sr-only">{t("chat.assistant")} </span>
                    {message.text ? (
                      <span className="whitespace-pre-wrap">{message.text}</span>
                    ) : (
                      <span className="text-slate-400">
                        {message.sources.length
                          ? t("chat.lookingUp", { what: sourceLabel(message.sources[message.sources.length - 1]) })
                          : t("chat.thinking")}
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
                          <p>{t("chat.basedOn")}</p>
                          <ul className="flex flex-col gap-0.5" aria-label={t("chat.basedOn")}>
                            {message.sources.map((source, index) => (
                              <li key={index} className={source.ok ? "" : "text-amber-200"}>
                                {source.ok ? "✓ " : "⚠ "}
                                {sourceLabel(source)}
                                {!source.ok ? ` (${t("chat.sources.failed")})` : null}
                                {source.ok && source.matched !== undefined && source.read !== undefined ? (
                                  <span className={source.read < source.matched ? "text-amber-200" : ""}>
                                    {" "}
                                    {source.read < source.matched
                                      ? t("chat.sources.partial", { read: source.read, matched: source.matched })
                                      : t("chat.sources.found", { count: source.matched })}
                                  </span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : message.status === "done" ? (
                        <p className="text-amber-200">{t("chat.notChecked")}</p>
                      ) : null}
                      {message.status === "incomplete" ? (
                        <p className="text-amber-200" role={message.error ? "alert" : undefined}>
                          {message.error ? t(`chat.errors.${message.error}`, { limit: CHAT_DAILY_LIMIT }) : t("chat.cutOff")}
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
        <div className="flex flex-col gap-2">
          <p className="text-sm text-slate-300">{t("chat.empty")}</p>
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map(key => (
              <Button
                key={key}
                type="button"
                variant="secondary"
                size="xs"
                onClick={() => void ask(t(`chat.suggestions.${key}`), messages)}
              >
                {t(`chat.suggestions.${key}`)}
              </Button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1 text-xs text-slate-300">
          {t("chat.question")}
          <textarea
            ref={input}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            maxLength={MAX_QUESTION_LENGTH}
            rows={2}
            placeholder={t("chat.placeholder")}
            className="resize-y rounded-lg border border-white/15 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500"
          />
        </label>
        <Button type="submit" size="sm" disabled={busy || !draft.trim()} pending={busy}>
          {busy ? t("chat.answering") : t("chat.send")}
        </Button>
      </form>
      <p className="text-xs text-slate-400">{t("chat.disclaimer", { model: modelLabel })}</p>
    </div>
  );
}
