"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { KIND_LABEL, nights, plural } from "@/lib/format";
import { todayIso, type SearchState } from "@/lib/search-params";
import type { ProductKind } from "@/lib/types";
import { DestinationInput, type PickedDestination } from "./DestinationInput";
import { mergeRooms, PaxPicker } from "./PaxPicker";

export function SearchForm({
  kinds,
  initial,
  onSearch,
  busy,
  autoFocus,
}: {
  kinds: ProductKind[];
  initial: SearchState;
  onSearch: (s: SearchState, hotel?: { id: string; name: string }) => void;
  busy?: boolean;
  autoFocus?: boolean;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<ProductKind>(kinds.includes(initial.kind) ? initial.kind : kinds[0]);
  const [dest, setDest] = useState<PickedDestination | null>(
    initial.dest ? { id: initial.dest, label: initial.destName ?? initial.dest } : null,
  );
  const [start, setStart] = useState(initial.start ?? "");
  const [end, setEnd] = useState(initial.end ?? "");
  const [rooms, setRooms] = useState(initial.rooms);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const isStay = kind === "accommodation";
  const n = nights(start, end);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!dest) err.dest = "Elegí un destino o un hotel de la lista.";
    if (!start) err.start = isStay ? "Elegí la fecha de entrada." : "Elegí desde qué día.";
    if (!end) err.end = isStay ? "Elegí la fecha de salida." : "Elegí hasta qué día.";
    if (start && end && (isStay ? end <= start : end < start)) err.end = isStay ? "La salida tiene que ser después de la entrada." : "Tiene que ser igual o posterior.";
    if (start && start < todayIso()) err.start = "Elegí una fecha desde hoy.";
    if (isStay && n > 30) err.end = "Buscá estadías de hasta 30 noches.";
    if (!isStay && start && end && nights(start, end) > 14) err.end = "Buscá un rango de hasta 15 días.";
    setErrors(err);
    if (Object.keys(err).length) return;
    onSearch({
      ...initial,
      kind: dest!.hotel ? "accommodation" : kind,
      dest: dest!.id || undefined,
      destName: dest!.label,
      start,
      end,
      rooms: isStay ? rooms : [mergeRooms(rooms)],
      // Los filtros de hoteles no aplican a otras verticales.
      features: isStay ? initial.features : [],
      minStars: isStay ? initial.minStars : undefined,
    }, dest!.hotel);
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
              aria-selected={k === kind}
              onClick={() => {
                // Vuelos tiene su propio buscador (por ruta).
                if (k === "flight") return router.push("/buscar?tipo=flight");
                setKind(k);
                setErrors({});
                if (k !== "accommodation" && start && !end) setEnd(start);
              }}
              className={`px-4 h-10 rounded-full font-bold text-[0.95rem] whitespace-nowrap border-[1.5px] ${
                k === kind ? "bg-ink text-white border-ink" : "border-line-strong text-ink hover:border-ink bg-surface"
              }`}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="card p-3 sm:p-4 grid gap-3 lg:grid-cols-[1.7fr_1fr_1fr_1.2fr_auto] items-start">
        <DestinationInput value={dest} onChange={setDest} error={errors.dest} autoFocus={autoFocus} />
        <div>
          <label htmlFor="f-start" className="label">
            {isStay ? "Entrada" : "Desde"}
          </label>
          <input
            id="f-start"
            type="date"
            className="field num"
            min={todayIso()}
            value={start}
            aria-invalid={errors.start ? true : undefined}
            onChange={(e) => {
              const v = e.target.value;
              setStart(v);
              if (v && (!end || end <= v)) {
                const d = new Date(`${v}T12:00:00Z`);
                d.setUTCDate(d.getUTCDate() + (isStay ? 3 : 0));
                setEnd(d.toISOString().slice(0, 10));
              }
            }}
          />
          {errors.start ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{errors.start}</p> : null}
        </div>
        <div>
          <label htmlFor="f-end" className="label">
            {isStay ? "Salida" : "Hasta"}
            {isStay && n > 0 ? <span className="font-normal text-muted"> ({plural(n, "noche", "noches")})</span> : null}
          </label>
          <input
            id="f-end"
            type="date"
            className="field num"
            min={start || todayIso()}
            value={end}
            aria-invalid={errors.end ? true : undefined}
            onChange={(e) => setEnd(e.target.value)}
          />
          {errors.end ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{errors.end}</p> : null}
        </div>
        <PaxPicker rooms={rooms} onChange={setRooms} kind={kind} />
        <div className="lg:pt-[1.6rem]">
          <button className="btn btn-go w-full lg:w-auto min-w-[140px]" disabled={busy}>
            <SearchIcon />
            Buscar
          </button>
        </div>
      </div>
    </form>
  );
}

function SearchIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}
