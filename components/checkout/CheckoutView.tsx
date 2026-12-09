"use client";

import { Price } from "../CurrencyProvider";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Checkout } from "@/components/product/ProductView";
import { boardOf, inclusionsOf, unconfirmedBoardText } from "@/lib/facts";
import {
  cancellation,
  cancellationTerms,
  dateTime,
  longDate,
  money,
  nights,
  offerTitle,
  paxSummary,
  place,
  plural,
} from "@/lib/format";
import { parseSearch, searchQueryString } from "@/lib/search-params";
import type { Offer, Product } from "@/lib/types";

type Traveler = { given: string; family: string; document: string };

export function CheckoutView() {
  const router = useRouter();
  const sp = useSearchParams();
  const offerId = sp.get("oferta") ?? "";
  const productId = sp.get("producto") ?? "";
  const state = useMemo(() => parseSearch(new URLSearchParams(sp.toString())), [sp]);
  const backHref = `/producto/${encodeURIComponent(productId)}?${searchQueryString(state)}`;

  const [checkout, setCheckout] = useState<Checkout | null>(null);
  const [missing, setMissing] = useState(false);
  const [quoted, setQuoted] = useState<Offer | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(true);
  const [fetchedProduct, setFetchedProduct] = useState<Product | null>(null);

  const travelerSlots = useMemo(() => {
    const slots: { label: string; adult: boolean }[] = [];
    let n = 0;
    state.rooms.forEach((room, r) => {
      for (let a = 0; a < room.adults; a++) {
        n++;
        slots.push({
          label: n === 1 ? "Pasajero titular" : `Adulto${state.rooms.length > 1 ? `, habitación ${r + 1}` : ""}`,
          adult: true,
        });
      }
      for (const age of room.children) {
        n++;
        slots.push({ label: `Menor de ${plural(age, "año", "años")}${state.rooms.length > 1 ? `, habitación ${r + 1}` : ""}`, adult: false });
      }
    });
    return slots;
  }, [state.rooms]);

  const [travelers, setTravelers] = useState<Traveler[]>(() => travelerSlots.map(() => ({ given: "", family: "", document: "" })));
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [sameAsHolder, setSameAsHolder] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const idempotencyKey = useRef<string>("");

  useEffect(() => {
    idempotencyKey.current = crypto.randomUUID();
    try {
      const raw = sessionStorage.getItem(`dv:checkout:${offerId}`);
      if (raw) setCheckout(JSON.parse(raw));
      else setMissing(true);
    } catch {
      setMissing(true);
    }
  }, [offerId]);

  // Link abierto en otra pestaña (sin lo guardado de la ficha): se trae el producto para el resumen y la reserva.
  useEffect(() => {
    if (!missing || !productId) return;
    fetch("/api/buscar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: state.kind, productIds: [productId], rooms: state.rooms }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d?.results?.[0]?.product && setFetchedProduct(d.results[0].product))
      .catch(() => {});
  }, [missing, productId, state.kind, state.rooms]);

  // Antes de pedir datos, se revalida precio y disponibilidad con el proveedor.
  useEffect(() => {
    if (!offerId) return;
    (async () => {
      setQuoting(true);
      try {
        const res = await fetch("/api/cotizar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offerId, rooms: state.rooms }),
        });
        const data = await res.json();
        if (res.status === 401) return router.push("/ingresar");
        if (!res.ok) throw new Error(data.error || "No pudimos confirmar el precio.");
        setQuoted(data);
      } catch (e) {
        setQuoteError(e instanceof Error ? e.message : "No pudimos confirmar el precio.");
      } finally {
        setQuoting(false);
      }
    })();
  }, [offerId, state.rooms, router]);

  // La cotización puede volver sin las reglas de la búsqueda (habitación, régimen): se completan con las de la ficha.
  const offer: Offer | null = quoted
    ? {
        ...quoted,
        rules: mergeRules(quoted.rules ?? [], checkout?.offer.rules ?? []),
        policies: quoted.policies?.length ? quoted.policies : checkout?.offer.policies,
        allocation: quoted.allocation ?? checkout?.offer.allocation,
      }
    : checkout?.offer ?? null;
  const product = checkout?.product ?? fetchedProduct ?? undefined;
  const priceChanged =
    quoted && checkout && Number(quoted.price.total.amount) !== Number(checkout.offer.price.total.amount)
      ? { before: checkout.offer.price.total, after: quoted.price.total }
      : null;
  const holderName = `${travelers[0]?.given ?? ""} ${travelers[0]?.family ?? ""}`.trim();

  function setTraveler(i: number, patch: Partial<Traveler>) {
    setTravelers((t) => t.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!offer || submitting) return;
    const err: Record<string, string> = {};
    travelers.forEach((t, i) => {
      if (!t.given.trim()) err[`t${i}g`] = "Ingresá el nombre.";
      if (!t.family.trim()) err[`t${i}f`] = "Ingresá el apellido.";
    });
    const name = sameAsHolder ? holderName : contact.name.trim();
    if (!sameAsHolder && name.length < 2) err.cname = "Ingresá el nombre de tu cliente.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) err.cemail = "Ingresá un email válido.";
    if (contact.phone.replace(/\D/g, "").length < 8) err.cphone = "Ingresá un celular con código de área.";
    setErrors(err);
    if (Object.keys(err).length) {
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    const tw = offer.travel_window;
    try {
      const res = await fetch("/api/reservas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerId: offer.id,
          idempotencyKey: idempotencyKey.current,
          rooms: state.rooms,
          travelers: travelers.map((t) => ({ given: t.given.trim(), family: t.family.trim(), document: t.document.trim() || undefined })),
          contact: { name, email: contact.email.trim(), phone: contact.phone.trim() },
          meta: {
            kind: state.kind,
            productId: product?.id ?? productId,
            productTitle: product?.title ?? "Reserva",
            productPlace: product ? place(product) || undefined : undefined,
            optionName: offerTitle(offer),
            startDate: tw?.kind === "stay" ? tw.check_in : state.start,
            endDate: tw?.kind === "stay" ? tw.check_out : state.end,
            startsAt: tw?.kind === "timeslot" ? tw.starts_at : undefined,
            conditions: [
              cancellation(offer).text,
              ...cancellationTerms(offer),
              ...(inclusionsOf(offer).length ? [`Incluye: ${inclusionsOf(offer).join(", ")}`] : []),
            ].slice(0, 12),
          },
        }),
      });
      const data = await res.json();
      if (res.status === 401) return router.push("/ingresar");
      if (!res.ok) throw new Error(data.error || "No pudimos confirmar la reserva.");
      try {
        sessionStorage.removeItem(`dv:checkout:${offerId}`);
      } catch {
        /* nada */
      }
      router.push(`/reservas/${data.bookingId}?nueva=1`);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "No pudimos confirmar la reserva.");
      setSubmitting(false);
    }
  }

  if (!offerId || (missing && quoteError)) {
    return (
      <Shell backHref={backHref}>
        <div className="card p-6">
          <h1 className="text-[1.4rem] font-[800]">Esta opción ya no está disponible</h1>
          <p className="text-muted mt-1">{quoteError ?? "Volvé a elegir una opción para ver precios actualizados."}</p>
          <Link href={backHref} className="btn btn-primary btn-sm mt-4">
            Ver opciones actualizadas
          </Link>
        </div>
      </Shell>
    );
  }

  const cancel = offer ? cancellation(offer) : null;
  const terms = offer ? cancellationTerms(offer) : [];
  const tw = offer?.travel_window;
  const n = nights(state.start, state.end);
  const isStay = state.kind === "accommodation";

  return (
    <Shell backHref={backHref}>
      <h1 className="text-[1.8rem] sm:text-[2.1rem] font-[800]">Datos de la reserva</h1>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_380px] items-start">
        <form onSubmit={submit} noValidate className="space-y-8 order-2 lg:order-1">
          {quoteError ? (
            <div role="alert" className="card p-5 border-bad/30">
              <p className="font-bold text-bad">{quoteError}</p>
              <Link href={backHref} className="btn btn-ghost btn-sm mt-3">
                Ver opciones actualizadas
              </Link>
            </div>
          ) : null}
          {priceChanged ? (
            <div role="alert" className="card p-4 bg-warn-50 border-warn/30">
              <p className="font-bold text-warn">El precio cambió desde la búsqueda.</p>
              <p className="mt-1 num">
                Antes {money(priceChanged.before)}, ahora <strong>{money(priceChanged.after)}</strong>. Revisalo con tu cliente antes de confirmar.
              </p>
            </div>
          ) : null}

          <fieldset className="space-y-4">
            <legend className="text-[1.25rem] font-[800] mb-1">Pasajeros</legend>
            <p className="hint -mt-2">Nombre y apellido como figuran en el documento.</p>
            {travelerSlots.map((slot, i) => (
              <div key={i} className="card p-4">
                <div className="font-[800] mb-3">{slot.label}</div>
                <div className="grid sm:grid-cols-3 gap-3">
                  <Input label="Nombre" value={travelers[i].given} onChange={(v) => setTraveler(i, { given: v })} error={errors[`t${i}g`]} autoComplete={i === 0 ? "given-name" : "off"} />
                  <Input label="Apellido" value={travelers[i].family} onChange={(v) => setTraveler(i, { family: v })} error={errors[`t${i}f`]} autoComplete={i === 0 ? "family-name" : "off"} />
                  <Input label="DNI o pasaporte" hint="Opcional" value={travelers[i].document} onChange={(v) => setTraveler(i, { document: v })} />
                </div>
              </div>
            ))}
          </fieldset>

          <fieldset className="space-y-4">
            <legend className="text-[1.25rem] font-[800] mb-1">Contacto de tu cliente</legend>
            <p className="hint -mt-2">A este mail y celular le llegan la confirmación del proveedor y el pago.</p>
            <div className="card p-4 space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" className="size-5 accent-[var(--color-monte)]" checked={sameAsHolder} onChange={(e) => setSameAsHolder(e.target.checked)} />
                <span>
                  Es el pasajero titular{holderName ? <span className="text-muted"> ({holderName})</span> : null}
                </span>
              </label>
              {!sameAsHolder ? (
                <Input label="Nombre y apellido" value={contact.name} onChange={(v) => setContact((c) => ({ ...c, name: v }))} error={errors.cname} />
              ) : null}
              <div className="grid sm:grid-cols-2 gap-3">
                <Input label="Email" type="email" value={contact.email} onChange={(v) => setContact((c) => ({ ...c, email: v }))} error={errors.cemail} autoComplete="off" />
                <Input label="Celular" type="tel" placeholder="+54 9 11 1234 5678" value={contact.phone} onChange={(v) => setContact((c) => ({ ...c, phone: v }))} error={errors.cphone} autoComplete="off" />
              </div>
            </div>
          </fieldset>

          <div className="space-y-3">
            {submitError ? (
              <p role="alert" className="pill tone-bad !rounded-md !px-3 !py-2 w-full">
                {submitError}
              </p>
            ) : null}
            <button className="btn btn-go w-full sm:w-auto min-w-[260px] !min-h-[56px] text-[1.05rem]" disabled={submitting || quoting || !!quoteError || !offer}>
              {submitting ? "Confirmando con el proveedor…" : quoting ? "Confirmando precio…" : `Confirmar reserva${offer ? ` por ${money(offer.price.total)}` : ""}`}
            </button>
            {submitting ? <div className="lane lane-moving rounded max-w-[260px]" aria-hidden /> : null}
            <p className="hint max-w-[60ch]">
              Al confirmar, la reserva queda hecha con el proveedor. Después vas a ver el link de pago para mandarle a tu cliente.
            </p>
          </div>
        </form>

        <aside className="order-1 lg:order-2 lg:sticky lg:top-24">
          <div className="card overflow-hidden">
            {product?.media?.[0]?.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={product.media[0].url.replace(/^http:\/\//, "https://")} alt="" className="w-full aspect-[16/8] object-cover bg-paper" />
            ) : null}
            <div className="p-5 space-y-4">
              <div>
                <div className="font-[800] text-[1.15rem] leading-snug">{product?.title ?? "Tu reserva"}</div>
                {product ? <div className="text-muted text-[0.92rem]">{place(product)}</div> : null}
              </div>
              {offer ? (
                <dl className="space-y-2 text-[0.95rem]">
                  <Row label={isStay ? "Habitación" : "Opción"} value={offerTitle(offer)} />
                  {isStay ? (
                    <Row
                      label="Incluye"
                      value={
                        inclusionsOf(offer).join(", ") || `${unconfirmedBoardText(boardOf(offer))} (confirmalo)`
                      }
                    />
                  ) : null}
                  {tw?.kind === "timeslot" ? (
                    <Row label="Salida" value={dateTime(tw.starts_at, typeof product?.attributes?.timezone === "string" ? product.attributes.timezone : undefined)} />
                  ) : (
                    <Row label="Fechas" value={`${longDate(state.start)} al ${longDate(state.end)} (${plural(n, "noche", "noches")})`} />
                  )}
                  <Row label="Pasajeros" value={paxSummary(state.rooms, state.kind)} />
                </dl>
              ) : (
                <div className="skeleton h-24" />
              )}
              {cancel ? (
                <div>
                  <span className={`pill tone-${cancel.tone}`}>{cancel.text}</span>
                  {terms.length ? (
                    <ul className="mt-2 text-[0.85rem] text-muted space-y-0.5">
                      {terms.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              <div className="border-t border-line pt-4 flex items-end justify-between gap-3">
                <div>
                  <div className="font-[800]">Total</div>
                  {quoting ? <div className="hint">Confirmando con el proveedor…</div> : quoted ? <div className="hint">Precio confirmado</div> : null}
                </div>
                <div className="text-[1.6rem] font-[800] num text-right">{offer ? <Price m={offer.price.total} withOriginal /> : "…"}</div>
              </div>
              {offer?.price.taxes && Number(offer.price.taxes.amount) > 0 ? <div className="hint -mt-2 text-right">Incluye impuestos por {money(offer.price.taxes)}</div> : null}
            </div>
          </div>
        </aside>
      </div>
    </Shell>
  );
}

function Shell({ backHref, children }: { backHref: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-6">
      <Link href={backHref} className="inline-flex items-center gap-1 font-semibold text-muted hover:text-ink mb-4">
        <span aria-hidden>‹</span> Volver a las opciones
      </Link>
      {children}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[100px_1fr] gap-2">
      <dt className="text-muted">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}

function Input({
  label,
  value,
  onChange,
  error,
  hint,
  type = "text",
  placeholder,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block">
      <span className="label">
        {label}
        {hint ? <span className="font-normal text-muted"> ({hint.toLowerCase()})</span> : null}
      </span>
      <input
        className="field"
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? <span className="block mt-1 text-[0.8125rem] font-semibold text-bad">{error}</span> : null}
    </label>
  );
}

/**
 * Reglas de la tarifa cotizada completadas con las de la búsqueda. El régimen sale de la búsqueda si la
 * cotización no lo trae o lo trae como "sin confirmar" (el proveedor a veces cambia el código al cotizar,
 * por ejemplo "17" en la búsqueda y "All Inclusive" en la cotización).
 */
function mergeRules(quoted: NonNullable<Offer["rules"]>, searched: NonNullable<Offer["rules"]>): NonNullable<Offer["rules"]> {
  const out = quoted.filter((r) => !(r.code === "meal_plan" && r.value === "unknown"));
  const searchedMeal = searched.find((r) => r.code === "meal_plan" && r.value !== "unknown");
  if (searchedMeal && !out.some((r) => r.code === "meal_plan")) {
    // El código del proveedor que acompaña al régimen es el de la búsqueda.
    for (let i = out.length - 1; i >= 0; i--) if (out[i].code === "board_basis") out.splice(i, 1);
  }
  for (const r of searched) if (!out.some((q) => q.code === r.code)) out.push(r);
  return out;
}
