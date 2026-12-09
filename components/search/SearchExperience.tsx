"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAgent } from "@/components/agent/AgentPanel";
import { BOARD_LABEL } from "@/lib/facts";
import { activeFilterCount, applyFilters, facets as computeFacets, featuresInClient, unitDivisor, type Match } from "@/lib/filtering";
import { dateTime, KIND_LABEL, longDate, money, nights, paxCount, paxSummary, plural } from "@/lib/format";
import type { Listing } from "@/lib/listing";
import { searchQueryString, type SearchState } from "@/lib/search-params";
import type { DestinationResolution, DestinationSummary, FeatureInfo, ProductKind } from "@/lib/types";
import { FiltersPanel } from "./Filters";
import { ResultCard } from "./ResultCard";
import { SearchForm } from "./SearchForm";

const RECENT_KEY = "dv:recent";
const PAGE = 20;

type Recent = { qs: string; label: string };

/** Lo que obliga a volver a consultar al protocolo (el resto de los filtros se aplica en el navegador). */
function serverKey(s: SearchState, featuresServer: boolean) {
  return JSON.stringify([s.kind, s.dest, s.start, s.end, s.rooms, featuresServer ? [...s.features].sort() : []]);
}

export function SearchExperience({ kinds, initial }: { kinds: ProductKind[]; initial: SearchState }) {
  const router = useRouter();
  const agent = useAgent();
  const [state, setState] = useState<SearchState>(initial);
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [editing, setEditing] = useState(false);
  const [catalog, setCatalog] = useState<FeatureInfo[]>([]);
  const [shown, setShown] = useState(PAGE);
  const [compare, setCompare] = useState<string[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const reqId = useRef(0);
  const lastKey = useRef<string>("");

  useEffect(() => {
    try {
      setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) || "[]"));
    } catch {
      /* sin storage */
    }
    fetch("/api/caracteristicas")
      .then((r) => (r.ok ? r.json() : { features: [] }))
      .then((d) => setCatalog(d.features ?? []))
      .catch(() => {});
  }, []);

  const clientFeatures = listing ? featuresInClient(listing.items) : false;

  const run = useCallback(
    async (s: SearchState) => {
      const id = ++reqId.current;
      setLoading(true);
      setError(null);
      setListing(null);
      setShown(PAGE);
      setCompare([]);
      try {
        const res = await fetch("/api/buscar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "list",
            kind: s.kind,
            dest: s.dest,
            destName: s.destName,
            start: s.start,
            end: s.end,
            rooms: s.rooms,
            // Hasta que el protocolo mande las características por hotel, se filtran allá (base de hoteles de Tuki).
            features: s.kind === "accommodation" && s.features.length ? s.features : undefined,
            sort: "price",
          }),
        });
        const data = await res.json();
        if (id !== reqId.current) return;
        if (res.status === 401) {
          router.push("/ingresar");
          return;
        }
        if (!res.ok) throw new Error(data.error || "No pudimos buscar. Probá de nuevo.");
        setListing(data as Listing);
        lastKey.current = serverKey(s, true);
      } catch (e) {
        if (id === reqId.current) setError(e instanceof Error ? e.message : "No pudimos buscar.");
      } finally {
        if (id === reqId.current) {
          setLoading(false);
          setSearchedOnce(true);
        }
      }
    },
    [router],
  );

  // Una búsqueda que viene en la URL (link compartido, volver atrás) corre sola.
  useEffect(() => {
    if (initial.dest && initial.start && initial.end) run(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function saveRecent(s: SearchState, qs: string) {
    const label = `${KIND_LABEL[s.kind]} en ${(s.destName ?? "").split(",")[0]}, ${longDate(s.start)}`;
    const next = [{ qs, label }, ...recent.filter((r) => r.qs !== qs)].slice(0, 5);
    setRecent(next);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* sin storage */
    }
  }

  /** Nueva búsqueda desde el formulario. Un hotel elegido por nombre va directo a su ficha. */
  function go(s: SearchState, hotel?: { id: string; name: string }) {
    const qs = searchQueryString(s);
    if (hotel) {
      router.push(`/producto/${encodeURIComponent(hotel.id)}?${qs}`);
      return;
    }
    setState(s);
    setEditing(false);
    router.push(`/buscar?${qs}`, { scroll: false });
    saveRecent(s, qs);
    run(s);
  }

  /** Cambio de filtros u orden: en el navegador, salvo las características mientras el protocolo no las mande. */
  function refine(patch: Partial<SearchState>) {
    const next = { ...state, ...patch };
    setState(next);
    setShown(PAGE);
    router.replace(`/buscar?${searchQueryString(next)}`, { scroll: false });
    if (patch.features && !clientFeatures && serverKey(next, true) !== lastKey.current) run(next);
  }

  function pickDestination(d: DestinationSummary) {
    go({ ...state, dest: d.id, destName: d.label });
  }

  const qs = searchQueryString(state);
  const pax = paxCount(state.rooms);
  const isStay = state.kind === "accommodation";
  const showResults = loading || searchedOnce;
  const resolution: DestinationResolution | null = listing?.destination ?? null;
  const needsPick = resolution && ["ambiguous", "too_broad"].includes(resolution.status);
  const n = nights(state.start, state.end);

  const matches: Match[] = useMemo(
    () => (listing ? applyFilters(listing.items, state, clientFeatures) : []),
    [listing, state, clientFeatures],
  );
  const facetData = useMemo(
    () => (listing ? computeFacets(listing.items, state, clientFeatures) : null),
    [listing, state, clientFeatures],
  );
  const featureName = useMemo(() => new Map(catalog.map((f) => [f.id, f.name])), [catalog]);
  const filtersOn = activeFilterCount(state);
  const unrecognized = listing?.filterReport?.unrecognized ?? [];

  function askCompare() {
    const picked = compare.map((id) => matches.find((m) => m.item.id === id) ?? null).filter((m): m is Match => !!m);
    if (!picked.length) return;
    const div = unitDivisor(state);
    const lines = picked.map((m, i) => {
      const o = m.offer;
      const parts = [
        `${i + 1}) ${m.item.title}${m.item.stars ? ` (${m.item.stars}★)` : ""}${m.item.city ? `, ${m.item.city}` : ""}`,
        o ? `desde ${money(o.total)} total${div > 1 ? ` (${money({ amount: (Number(o.total.amount) / div).toFixed(2), currency: o.total.currency })} por noche)` : ""}` : "sin precio",
        o?.room ? `habitación: ${o.room}` : "",
        o ? (o.boardLabel ? `régimen: ${o.boardLabel}` : `régimen sin confirmar${o.boardCode ? ` (código del proveedor ${o.boardCode})` : ""}`) : "",
        o ? (o.free ? `cancelación gratis${o.freeUntil ? ` hasta ${dateTime(o.freeUntil)}` : ""}` : o.nonRefundable ? "no reembolsable" : "cancelación: consultar") : "",
        `${m.item.offers.length} tarifas`,
      ].filter(Boolean);
      return parts.join("; ");
    });
    agent.open(
      `Comparame estos alojamientos en ${(state.destName ?? "").split(",")[0]}, ${longDate(state.start)} al ${longDate(state.end)}, ${paxSummary(state.rooms)}:\n${lines.join("\n")}\n¿Cuál conviene y por qué? Fijate precio por noche, régimen, cancelación y servicios.`,
    );
  }

  const filtersPanel =
    listing && facetData && listing.items.length ? (
      <FiltersPanel
        state={state}
        onChange={refine}
        facets={facetData}
        catalog={catalog}
        featuresLive={clientFeatures}
        isStay={isStay}
        total={listing.items.length}
        shown={matches.length}
      />
    ) : null;

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 py-6 sm:py-8">
      {!showResults ? <h1 className="text-[1.9rem] sm:text-[2.4rem] font-[800] mb-5 max-w-[22ch]">¿Qué necesita tu cliente?</h1> : null}

      {showResults && !editing ? (
        // En el celular, con resultados en pantalla, el buscador se pliega en una línea.
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="lg:hidden w-full card px-4 py-3 text-left flex items-center gap-3"
          aria-label="Cambiar la búsqueda"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-[800] truncate">{(state.destName ?? "").split(",")[0]}</span>
            <span className="block text-[0.9rem] text-muted truncate">
              {longDate(state.start)}
              {state.end && state.end !== state.start ? ` al ${longDate(state.end)}` : ""}, {paxSummary(state.rooms, state.kind)}
            </span>
          </span>
          <span className="font-bold text-monte underline underline-offset-4">Cambiar</span>
        </button>
      ) : null}
      <div className={showResults && !editing ? "hidden lg:block" : ""}>
        <SearchForm key={`${state.kind}-${state.dest}-${state.start}`} kinds={kinds} initial={state} onSearch={go} busy={loading} autoFocus={!initial.dest} />
      </div>

      {!showResults ? (
        <div className="mt-10 grid gap-8 md:grid-cols-[1fr_1fr]">
          {recent.length ? (
            <section aria-labelledby="recent-h">
              <h2 id="recent-h" className="font-[800] text-[1.05rem] mb-3">
                Tus últimas búsquedas
              </h2>
              <ul className="space-y-2">
                {recent.map((r) => (
                  <li key={r.qs}>
                    <a href={`/buscar?${r.qs}`} className="block card px-4 py-3 hover:border-monte font-semibold">
                      {r.label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <section>
              <h2 className="font-[800] text-[1.05rem] mb-2">Cómo funciona</h2>
              <ol className="space-y-2 text-muted list-decimal pl-5">
                <li>Buscá por destino o por nombre de hotel, con fechas y pasajeros. Ves precio y disponibilidad del momento.</li>
                <li>Filtrá y compará. Elegí la tarifa y cargá los datos de los pasajeros: la reserva se confirma con el proveedor.</li>
                <li>Mandale a tu cliente el link de pago por WhatsApp o por mail.</li>
              </ol>
            </section>
          )}
          {agent.enabled ? (
            <section className="card p-5 bg-monte-50 border-monte-50">
              <h2 className="font-[800] text-[1.05rem]">¿No sabés por dónde empezar?</h2>
              <p className="text-muted mt-1">
                Contale a Agentuki lo que te pidió el cliente, con sus palabras. Te propone opciones y te compara tarifas y condiciones.
              </p>
              <button type="button" className="btn btn-primary btn-sm mt-4" onClick={() => agent.open()}>
                Preguntale a Agentuki
              </button>
            </section>
          ) : null}
        </div>
      ) : null}

      {showResults ? (
        <div className="mt-6">
          {loading ? (
            <div aria-live="polite">
              <p className="font-semibold mb-2">Consultando disponibilidad con los proveedores para {state.destName?.split(",")[0]}…</p>
              <div className="lane lane-moving mb-6 rounded" />
              <div className="grid gap-6 lg:grid-cols-[270px_1fr]">
                <div className="hidden lg:block skeleton h-96" />
                <div className="space-y-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="card p-4 grid sm:grid-cols-[240px_1fr] gap-4">
                      <div className="skeleton h-40 sm:h-full min-h-32" />
                      <div className="space-y-3">
                        <div className="skeleton h-6 w-2/3" />
                        <div className="skeleton h-4 w-1/3" />
                        <div className="skeleton h-4 w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {error ? (
            <div role="alert" className="card p-5 border-bad/30">
              <p className="font-bold text-bad">{error}</p>
              <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => run(state)}>
                Reintentar
              </button>
            </div>
          ) : null}

          {!loading && needsPick ? <DestinationChooser resolution={resolution!} onPick={pickDestination} /> : null}

          {!loading && !error && !needsPick && searchedOnce && listing ? (
            <div className="grid gap-6 lg:grid-cols-[270px_1fr] items-start">
              {filtersPanel ? (
                <aside className="hidden lg:block card p-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto" aria-label="Filtros">
                  {filtersPanel}
                </aside>
              ) : (
                <div className="hidden lg:block" />
              )}

              <section aria-labelledby="res-h" className="min-w-0">
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between mb-4">
                  <div>
                    <h1 id="res-h" className="text-[1.45rem] font-[800]">
                      {resolution?.destination?.name ?? (state.destName ?? "").split(",")[0]}:{" "}
                      {listing.items.length
                        ? plural(
                            matches.length,
                            isStay ? "alojamiento" : "opción",
                            isStay ? "alojamientos" : "opciones",
                          )
                        : "sin disponibilidad"}
                    </h1>
                    <p className="text-muted">
                      <span className="first-letter:uppercase inline-block">
                        {longDate(state.start)}
                        {state.end && state.end !== state.start ? ` al ${longDate(state.end)}` : ""}
                        {isStay && n ? ` (${plural(n, "noche", "noches")})` : ""}, {paxSummary(state.rooms, state.kind)}.
                      </span>
                      {listing.truncated ? ` Mostramos los primeros ${listing.items.length} de ${listing.total}.` : ""}
                    </p>
                  </div>
                  {listing.items.length ? (
                    <div className="flex gap-2 items-end">
                      {filtersPanel ? (
                        <button type="button" className="lg:hidden btn btn-ghost btn-sm" onClick={() => setFiltersOpen(true)}>
                          Filtros{filtersOn ? ` (${filtersOn})` : ""}
                        </button>
                      ) : null}
                      <label className="text-[0.85rem] font-semibold">
                        Ordenar
                        <select
                          className="field !min-h-[40px] !py-1.5 mt-1"
                          value={state.sort}
                          onChange={(e) => refine({ sort: e.target.value as SearchState["sort"] })}
                        >
                          <option value="price">Menor precio</option>
                          <option value="price_desc">Mayor precio</option>
                          {isStay ? <option value="rating">Más estrellas</option> : null}
                          <option value="recommended">Recomendados</option>
                        </select>
                      </label>
                    </div>
                  ) : null}
                </div>

                <ActiveFilters state={state} onChange={refine} featureName={featureName} currency={facetData?.currency ?? null} />

                {unrecognized.length ? <p className="hint mb-4">No pudimos filtrar por: {unrecognized.join(", ")}.</p> : null}
                {resolution && resolution.searched_by === "text_fallback" ? (
                  <p className="pill tone-warn !rounded-md !px-3 !py-2 mb-4">{resolution.message}</p>
                ) : null}

                {matches.length ? (
                  <div className="space-y-3">
                    {matches.slice(0, shown).map((m) => (
                      <ResultCard
                        key={m.item.id}
                        item={m.item}
                        offer={m.offer}
                        start={state.start}
                        end={state.end}
                        pax={pax}
                        featureNames={(m.item.featureIds ?? []).map((f) => featureName.get(f) ?? f)}
                        href={`/producto/${encodeURIComponent(m.item.id)}?${qs}`}
                        compared={compare.includes(m.item.id)}
                        onCompare={
                          agent.enabled
                            ? (on) =>
                                setCompare((c) => (on ? [...c.filter((x) => x !== m.item.id), m.item.id].slice(-3) : c.filter((x) => x !== m.item.id)))
                            : undefined
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <EmptyResults
                    state={state}
                    filtered={listing.items.length > 0 || filtersOn > 0}
                    onClearFilters={
                      filtersOn
                        ? () => refine({ features: [], stars: [], boards: [], freeCancel: false, priceMin: undefined, priceMax: undefined })
                        : undefined
                    }
                    onAsk={
                      agent.enabled
                        ? () =>
                            agent.open(
                              `No encuentro disponibilidad de ${KIND_LABEL[state.kind].toLowerCase()} en ${state.destName} del ${longDate(state.start)} al ${longDate(state.end)} para ${paxSummary(state.rooms, state.kind)}. ¿Qué alternativas tengo?`,
                            )
                        : undefined
                    }
                  />
                )}

                {matches.length > shown ? (
                  <div className="mt-6 text-center">
                    <button type="button" className="btn btn-ghost" onClick={() => setShown((s) => s + PAGE)}>
                      Ver más resultados
                    </button>
                    <p className="hint mt-2 num">
                      Mostrando {shown} de {matches.length}
                    </p>
                  </div>
                ) : null}
              </section>
            </div>
          ) : null}
        </div>
      ) : null}

      {compare.length ? (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 card shadow-2xl px-4 py-3 flex items-center gap-3 max-w-[95vw]">
          <span className="font-semibold">{plural(compare.length, "alojamiento elegido", "alojamientos elegidos")}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={askCompare}>
            Comparar con Agentuki
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCompare([])}>
            Limpiar
          </button>
        </div>
      ) : null}

      {filtersOpen && filtersPanel ? (
        <div className="fixed inset-0 z-50 bg-surface flex flex-col lg:hidden" role="dialog" aria-modal="true" aria-label="Filtros">
          <div className="h-14 px-4 flex items-center border-b border-line">
            <span className="font-[800]">Filtros</span>
            <button type="button" className="ml-auto btn btn-ghost btn-sm" onClick={() => setFiltersOpen(false)}>
              Cerrar
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">{filtersPanel}</div>
          <div className="border-t border-line p-3">
            <button type="button" className="btn btn-primary w-full" onClick={() => setFiltersOpen(false)}>
              Ver {plural(matches.length, isStay ? "alojamiento" : "opción", isStay ? "alojamientos" : "opciones")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ActiveFilters({
  state,
  onChange,
  featureName,
  currency,
}: {
  state: SearchState;
  onChange: (patch: Partial<SearchState>) => void;
  featureName: Map<string, string>;
  currency: string | null;
}) {
  const chips: { key: string; label: string; clear: Partial<SearchState> }[] = [];
  if (state.priceMin || state.priceMax) {
    const f = (v?: number) => (v && currency ? money({ amount: String(v), currency }, { decimals: false }) : "");
    chips.push({ key: "p", label: `${f(state.priceMin) || "Hasta"} ${state.priceMin && state.priceMax ? "–" : ""} ${f(state.priceMax) || "o más"}`.trim(), clear: { priceMin: undefined, priceMax: undefined } });
  }
  for (const s of state.stars) chips.push({ key: `s${s}`, label: s ? `${s} estrellas` : "Sin categoría", clear: { stars: state.stars.filter((x) => x !== s) } });
  if (state.freeCancel) chips.push({ key: "c", label: "Cancelación gratis", clear: { freeCancel: false } });
  for (const b of state.boards) chips.push({ key: b, label: BOARD_LABEL[b], clear: { boards: state.boards.filter((x) => x !== b) } });
  for (const f of state.features) chips.push({ key: f, label: featureName.get(f) ?? f, clear: { features: state.features.filter((x) => x !== f) } });
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-2 mb-4" aria-label="Filtros aplicados">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onChange(c.clear)}
          className="h-8 px-3 rounded-full text-[0.85rem] font-semibold bg-monte-50 border border-monte/30 hover:border-monte"
          aria-label={`Sacar filtro ${c.label}`}
        >
          {c.label} <span aria-hidden>×</span>
        </button>
      ))}
    </div>
  );
}

function DestinationChooser({ resolution, onPick }: { resolution: DestinationResolution; onPick: (d: DestinationSummary) => void }) {
  const list = resolution.status === "ambiguous" ? resolution.candidates ?? [] : resolution.subdestinations ?? [];
  return (
    <section className="card p-5">
      <h2 className="text-[1.25rem] font-[800]">{resolution.status === "ambiguous" ? "¿Cuál de estos lugares?" : "Elegí una zona más precisa"}</h2>
      <p className="text-muted mt-1">
        {resolution.status === "ambiguous"
          ? "Hay varios destinos con ese nombre."
          : `${resolution.destination?.name ?? "Ese destino"} es muy amplio para consultar a todos los proveedores a la vez.`}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        {list.slice(0, 30).map((d) => (
          <button
            key={d.id}
            type="button"
            onClick={() => onPick(d)}
            className="text-left px-3.5 py-2 rounded-[var(--radius-sm)] border-[1.5px] border-line-strong hover:border-monte hover:bg-monte-50"
          >
            <span className="font-semibold">{d.name}</span>
            {d.hotel_count ? <span className="text-muted text-[0.85rem] num"> ({d.hotel_count})</span> : null}
          </button>
        ))}
      </div>
    </section>
  );
}

function EmptyResults({
  state,
  filtered,
  onClearFilters,
  onAsk,
}: {
  state: SearchState;
  filtered: boolean;
  onClearFilters?: () => void;
  onAsk?: () => void;
}) {
  return (
    <section className="card p-6">
      <h2 className="text-[1.2rem] font-[800]">
        {filtered && onClearFilters ? "Ningún alojamiento cumple todos los filtros" : "No hay disponibilidad con esta búsqueda"}
      </h2>
      <ul className="mt-2 text-muted list-disc pl-5 space-y-1">
        {onClearFilters ? <li>Sacá alguno de los filtros.</li> : null}
        <li>Probá con otras fechas o con una zona cercana.</li>
        {state.kind === "accommodation" && state.rooms.length > 1 ? <li>Buscá de a una habitación.</li> : null}
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        {onClearFilters ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClearFilters}>
            Sacar filtros
          </button>
        ) : null}
        {onAsk ? (
          <button type="button" className="btn btn-primary btn-sm" onClick={onAsk}>
            Pedirle alternativas a Agentuki
          </button>
        ) : null}
      </div>
    </section>
  );
}
