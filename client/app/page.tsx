"use client";

import { FormEvent, useMemo, useState } from "react";

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  toolLog?: string[];
};

export default function Home() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const canSend = useMemo(() => input.trim().length > 0 && !loading, [input, loading]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSend) return;

    const userMessage: ChatMessage = { role: "user", content: input.trim() };
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Chat request failed");

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.response,
          toolLog: data.toolLog ?? [],
        },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unexpected error";
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: `I hit an error: ${message}` },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_0_0,#ffe5c2_0%,#ffd6e7_40%,#d7f3ff_100%)] px-4 py-8 md:px-8">
      <main className="mx-auto flex min-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-black/10 bg-white/85 shadow-2xl backdrop-blur">
        <header className="border-b border-black/10 px-5 py-4 md:px-8 md:py-5">
          <h1 className="text-2xl font-black tracking-tight text-zinc-900 md:text-3xl">Notes Assistant</h1>
          <p className="text-sm text-zinc-600 md:text-base">
            Talk naturally. The assistant decides when to call MCP tools for create, list, read, and delete.
          </p>
        </header>

        <section className="flex-1 space-y-4 overflow-y-auto p-4 md:p-6">
          {messages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-zinc-50 p-4 text-sm text-zinc-600">
              Try: Create a note called Sprint Review with points about blockers and demos.
            </div>
          ) : null}

          {messages.map((msg, idx) => (
            <article key={idx} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed md:text-base ${
                  msg.role === "user"
                    ? "bg-zinc-900 text-white"
                    : "border border-zinc-200 bg-white text-zinc-900"
                }`}
              >
                <p className="whitespace-pre-wrap">{msg.content}</p>
                {msg.toolLog && msg.toolLog.length > 0 ? (
                  <div className="mt-3 rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600">
                    {msg.toolLog.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </div>
                ) : null}
              </div>
            </article>
          ))}
        </section>

        <form onSubmit={onSubmit} className="border-t border-black/10 bg-white/80 p-4 md:p-5">
          <div className="flex gap-2 md:gap-3">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask me to create, list, read, or delete notes"
              className="flex-1 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-sm outline-none ring-orange-300 transition focus:border-orange-400 focus:ring-2 md:text-base"
            />
            <button
              type="submit"
              disabled={!canSend}
              className="rounded-xl bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-orange-600 disabled:cursor-not-allowed disabled:bg-zinc-300 md:text-base"
            >
              {loading ? "Thinking..." : "Send"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
