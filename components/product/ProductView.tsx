"use client";

import { Price } from "../CurrencyProvider";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAgent } from "@/components/agent/AgentPanel";
import { mergeRooms, PaxPicker } from "@/components/search/PaxPicker";
import { boardOf, BOARD_LABEL, cancelOf, catalogServiceNames, featuresKnownOf, https, inclusionsOf, plainText, providerServiceTexts, unconfirmedBoardText } from "@/lib/facts";
import {
  cancellation,
  cancellationTerms,
  durationLabel,
  longDate,
  money,
  nights,
  offerTitle,
  paxCount,
  paxSummary,
  place,
  plural,
  stars,
  timeOnly,
} from "@/lib/format";
import { parseSearch, searchQueryString, todayIso, type SearchState } from "@/lib/search-params";
import type { FeatureInfo, Offer, Product } from "@/lib/types";

export type Checkout = { product: Product; offer: Offer; state: SearchState };

export function ProductView({ productId }: { productId: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const agent = useAgent();
  const [state, setState] = useState<SearchState>(() => parseSearch(new URLSearchParams(sp.toString())));
  const [product, setProduct] = useState<Product | null>(null);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<Map<string, string>>(new Map());
  const [compare, setCompare] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/caracteristicas")
      .then((r) => (r.ok ? r.json() : { features: [] }))
      .then((d: { features?: FeatureInfo[] }) => setCatalog(new Map((d.features ?? []).map((f) => [f.id, f.name]))))
      .catch(() => {});
    try {
      const raw = sessionStorage.getItem(`dv:product:${productId}`);
      if (raw) setProduct(JSON.parse(raw));
    } catch {
      /* sin storage */
    }
  }, [productId]);

  const load = useCallback(
    async (s: SearchState) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/buscar", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: s.kind, productIds: [productId], start: s.start, end: s.end, rooms: s.rooms, sort: "price" }),
        });
        const data = await res.json();
        if (res.status === 401) return router.push("/ingresar");
        // Sin disponibilidad para esas fechas el protocolo responde 404: se trae la ficha sin fechas
        // (fotos, descripción, servicios) y se muestra "No hay disponibilidad" en vez de un error.
        if (res.status === 404 && s.start) {
          const info = await fetch("/api/buscar", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: s.kind, productIds: [productId], rooms: s.rooms }),
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          if (info?.results?.[0]?.product) setProduct(info.results[0].product);
          setOffers([]);
          return;
        }
        if (!res.ok) throw new Error(data.error || "No pudimos traer las opciones.");
        const item = data.results?.[0];
        if (item?.product) setProduct(item.product);
        setOffers(item?.offers ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No pudimos traer las opciones.");
      } finally {
        setLoading(false);
      }
    },
    [productId, router],
  );

  useEffect(() => {
    load(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const qs = searchQueryString(state);
  const isActivity = state.kind !== "accommodation";
  const pax = paxCount(state.rooms);

  function reserve(offer: Offer) {
    if (!product) return;
    const checkout: Checkout = { product, offer, state };
    try {
      sessionStorage.setItem(`dv:checkout:${offer.id}`, JSON.stringify(checkout));
    } catch {
      /* sin storage */
    }
    router.push(`/reservar?oferta=${encodeURIComponent(offer.id)}&producto=${encodeURIComponent(productId)}&${qs}`);
  }

  function change(s: SearchState) {
    setState(s);
    router.replace(`/producto/${encodeURIComponent(productId)}?${searchQueryString(s)}`, { scroll: false });
    load(s);
  }

  const st = product ? stars(product) : null;
  const where = product ? place(product) : "";
  const geo = product?.location?.geo;
  const address = product?.location?.address;
  const tz = typeof product?.attributes?.timezone === "string" ? (product.attributes.timezone as string) : undefined;
  const n = nights(state.start, state.end);
  const noDates = !state.start || !state.end;

  function rateLine(o: Offer) {
    const b = boardOf(o);
    const c = cancelOf(o);
    return [
      offerTitle(o),
      `${money(o.price.total)} total${n > 1 ? ` (${money({ amount: (Number(o.price.total.amount) / n).toFixed(2), currency: o.price.total.currency })} por noche)` : ""}`,
      b.label ? `régimen ${b.label}` : unconfirmedBoardText(b).toLowerCase(),
      c.free ? `cancelación gratis${c.until ? ` hasta ${dateTimeShort(c.until)}` : ""}` : c.nonRefundable ? "no reembolsable" : "cancelación: consultar",
      o.price.pay_at_destination ? "se paga en destino" : "",
    ]
      .filter(Boolean)
      .join("; ");
  }

  function askAbout(selected?: Offer[]) {
    if (!product) return;
    const trip = `${longDate(state.start)}${state.end && state.end !== state.start ? ` al ${longDate(state.end)}` : ""}, ${paxSummary(state.rooms, state.kind)}`;
    const head = `${product.title}${where ? ` (${where})` : ""}, ${trip}.`;
    if (selected?.length) {
      agent.open(
        `Comparame estas tarifas de ${head}\n${selected.map((o, i) => `${i + 1}) ${rateLine(o)}`).join("\n")}\n¿Qué diferencias hay en lo que incluye cada una y en las condiciones de cancelación? ¿Cuál le conviene a mi cliente?`,
      );
      return;
    }
    const top = [...offers].sort((a, b) => Number(a.price.total.amount) - Number(b.price.total.amount)).slice(0, 4);
    agent.open(
      `Tengo un cliente interesado en ${head}${top.length ? ` Tarifas que veo:\n${top.map((o, i) => `${i + 1}) ${rateLine(o)}`).join("\n")}\n` : " "}`,
    );
  }

  const selectedOffers = compare.map((id) => offers.find((o) => o.id === id)).filter((o): o is Offer => !!o);
  const backHref = state.dest ? `/buscar?${qs}` : "/buscar";

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-6">
      <Link href={backHref} className="inline-flex items-center gap-1 font-semibold text-muted hover:text-ink">
        <span aria-hidden>‹</span> {state.dest ? "Volver a los resultados" : "Volver al buscador"}
      </Link>

      {product ? (
        <header className="mt-4 flex flex-col md:flex-row md:items-end gap-4 justify-between">
          <div className="min-w-0">
            <h1 className="text-[1.8rem] sm:text-[2.2rem] font-[800]">
              {product.title}
              {st ? (
                <span className="ml-3 text-[1rem] align-middle tracking-[0.1em]" aria-label={`${st} estrellas`}>
                  {"★".repeat(st)}
                </span>
              ) : null}
            </h1>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted">
              {address || where ? <span>{[address, where].filter(Boolean).join(", ")}</span> : null}
              {geo ? (
                <a className="font-semibold text-monte underline underline-offset-4" href="#ubicacion">
                  Ver en el mapa
                </a>
              ) : null}
            </div>
          </div>
          {agent.enabled ? (
            <button type="button" className="btn btn-ghost btn-sm self-start md:self-auto" onClick={() => askAbout()}>
              Preguntale a Agentuki sobre {isActivity ? "esta actividad" : "este alojamiento"}
            </button>
          ) : null}
        </header>
      ) : (
        <div className="mt-4 space-y-2">
          <div className="skeleton h-9 w-2/3" />
          <div className="skeleton h-5 w-1/3" />
        </div>
      )}

      {product?.media?.length ? <Gallery media={product.media} title={product.title ?? ""} /> : null}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_340px] items-start">
        <section aria-labelledby="opts-h" className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <h2 id="opts-h" className="text-[1.4rem] font-[800]">
              {isActivity ? "Horarios disponibles" : "Habitaciones y tarifas"}
            </h2>
            <ChangeTrip state={state} onChange={change} startOpen={noDates} />
          </div>

          {noDates ? (
            <div className="card p-5">
              <p className="font-bold">Elegí las fechas y los pasajeros para ver precios.</p>
            </div>
          ) : loading ? (
            <div aria-live="polite">
              <div className="lane lane-moving mb-4 rounded" />
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="skeleton h-20" />
                ))}
              </div>
            </div>
          ) : error ? (
            <div role="alert" className="card p-5">
              <p className="font-bold text-bad">{error}</p>
              <button className="btn btn-ghost btn-sm mt-3" onClick={() => load(state)}>
                Reintentar
              </button>
            </div>
          ) : offers.length === 0 ? (
            <div className="card p-5">
              <p className="font-bold">No hay disponibilidad para estas fechas.</p>
              <p className="text-muted mt-1">Cambiá las fechas o los pasajeros, o volvé a los resultados para ver otras opciones.</p>
              {agent.enabled && product ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm mt-3"
                  onClick={() =>
                    agent.open(
                      `${product.title} no tiene disponibilidad del ${longDate(state.start)} al ${longDate(state.end)} para ${paxSummary(state.rooms, state.kind)}. ¿Qué alternativas parecidas tengo${where ? ` en ${where}` : ""}?`,
                    )
                  }
                >
                  Pedirle alternativas a Agentuki
                </button>
              ) : null}
            </div>
          ) : isActivity ? (
            <Departures offers={offers} tz={tz} pax={pax} onReserve={reserve} />
          ) : (
            <Rates
              offers={offers}
              nightsCount={n}
              pax={pax}
              onReserve={reserve}
              compare={agent.enabled ? compare : undefined}
              onCompare={(id, on) => setCompare((c) => (on ? [...c.filter((x) => x !== id), id].slice(-4) : c.filter((x) => x !== id)))}
            />
          )}

          {product ? <About product={product} catalog={catalog} /> : null}
        </section>

        <aside className="space-y-6 lg:sticky lg:top-24">
          {product ? <Facts product={product} /> : null}
          {geo ? <MapCard geo={geo} title={product?.title ?? ""} address={[address, where].filter(Boolean).join(", ")} /> : null}
        </aside>
      </div>

      {selectedOffers.length ? (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 card shadow-2xl px-4 py-3 flex items-center gap-3 max-w-[95vw]">
          <span className="font-semibold">{plural(selectedOffers.length, "tarifa elegida", "tarifas elegidas")}</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={selectedOffers.length < 2} onClick={() => askAbout(selectedOffers)}>
            Comparar con Agentuki
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCompare([])}>
            Limpiar
          </button>
        </div>
      ) : null}
    </div>
  );
}

