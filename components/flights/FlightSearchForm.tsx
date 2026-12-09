"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { KIND_LABEL } from "@/lib/format";
import { CABIN_LABEL, flightPaxSummary, partyProblem, type Cabin, type FlightSearch } from "@/lib/flights";
import { todayIso } from "@/lib/search-params";
import type { ProductKind } from "@/lib/types";
import { AirportInput, type PickedAirport } from "./AirportInput";

export function FlightSearchForm({
  kinds,
  initial,
  onSearch,
  busy,
  autoFocus,
}: {
  kinds: ProductKind[];
  initial: FlightSearch;
  onSearch: (s: FlightSearch) => void;
  busy?: boolean;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const [roundTrip, setRoundTrip] = useState(initial.out ? !!initial.back : true);
  const [from, setFrom] = useState<PickedAirport | null>(initial.from ? { code: initial.from, label: initial.fromName ?? initial.from } : null);
  const [to, setTo] = useState<PickedAirport | null>(initial.to ? { code: initial.to, label: initial.toName ?? initial.to } : null);
  const [out, setOut] = useState(initial.out ?? "");
  const [back, setBack] = useState(initial.back ?? "");
  const [adults, setAdults] = useState(initial.adults);
  const [children, setChildren] = useState<number[]>(initial.children);
  const [cabin, setCabin] = useState<Cabin>(initial.cabin);
  const [direct, setDirect] = useState(initial.direct);
  const [bag, setBag] = useState(initial.bag);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!from) err.from = "Elegí el origen de la lista.";
    if (!to) err.to = "Elegí el destino de la lista.";
    if (from && to && from.code === to.code) err.to = "Tiene que ser distinto del origen.";
    if (!out) err.out = "Elegí la fecha de ida.";
    else if (out < todayIso()) err.out = "Elegí una fecha desde hoy.";
    if (roundTrip && !back) err.back = "Elegí la fecha de vuelta.";
    if (roundTrip && out && back && back < out) err.back = "Tiene que ser igual o posterior a la ida.";
    const problem = partyProblem({ adults, children });
    if (problem) err.pax = problem;
    setErrors(err);
    if (Object.keys(err).length) return;
    onSearch({
      from: from!.code,
      fromName: from!.label,
      to: to!.code,
      toName: to!.label,
      out,
      back: roundTrip ? back : undefined,
      adults,
      children,
      cabin,
      direct,
      bag,
    });
  }

  return (
    <form onSubmit={submit} noValidate>
      {kinds.length > 1 ? (
        <div role="tablist" aria-label="Qué buscás" className="flex gap-1 mb-3 overflow-x-auto">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === "flight"}
              onClick={() => k !== "flight" && router.push(`/buscar?tipo=${k}`)}
              className={`px-4 h-10 rounded-full font-bold text-[0.95rem] whitespace-nowrap border-[1.5px] ${
                k === "flight" ? "bg-ink text-white border-ink" : "border-line-strong text-ink hover:border-ink bg-surface"
              }`}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="card p-3 sm:p-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 mb-3">
          <fieldset className="flex gap-1" aria-label="Tipo de viaje">
            {[
              [true, "Ida y vuelta"],
              [false, "Solo ida"],
            ].map(([value, text]) => (
              <label
                key={String(value)}
                className={`px-3 h-9 inline-flex items-center rounded-full font-semibold text-[0.9rem] cursor-pointer border-[1.5px] ${
                  roundTrip === value ? "border-monte bg-monte-50 text-monte" : "border-line text-muted"
                }`}
              >
                <input
                  type="radio"
                  name="trip"
                  className="sr-only"
                  checked={roundTrip === value}
                  onChange={() => setRoundTrip(value as boolean)}
                />
                {text as string}
              </label>
            ))}
          </fieldset>
          <label className="inline-flex items-center gap-2 text-[0.9rem] font-semibold">
            <select className="field !min-h-[36px] !py-1 !w-auto" value={cabin} onChange={(e) => setCabin(e.target.value as Cabin)} aria-label="Cabina">
              {(Object.keys(CABIN_LABEL) as Cabin[]).map((c) => (
                <option key={c} value={c}>
                  {CABIN_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-[0.9rem] font-semibold cursor-pointer">
            <input type="checkbox" className="size-4 accent-[var(--color-monte)]" checked={direct} onChange={(e) => setDirect(e.target.checked)} />
            Solo directos
          </label>
          <label className="inline-flex items-center gap-2 text-[0.9rem] font-semibold cursor-pointer">
            <input type="checkbox" className="size-4 accent-[var(--color-monte)]" checked={bag} onChange={(e) => setBag(e.target.checked)} />
            Con valija despachada
          </label>
        </div>

        <div className="grid gap-3 lg:grid-cols-[1.25fr_auto_1.25fr_0.9fr_0.9fr_1.1fr_auto] items-start">
          <AirportInput label="Origen" value={from} onChange={setFrom} error={errors.from} autoFocus={autoFocus} />
          <div className="lg:pt-[1.6rem] flex justify-center">
            <button
              type="button"
              className="btn btn-ghost btn-sm !px-2.5"
              aria-label="Invertir origen y destino"
              title="Invertir origen y destino"
              onClick={() => {
                setFrom(to);
                setTo(from);
              }}
            >
              ⇄
            </button>
          </div>
          <AirportInput label="Destino" value={to} onChange={setTo} error={errors.to} />
          <div>
            <label htmlFor="v-out" className="label">
              Ida
            </label>
            <input
              id="v-out"
              type="date"
              className="field num"
              min={todayIso()}
              value={out}
              aria-invalid={errors.out ? true : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setOut(v);
                if (v && roundTrip && (!back || back < v)) {
                  const d = new Date(`${v}T12:00:00Z`);
                  d.setUTCDate(d.getUTCDate() + 7);
                  setBack(d.toISOString().slice(0, 10));
                }
              }}
            />
            {errors.out ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{errors.out}</p> : null}
          </div>
          <div>
            <label htmlFor="v-back" className={`label ${roundTrip ? "" : "text-muted"}`}>
              Vuelta
            </label>
            <input
              id="v-back"
              type="date"
              className="field num disabled:opacity-50"
              min={out || todayIso()}
              value={roundTrip ? back : ""}
              disabled={!roundTrip}
              aria-invalid={errors.back ? true : undefined}
              onChange={(e) => setBack(e.target.value)}
            />
            {errors.back ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{errors.back}</p> : null}
          </div>
          <FlightPax adults={adults} children={children} onChange={(a, c) => (setAdults(a), setChildren(c))} error={errors.pax} />
          <div className="lg:pt-[1.6rem]">
            <button className="btn btn-go w-full lg:w-auto min-w-[140px]" disabled={busy}>
              Buscar vuelos
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

const AGES = Array.from({ length: 12 }, (_, i) => i);

function ageText(a: number) {
  return a === 0 ? "Menos de 1 año (bebé)" : a === 1 ? "1 año (bebé)" : `${a} años`;
}

/** Adultos (12 o más) y la edad de cada menor: la aerolínea cobra por tipo de pasajero. */
function FlightPax({
  adults,
  children,
  onChange,
  error,
}: {
  adults: number;
  children: number[];
  onChange: (adults: number, children: number[]) => void;
  error?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const total = adults + children.length;

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div ref={ref} className="relative">
      <span className="label" id={`${id}-l`}>
        Pasajeros
      </span>
      <button
        type="button"
        aria-labelledby={`${id}-l`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        aria-invalid={error ? true : undefined}
        className="field text-left !text-[1.05rem] font-semibold truncate"
      >
        {flightPaxSummary({ adults, children })}
      </button>
      {error ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{error}</p> : null}
      {open ? (
        <div className="absolute z-30 right-0 left-0 sm:left-auto sm:w-[340px] mt-1 card shadow-xl p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-bold">Adultos</div>
              <div className="text-[0.85rem] text-muted">12 años o más</div>
            </div>
            <Stepper value={adults} min={1} max={9 - children.length} onChange={(v) => onChange(v, children)} label="adultos" />
          </div>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="font-bold">Menores y bebés</div>
              <div className="text-[0.85rem] text-muted">Hasta 11 años</div>
            </div>
            <Stepper
              value={children.length}
              min={0}
              max={Math.min(8, 9 - adults)}
              onChange={(v) => onChange(adults, v > children.length ? [...children, 5] : children.slice(0, v))}
              label="menores"
            />
          </div>
          {children.map((age, i) => (
            <label key={i} className="flex items-center justify-between gap-3 text-[0.95rem]">
              <span>Edad del menor {i + 1} al viajar</span>
              <select
                className="field !min-h-[38px] !py-1 !w-auto"
                value={age}
                onChange={(e) => onChange(adults, children.map((c, j) => (j === i ? Number(e.target.value) : c)))}
              >
                {AGES.map((a) => (
                  <option key={a} value={a}>
                    {ageText(a)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <p className="hint">Los bebés viajan en brazos de un adulto. Hasta 9 pasajeros por reserva.</p>
          <button type="button" className="btn btn-primary btn-sm w-full" onClick={() => setOpen(false)}>
            Listo ({total})
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Stepper({ value, min, max, onChange, label }: { value: number; min: number; max: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="btn btn-ghost btn-sm !px-3" disabled={value <= min} onClick={() => onChange(value - 1)} aria-label={`Menos ${label}`}>
        −
      </button>
      <span className="num font-[800] w-6 text-center" aria-live="polite">
        {value}
      </span>
      <button type="button" className="btn btn-ghost btn-sm !px-3" disabled={value >= max} onClick={() => onChange(value + 1)} aria-label={`Más ${label}`}>
        +
      </button>
    </div>
  );
}
