"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "assistant"; text: string; images?: string[]; failed?: boolean };
type Config = { name: string; welcome: string | null; suggestions: string[] };

type Ctx = { enabled: boolean; open: (prefill?: string) => void };
const AgentContext = createContext<Ctx>({ enabled: false, open: () => {} });

export function useAgent() {
  return useContext(AgentContext);
}

export function AgentProvider({
  enabled,
  sellerName,
  children,
}: {
  enabled: boolean;
  sellerName: string;
  children: React.ReactNode;
}) {
  const [isOpen, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<string | undefined>();
  const open = useCallback((text?: string) => {
    setPrefill(text);
    setOpen(true);
  }, []);
  return (
    <AgentContext.Provider value={{ enabled, open }}>
      {children}
      {enabled ? (
        <AgentDrawer open={isOpen} onClose={() => setOpen(false)} prefill={prefill} sellerName={sellerName} />
      ) : null}
    </AgentContext.Provider>
  );
}

export function AgentButton() {
  const { enabled, open } = useAgent();
  if (!enabled) return null;
  return (
    <button type="button" onClick={() => open()} className="btn btn-primary btn-sm" aria-haspopup="dialog">
      <ChatIcon />
      <span className="hidden sm:inline">Preguntale a Agentuki</span>
      <span className="sm:hidden">Agentuki</span>
    </button>
  );
}

function AgentDrawer({
  open,
  onClose,
  prefill,
  sellerName,
}: {
  open: boolean;
  onClose: () => void;
  prefill?: string;
  sellerName: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [config, setConfig] = useState<Config>({ name: "Agentuki", welcome: null, suggestions: [] });
  const [messages, setMessages] = useState<Msg[]>([]);
  const [handedOff, setHandedOff] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadHistory = useCallback(async () => {
    const res = await fetch("/api/agente", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "No pudimos abrir Agentuki.");
    if (data.config) setConfig(data.config);
    setMessages(data.messages ?? []);
    setHandedOff(!!data.handed_off);
  }, []);

  useEffect(() => {
    if (!open || loaded) return;
    loadHistory()
      .then(() => setLoaded(true))
      .catch((e) => {
        setError(e.message);
        setLoaded(true);
      });
  }, [open, loaded, loadHistory]);

  useEffect(() => {
    if (open && prefill) setText(prefill);
  }, [open, prefill]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  // Si una persona tomó la conversación, sus respuestas llegan por el historial.
  useEffect(() => {
    if (!open || !handedOff) return;
    const id = setInterval(() => loadHistory().catch(() => {}), 8000);
    return () => clearInterval(id);
  }, [open, handedOff, loadHistory]);

  async function send(body: string) {
    const clean = body.trim();
    if (!clean || sending) return;
    setError(null);
    setMessages((m) => [...m, { role: "user", text: clean }]);
    setText("");
    setSending(true);
    try {
      const res = await fetch("/api/agente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: clean }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Agentuki no pudo responder.");
      setHandedOff(!!data.handed_off);
      if (data.reply || data.images?.length) {
        setMessages((m) => [...m, { role: "assistant", text: data.reply ?? "", images: data.images }]);
      }
    } catch (e) {
      setMessages((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, failed: true } : x)));
      setError(e instanceof Error ? e.message : "Agentuki no pudo responder.");
    } finally {
      setSending(false);
    }
  }

  const empty = loaded && messages.length === 0;
  // Preguntas pensadas para vendedores (las del widget de la agencia están escritas para viajeros).
  const suggestions = [
    "Comparame 3 hoteles con pileta en Bariloche del 10 al 14 de enero, 2 adultos, con desayuno y cancelación gratis",
    "Mi cliente quiere all inclusive en Maragogi para febrero, 2 adultos y 1 menor: ¿qué opciones tengo?",
    "¿Qué actividades le puedo sumar a una familia que va a Tenerife?",
    "Explicame las diferencias entre tarifa reembolsable y no reembolsable para este destino",
  ];

  return (
    <>
      <div
        className={`fixed inset-0 z-40 bg-ink/30 transition-opacity ${open ? "opacity-100" : "opacity-0 pointer-events-none"}`}
        onClick={onClose}
        aria-hidden
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Chat con ${config.name}`}
        className={`fixed z-50 top-0 right-0 h-dvh w-full sm:w-[440px] bg-surface border-l border-line flex flex-col transition-transform duration-200 ${
          open ? "translate-x-0 shadow-2xl" : "translate-x-full invisible"
        }`}
        {...(!open ? { inert: true } : {})}
      >
        <div className="h-16 px-4 flex items-center gap-3 border-b border-line">
          <span className="size-9 rounded-full bg-monte text-white grid place-items-center">
            <ChatIcon />
          </span>
          <div className="leading-tight">
            <div className="font-[800]">{config.name}</div>
            <div className="text-[0.8rem] text-muted">Busca en el inventario y compara tarifas</div>
          </div>
          <button type="button" onClick={onClose} className="ml-auto btn btn-ghost btn-sm !px-3" aria-label="Cerrar chat">
            Cerrar
          </button>
        </div>

        <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-5 space-y-4" aria-live="polite">
          {!loaded ? <div className="skeleton h-16 w-4/5" /> : null}
          {empty ? (
            <div>
              <p className="text-[1.05rem]">
                {`Hola, ${sellerName}. Contame qué busca tu cliente y te armo opciones comparadas: precio, régimen y cancelación.`}
              </p>
              <div className="mt-4 flex flex-col gap-2">
                {suggestions.slice(0, 4).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="text-left px-3 py-2.5 rounded-[var(--radius-sm)] border border-line hover:border-monte hover:bg-monte-50 text-[0.95rem]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {messages.map((m, i) => (
            <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
              <div
                className={`max-w-[88%] rounded-[var(--radius-md)] px-3.5 py-2.5 text-[0.95rem] ${
                  m.role === "user" ? "bg-monte text-white rounded-br-[4px]" : "bg-paper rounded-bl-[4px]"
                }`}
              >
                {m.text ? <RichText text={m.text} light={m.role === "user"} /> : null}
                {m.images?.length ? (
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    {m.images.slice(0, 4).map((src) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={src} src={src} alt="" className="rounded-[var(--radius-sm)] aspect-[4/3] object-cover w-full" loading="lazy" />
                    ))}
                  </div>
                ) : null}
                {m.failed ? <div className="mt-1 text-[0.8rem] opacity-80">No se envió</div> : null}
              </div>
            </div>
          ))}
          {sending ? (
            <div className="flex justify-start">
              <div className="bg-paper rounded-[var(--radius-md)] rounded-bl-[4px] px-3.5 py-3 w-48">
                <div className="text-[0.85rem] text-muted mb-2">{config.name} está buscando…</div>
                <div className="lane lane-moving" />
              </div>
            </div>
          ) : null}
          {handedOff ? (
            <p className="pill tone-warn !rounded-md !px-3 !py-2">Una persona del equipo va a seguir esta conversación.</p>
          ) : null}
          {error ? (
            <p role="alert" className="pill tone-bad !rounded-md !px-3 !py-2">
              {error}
            </p>
          ) : null}
        </div>

        <form
          className="border-t border-line p-3 flex gap-2 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <label htmlFor="agent-input" className="sr-only">
            Mensaje para {config.name}
          </label>
          <textarea
            id="agent-input"
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(text);
              }
            }}
            rows={Math.min(5, Math.max(1, text.split("\n").length))}
            placeholder="Escribí tu consulta"
            className="field !min-h-[48px] resize-none"
            maxLength={1500}
          />
          <button className="btn btn-primary" disabled={sending || !text.trim()}>
            Enviar
          </button>
        </form>
      </aside>
    </>
  );
}

/** Texto con saltos de línea, **negritas** y links clickeables. Sin HTML del servidor. */
function RichText({ text, light }: { text: string; light?: boolean }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 break-words">
      {lines.map((line, i) =>
        line.trim() === "" ? null : (
          <p key={i}>
            {line.split(/(\*\*[^*]+\*\*|https?:\/\/[^\s)]+)/g).map((part, j) => {
              if (part.startsWith("**") && part.endsWith("**")) return <strong key={j}>{part.slice(2, -2)}</strong>;
              if (/^https?:\/\//.test(part))
                return (
                  <a
                    key={j}
                    href={part}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`underline underline-offset-2 font-semibold ${light ? "text-white" : "text-monte"}`}
                  >
                    {part.length > 48 ? `${part.slice(0, 45)}…` : part}
                  </a>
                );
              return <span key={j}>{part}</span>;
            })}
          </p>
        ),
      )}
    </div>
  );
}

function ChatIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" strokeLinejoin="round" />
    </svg>
  );
}