function dateTimeShort(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
}

function Gallery({ media, title }: { media: { url: string; type?: string }[]; title: string }) {
  const images = media.filter((m) => m.type !== "video" && m.url).slice(0, 24);
  const [main, setMain] = useState(0);
  const [all, setAll] = useState(false);
  if (!images.length) return null;
  const thumbs = all ? images : images.slice(0, 8);
  return (
    <div className="mt-5 grid gap-2 sm:grid-cols-[2fr_1fr]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={https(images[main].url)} alt={title} className="w-full aspect-[16/10] object-cover rounded-[var(--radius-md)] bg-paper" />
      {images.length > 1 ? (
        <div className="grid grid-cols-4 sm:grid-cols-2 gap-2 content-start max-h-[60vh] overflow-y-auto">
          {thumbs.map((m, i) => (
            <button
              key={m.url}
              type="button"
              onClick={() => setMain(i)}
              aria-label={`Foto ${i + 1}`}
              aria-pressed={i === main}
              className={`rounded-[var(--radius-sm)] overflow-hidden border-2 ${i === main ? "border-ruta" : "border-transparent"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={https(m.url)} alt="" className="w-full aspect-[4/3] object-cover bg-paper" loading="lazy" />
            </button>
          ))}
          {!all && images.length > 8 ? (
            <button type="button" className="col-span-full btn btn-ghost btn-sm" onClick={() => setAll(true)}>
              Ver las {images.length} fotos
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ChangeTrip({ state, onChange, startOpen }: { state: SearchState; onChange: (s: SearchState) => void; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  const [start, setStart] = useState(state.start ?? "");
  const [end, setEnd] = useState(state.end ?? "");
  const [rooms, setRooms] = useState(state.rooms);
  const isStay = state.kind === "accommodation";
  const valid = start && end && start >= todayIso() && (isStay ? end > start : end >= start);
  return (
    <div className="text-right">
      {state.start ? (
        <div className="text-[0.95rem]">
          <span className="font-semibold">
            {longDate(state.start)}
            {state.end && state.end !== state.start ? ` al ${longDate(state.end)}` : ""}
          </span>
          <span className="text-muted">, {paxSummary(state.rooms, state.kind)}</span>{" "}
          <button type="button" className="font-bold text-monte underline underline-offset-4" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            Cambiar
          </button>
        </div>
      ) : null}
      {open ? (
        <div className="card p-3 mt-2 grid sm:grid-cols-[1fr_1fr_1.3fr_auto] gap-2 text-left items-end">
          <label className="text-[0.85rem] font-semibold">
            {isStay ? "Entrada" : "Desde"}
            <input
              type="date"
              className="field num mt-1"
              min={todayIso()}
              value={start}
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
          </label>
          <label className="text-[0.85rem] font-semibold">
            {isStay ? "Salida" : "Hasta"}
            <input type="date" className="field num mt-1" min={start || todayIso()} value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
          <PaxPicker rooms={rooms} onChange={setRooms} kind={state.kind} />
          <button
            type="button"
            className="btn btn-primary"
            disabled={!valid}
            onClick={() => {
              setOpen(false);
              onChange({ ...state, start, end, rooms: isStay ? rooms : [mergeRooms(rooms)] });
            }}
          >
            {state.start ? "Actualizar" : "Ver precios"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Tarifas agrupadas por habitación, como Booking: cada fila dice qué incluye y cómo se cancela. */
function Rates({
  offers,
  nightsCount,
  pax,
  onReserve,
  compare,
  onCompare,
}: {
  offers: Offer[];
  nightsCount: number;
  pax: number;
  onReserve: (o: Offer) => void;
  compare?: string[];
  onCompare: (id: string, on: boolean) => void;
}) {
  const [onlyFree, setOnlyFree] = useState(false);
  const [board, setBoard] = useState<string>("");
  const boards = useMemo(() => [...new Set(offers.map((o) => boardOf(o).board).filter(Boolean))] as string[], [offers]);
  const anyFree = useMemo(() => offers.some((o) => cancelOf(o).free), [offers]);
  const groups = useMemo(() => {
    const list = offers
      .filter((o) => !onlyFree || cancelOf(o).free)
      .filter((o) => !board || boardOf(o).board === board)
      .sort((a, b) => Number(a.price.total.amount) - Number(b.price.total.amount));
    const m = new Map<string, Offer[]>();
    for (const o of list) m.set(offerTitle(o), [...(m.get(offerTitle(o)) ?? []), o]);
    return [...m.entries()];
  }, [offers, onlyFree, board]);
  return (
    <div>
      {anyFree || boards.length > 1 ? (
        <div className="flex flex-wrap gap-2 mb-3" role="group" aria-label="Filtrar tarifas">
          {anyFree ? (
            <Toggle on={onlyFree} onClick={() => setOnlyFree((v) => !v)}>
              Cancelación gratis
            </Toggle>
          ) : null}
          {boards.length > 1
            ? boards.map((b) => (
                <Toggle key={b} on={board === b} onClick={() => setBoard((x) => (x === b ? "" : b))}>
                  {BOARD_LABEL[b as keyof typeof BOARD_LABEL]}
                </Toggle>
              ))
            : null}
        </div>
      ) : null}
      <p className="hint mb-3">
        Precios del proveedor por el total de {plural(nightsCount, "noche", "noches")} y {plural(pax, "pasajero", "pasajeros")}.
      </p>
      {groups.length === 0 ? <div className="card p-4 text-muted">Ninguna tarifa cumple ese filtro.</div> : null}
      <div className="space-y-4">
        {groups.map(([room, list]) => (
          <div key={room} className="card overflow-hidden">
            <div className="px-4 py-3 bg-paper border-b border-line font-[800]">{room}</div>
            <ul className="divide-y divide-line">
              {list.map((o) => (
                <RateRow
                  key={o.id}
                  offer={o}
                  onReserve={onReserve}
                  compared={compare?.includes(o.id)}
                  onCompare={compare ? (on) => onCompare(o.id, on) : undefined}
                >
                  {nightsCount > 1 ? (
                    <div className="text-[0.82rem] text-muted num">
                      <Price m={{ amount: (Number(o.price.total.amount) / nightsCount).toFixed(2), currency: o.price.total.currency }} /> por noche
                    </div>
                  ) : null}
                </RateRow>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`h-9 px-3.5 rounded-full text-[0.9rem] font-semibold border-[1.5px] ${
        on ? "bg-monte text-white border-monte" : "bg-surface border-line-strong hover:border-ink"
      }`}
    >
      {on ? "✓ " : ""}
      {children}
    </button>
  );
}

function RateRow({
  offer,
  onReserve,
  children,
  title,
  compared,
  onCompare,
}: {
  offer: Offer;
  onReserve: (o: Offer) => void;
  children?: React.ReactNode;
  title?: string;
  compared?: boolean;
  onCompare?: (on: boolean) => void;
}) {
  const [details, setDetails] = useState(false);
  const cancel = cancellation(offer);
  const terms = cancellationTerms(offer);
  const b = boardOf(offer);
  const includes = inclusionsOf(offer);
  const left = offer.availability.quantity_remaining;
  const onRequest = offer.availability.status === "on_request";
  const notes = offer.policies?.find((p) => p.type === "cancellation")?.notes;
  return (
    <li className={`p-4 grid sm:grid-cols-[1fr_auto] gap-3 ${compared ? "bg-monte-50" : ""}`}>
      <div className="min-w-0">
        {title ? <div className="font-[800] text-[1.05rem] mb-1">{title}</div> : null}
        <div className="text-[0.92rem]">
          <span className="font-semibold">Incluye: </span>
          {includes.length ? includes.join(", ") : <span className="text-warn font-semibold">{unconfirmedBoardText(b)}: confirmalo antes de venderlo.</span>}
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <span className={`pill tone-${cancel.tone}`}>{cancel.text}</span>
          {offer.price.pay_at_destination ? <span className="pill tone-neutral">Se paga en destino</span> : null}
          {onRequest ? <span className="pill tone-warn">A confirmar por el proveedor</span> : null}
          {typeof left === "number" && left > 0 && left <= 3 ? <span className="pill tone-warn">Quedan {left}</span> : null}
        </div>
        {terms.length || notes ? (
          <>
            <button
              type="button"
              className="mt-2 text-[0.88rem] font-semibold text-monte underline underline-offset-4"
              onClick={() => setDetails((d) => !d)}
              aria-expanded={details}
            >
              {details ? "Ocultar condiciones" : "Ver condiciones de cancelación"}
            </button>
            {details ? (
              <ul className="mt-2 text-[0.9rem] text-muted space-y-0.5">
                {terms.map((t) => (
                  <li key={t}>{t}</li>
                ))}
                {notes ? <li>Nota del proveedor: {notes}</li> : null}
              </ul>
            ) : null}
          </>
        ) : null}
        {offer.price.taxes && Number(offer.price.taxes.amount) > 0 ? (
          <div className="hint mt-1 num">
            Incluye impuestos por <Price m={offer.price.taxes} />
          </div>
        ) : null}
        {onCompare ? (
          <label className="mt-2 flex w-fit items-center gap-2 text-[0.88rem] font-semibold cursor-pointer">
            <input type="checkbox" className="size-4 accent-[var(--color-monte)]" checked={!!compared} onChange={(e) => onCompare(e.target.checked)} />
            Comparar
          </label>
        ) : null}
      </div>
      <div className="flex sm:flex-col items-end justify-between sm:justify-start gap-2 sm:text-right">
        <div>
          <div className="text-[1.35rem] font-[800] num leading-tight">
            <Price m={offer.price.total} withOriginal />
          </div>
          {children}
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onReserve(offer)}>
          Reservar
        </button>
      </div>
    </li>
  );
}

function Departures({ offers, tz, pax, onReserve }: { offers: Offer[]; tz?: string; pax: number; onReserve: (o: Offer) => void }) {
  const byDay = useMemo(() => {
    const map = new Map<string, Offer[]>();
    const sorted = [...offers].sort((a, b) => startOf(a).localeCompare(startOf(b)));
    for (const o of sorted) {
      const s = startOf(o);
      const day = s ? new Date(s).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long", timeZone: tz }) : "Sin fecha";
      map.set(day, [...(map.get(day) ?? []), o]);
    }
    return [...map.entries()];
  }, [offers, tz]);
  return (
    <div className="space-y-6">
      {byDay.map(([day, list]) => (
        <section key={day}>
          <h3 className="font-[800] mb-2 first-letter:uppercase">{day}</h3>
          <ul className="card divide-y divide-line overflow-hidden">
            {list.map((o) => (
              <RateRow key={o.id} offer={o} onReserve={onReserve} title={`${timeOnly(startOf(o), tz)} h, ${offerTitle(o)}`}>
                <div className="text-[0.82rem] text-muted">Total {plural(pax, "persona", "personas")}</div>
              </RateRow>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function startOf(o: Offer): string {
  return o.travel_window?.kind === "timeslot" ? o.travel_window.starts_at : "";
}

const LANG_NAME: Record<string, string> = { en: "inglés", pt: "portugués", es: "castellano", it: "italiano", fr: "francés", de: "alemán" };

/** Descripción y servicios: solo lo que hay. Sin bloques vacíos. */
function About({ product, catalog }: { product: Product; catalog: Map<string, string> }) {
  const [more, setMore] = useState(false);
  const [allServices, setAllServices] = useState(false);
  const [details, setDetails] = useState(false);
  const a = product.attributes ?? {};
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const inclusions = list(a.inclusions);
  const exclusions = list(a.exclusions);
  const catalogServices = catalogServiceNames(product, catalog);
  const providerTexts = providerServiceTexts(product);
  const services = catalogServices.length ? catalogServices : providerTexts;
  const extra = catalogServices.length ? providerTexts : [];
  const known = featuresKnownOf(product);
  const desc = product.description ? plainText(product.description) : "";
  const lang = typeof a.description_language === "string" ? a.description_language : null;
  if (!desc && !services.length && !inclusions.length && !exclusions.length) return null;
  const shownServices = allServices ? services : services.slice(0, 18);
  return (
    <div className="mt-8 space-y-6">
      {desc ? (
        <section className="card p-5">
          <h2 className="font-[800] text-[1.2rem] mb-2">Descripción</h2>
          {lang && lang !== "es" ? (
            <p className="hint mb-2">El proveedor no la publica en castellano: está en {LANG_NAME[lang] ?? lang}.</p>
          ) : null}
          <p className={`text-[0.97rem] whitespace-pre-line ${more ? "" : "line-clamp-[8]"}`} lang={lang ?? undefined}>
            {desc}
          </p>
          {desc.length > 500 ? (
            <button type="button" className="mt-2 text-[0.9rem] font-semibold text-monte underline underline-offset-4" onClick={() => setMore((m) => !m)}>
              {more ? "Ver menos" : "Leer todo"}
            </button>
          ) : null}
        </section>
      ) : null}
      {inclusions.length || exclusions.length ? (
        <section className="card p-5 grid sm:grid-cols-2 gap-5">
          {inclusions.length ? <Bullets title="Incluye" items={inclusions} /> : null}
          {exclusions.length ? <Bullets title="No incluye" items={exclusions} /> : null}
        </section>
      ) : null}
      {services.length ? (
        <section className="card p-5">
          <h2 className="font-[800] text-[1.2rem] mb-3">Servicios</h2>
          <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1.5">
            {shownServices.map((f) => (
              <li key={f} className="flex gap-2 text-[0.95rem]">
                <span className="text-ok font-bold" aria-hidden>
                  ✓
                </span>
                {f}
              </li>
            ))}
          </ul>
          {services.length > 18 ? (
            <button type="button" className="mt-3 text-[0.9rem] font-semibold text-monte underline underline-offset-4" onClick={() => setAllServices((v) => !v)}>
              {allServices ? "Ver menos" : `Ver los ${services.length} servicios`}
            </button>
          ) : null}
          {extra.length ? (
            <div className="mt-4 border-t border-line pt-3">
              <button type="button" className="text-[0.9rem] font-semibold text-monte underline underline-offset-4" onClick={() => setDetails((v) => !v)} aria-expanded={details}>
                {details ? "Ocultar el detalle del proveedor" : `Detalle del proveedor (${extra.length})`}
              </button>
              {details ? <p className="mt-2 text-[0.9rem] text-muted">{extra.join(" · ")}</p> : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Datos rápidos de actividades (duración, punto de encuentro). En hoteles no muestra nada si no hay. */
function Facts({ product }: { product: Product }) {
  const a = product.attributes ?? {};
  const duration = durationLabel(a.duration_minutes);
  const meeting = typeof a.meeting_point === "string" ? a.meeting_point : null;
  if (!duration && !meeting) return null;
  return (
    <dl className="card p-5 space-y-2">
      {duration ? (
        <div>
          <dt className="text-[0.85rem] text-muted">Duración</dt>
          <dd className="font-semibold">{duration}</dd>
        </div>
      ) : null}
      {meeting ? (
        <div>
          <dt className="text-[0.85rem] text-muted">Punto de encuentro</dt>
          <dd className="font-semibold">{meeting}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function MapCard({ geo, title, address }: { geo: { lat: number; lon: number }; title: string; address: string }) {
  const d = 0.008;
  const bbox = [geo.lon - d, geo.lat - d / 1.6, geo.lon + d, geo.lat + d / 1.6].join(",");
  return (
    <section id="ubicacion" className="card overflow-hidden scroll-mt-24">
      <iframe
        title={`Mapa de ${title}`}
        className="w-full h-[260px] border-0 bg-paper"
        loading="lazy"
        src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${geo.lat},${geo.lon}`}
      />
      <div className="p-4">
        <h2 className="font-[800]">Ubicación</h2>
        {address ? <p className="text-muted text-[0.92rem]">{address}</p> : null}
        <a
          className="mt-1 inline-block font-semibold text-monte underline underline-offset-4 text-[0.92rem]"
          href={`https://www.google.com/maps/search/?api=1&query=${geo.lat},${geo.lon}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir en Google Maps
        </a>
      </div>
    </section>
  );
}

function Bullets({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <h2 className="font-[800] mb-1">{title}</h2>
      <ul className="list-disc pl-5 text-[0.95rem] text-muted space-y-0.5">
        {items.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}
