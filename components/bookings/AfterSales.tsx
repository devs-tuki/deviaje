"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { waPhone } from "@/components/bookings/PaymentBox";
import { money } from "@/lib/format";
import type { Money } from "@/lib/types";

/**
 * Posventa de una reserva: cancelar, cambiar fechas, mejorar (régimen u otra habitación), pedidos al
 * hotel y datos del titular. Todo cambio se cotiza primero y se confirma después: el vendedor ve qué
 * cuesta (o qué se devuelve) antes de tocar la reserva.
 */

type Extra = {
  id: string;
  category: string;
  mode: "change" | "request";
  code?: string;
  title: string;
  description?: string;
  additional_charge?: Money;
  requires_note?: boolean;
};

type Spec =
  | { kind: "cancel"; reason?: string }
  | { kind: "add_extra"; extra_id: string; note?: string }
  | { kind: "replace_offer"; item_id: string; new_offer_id: string }
  | {
      kind: "update_fields";
      scope: "order";
      fields: { customer_note?: string; holder_name?: { given: string; family: string }; contact?: { email?: string; phone?: string } };
    };

type Quote = {
  quoteId: string;
  kind: Spec["kind"];
  charge: Money | null;
  refund: Money | null;
  newTotal: Money | null;
  notes: string[];
  validUntil: string | null;
};

type DateOption = { offerId: string; label: string; detail: string; total: Money; startsAt?: string; freeCancellation?: string };

type Pending = { spec: Spec; quote: Quote; summary: string; meta?: Record<string, string> };

type Section = "cancel" | "dates" | "upgrade" | "requests" | "data";

function fmt(m?: Money | null): string {
  return money(m);
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
}

