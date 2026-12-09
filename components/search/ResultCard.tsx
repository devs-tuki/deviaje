"use client";

import { Price, usePrice } from "../CurrencyProvider";
import Link from "next/link";
import { dateTime, durationLabel, nights, plural, timeOnly } from "@/lib/format";
import { itemAsProduct, type ListingItem, type ListingOffer } from "@/lib/listing";
import type { Product } from "@/lib/types";

export function rememberProduct(product: Product) {
  try {
    sessionStorage.setItem(`dv:product:${product.id}`, JSON.stringify(product));
  } catch {
    /* sin storage: la ficha vuelve a pedir el producto */
  }
}

export function ResultCard({
  item,
  offer,
  href,
  start,
  end,
  pax,
  featureNames,
  compared,
  onCompare,
}: {
  item: ListingItem;
  offer: ListingOffer | null;
  href: string;
  start?: string;
  end?: string;
  pax: number;
  featureNames?: string[];
  compared?: boolean;
  onCompare?: (on: boolean) => void;
}) {
  const img = item.photos[0];
  const isActivity = item.kind === "activity" || item.kind === "tour";
  const n = nights(start, end);
  const where = [item.city, item.region].filter(Boolean).join(", ");
  const departures = isActivity
    ? item.offers
        .map((o) => o.startsAt)
        .filter((s): s is string => Boolean(s))
        .sort()
    : [];
  const duration = durationLabel(item.durationMinutes);
  const remember = () => rememberProduct(itemAsProduct(item));
  const price = usePrice();
  const night = offer && n > 1 ? price({ amount: (Number(offer.total.amount) / n).toFixed(2), currency: offer.total.currency }).text : null;
  const services = (item.services.length ? item.services : featureNames ?? []).slice(0, 4);

  return (
    <article className={`card overflow-hidden grid sm:grid-cols-[240px_1fr] ${compared ? "ring-2 ring-monte" : ""}`}>
      <Link href={href} onClick={remember} className="block bg-paper aspect-[16/10] sm:aspect-auto sm:h-full relative" tabIndex={-1} aria-hidden>
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={img} alt="" className="absolute inset-0 size-full object-cover" loading="lazy" />
        ) : (
          <div className="absolute inset-0 grid place-items-center text-muted text-[0.9rem]">Sin fotos</div>
        )}
      </Link>
      <div className="p-4 sm:p-5 flex flex-col sm:flex-row gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-[1.15rem] font-[800] leading-snug">
            <Link href={href} onClick={remember} className="hover:underline underline-offset-4">
              {item.title}
            </Link>
            {item.stars ? (
              <span aria-label={`${item.stars} estrellas`} className="ml-2 text-[0.85rem] tracking-[0.08em] align-middle">
                {"★".repeat(item.stars)}
              </span>
            ) : null}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9rem] text-muted">
            {where ? <span>{where}</span> : null}
            {item.geo ? (
              <a
                className="font-semibold text-monte underline underline-offset-4"
                href={`https://www.google.com/maps/search/?api=1&query=${item.geo.lat},${item.geo.lon}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Mapa
              </a>
            ) : null}
            {duration ? <span>Duración: {duration}</span> : null}
          </div>
          {offer ? (
            <div className="mt-3 text-[0.92rem]">
              {offer.room ? <div className="font-semibold leading-snug line-clamp-2">{offer.room}</div> : null}
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {offer.free ? (
                  <span className="pill tone-ok">Cancelación gratis{offer.freeUntil ? ` hasta el ${dateTime(offer.freeUntil)}` : ""}</span>
                ) : offer.nonRefundable ? (
                  <span className="pill tone-bad">No reembolsable</span>
                ) : null}
                {offer.boardLabel ? <span className="pill tone-neutral">{offer.boardLabel}</span> : <span className="pill tone-warn">Régimen sin confirmar</span>}
                {offer.payAtDestination ? <span className="pill tone-neutral">Se paga en destino</span> : null}
                {offer.onRequest ? <span className="pill tone-warn">A confirmar</span> : null}
              </div>
            </div>
          ) : null}
          {services.length ? (
            <div className="mt-2 text-[0.85rem] text-muted line-clamp-1">{services.join(" · ")}</div>
          ) : null}
          {departures.length ? (
            <div className="mt-3 text-[0.9rem]">
              <span className="text-muted">Salidas: </span>
              {departures.slice(0, 4).map((d, i) => (
                <span key={d} className="num font-semibold">
                  {i ? ", " : ""}
                  {new Date(d).toLocaleDateString("es-AR", { day: "numeric", month: "short", timeZone: item.timezone ?? undefined })}{" "}
                  {timeOnly(d, item.timezone ?? undefined)}
                </span>
              ))}
              {departures.length > 4 ? <span className="text-muted"> y {departures.length - 4} más</span> : null}
            </div>
          ) : null}
          {onCompare ? (
            <label className="mt-3 inline-flex items-center gap-2 text-[0.88rem] font-semibold cursor-pointer">
              <input type="checkbox" className="size-4 accent-[var(--color-monte)]" checked={!!compared} onChange={(e) => onCompare(e.target.checked)} />
              Comparar
            </label>
          ) : null}
        </div>
        <div className="sm:text-right flex sm:flex-col items-end justify-between gap-2 shrink-0 sm:min-w-[170px]">
          {offer ? (
            <div>
              <div className="text-[0.82rem] text-muted">
                {isActivity ? plural(pax, "persona", "personas") : `${plural(n, "noche", "noches")}, ${plural(pax, "pasajero", "pasajeros")}`}
              </div>
              <div className="text-[1.45rem] font-[800] num leading-tight">
                <Price m={offer.total} />
              </div>
              {night ? <div className="text-[0.82rem] text-muted num">{night} por noche</div> : null}
            </div>
          ) : (
            <div className="text-[0.9rem] text-muted">Sin precio para estas fechas</div>
          )}
          <Link href={href} onClick={remember} className="btn btn-primary btn-sm">
            {item.offers.length > 1 ? `Ver ${item.offers.length} ${isActivity ? "opciones" : "tarifas"}` : "Ver opción"}
          </Link>
        </div>
      </div>
    </article>
  );
}
