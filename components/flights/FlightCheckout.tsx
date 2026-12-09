"use client";

import { Price } from "../CurrencyProvider";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { money, plural } from "@/lib/format";
import {
  ageOn,
  cabinOf,
  dayLabel,
  fareOf,
  flightPaxSummary,
  flightQueryString,
  flightRooms,
  hm,
  itineraryOf,
  mustTell,
  PAX_TYPE_LABEL,
  parseFlightSearch,
  paxTypeOf,
  pricePerType,
  routeTitle,
  flightNumbers,
  stopsLabel,
  tripLabel,
  type PaxType,
} from "@/lib/flights";
import type { Offer } from "@/lib/types";
import type { FlightCheckout as Saved } from "./FlightExperience";

type Pax = {
  given: string;
  family: string;
  birthDate: string;
  gender: "" | "female" | "male";
  nationality: string;
  docType: "id_card" | "passport";
  docNumber: string;
  docExpiry: string;
  docCountry: string;
};

const COUNTRIES: [string, string][] = [
  ["AR", "Argentina"],
  ["BR", "Brasil"],
  ["CL", "Chile"],
  ["UY", "Uruguay"],
  ["PY", "Paraguay"],
  ["BO", "Bolivia"],
  ["PE", "Perú"],
  ["CO", "Colombia"],
  ["EC", "Ecuador"],
  ["VE", "Venezuela"],
  ["MX", "México"],
  ["US", "Estados Unidos"],
  ["ES", "España"],
  ["IT", "Italia"],
  ["FR", "Francia"],
  ["DE", "Alemania"],
  ["GB", "Reino Unido"],
];

const blank = (): Pax => ({
  given: "",
  family: "",
  birthDate: "",
  gender: "",
  nationality: "AR",
  docType: "id_card",
  docNumber: "",
  docExpiry: "",
  docCountry: "AR",
});

