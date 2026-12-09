"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { dateTime, money, stamp } from "@/lib/format";
import { dayLabel, flightInfoOf, flightStatus } from "@/lib/flights";
import type { Order } from "@/lib/types";

export type OpsItem = { order: Order; bookingId: string | null; title: string | null; fare: string | null; seller: string };

/** Vuelos de la agencia para resolver: aprobar o rechazar los pedidos, y marcar qué pasó al emitir. */
export function FlightOps({ open, closed, readOnly }: { open: OpsItem[]; closed: OpsItem[]; readOnly: boolean }) {
  const toApprove = open.filter((i) => i.order.status === "draft");
  const toIssue = open
    .filter((i) => i.order.status === "pending_supplier")
    .sort((a, b) =>
      (flightInfoOf(a.order)?.ticketing_time_limit ?? "9").localeCompare(flightInfoOf(b.order)?.ticketing_time_limit ?? "9"),
    );
  return (
    <div className="mt-6 space-y-8">
      {readOnly ? (
        <p className="pill tone-warn !rounded-md !px-3 !py-2">Tu usuario es de solo lectura: ves las reservas pero no podés aprobar ni emitir.</p>
      ) : null}
      <Section title="Para aprobar" empty="No hay reservas de vuelos esperando aprobación." items={toApprove} readOnly={readOnly} />
      <Section title="Para emitir" empty="No hay reservas esperando la emisión." items={toIssue} readOnly={readOnly} />
      {closed.length ? (
        <details>
          <summary className="cursor-pointer font-[800] text-[1.05rem]">Resueltas hace poco ({closed.length})</summary>
          <ul className="mt-3 space-y-2">
            {closed.map((i) => (
              <li key={i.order.id}>
                <Summary item={i} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

function Section({ title, empty, items, readOnly }: { title: string; empty: string; items: OpsItem[]; readOnly: boolean }) {
  return (
    <section aria-labelledby={`h-${title}`}>
      <h2 id={`h-${title}`} className="font-[800] text-[1.25rem] mb-3">
        {title} {items.length ? <span className="text-muted font-semibold">({items.length})</span> : null}
      </h2>
      {items.length ? (
        <ul className="space-y-3">
          {items.map((i) => (
            <li key={i.order.id}>
              <OpsCard item={i} readOnly={readOnly} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="card p-5 text-muted">{empty}</p>
      )}
    </section>
  );
}

function Legs({ order }: { order: Order }) {
  const legs = flightInfoOf(order)?.itinerary?.legs ?? [];
  return (
    <ul className="space-y-1">
      {legs.map((l, i) => (
        <li key={i} className="num text-[0.95rem]">
          <span className="font-bold first-letter:uppercase inline-block min-w-[92px]">{dayLabel(l.departure_local)}</span>
          {`${l.departure_local.slice(11, 16)} ${l.origin} → ${l.arrival_local.slice(11, 16)} ${l.destination}`}
          <span className="text-muted">{` · ${l.flights.join(" + ")}`}</span>
        </li>
      ))}
    </ul>
  );
}

function Summary({ item }: { item: OpsItem }) {
  const info = flightInfoOf(item.order);
  const st = flightStatus(item.order, info);
  const legs = info?.itinerary?.legs ?? [];
  const title = item.title ?? (legs.length ? `${legs[0].origin} → ${legs[0].destination}` : "Vuelo");
  return (
    <div className="card p-4 flex flex-wrap items-center gap-3 justify-between">
      <div className="min-w-0">
        <div className="font-bold truncate">{title}</div>
        <div className="text-[0.9rem] text-muted">
          {travelerNames(item.order)} · {item.seller}
        </div>
      </div>
      <span className={`pill tone-${st.tone}`}>{st.label}</span>
    </div>
  );
}

function travelerNames(order: Order) {
  return (order.traveler_data ?? []).map((t) => `${t.name?.given ?? ""} ${t.name?.family ?? ""}`.trim()).join(", ");
}

function OpsCard({ item, readOnly }: { item: OpsItem; readOnly: boolean }) {
  const router = useRouter();
  const { order } = item;
  const info = flightInfoOf(order);
  const st = flightStatus(order, info);
  const draft = order.status === "draft";
  const [mode, setMode] = useState<"" | "reject" | "ticketed" | "other">("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [other, setOther] = useState<"problem" | "cancelled" | "expired">("problem");
  const [tickets, setTickets] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; relogin?: boolean } | null>(null);
  const travelers = order.traveler_data ?? [];
  const locator = (info?.booking_references?.find((r) => r.kind === "airline") ?? info?.booking_references?.[0])?.locator;
  const tl = info?.ticketing_time_limit;
  const urgent = tl ? new Date(tl).getTime() - Date.now() < 24 * 3600 * 1000 : false;

  async function send(body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/gestion/vuelos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, ...body }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResult({ ok: false, text: data.error || "No se pudo.", relogin: !!data.relogin });
        if (res.status === 409) router.refresh();
        return;
      }
      setResult({ ok: true, text: `${data.label}. ${data.detail ?? ""}` });
      setMode("");
      router.refresh();
    } catch {
      setResult({ ok: false, text: "No pudimos conectarnos. Probá de nuevo." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <article id={order.id} className="card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-[800] text-[1.1rem]">{item.title ?? "Vuelo"}</h3>
          <div className="text-[0.9rem] text-muted">
            Vendió: {item.seller} · {stamp(order.created_at ?? "")}
          </div>
        </div>
        <div className="text-right">
          <span className={`pill tone-${st.tone}`}>{st.label}</span>
          <div className="num font-[800] text-[1.15rem] mt-1">{money(order.total_price.total)}</div>
        </div>
      </div>

      <div className="mt-3 grid gap-4 md:grid-cols-[1fr_1fr]">
        <div>
          <Legs order={order} />
          {item.fare ? <div className="text-[0.9rem] text-muted mt-1">Tarifa {item.fare}</div> : null}
        </div>
        <div className="text-[0.95rem]">
          <div className="font-semibold">Pasajeros</div>
          <ul className="text-muted">
            {travelers.map((t) => (
              <li key={t.ref}>
                {`${t.name?.given ?? ""} ${t.name?.family ?? ""}`.trim()}
                {t.birth_date ? ` · nac. ${t.birth_date}` : ""}
                {t.documents?.[0]?.number ? ` · doc. ${t.documents[0].number}` : ""}
              </li>
            ))}
          </ul>
          {locator ? <div className="mt-1">Código de la aerolínea: <span className="num font-bold">{locator}</span></div> : null}
          {tl ? (
            <div className={`mt-1 ${urgent ? "text-bad font-bold" : ""}`}>
              Emitir antes de {dateTime(tl)}
              {info?.time_limit_source === "estimated" ? " (estimado)" : ""}
            </div>
          ) : null}
          {item.bookingId ? (
            <Link href={`/reservas/${item.bookingId}`} className="text-monte font-semibold underline underline-offset-4 text-[0.9rem]">
              Ver la reserva
            </Link>
          ) : null}
        </div>
      </div>

      {!readOnly ? (
        <div className="mt-4 pt-4 border-t border-line">
          {draft ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() =>
                  send({ action: "approve" }, "Al aprobar, se reserva en la aerolínea con el precio de este momento. ¿Seguimos?")
                }
              >
                {busy ? "Aprobando…" : "Aprobar y reservar"}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setMode(mode === "reject" ? "" : "reject")}>
                Rechazar
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => setMode(mode === "ticketed" ? "" : "ticketed")}>
                Marcar emitido
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setMode(mode === "other" ? "" : "other")}>
                Otro resultado
              </button>
            </div>
          )}

          {mode === "reject" ? (
            <form
              className="mt-3 space-y-2 max-w-[520px]"
              onSubmit={(e) => {
                e.preventDefault();
                send({ action: "reject", reason });
              }}
            >
              <label className="label" htmlFor={`r-${order.id}`}>
                Motivo (lo ve el vendedor)
              </label>
              <textarea id={`r-${order.id}`} className="field min-h-[80px]" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
              <button className="btn btn-ghost btn-sm" disabled={busy}>
                Confirmar rechazo
              </button>
            </form>
          ) : null}

          {mode === "ticketed" ? (
            <form
              className="mt-3 space-y-2 max-w-[560px]"
              onSubmit={(e) => {
                e.preventDefault();
                send({
                  action: "ticketed",
                  tickets: travelers.map((t) => ({ traveler_ref: t.ref, number: (tickets[t.ref] ?? "").trim() })),
                  note: note || undefined,
                });
              }}
            >
              <p className="text-[0.9rem] text-muted">Después de emitir en tu sistema, cargá el número de pasaje de cada pasajero.</p>
              {travelers.map((t) => (
                <label key={t.ref} className="grid sm:grid-cols-[1fr_220px] gap-2 items-center">
                  <span>{`${t.name?.given ?? ""} ${t.name?.family ?? ""}`.trim()}</span>
                  <input
                    className="field num"
                    required
                    pattern="[0-9A-Za-z\-]{6,20}"
                    placeholder="Número de pasaje"
                    value={tickets[t.ref] ?? ""}
                    onChange={(e) => setTickets((x) => ({ ...x, [t.ref]: e.target.value }))}
                  />
                </label>
              ))}
              <button className="btn btn-primary btn-sm" disabled={busy}>
                {busy ? "Guardando…" : "Confirmar emisión"}
              </button>
            </form>
          ) : null}

          {mode === "other" ? (
            <form
              className="mt-3 space-y-2 max-w-[520px]"
              onSubmit={(e) => {
                e.preventDefault();
                send({ action: other, note });
              }}
            >
              <select className="field" value={other} onChange={(e) => setOther(e.target.value as typeof other)} aria-label="Qué pasó">
                <option value="problem">Hubo un problema (sigue abierta)</option>
                <option value="cancelled">Se canceló en la aerolínea</option>
                <option value="expired">Venció sin emitir</option>
              </select>
              <textarea className="field min-h-[70px]" placeholder="Nota (opcional)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
              <button className="btn btn-ghost btn-sm" disabled={busy}>
                Guardar
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {result ? (
        <p role="status" className={`mt-3 font-semibold ${result.ok ? "text-ok" : "text-bad"}`}>
          {result.text}{" "}
          {result.relogin ? (
            <Link href="/ingresar?agencia=1&volver=/gestion" className="underline">
              Ingresar como agencia
            </Link>
          ) : null}
        </p>
      ) : null}
    </article>
  );
}