export function AfterSales({
  bookingId,
  kind,
  itemId,
  startDate,
  endDate,
  holderGiven,
  holderFamily,
  clientEmail,
  clientPhone,
  clientName,
  productTitle,
  charges,
  closed = false,
  paid = false,
}: {
  closed?: boolean;
  paid?: boolean;
  bookingId: string;
  kind: string;
  itemId: string | null;
  startDate: string | null;
  endDate: string | null;
  holderGiven: string;
  holderFamily: string;
  clientEmail: string | null;
  clientPhone: string | null;
  clientName: string;
  productTitle: string;
  charges: { amount?: Money; url: string; status?: string }[];
}) {
  const router = useRouter();
  const isHotel = kind === "accommodation";
  const isActivity = kind === "activity";
  const [open, setOpen] = useState<Section | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [done, setDone] = useState<{ text: string; charge: { amount?: Money; url: string } | null; warn?: boolean } | null>(null);

  // Cambiar fechas
  const [start, setStart] = useState(startDate ?? "");
  const [end, setEnd] = useState(endDate ?? "");
  const [options, setOptions] = useState<DateOption[] | null>(null);
  // Extras
  const [extras, setExtras] = useState<Extra[] | null>(null);
  const [extrasNotes, setExtrasNotes] = useState<string[]>([]);
  const [note, setNote] = useState<Record<string, string>>({});
  // Datos
  const [given, setGiven] = useState(holderGiven);
  const [family, setFamily] = useState(holderFamily);
  const [email, setEmail] = useState(clientEmail ?? "");
  const [phone, setPhone] = useState(clientPhone ?? "");
  const [remark, setRemark] = useState("");

  async function post<T>(body: unknown): Promise<T> {
    const res = await fetch(`/api/reservas/${bookingId}/posventa`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "No pudimos completar la operación.");
    return data as T;
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos completar la operación.");
    } finally {
      setBusy(false);
    }
  }

  function toggle(s: Section) {
    setOpen(open === s ? null : s);
    setPending(null);
    setError(null);
    setDone(null);
    if (s !== open && (s === "upgrade" || s === "requests") && extras === null) {
      void run(async () => {
        const res = await fetch(`/api/reservas/${bookingId}/posventa`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error ?? "No pudimos traer las opciones.");
        setExtras(data.extras ?? []);
        setExtrasNotes(data.notes ?? []);
      });
    }
  }

  const quote = (spec: Spec, summary: string, meta?: Record<string, string>) =>
    run(async () => {
      const q = await post<Quote>({ action: "quote", spec });
      setPending({ spec, quote: q, summary, meta });
    });

  const confirm = () =>
    run(async () => {
      if (!pending) return;
      const res = await post<{ status: string; error: string | null; charge: { amount?: Money; url: string } | null }>({
        action: "apply",
        quoteId: pending.quote.quoteId,
        idempotencyKey: newKey(),
        spec: pending.spec,
        summary: pending.summary,
        meta: pending.meta,
      });
      setPending(null);
      setOptions(null);
      setExtras(null);
      if (res.status === "applied") setDone({ text: `Listo: ${pending.summary}.`, charge: res.charge });
      else if (res.status === "pending_supplier")
        setDone({ text: res.error ?? "El cambio quedó pendiente de confirmación del proveedor.", charge: res.charge, warn: true });
      else throw new Error(res.error ?? "El proveedor no aceptó el cambio.");
      router.refresh();
    });

  const searchDates = () =>
    run(async () => {
      setOptions(null);
      const res = await post<{ options: DateOption[] }>({ action: "dates", start, end: isActivity ? start : end });
      setOptions(res.options);
    });

  if (closed) {
    return (
      <section className="card p-5" role="status">
        <h2 className="font-[800] text-[1.1rem]">Reserva cancelada</h2>
        <p className="text-muted mt-1">
          {paid
            ? "El cliente había pagado: la devolución la hace la agencia desde el panel del medio de cobro, según la penalidad que figura en el historial."
            : "Ya no hay nada para cobrar. Si el cliente quiere viajar igual, armá una reserva nueva."}
        </p>
      </section>
    );
  }

  const changeExtras = (extras ?? []).filter((e) => e.mode === "change");
  const requestExtras = (extras ?? []).filter((e) => e.mode === "request");

  const sections: { id: Section; label: string; show: boolean }[] = [
    { id: "dates", label: isActivity ? "Cambiar fecha u horario" : "Cambiar fechas", show: (isHotel || isActivity) && !!itemId },
    { id: "upgrade", label: "Mejorar la reserva", show: isHotel },
    { id: "requests", label: "Pedidos al hotel", show: isHotel },
    { id: "data", label: "Datos del titular y contacto", show: isHotel },
    { id: "cancel", label: "Cancelar la reserva", show: true },
  ];

  return (
    <section className="card p-5">
      <h2 className="font-[800] text-[1.1rem]">Gestionar la reserva</h2>
      <p className="hint mt-1">Cada cambio se cotiza primero. Nada cambia hasta que confirmes.</p>

      {charges.length ? (
        <div className="mt-4 space-y-2">
          {charges.map((c) => (
            <ChargeLink key={c.url} charge={c} clientName={clientName} clientPhone={clientPhone} productTitle={productTitle} />
          ))}
        </div>
      ) : null}

      <div className="mt-4 divide-y divide-[var(--color-line)] border-y border-[var(--color-line)]">
        {sections
          .filter((s) => s.show)
          .map((s) => (
            <div key={s.id}>
              <button
                type="button"
                className="w-full flex items-center justify-between py-3 font-semibold text-left"
                aria-expanded={open === s.id}
                onClick={() => toggle(s.id)}
              >
                <span className={s.id === "cancel" ? "text-bad" : ""}>{s.label}</span>
                <span aria-hidden className="text-muted">
                  {open === s.id ? "−" : "+"}
                </span>
              </button>
              {open === s.id ? (
                <div className="pb-4 space-y-3">
                  {s.id === "cancel" && !pending ? (
                    <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => quote({ kind: "cancel" }, "reserva cancelada")}>
                      {busy ? "Consultando…" : "Ver cuánto cuesta cancelar"}
                    </button>
                  ) : null}

                  {s.id === "dates" && !pending ? (
                    <>
                      <div className="flex flex-wrap items-end gap-3">
                        <label className="block">
                          <span className="label">{isActivity ? "Fecha" : "Entrada"}</span>
                          <input type="date" className="field" value={start} onChange={(e) => setStart(e.target.value)} />
                        </label>
                        {isHotel ? (
                          <label className="block">
                            <span className="label">Salida</span>
                            <input type="date" className="field" value={end} onChange={(e) => setEnd(e.target.value)} />
                          </label>
                        ) : null}
                        <button type="button" className="btn btn-ghost btn-sm" disabled={busy || !start || (isHotel && !end)} onClick={searchDates}>
                          {busy ? "Buscando…" : "Ver disponibilidad"}
                        </button>
                      </div>
                      {options ? (
                        options.length ? (
                          <ul className="space-y-2">
                            {options.map((o) => (
                              <li key={o.offerId} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-line)] p-3">
                                <div>
                                  <div className="font-semibold">{o.label}</div>
                                  <div className="text-muted text-[0.9rem]">
                                    {[o.detail, o.freeCancellation ? `Cancelación gratis hasta ${o.freeCancellation.slice(0, 10)}` : ""].filter(Boolean).join(" · ")}
                                  </div>
                                </div>
                                <div className="flex items-center gap-3">
                                  <span className="num font-bold">{fmt(o.total)}</span>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    disabled={busy}
                                    onClick={() =>
                                      quote(
                                        { kind: "replace_offer", item_id: itemId!, new_offer_id: o.offerId },
                                        isActivity ? `cambio a ${o.label}` : `cambio de fechas al ${start} – ${end}`,
                                        isActivity
                                          ? { startDate: start, ...(o.startsAt ? { startsAt: o.startsAt } : {}) }
                                          : { startDate: start, endDate: end, ...(o.label ? { optionName: o.detail ? `${o.label} · ${o.detail}` : o.label } : {}) },
                                      )
                                    }
                                  >
                                    Cotizar
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-muted">No hay disponibilidad para esas fechas.</p>
                        )
                      ) : null}
                    </>
                  ) : null}

                  {s.id === "upgrade" && !pending ? (
                    extras === null ? (
                      <p className="text-muted">{busy ? "Buscando opciones del mismo hotel…" : ""}</p>
                    ) : changeExtras.length ? (
                      <ul className="space-y-2">
                        {changeExtras.map((e) => (
                          <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--color-line)] p-3">
                            <div>
                              <div className="font-semibold">{e.title}</div>
                              {e.description ? <div className="text-muted text-[0.9rem]">{e.description}</div> : null}
                            </div>
                            <div className="flex items-center gap-3">
                              {e.additional_charge ? (
                                <span className="num font-bold">
                                  {Number(e.additional_charge.amount) >= 0 ? "+" : ""}
                                  {fmt(e.additional_charge)}
                                </span>
                              ) : null}
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={busy}
                                onClick={() => quote({ kind: "add_extra", extra_id: e.id }, `cambio a ${e.title}`, { optionName: e.title })}
                              >
                                Cotizar
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-muted">{extrasNotes[0] ?? "El hotel no tiene otro régimen ni otra habitación disponible para estas fechas."}</p>
                    )
                  ) : null}

                  {s.id === "requests" && !pending ? (
                    extras === null ? (
                      <p className="text-muted">{busy ? "Cargando…" : ""}</p>
                    ) : requestExtras.length ? (
                      <>
                        <p className="hint">Se le pide al hotel en las observaciones de la reserva. Lo confirma el hotel, sujeto a disponibilidad, y no tiene costo.</p>
                        <ul className="space-y-2">
                          {requestExtras.map((e) => (
                            <li key={e.id} className="rounded-[var(--radius-sm)] border border-[var(--color-line)] p-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold">{e.title}</span>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  disabled={busy || (e.requires_note && !note[e.id]?.trim())}
                                  onClick={() =>
                                    quote(
                                      { kind: "add_extra", extra_id: e.id, ...(note[e.id]?.trim() ? { note: note[e.id].trim() } : {}) },
                                      `pedido al hotel: ${e.title}${note[e.id]?.trim() ? ` (${note[e.id].trim()})` : ""}`,
                                    )
                                  }
                                >
                                  Pedir
                                </button>
                              </div>
                              {e.requires_note || e.code === "late_checkout" || e.code === "early_checkin" ? (
                                <input
                                  className="field mt-2"
                                  maxLength={300}
                                  placeholder={e.code === "late_arrival" ? "Hora estimada de llegada" : e.requires_note ? "Detalle para el hotel" : "Hora (opcional)"}
                                  value={note[e.id] ?? ""}
                                  onChange={(ev) => setNote({ ...note, [e.id]: ev.target.value })}
                                />
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </>
                    ) : (
                      <p className="text-muted">{extrasNotes[0] ?? "Este proveedor no toma pedidos sobre la reserva."}</p>
                    )
                  ) : null}

                  {s.id === "data" && !pending ? (
                    <div className="space-y-3">
                      <div className="grid sm:grid-cols-2 gap-3">
                        <label className="block">
                          <span className="label">Nombre del titular</span>
                          <input className="field" value={given} maxLength={60} onChange={(e) => setGiven(e.target.value)} />
                        </label>
                        <label className="block">
                          <span className="label">Apellido del titular</span>
                          <input className="field" value={family} maxLength={60} onChange={(e) => setFamily(e.target.value)} />
                        </label>
                        <label className="block">
                          <span className="label">Email de contacto</span>
                          <input className="field" type="email" value={email} maxLength={160} onChange={(e) => setEmail(e.target.value)} />
                        </label>
                        <label className="block">
                          <span className="label">Celular de contacto</span>
                          <input className="field" value={phone} maxLength={30} onChange={(e) => setPhone(e.target.value)} />
                        </label>
                      </div>
                      <label className="block">
                        <span className="label">Nota para el hotel</span>
                        <input className="field" value={remark} maxLength={300} onChange={(e) => setRemark(e.target.value)} />
                      </label>
                      <p className="hint">Algunos proveedores no permiten cambiar el contacto: si es así, te lo dice la cotización.</p>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={busy}
                        onClick={() => {
                          const fields: Extract<Spec, { kind: "update_fields" }>["fields"] = {};
                          const changes: string[] = [];
                          if ((given.trim() && given.trim() !== holderGiven) || (family.trim() && family.trim() !== holderFamily)) {
                            fields.holder_name = { given: given.trim(), family: family.trim() };
                            changes.push("titular");
                          }
                          const contact: { email?: string; phone?: string } = {};
                          if (email.trim() && email.trim() !== (clientEmail ?? "")) contact.email = email.trim();
                          if (phone.trim() && phone.trim() !== (clientPhone ?? "")) contact.phone = phone.trim();
                          if (contact.email || contact.phone) {
                            fields.contact = contact;
                            changes.push("contacto");
                          }
                          if (remark.trim()) {
                            fields.customer_note = remark.trim();
                            changes.push("nota para el hotel");
                          }
                          if (!changes.length) {
                            setError("No cambiaste ningún dato.");
                            return;
                          }
                          void quote({ kind: "update_fields", scope: "order", fields }, `cambio de ${changes.join(", ")}`);
                        }}
                      >
                        {busy ? "Consultando…" : "Cotizar el cambio"}
                      </button>
                    </div>
                  ) : null}

                  {pending && open === s.id ? (
                    <QuoteBox pending={pending} busy={busy} onConfirm={confirm} onCancel={() => setPending(null)} />
                  ) : null}
                </div>
              ) : null}
            </div>
          ))}
      </div>

      {error ? (
        <p role="alert" className="pill tone-bad !rounded-md !px-3 !py-2 w-full mt-4">
          {error}
        </p>
      ) : null}
      {done ? (
        <div role="status" className={`mt-4 rounded-[var(--radius-sm)] p-3 ${done.warn ? "tone-warn" : "tone-ok"}`}>
          <p className="font-semibold">{done.text}</p>
          {done.charge ? (
            <div className="mt-2">
              <ChargeLink charge={done.charge} clientName={clientName} clientPhone={clientPhone} productTitle={productTitle} />
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function QuoteBox({ pending, busy, onConfirm, onCancel }: { pending: Pending; busy: boolean; onConfirm: () => void; onCancel: () => void }) {
  const q = pending.quote;
  const isCancel = q.kind === "cancel";
  return (
    <div className="rounded-[var(--radius-sm)] border-2 border-ruta p-4 space-y-2">
      <h3 className="font-[800]">{isCancel ? "Cancelación" : "Cambio cotizado"}</h3>
      <ul className="space-y-1">
        {isCancel ? (
          <>
            <li>
              Penalidad: <strong className="num">{q.charge ? fmt(q.charge) : "sin costo"}</strong>
            </li>
            {q.refund ? (
              <li>
                Se devuelve: <strong className="num">{fmt(q.refund)}</strong> (lo devuelve la agencia)
              </li>
            ) : null}
          </>
        ) : (
          <>
            {q.newTotal ? (
              <li>
                Total nuevo: <strong className="num">{fmt(q.newTotal)}</strong>
              </li>
            ) : null}
            <li>
              {q.charge ? (
                <>
                  Tu cliente paga de más: <strong className="num">{fmt(q.charge)}</strong> (se genera un link de pago)
                </>
              ) : q.refund ? (
                <>
                  A favor del cliente: <strong className="num">{fmt(q.refund)}</strong> (lo devuelve la agencia)
                </>
              ) : (
                <>Sin diferencia de precio.</>
              )}
            </li>
          </>
        )}
        {q.notes.map((n) => (
          <li key={n} className="text-muted text-[0.92rem]">
            {n}
          </li>
        ))}
        {q.validUntil ? <li className="hint">Esta cotización vale unos minutos.</li> : null}
      </ul>
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="button" className={`btn btn-sm ${isCancel ? "btn-primary" : "btn-go"}`} disabled={busy} onClick={onConfirm}>
          {busy ? "Aplicando…" : isCancel ? "Confirmar la cancelación" : "Confirmar el cambio"}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>
          Volver
        </button>
      </div>
    </div>
  );
}

function ChargeLink({
  charge,
  clientName,
  clientPhone,
  productTitle,
}: {
  charge: { amount?: Money; url: string; status?: string };
  clientName: string;
  clientPhone: string | null;
  productTitle: string;
}) {
  const [copied, setCopied] = useState(false);
  const paid = charge.status === "completed" || charge.status === "paid";
  const first = clientName.split(" ")[0];
  const message = `Hola ${first}, te paso el link para pagar la diferencia del cambio en tu reserva de ${productTitle}${
    charge.amount ? ` por ${fmt(charge.amount)}` : ""
  }: ${charge.url}`;
  return (
    <div className="rounded-[var(--radius-sm)] border border-[var(--color-line)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">Diferencia por cambio{charge.amount ? `: ${fmt(charge.amount)}` : ""}</span>
        <span className={`pill ${paid ? "tone-ok" : "tone-warn"}`}>{paid ? "Pagado" : "Esperando pago"}</span>
      </div>
      {!paid ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(charge.url);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              } catch {
                /* el link sigue a la vista en "Abrir" */
              }
            }}
          >
            {copied ? "Copiado" : "Copiar link"}
          </button>
          <a href={`https://wa.me/${waPhone(clientPhone)}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
            Enviar por WhatsApp
          </a>
          <a href={charge.url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
            Abrir
          </a>
        </div>
      ) : null}
    </div>
  );
}