const NAME = /^[\p{L}][\p{L}' -]*$/u;

export function FlightCheckout() {
  const router = useRouter();
  const sp = useSearchParams();
  const offerId = sp.get("oferta") ?? "";
  const search = useMemo(() => parseFlightSearch(new URLSearchParams(sp.toString())), [sp]);
  const backHref = `/buscar?${flightQueryString(search)}`;

  const [saved, setSaved] = useState<Saved | null>(null);
  const [missing, setMissing] = useState(false);
  const [quoted, setQuoted] = useState<Offer | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(true);

  // Orden de los pasajeros: el mismo del grupo que se cotizó (adultos y después cada menor por su edad).
  const slots = useMemo(() => {
    const list: { type: PaxType; age?: number }[] = [];
    for (let i = 0; i < search.adults; i++) list.push({ type: "adult" });
    for (const age of search.children) list.push({ type: paxTypeOf(age), age });
    return list;
  }, [search.adults, search.children]);

  const [pax, setPax] = useState<Pax[]>(() => slots.map(blank));
  const [contact, setContact] = useState({ name: "", email: "", phone: "" });
  const [sameAsHolder, setSameAsHolder] = useState(true);
  const [told, setTold] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const idempotencyKey = useRef("");

  useEffect(() => {
    idempotencyKey.current = crypto.randomUUID();
    try {
      const raw = sessionStorage.getItem(`dv:vuelo:${offerId}`);
      if (raw) setSaved(JSON.parse(raw));
      else setMissing(true);
    } catch {
      setMissing(true);
    }
  }, [offerId]);

  // Antes de pedir los datos se vuelve a cotizar: precio y lugares del momento.
  useEffect(() => {
    if (!offerId) return;
    (async () => {
      setQuoting(true);
      try {
        const res = await fetch("/api/cotizar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ offerId, rooms: flightRooms(search) }),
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
  }, [offerId, search, router]);

  const offer: Offer | null = quoted ? { ...quoted, attributes: quoted.attributes ?? saved?.offer.attributes } : (saved?.offer ?? null);
  const product = saved?.product ?? null;
  const itinerary = product ? itineraryOf(product) : null;
  const fare = offer ? fareOf(offer) : null;
  const firstFlightDate = itinerary?.slices[0]?.departure.local.slice(0, 10) ?? search.out ?? "";
  const lastFlightDate = itinerary?.slices.at(-1)?.departure.local.slice(0, 10) ?? search.back ?? search.out ?? "";
  const docRequired = !!(
    itinerary?.international || offer?.requirements?.some((r) => r.code === "passenger_document" && r.level !== "optional")
  );
  const priceChanged =
    quoted && saved && Number(quoted.price.total.amount) !== Number(saved.offer.price.total.amount)
      ? { before: saved.offer.price.total, after: quoted.price.total }
      : null;
  const holder = `${pax[0]?.given ?? ""} ${pax[0]?.family ?? ""}`.trim();

  function set(i: number, patch: Partial<Pax>) {
    setPax((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!offer || !itinerary || submitting) return;
    const err: Record<string, string> = {};
    pax.forEach((p, i) => {
      if (p.given.trim().length < 2 || !NAME.test(p.given.trim())) err[`p${i}g`] = "Nombre como en el documento (solo letras).";
      if (p.family.trim().length < 2 || !NAME.test(p.family.trim())) err[`p${i}f`] = "Apellido como en el documento (solo letras).";
      const age = p.birthDate ? ageOn(p.birthDate, firstFlightDate) : null;
      if (age === null || age < 0) err[`p${i}b`] = "Ingresá la fecha de nacimiento.";
      else if (paxTypeOf(age) !== slots[i].type)
        err[`p${i}b`] = `Al viajar tiene ${plural(age, "año", "años")}: no es ${PAX_TYPE_LABEL[slots[i].type].toLowerCase()}. Volvé a buscar con la edad correcta.`;
      if (!p.gender) err[`p${i}s`] = "Elegí el sexo que figura en el documento.";
      const anyDoc = p.docNumber.trim().length > 0;
      if (docRequired || anyDoc) {
        if (!/^[A-Za-z0-9]{4,20}$/.test(p.docNumber.trim())) err[`p${i}d`] = "Número de documento, sin puntos ni espacios.";
        if (!/^[A-Za-z]{2}$/.test(p.docCountry.trim())) err[`p${i}c`] = "Código de país de 2 letras (AR).";
        if (p.docType === "passport" && !p.docExpiry) err[`p${i}x`] = "Ingresá el vencimiento del pasaporte.";
        if (p.docExpiry && p.docExpiry < lastFlightDate) err[`p${i}x`] = "El documento vence antes del último vuelo.";
      }
    });
    const name = sameAsHolder ? holder : contact.name.trim();
    if (!sameAsHolder && name.length < 2) err.cname = "Ingresá el nombre de tu cliente.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email.trim())) err.cemail = "Ingresá un email válido.";
    if (contact.phone.replace(/\D/g, "").length < 8) err.cphone = "Ingresá un celular con código de área.";
    if (!told) err.told = "Confirmá que se lo explicaste a tu cliente.";
    setErrors(err);
    if (Object.keys(err).length) {
      setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus(), 0);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const f = fareOf(offer);
      const res = await fetch("/api/vuelos/reservar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offerId: offer.id,
          idempotencyKey: idempotencyKey.current,
          adults: search.adults,
          children: search.children,
          firstFlightDate,
          documentRequired: docRequired,
          travelers: pax.map((p) => ({
            given: p.given.trim(),
            family: p.family.trim(),
            birthDate: p.birthDate,
            gender: p.gender,
            nationality: /^[A-Za-z]{2}$/.test(p.nationality.trim()) ? p.nationality.trim().toUpperCase() : undefined,
            document: p.docNumber.trim()
              ? {
                  type: p.docType,
                  number: p.docNumber.trim(),
                  expiry: p.docExpiry || undefined,
                  country: p.docCountry.trim().toUpperCase(),
                }
              : undefined,
          })),
          contact: { name, email: contact.email.trim(), phone: contact.phone.trim() },
          meta: {
            productId: product!.id,
            productTitle: `${routeTitle(itinerary)} (${tripLabel(itinerary).toLowerCase()})`,
            productPlace: itinerary.slices.map((s) => flightNumbers(s)).join(" · "),
            optionName: [f.fare_family?.name, cabinOf(f)].filter(Boolean).join(", ") || undefined,
            startDate: firstFlightDate,
            endDate: itinerary.slices.length > 1 ? lastFlightDate : undefined,
            conditions: mustTell(f).slice(0, 12),
          },
        }),
      });
      const data = await res.json();
      if (res.status === 401) return router.push("/ingresar");
      if (!res.ok) throw new Error(data.error || "No pudimos enviar la reserva.");
      try {
        sessionStorage.removeItem(`dv:vuelo:${offerId}`);
      } catch {
        /* nada */
      }
      router.push(`/reservas/${data.bookingId}?nueva=1`);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : "No pudimos enviar la reserva.");
      setSubmitting(false);
    }
  }

  if (!offerId || missing || (quoteError && !quoted)) {
    return (
      <Shell backHref={backHref}>
        <div className="card p-6">
          <h1 className="text-[1.4rem] font-[800]">{quoteError && !missing ? "Esta tarifa ya no está disponible" : "Volvé a elegir el vuelo"}</h1>
          <p className="text-muted mt-1">
            {quoteError && !missing
              ? quoteError
              : "Las tarifas de vuelos duran pocos minutos. Volvé a buscar y elegí la tarifa de nuevo."}
          </p>
          <Link href={backHref} className="btn btn-primary mt-4">
            Volver a buscar
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell backHref={backHref}>
      <h1 className="text-[1.8rem] font-[800] mb-1">Datos de los pasajeros</h1>
      <p className="text-muted mb-6 max-w-[70ch]">
        Cargalos exactamente como figuran en el documento. La reserva queda pendiente hasta que la agencia la aprueba: recién ahí se reserva en la aerolínea.
      </p>
      <div className="grid gap-6 lg:grid-cols-[1fr_380px] items-start">
        <form onSubmit={submit} noValidate className="space-y-5 order-2 lg:order-1">
          {pax.map((p, i) => (
            <fieldset key={i} className="card p-5">
              <legend className="sr-only">Pasajero {i + 1}</legend>
              <h2 className="font-[800] text-[1.1rem] mb-3">
                Pasajero {i + 1}: {PAX_TYPE_LABEL[slots[i].type]}
                {i === 0 ? <span className="text-muted font-normal"> (titular)</span> : null}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <Input label="Nombres" value={p.given} onChange={(v) => set(i, { given: v })} error={errors[`p${i}g`]} autoComplete="off" />
                <Input label="Apellidos" value={p.family} onChange={(v) => set(i, { family: v })} error={errors[`p${i}f`]} autoComplete="off" />
                <Input label="Fecha de nacimiento" type="date" value={p.birthDate} onChange={(v) => set(i, { birthDate: v })} error={errors[`p${i}b`]} max={firstFlightDate} />
                <div>
                  <span className="label">Sexo (como en el documento)</span>
                  <div className="flex gap-2" role="radiogroup" aria-invalid={errors[`p${i}s`] ? true : undefined}>
                    {[
                      ["female", "Femenino"],
                      ["male", "Masculino"],
                    ].map(([v, t]) => (
                      <label key={v} className={`field !w-auto flex-1 inline-flex items-center gap-2 cursor-pointer ${p.gender === v ? "!border-monte bg-monte-50" : ""}`}>
                        <input type="radio" name={`g${i}`} className="accent-[var(--color-monte)]" checked={p.gender === v} onChange={() => set(i, { gender: v as Pax["gender"] })} />
                        {t}
                      </label>
                    ))}
                  </div>
                  {errors[`p${i}s`] ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{errors[`p${i}s`]}</p> : null}
                </div>
              </div>
              <div className="mt-4 pt-4 border-t border-line">
                <p className="font-bold mb-2">
                  Documento {docRequired ? "" : <span className="font-normal text-muted">(opcional para este vuelo)</span>}
                </p>
                <div className="grid gap-3 sm:grid-cols-[140px_1fr_1fr_110px]">
                  <label>
                    <span className="label">Tipo</span>
                    <select className="field" value={p.docType} onChange={(e) => set(i, { docType: e.target.value as Pax["docType"] })}>
                      <option value="id_card">DNI</option>
                      <option value="passport">Pasaporte</option>
                    </select>
                  </label>
                  <Input label="Número" value={p.docNumber} onChange={(v) => set(i, { docNumber: v })} error={errors[`p${i}d`]} autoComplete="off" />
                  <Input label={p.docType === "passport" ? "Vencimiento" : "Vencimiento (si tiene)"} type="date" value={p.docExpiry} onChange={(v) => set(i, { docExpiry: v })} error={errors[`p${i}x`]} />
                  <CountryInput label="País emisor" value={p.docCountry} onChange={(v) => set(i, { docCountry: v })} error={errors[`p${i}c`]} />
                </div>
                <div className="mt-3 max-w-[220px]">
                  <CountryInput label="Nacionalidad" value={p.nationality} onChange={(v) => set(i, { nationality: v })} />
                </div>
              </div>
            </fieldset>
          ))}

          <section className="card p-5">
            <h2 className="font-[800] text-[1.1rem] mb-3">Contacto del cliente</h2>
            <label className="flex items-center gap-2 mb-3 cursor-pointer">
              <input type="checkbox" className="size-4 accent-[var(--color-monte)]" checked={sameAsHolder} onChange={(e) => setSameAsHolder(e.target.checked)} />
              Es el pasajero titular{holder ? ` (${holder})` : ""}
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              {!sameAsHolder ? (
                <div className="sm:col-span-2">
                  <Input label="Nombre del cliente" value={contact.name} onChange={(v) => setContact((c) => ({ ...c, name: v }))} error={errors.cname} />
                </div>
              ) : null}
              <Input label="Email" type="email" value={contact.email} onChange={(v) => setContact((c) => ({ ...c, email: v }))} error={errors.cemail} />
              <Input label="Celular (con código de área)" type="tel" value={contact.phone} onChange={(v) => setContact((c) => ({ ...c, phone: v }))} error={errors.cphone} />
            </div>
            <p className="hint mt-2">La aerolínea usa este contacto para avisar cambios de horario.</p>
          </section>

          {fare ? (
            <section className="card p-5 border-ruta bg-[#fffbea]">
              <h2 className="font-[800] text-[1.1rem] mb-2">Antes de reservar, contale a tu cliente</h2>
              <ul className="list-disc pl-5 space-y-0.5">
                {mustTell(fare).map((t) => (
                  <li key={t}>{t}</li>
                ))}
                <li>La reserva la aprueba la agencia. Hasta entonces no hay nada reservado en la aerolínea.</li>
              </ul>
              <label className="flex items-start gap-2 mt-4 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  className="size-4 mt-1 accent-[var(--color-monte)]"
                  checked={told}
                  aria-invalid={errors.told ? true : undefined}
                  onChange={(e) => setTold(e.target.checked)}
                />
                Se lo expliqué a mi cliente y está de acuerdo.
              </label>
              {errors.told ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{errors.told}</p> : null}
            </section>
          ) : null}

          {submitError ? (
            <div role="alert" className="card p-4 border-bad/30">
              <p className="font-bold text-bad">{submitError}</p>
            </div>
          ) : null}

          <button className="btn btn-go w-full sm:w-auto min-w-[260px]" disabled={submitting || quoting || !offer}>
            {submitting ? "Enviando…" : "Enviar reserva para aprobar"}
          </button>
        </form>

        <aside className="order-1 lg:order-2 lg:sticky lg:top-24 card p-5 space-y-4">
          {itinerary ? (
            <>
              <div>
                <div className="text-[0.85rem] text-muted">Vuelos, {tripLabel(itinerary).toLowerCase()}</div>
                <h2 className="text-[1.2rem] font-[800]">{routeTitle(itinerary)}</h2>
                <div className="text-muted">{flightPaxSummary(search)}</div>
              </div>
              <ul className="space-y-3">
                {itinerary.slices.map((s, i) => (
                  <li key={i} className="text-[0.95rem]">
                    <div className="font-bold first-letter:uppercase">{dayLabel(s.departure)}</div>
                    <div className="num">
                      {hm(s.departure)} {s.origin.iata} → {hm(s.arrival)}
                      {s.arrival_day_offset ? <sup className="text-bad">+{s.arrival_day_offset}</sup> : null} {s.destination.iata}
                    </div>
                    <div className="text-muted text-[0.85rem]">{`${flightNumbers(s)} · ${stopsLabel(s.stops)}`}</div>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {fare ? (
            <div className="border-t border-line pt-3">
              <div className="font-bold">
                Tarifa {fare.fare_family?.name ?? ""}
                {cabinOf(fare) ? <span className="font-normal text-muted">, {cabinOf(fare)}</span> : null}
              </div>
              <ul className="text-[0.85rem] text-muted">
                {pricePerType(fare).map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="border-t border-line pt-3">
            {quoting ? (
              <p className="text-muted">Confirmando precio con la aerolínea…</p>
            ) : offer ? (
              <>
                <div className="flex items-baseline justify-between">
                  <span className="font-bold">Total</span>
                  <span className="num text-[1.4rem] font-[800] text-right">
                    <Price m={offer.price.total} alt={fareOf(offer).alt_price} withOriginal />
                  </span>
                </div>
                <p className="hint">
                  Con impuestos. Se reserva en {offer.price.total.currency}. No está garantizado hasta la emisión.
                </p>
                {priceChanged ? (
                  <p className="pill tone-warn !rounded-md !px-3 !py-2 mt-2">
                    El precio cambió: antes {money(priceChanged.before)}, ahora {money(priceChanged.after)}.
                  </p>
                ) : null}
              </>
            ) : null}
          </div>
        </aside>
      </div>
    </Shell>
  );
}

function Shell({ backHref, children }: { backHref: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-[1100px] px-4 sm:px-6 py-8">
      <Link href={backHref} className="inline-flex items-center gap-1 font-semibold text-muted hover:text-ink mb-4">
        <span aria-hidden>‹</span> Volver a los vuelos
      </Link>
      {children}
    </div>
  );
}

function Input({
  label,
  value,
  onChange,
  error,
  type = "text",
  autoComplete,
  max,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  autoComplete?: string;
  max?: string;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        type={type}
        className={`field ${type === "date" ? "num" : ""}`}
        value={value}
        max={max}
        autoComplete={autoComplete}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {error ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{error}</p> : null}
    </div>
  );
}

function CountryInput({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        list="dv-countries"
        className="field uppercase"
        maxLength={2}
        value={value}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
      />
      <datalist id="dv-countries">
        {COUNTRIES.map(([c, n]) => (
          <option key={c} value={c}>
            {n}
          </option>
        ))}
      </datalist>
      {error ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{error}</p> : null}
    </div>
  );
}
