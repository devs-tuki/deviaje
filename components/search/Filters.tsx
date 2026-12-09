"use client";

import { useEffect, useMemo, useState } from "react";
import { BOARD_LABEL } from "@/lib/facts";
import type { Facets } from "@/lib/filtering";
import { money } from "@/lib/format";
import type { SearchState } from "@/lib/search-params";
import type { FeatureInfo } from "@/lib/types";

const GROUP_LABEL: Record<string, string> = {
  bienestar: "Bienestar",
  servicios: "Servicios",
  familia: "Familia",
  confort: "Confort en la habitación",
  accesibilidad: "Accesibilidad",
  ubicacion: "Ubicación",
};

/** Las que más se piden: se muestran primero, el resto con "Ver todas". */
const POPULAR = ["PILETA", "DESAYUNO", "ESTACIONAMIENTO", "WIFI", "SPA", "GIMNASIO", "MASCOTAS", "FRENTE_AL_MAR", "AIRE_ACONDICIONADO", "RECEPCION_24H"];

export function FiltersPanel({
  state,
  onChange,
  facets,
  catalog,
  featuresLive,
  isStay,
  total,
  shown,
}: {
  state: SearchState;
  onChange: (patch: Partial<SearchState>) => void;
  facets: Facets;
  catalog: FeatureInfo[];
  /** true: las cantidades por característica salen del resultado; false: se aplican en el protocolo. */
  featuresLive: boolean;
  isStay: boolean;
  total: number;
  shown: number;
}) {
  const any =
    state.features.length || state.stars.length || state.boards.length || state.freeCancel || state.priceMin || state.priceMax;
  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-[800] text-[1.1rem]">Filtrar por</h2>
        {any ? (
          <button
            type="button"
            className="text-[0.88rem] font-semibold text-monte underline underline-offset-4"
            onClick={() => onChange({ features: [], stars: [], boards: [], freeCancel: false, priceMin: undefined, priceMax: undefined })}
          >
            Sacar todos
          </button>
        ) : null}
      </div>
      <p className="hint -mt-3 num">
        {shown} de {total} {isStay ? "alojamientos" : "opciones"}
      </p>

      <Budget state={state} onChange={onChange} prices={facets.prices} currency={facets.currency} isStay={isStay} />

      {isStay ? (
        <Section title="Categoría">
          {facets.stars
            .filter((s) => s.count > 0 || state.stars.includes(s.value))
            .map((s) => (
              <Check
                key={s.value}
                label={s.value ? `${"★".repeat(s.value)} ${s.value} ${s.value === 1 ? "estrella" : "estrellas"}` : "Sin categoría"}
                count={s.count}
                checked={state.stars.includes(s.value)}
                onToggle={(on) => onChange({ stars: on ? [...state.stars, s.value] : state.stars.filter((x) => x !== s.value) })}
              />
            ))}
        </Section>
      ) : null}

      {isStay ? (
        <Section title="Cancelación">
          <Check
            label="Cancelación gratis"
            count={facets.freeCancel}
            checked={state.freeCancel}
            onToggle={(on) => onChange({ freeCancel: on })}
            disabled={!facets.freeCancel && !state.freeCancel}
          />
          {facets.cancelUnknown ? (
            <p className="hint">
              {facets.cancelUnknown} {facets.cancelUnknown === 1 ? "alojamiento no informa" : "alojamientos no informan"} los plazos de
              cancelación en la búsqueda.
            </p>
          ) : null}
        </Section>
      ) : null}

      {isStay ? (
        <Section title="Régimen">
          {facets.boards.some((b) => b.count) || state.boards.length ? (
            facets.boards
              .filter((b) => b.count > 0 || state.boards.includes(b.value))
              .map((b) => (
                <Check
                  key={b.value}
                  label={BOARD_LABEL[b.value]}
                  count={b.count}
                  checked={state.boards.includes(b.value)}
                  onToggle={(on) => onChange({ boards: on ? [...state.boards, b.value] : state.boards.filter((x) => x !== b.value) })}
                />
              ))
          ) : null}
          {facets.boardsUnknown ? (
            <p className="hint">
              {facets.boardsUnknown} {facets.boardsUnknown === 1 ? "alojamiento tiene" : "alojamientos tienen"} el régimen sin confirmar: no
              entran en este filtro. Lo ves en cada tarifa.
            </p>
          ) : null}
        </Section>
      ) : null}

      {isStay && catalog.length ? (
        <FeatureList state={state} onChange={onChange} catalog={catalog} counts={facets.features} live={featuresLive} />
      ) : null}
    </div>
  );
}

