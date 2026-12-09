"use client";

import { Price } from "../CurrencyProvider";
import { money, plural } from "@/lib/format";
import {
  baggageOf,
  carrierName,
  carriersOf,
  conditionLines,
  dayLabel,
  fareOf,
  flightNumbers,
  hm,
  sliceDuration,
  seatsLeft,
  stopsLabel,
  warningTexts,
  type BagAllowance,
  type FlightItinerary,
  type FlightSlice,
} from "@/lib/flights";
import type { Offer, Product } from "@/lib/types";

/** Un itinerario (los vuelos) con sus tarifas. Elegir una tarifa lleva a cargar los pasajeros. */
export function FlightCard({
  product,
  itinerary,
  offers,
  onPick,
}: {
  product: Product;
  itinerary: FlightItinerary;
  offers: Offer[];
  onPick: (offer: Offer) => void;
}) {
  const warnings = warningTexts(itinerary);
  return (
    <article className="card overflow-hidden" aria-label={product.title}>
      <div className="p-4 space-y-3">
        {itinerary.slices.map((s, i) => (
          <SliceRow key={i} slice={s} label={itinerary.slices.length > 1 ? (i === 0 ? "Ida" : itinerary.trip_type === "round_trip" ? "Vuelta" : `Tramo ${i + 1}`) : "Ida"} />
        ))}
        {warnings.length ? (
          <ul className="flex flex-wrap gap-2">
            {warnings.map((w) => (
              <li key={w} className="pill tone-warn">
                {w}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="border-t border-line bg-paper/60 p-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {offers.map((o) => (
          <Fare key={o.id} offer={o} onPick={() => onPick(o)} />
        ))}
      </div>
    </article>
  );
}

function SliceRow({ slice, label }: { slice: FlightSlice; label: string }) {
  const carriers = carriersOf(slice);
  const operated = slice.segments.find((s) => s.operating_carrier && s.operating_carrier.code !== s.marketing_carrier.code)?.operating_carrier;
  return (
    <div className="grid grid-cols-[auto_1fr] sm:grid-cols-[110px_1fr_auto] gap-x-4 gap-y-1 items-center">
      <div className="text-[0.85rem]">
        <span className="font-[800] block">{label}</span>
        <span className="text-muted first-letter:uppercase inline-block">{dayLabel(slice.departure)}</span>
      </div>
      <div className="flex items-center gap-3 min-w-0">
        <div className="text-right">
          <div className="num text-[1.35rem] font-[800] leading-none">{hm(slice.departure)}</div>
          <div className="num text-[0.85rem] font-bold text-muted">{slice.origin.iata}</div>
        </div>
        <div className="flex-1 min-w-[90px] text-center">
          <div className="text-[0.8rem] text-muted">{sliceDuration(slice)}</div>
          <div className="relative h-[2px] bg-line-strong my-1">
            {slice.layovers?.map((l, i) => (
              <span
                key={i}
                className="absolute top-1/2 -translate-y-1/2 size-2 rounded-full bg-ruta border border-ink/30"
                style={{ left: `${((i + 1) / (slice.stops + 1)) * 100}%` }}
                title={`${l.airport.iata}`}
              />
            ))}
          </div>
          <div className={`text-[0.8rem] font-bold ${slice.stops ? "text-warn" : "text-ok"}`}>
            {stopsLabel(slice.stops)}
            {slice.layovers?.length ? <span className="font-normal text-muted"> en {slice.layovers.map((l) => l.airport.iata).join(", ")}</span> : null}
          </div>
        </div>
        <div>
          <div className="num text-[1.35rem] font-[800] leading-none">
            {hm(slice.arrival)}
            {slice.arrival_day_offset ? <sup className="text-[0.7rem] text-bad font-bold ml-0.5">+{slice.arrival_day_offset}</sup> : null}
          </div>
          <div className="num text-[0.85rem] font-bold text-muted">{slice.destination.iata}</div>
        </div>
      </div>
      <div className="col-span-2 sm:col-span-1 text-[0.85rem] sm:text-right">
        <div className="font-semibold">{carriers.map(carrierName).join(" + ")}</div>
        <div className="text-muted num">{flightNumbers(slice)}</div>
        {operated ? <div className="text-muted">Operado por {carrierName(operated)}</div> : null}
      </div>
    </div>
  );
}

const CHIP_NAME = { bolso: "Bolso chico", mano: "Carry-on", valija: "Valija" } as const;

function BagChip({ kind, b }: { kind: keyof typeof CHIP_NAME; b?: BagAllowance }) {
  const status = b?.status ?? "unknown";
  const name = CHIP_NAME[kind];
  const text =
    status === "included"
      ? `${name}${b?.weight_kg ? ` ${b.weight_kg} kg` : ""} ${kind === "valija" ? "incluida" : "incluido"}`
      : status === "chargeable"
        ? `${name} con cargo`
        : status === "not_offered"
          ? `Sin ${name.toLowerCase()}`
          : `${name}: no informado`;
  const tone = status === "included" ? "text-ok" : status === "unknown" ? "text-warn" : "text-muted";
  return <li className={`${tone} font-semibold`}>{text}</li>;
}

function Fare({ offer, onPick }: { offer: Offer; onPick: () => void }) {
  const fare = fareOf(offer);
  const { personalItem, carryOn, checked } = baggageOf(fare);
  const seats = seatsLeft(fare);
  const [change, refund] = conditionLines(fare);
  return (
    <div className="card p-3 flex flex-col gap-2 bg-surface">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-[800]">{fare.fare_family?.name ?? "Tarifa"}</span>
        {seats !== null && seats <= 4 ? <span className="text-[0.8rem] font-bold text-bad">{plural(seats, "lugar", "lugares")}</span> : null}
      </div>
      <ul className="text-[0.85rem] space-y-0.5">
        {personalItem && personalItem.status !== "unknown" ? <BagChip kind="bolso" b={personalItem} /> : null}
        <BagChip kind="mano" b={carryOn} />
        <BagChip kind="valija" b={checked} />
        <li className="text-muted">{change}</li>
        <li className="text-muted">{refund}</li>
      </ul>
      <div className="mt-auto pt-1 flex items-end justify-between gap-2">
        <div>
          <div className="num text-[1.2rem] font-[800] leading-tight">
            <Price m={offer.price.total} alt={fare.alt_price} />
          </div>
          <div className="text-[0.75rem] text-muted">total, con impuestos</div>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={onPick}>
          Elegir
        </button>
      </div>
    </div>
  );
}
