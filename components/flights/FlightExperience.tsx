"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { plural } from "@/lib/format";
import {
  carriersOf,
  carrierName,
  fareOf,
  flightPaxSummary,
  flightQueryString,
  hasCheckedBag,
  itineraryOf,
  longRoute,
  type FlightItinerary,
  type FlightSearch,
} from "@/lib/flights";
import type { Offer, Product, ProductKind } from "@/lib/types";
import { usePrice } from "../CurrencyProvider";
import { FlightCard } from "./FlightCard";
import { FlightSearchForm } from "./FlightSearchForm";

type Result = { product: Product; itinerary: FlightItinerary; offers: Offer[] };
type Sort = "price" | "duration" | "departure";

const PAGE = 15;

export type FlightCheckout = { product: Product; offer: Offer; search: FlightSearch; savedAt: number };

function cheapest(r: Result, value: (o: Offer) => number): number {
  return Math.min(...r.offers.map(value));
}

function totalMinutes(r: Result): number {
  return r.itinerary.slices.reduce((s, x) => s + (x.duration_minutes ?? 0), 0);
}

export function FlightExperience({ kinds, initial }: { kinds: ProductKind[]; initial: FlightSearch }) {
  const router = useRouter();
  const [search, setSearch] = useState<FlightSearch>(initial);
  const [results, setResults] = useState<Result[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const price = usePrice();
  const [sort, setSort] = useState<Sort>("price");
  const [maxStops, setMaxStops] = useState<number | null>(null);
  const [airlines, setAirlines] = useState<string[]>([]);
  const [bagOnly, setBagOnly] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const reqId = useRef(0);

  const run = useCallback(
    async (s: FlightSearch) => {
      const id = ++reqId.current;
      setLoading(true);
      setError(null);
      setResults(null);
      setShown(PAGE);
      setAirlines([]);
      setMaxStops(null);
      setBagOnly(false);
      try {
        const res = await fetch("/api/vuelos/buscar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            from: s.from,
            to: s.to,
            out: s.out,
            back: s.back,
            adults: s.adults,
            children: s.children,
            cabin: s.cabin,
            direct: s.direct,
            bag: s.bag,
          }),
        });
        const data = await res.json();
        if (id !== reqId.current) return;
        if (res.status === 401) return router.push("/ingresar");
        if (!res.ok) throw new Error(data.error || "No pudimos buscar vuelos. Probá de nuevo.");
        const list: Result[] = [];
        for (const r of (data.results ?? []) as { product: Product; offers?: Offer[] }[]) {
          const itinerary = itineraryOf(r.product);
          const offers = (r.offers ?? []).filter((o) => o.availability?.status !== "sold_out");
          if (itinerary && offers.length) {
            offers.sort((a, b) => Number(a.price.total.amount) - Number(b.price.total.amount));
            list.push({ product: r.product, itinerary, offers });
          }
        }
        setResults(list);
      } catch (e) {
        if (id === reqId.current) setError(e instanceof Error ? e.message : "No pudimos buscar vuelos.");
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    if (initial.from && initial.to && initial.out) run(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function go(s: FlightSearch) {
    setSearch(s);
    setEditing(false);
    router.push(`/buscar?${flightQueryString(s)}`, { scroll: false });
    run(s);
  }

  function pick(r: Result, offer: Offer) {
    const payload: FlightCheckout = { product: r.product, offer, search, savedAt: Date.now() };
    try {
      sessionStorage.setItem(`dv:vuelo:${offer.id}`, JSON.stringify(payload));
    } catch {
      /* sin storage: la pantalla de reserva vuelve a cotizar igual */
    }
    router.push(`/reservar/vuelo?oferta=${encodeURIComponent(offer.id)}&producto=${encodeURIComponent(r.product.id)}&${flightQueryString(search)}`);
  }

  const allAirlines = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of results ?? []) for (const s of r.itinerary.slices) for (const c of carriersOf(s)) m.set(c.code, carrierName(c));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [results]);

  const filtered = useMemo(() => {
    let list = (results ?? []).map((r) => ({ ...r, offers: bagOnly ? r.offers.filter((o) => hasCheckedBag(fareOf(o))) : r.offers }));
    list = list.filter((r) => r.offers.length);
    if (maxStops !== null) list = list.filter((r) => r.itinerary.slices.every((s) => s.stops <= maxStops));
    if (airlines.length)
      list = list.filter((r) => r.itinerary.slices.every((s) => carriersOf(s).every((c) => airlines.includes(c.code))));
    const key: Record<Sort, (r: Result) => number | string> = {
      // En la moneda del encabezado: dos fuentes pueden cotizar en monedas distintas.
      price: (r) => cheapest(r, (o) => price(o.price.total, fareOf(o).alt_price).value),
      duration: totalMinutes,
      departure: (r) => r.itinerary.slices[0].departure.local,
    };
    return [...list].sort((a, b) => {
      const x = key[sort](a);
      const y = key[sort](b);
      return x < y ? -1 : x > y ? 1 : (key.price(a) as number) - (key.price(b) as number);
    });
  }, [results, maxStops, airlines, bagOnly, sort, price]);

  const searched = loading || results !== null || error !== null;
  const title = search.from && search.to ? longRoute(search) : "";

  return (
    <div className="mx-auto max-w-[1280px] px-4 sm:px-6 py-6 sm:py-8">
      {!searched ? <h1 className="text-[1.9rem] sm:text-[2.4rem] font-[800] mb-5 max-w-[22ch]">¿A dónde vuela tu cliente?</h1> : null}

      {searched && !editing ? (
        <button type="button" onClick={() => setEditing(true)} className="lg:hidden w-full card px-4 py-3 text-left flex items-center gap-3" aria-label="Cambiar la búsqueda">
          <span className="min-w-0 flex-1">
            <span className="block font-[800] truncate">{title}</span>
            <span className="block text-[0.9rem] text-muted truncate">{flightPaxSummary(search)}</span>
          </span>
          <span className="font-bold text-monte underline underline-offset-4">Cambiar</span>
        </button>
      ) : null}
      <div className={searched && !editing ? "hidden lg:block" : ""}>
        <FlightSearchForm kinds={kinds} initial={search} onSearch={go} busy={loading} autoFocus={!initial.from} />
      </div>

      {!searched ? (
        <section className="mt-10 max-w-[70ch]">
          <h2 className="font-[800] text-[1.05rem] mb-2">Cómo funciona</h2>
          <ol className="space-y-2 text-muted list-decimal pl-5">
            <li>Buscá por ciudad o aeropuerto, con fechas y la edad de cada menor. Ves tarifas, equipaje y condiciones del momento.</li>
            <li>Elegí la tarifa y cargá los pasajeros tal como figuran en el documento.</li>
            <li>La agencia revisa y aprueba la reserva; recién ahí se reserva en la aerolínea. Después se emite el pasaje.</li>
          </ol>
        </section>
      ) : null}

      {loading ? (
        <div aria-live="polite" className="mt-6">
          <p className="font-semibold mb-2">Buscando vuelos {title ? `de ${title}` : ""}…</p>
          <div className="lane lane-moving mb-6 rounded" />
          <div className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="card p-4 space-y-3">
                <div className="skeleton h-8 w-2/3" />
                <div className="skeleton h-8 w-2/3" />
                <div className="skeleton h-24 w-full" />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="card p-5 border-bad/30 mt-6">
          <p className="font-bold text-bad">{error}</p>
          <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={() => run(search)}>
            Reintentar
          </button>
        </div>
      ) : null}

      {!loading && !error && results ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[250px_1fr] items-start">
          <aside className="card p-4 space-y-5 lg:sticky lg:top-20" aria-label="Filtros">
            <fieldset>
              <legend className="font-[800] mb-2">Escalas</legend>
              {[
                [null, "Cualquiera"],
                [0, "Solo directos"],
                [1, "Hasta 1 escala"],
              ].map(([v, t]) => (
                <label key={String(v)} className="flex items-center gap-2 py-0.5 cursor-pointer">
                  <input type="radio" name="stops" className="accent-[var(--color-monte)]" checked={maxStops === v} onChange={() => setMaxStops(v as number | null)} />
                  {t as string}
                </label>
              ))}
            </fieldset>
            <label className="flex items-center gap-2 cursor-pointer font-semibold">
              <input type="checkbox" className="size-4 accent-[var(--color-monte)]" checked={bagOnly} onChange={(e) => setBagOnly(e.target.checked)} />
              Con valija despachada incluida
            </label>
            {allAirlines.length > 1 ? (
              <fieldset>
                <legend className="font-[800] mb-2">Aerolíneas</legend>
                {allAirlines.map(([code, name]) => (
                  <label key={code} className="flex items-center gap-2 py-0.5 cursor-pointer">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-monte)]"
                      checked={airlines.includes(code)}
                      onChange={(e) => setAirlines((a) => (e.target.checked ? [...a, code] : a.filter((x) => x !== code)))}
                    />
                    {name}
                  </label>
                ))}
              </fieldset>
            ) : null}
          </aside>

          <section aria-labelledby="vres-h" className="min-w-0">
            <div className="flex flex-col sm:flex-row sm:items-end gap-3 justify-between mb-4">
              <div>
                <h1 id="vres-h" className="text-[1.45rem] font-[800]">
                  {title}: {results.length ? plural(filtered.length, "opción", "opciones") : "sin vuelos"}
                </h1>
                <p className="text-muted">
                  {search.back ? "Ida y vuelta" : "Solo ida"}, {flightPaxSummary(search)}. Precio total del grupo, con impuestos.
                </p>
              </div>
              {results.length ? (
                <label className="text-[0.85rem] font-semibold">
                  Ordenar
                  <select className="field !min-h-[40px] !py-1.5 mt-1" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                    <option value="price">Menor precio</option>
                    <option value="duration">Menor duración</option>
                    <option value="departure">Salida más temprana</option>
                  </select>
                </label>
              ) : null}
            </div>

            {filtered.length ? (
              <div className="space-y-4">
                {filtered.slice(0, shown).map((r) => (
                  <FlightCard key={r.product.id} product={r.product} itinerary={r.itinerary} offers={r.offers} onPick={(o) => pick(r, o)} />
                ))}
                {filtered.length > shown ? (
                  <div className="text-center pt-2">
                    <button type="button" className="btn btn-ghost" onClick={() => setShown((s) => s + PAGE)}>
                      Ver más vuelos
                    </button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="card p-6">
                <h2 className="font-[800] text-[1.15rem]">{results.length ? "Ningún vuelo cumple esos filtros" : "No hay vuelos para esa búsqueda"}</h2>
                <p className="text-muted mt-1">
                  {results.length
                    ? "Sacá algún filtro para ver más opciones."
                    : "Probá con otras fechas, con escalas o con otro aeropuerto de la ciudad (por ejemplo BUE para Ezeiza y Aeroparque)."}
                </p>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}