function FeatureList({
  state,
  onChange,
  catalog,
  counts,
  live,
}: {
  state: SearchState;
  onChange: (patch: Partial<SearchState>) => void;
  catalog: FeatureInfo[];
  counts: Map<string, number> | null;
  live: boolean;
}) {
  const [all, setAll] = useState(false);
  const ordered = useMemo(() => {
    const rank = (f: FeatureInfo) => {
      const i = POPULAR.indexOf(f.id);
      return i < 0 ? 100 : i;
    };
    return [...catalog].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, "es"));
  }, [catalog]);
  // Con cantidades, las opciones en 0 no se muestran (como Booking), salvo que estén marcadas.
  const usable = counts ? ordered.filter((f) => (counts.get(f.id) ?? 0) > 0 || state.features.includes(f.id)) : ordered;
  const visible = all ? usable : usable.filter((f, i) => i < 10 || state.features.includes(f.id));
  const groups = useMemo(() => {
    if (!all) return [["", visible]] as [string, FeatureInfo[]][];
    const m = new Map<string, FeatureInfo[]>();
    for (const f of visible) m.set(f.group, [...(m.get(f.group) ?? []), f]);
    return [...m.entries()];
  }, [all, visible]);
  return (
    <Section title="Servicios del alojamiento">
      {groups.map(([g, list]) => (
        <div key={g || "pop"} className="space-y-1">
          {g ? <div className="text-[0.78rem] font-bold uppercase tracking-wide text-muted pt-2">{GROUP_LABEL[g] ?? g}</div> : null}
          {list.map((f) => (
            <Check
              key={f.id}
              label={f.name}
              count={counts ? counts.get(f.id) ?? 0 : undefined}
              checked={state.features.includes(f.id)}
              onToggle={(on) => onChange({ features: on ? [...state.features, f.id] : state.features.filter((x) => x !== f.id) })}
            />
          ))}
        </div>
      ))}
      {usable.length > 10 ? (
      <button type="button" className="text-[0.9rem] font-semibold text-monte underline underline-offset-4" onClick={() => setAll((a) => !a)}>
        {all ? "Ver menos" : `Ver ${usable.length === catalog.length ? "las" : "todas las"} ${usable.length}`}
      </button>
      ) : null}
      {!live ? (
        <p className="hint">
          Se aplican sobre la base de hoteles de Tuki: quedan solo los que declaran el servicio. Al marcar uno se vuelve a consultar.
        </p>
      ) : null}
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-t border-line pt-4 space-y-1.5">
      <legend className="font-[800] mb-1.5 float-left w-full">{title}</legend>
      <div className="clear-both space-y-1.5">{children}</div>
    </fieldset>
  );
}

function Check({
  label,
  count,
  checked,
  onToggle,
  disabled,
}: {
  label: string;
  count?: number;
  checked: boolean;
  onToggle: (on: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-2.5 cursor-pointer py-0.5 ${disabled ? "opacity-50 cursor-not-allowed" : ""}`}>
      <input
        type="checkbox"
        className="mt-[3px] size-[18px] shrink-0 accent-[var(--color-monte)]"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onToggle(e.target.checked)}
      />
      <span className="flex-1 leading-snug text-[0.95rem]">{label}</span>
      {count !== undefined ? <span className="text-[0.85rem] text-muted num">{count}</span> : null}
    </label>
  );
}

/** Presupuesto por noche: histograma y dos manijas, como Booking. */
function Budget({
  state,
  onChange,
  prices,
  currency,
  isStay,
}: {
  state: SearchState;
  onChange: (patch: Partial<SearchState>) => void;
  prices: number[];
  currency: string | null;
  isStay: boolean;
}) {
  const sorted = useMemo(() => [...prices].sort((a, b) => a - b), [prices]);
  const lo = sorted.length ? Math.floor(sorted[0]) : 0;
  // El máximo de la escala es el percentil 95 para que un solo hotel carísimo no aplaste el gráfico.
  const hiRaw = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
  const hi = Math.max(lo + 1, Math.ceil(hiRaw));
  const step = Math.max(1, Math.round((hi - lo) / 50));
  const [min, setMin] = useState(state.priceMin ?? lo);
  const [max, setMax] = useState(state.priceMax ?? hi);
  useEffect(() => {
    setMin(state.priceMin ?? lo);
    setMax(state.priceMax ?? hi);
  }, [state.priceMin, state.priceMax, lo, hi]);
  if (sorted.length < 2 || !currency) return null;
  const bins = 24;
  const hist = new Array(bins).fill(0);
  for (const p of sorted) hist[Math.min(bins - 1, Math.max(0, Math.floor(((p - lo) / (hi - lo)) * bins)))]++;
  const peak = Math.max(...hist, 1);
  const commit = (a: number, b: number) =>
    onChange({ priceMin: a > lo ? a : undefined, priceMax: b < hi ? b : undefined });
  const fmt = (n: number) => money({ amount: String(Math.round(n)), currency }, { decimals: false });
  return (
    <fieldset className="border-t border-line pt-4">
      <legend className="font-[800] mb-1.5 float-left w-full">Tu presupuesto {isStay ? "(por noche)" : "(total)"}</legend>
      <div className="clear-both">
        <div className="font-semibold num text-[0.95rem]">
          {fmt(min)} – {fmt(max)}
          {max >= hi ? "+" : ""}
        </div>
        <div className="mt-2 h-12 flex items-end gap-[2px]" aria-hidden>
          {hist.map((h, i) => {
            const from = lo + ((hi - lo) * i) / bins;
            const on = from + (hi - lo) / bins >= min && from <= max;
            return <div key={i} className={`flex-1 rounded-t-[2px] ${on ? "bg-monte" : "bg-line"}`} style={{ height: `${Math.max(6, (h / peak) * 100)}%` }} />;
          })}
        </div>
        <div className="relative h-6 dv-range">
          <input
            type="range"
            min={lo}
            max={hi}
            step={step}
            value={min}
            aria-label="Precio mínimo"
            onChange={(e) => setMin(Math.min(Number(e.target.value), max - step))}
            onPointerUp={() => commit(min, max)}
            onKeyUp={() => commit(min, max)}
          />
          <input
            type="range"
            min={lo}
            max={hi}
            step={step}
            value={max}
            aria-label="Precio máximo"
            onChange={(e) => setMax(Math.max(Number(e.target.value), min + step))}
            onPointerUp={() => commit(min, max)}
            onKeyUp={() => commit(min, max)}
          />
        </div>
        <p className="hint mt-1">Precio del proveedor, sin margen de la agencia.</p>
      </div>
    </fieldset>
  );
}
