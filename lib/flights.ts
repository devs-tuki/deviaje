// Vuelos: estado de la búsqueda en la URL y lectura de lo que devuelve el protocolo (§44 de tuki-protocol).
// Se usa en el navegador y en el servidor: nada de secretos acá.

import { durationLabel, money, plural } from "./format";
import type { Money, Offer, Order, Product, Room } from "./types";

// ---------------------------------------------------------------------------
// Búsqueda

export type Cabin = "economy" | "premium_economy" | "business" | "first";

export type FlightSearch = {
  from?: string; // código IATA (aeropuerto o ciudad, ej. BUE)
  fromName?: string;
  to?: string;
  toName?: string;
  out?: string; // fecha de ida (YYYY-MM-DD)
  back?: string; // fecha de vuelta; sin vuelta = solo ida
  adults: number;
  children: number[]; // edades de menores y bebés (0 y 1 = bebé en brazos)
  cabin: Cabin;
  direct: boolean;
  bag: boolean; // solo tarifas con valija despachada
};

export const CABIN_LABEL: Record<Cabin, string> = {
  economy: "Económica",
  premium_economy: "Premium economy",
  business: "Ejecutiva",
  first: "Primera",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const IATA = /^[A-Z]{3}$/;

export function parseFlightSearch(params: URLSearchParams | Record<string, string | string[] | undefined>): FlightSearch {
  const get = (k: string): string | undefined => {
    if (params instanceof URLSearchParams) return params.get(k) ?? undefined;
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const code = (k: string) => {
    const v = (get(k) ?? "").toUpperCase();
    return IATA.test(v) ? v : undefined;
  };
  const date = (k: string) => {
    const v = get(k) ?? "";
    return ISO.test(v) ? v : undefined;
  };
  const adults = Math.min(9, Math.max(1, parseInt(get("adultos") ?? "1", 10) || 1));
  const children = (get("menores") ?? "")
    .split(".")
    .filter(Boolean)
    .map((x) => parseInt(x, 10))
    .filter((x) => Number.isFinite(x) && x >= 0 && x <= 11)
    .slice(0, 8);
  const cabin = get("cabina") as Cabin | undefined;
  return {
    from: code("de"),
    fromName: get("deNombre") || undefined,
    to: code("a"),
    toName: get("aNombre") || undefined,
    out: date("ida"),
    back: date("vuelta"),
    adults,
    children,
    cabin: cabin && cabin in CABIN_LABEL ? cabin : "economy",
    direct: get("directo") === "1",
    bag: get("valija") === "1",
  };
}

export function flightQueryString(s: FlightSearch): string {
  const p = new URLSearchParams();
  p.set("tipo", "flight");
  if (s.from) p.set("de", s.from);
  if (s.fromName) p.set("deNombre", s.fromName);
  if (s.to) p.set("a", s.to);
  if (s.toName) p.set("aNombre", s.toName);
  if (s.out) p.set("ida", s.out);
  if (s.back) p.set("vuelta", s.back);
  p.set("adultos", String(s.adults));
  if (s.children.length) p.set("menores", s.children.join("."));
  if (s.cabin !== "economy") p.set("cabina", s.cabin);
  if (s.direct) p.set("directo", "1");
  if (s.bag) p.set("valija", "1");
  return p.toString();
}

/** "Neuquén → Buenos Aires" desde lo que eligió el vendedor (sin los códigos). */
export function longRoute(s: Pick<FlightSearch, "from" | "fromName" | "to" | "toName">): string {
  const name = (label?: string, code?: string) => (label ? label.replace(/\s*\(.*\)\s*$/, "") : code ?? "");
  return `${name(s.fromName, s.from)} → ${name(s.toName, s.to)}`;
}

/** Los pasajeros como "habitación" única: así viajan igual en la búsqueda, la cotización y la reserva. */
export function flightRooms(s: Pick<FlightSearch, "adults" | "children">): Room[] {
  return [{ adults: s.adults, children: s.children }];
}

export function flightPaxSummary(s: Pick<FlightSearch, "adults" | "children">): string {
  const infants = s.children.filter((a) => a < 2).length;
  const kids = s.children.length - infants;
  const parts = [plural(s.adults, "adulto", "adultos")];
  if (kids) parts.push(plural(kids, "menor", "menores"));
  if (infants) parts.push(plural(infants, "bebé", "bebés"));
  return parts.join(", ");
}

/** Reglas de la aerolínea que se controlan antes de buscar (el protocolo las vuelve a controlar). */
export function partyProblem(s: Pick<FlightSearch, "adults" | "children">): string | null {
  const infants = s.children.filter((a) => a < 2).length;
  if (s.adults + s.children.length > 9) return "Hasta 9 pasajeros por reserva. Para grupos más grandes, consultá al equipo.";
  if (infants > s.adults) return "Cada bebé viaja en brazos de un adulto: no puede haber más bebés que adultos.";
  return null;
}

// ---------------------------------------------------------------------------
// Lo que devuelve el protocolo

export type AirportRef = { iata: string; name?: string; city?: string; country?: string; terminal?: string; timezone?: string };
export type FlightTime = { local: string; timezone?: string; utc?: string };
export type Carrier = { code: string; name?: string };

export type FlightSegment = {
  index: number;
  marketing_carrier: Carrier;
  operating_carrier?: Carrier;
  flight_number: string;
  origin: AirportRef;
  destination: AirportRef;
  departure: FlightTime;
  arrival: FlightTime;
  duration_minutes?: number;
  aircraft?: { code: string; name?: string };
  transport?: "plane" | "bus" | "train";
};

export type Layover = {
  airport: AirportRef;
  duration_minutes: number;
  changes_airport?: boolean;
  overnight?: boolean;
  self_transfer?: boolean;
};

export type FlightSlice = {
  index: number;
  origin: AirportRef;
  destination: AirportRef;
  departure: FlightTime;
  arrival: FlightTime;
  arrival_day_offset?: number;
  duration_minutes: number;
  stops: number;
  segments: FlightSegment[];
  layovers?: Layover[];
};

export type FlightWarning = { code: string; slice_index?: number; segment_index?: number; notes?: string };

export type FlightItinerary = {
  trip_type: "one_way" | "round_trip" | "multi_city";
  international?: boolean;
  slices: FlightSlice[];
  warnings?: FlightWarning[];
};

type Status = "included" | "chargeable" | "not_offered" | "unknown";
export type BagAllowance = { status: Status; pieces?: number; weight_kg?: number; notes?: string };
export type Condition = { allowed: "yes" | "no" | "unknown"; penalty?: Money; notes?: string };

export type FareDetails = {
  content_source?: string;
  validating_carrier?: string;
  fare_family?: { code?: string; name: string; description?: string };
  per_segment?: {
    slice_index: number;
    segment_index: number;
    cabin?: Cabin;
    booking_class?: string;
    seats_remaining?: number;
    baggage?: { personal_item?: BagAllowance; carry_on?: BagAllowance; checked?: BagAllowance };
  }[];
  per_passenger_type?: { type: string; count: number; total: string; base?: string; taxes?: string; currency?: string }[];
  services?: { code: string; status: Status; description?: string | null }[];
  conditions?: {
    source?: "structured" | "fare_family" | "free_text" | "unknown";
    change_before_departure?: Condition;
    refund_before_departure?: Condition;
    no_show?: Condition;
    notes?: string;
  };
  /** El mismo precio en la otra moneda, como lo dio el motor (MKTE AIR: Amadeus cotiza en pesos y dólares). */
  alt_price?: Money | null;
  ticketing?: {
    mode?: "instant" | "automatic_deferred" | "manual_by_issuer" | "not_available";
    issuer?: "supplier" | "consolidator" | "agency";
    time_limit?: string | null;
    time_limit_source?: string;
    price_guaranteed_until_ticketing?: boolean;
  };
};

export function itineraryOf(product: Product): FlightItinerary | null {
  const a = product.attributes as Partial<FlightItinerary> | undefined;
  return a && Array.isArray(a.slices) && a.slices.length ? (a as FlightItinerary) : null;
}

export function fareOf(offer: Offer): FareDetails {
  const attrs = (offer as Offer & { attributes?: Record<string, unknown> }).attributes;
  return ((attrs?.flight as FareDetails | undefined) ?? {}) as FareDetails;
}

// ---------------------------------------------------------------------------
// Textos

/** "13:25" de una hora local del aeropuerto ("2027-01-08T13:25"). Nunca se convierte de huso. */
export function hm(t?: FlightTime | string): string {
  const local = typeof t === "string" ? t : t?.local;
  return local && local.length >= 16 ? local.slice(11, 16) : "";
}

/** "vie 8 ene" de una hora local del aeropuerto. */
export function dayLabel(t?: FlightTime | string): string {
  const local = typeof t === "string" ? t : t?.local;
  if (!local) return "";
  const d = new Date(`${local.slice(0, 10)}T12:00:00Z`);
  return d
    .toLocaleDateString("es-AR", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
    .replace(/\./g, "");
}

export function cityOf(a: AirportRef): string {
  return a.city || a.name || a.iata;
}

export function stopsLabel(n: number): string {
  return n === 0 ? "Directo" : plural(n, "escala", "escalas");
}

export function carriersOf(slice: FlightSlice): Carrier[] {
  const seen = new Map<string, Carrier>();
  for (const s of slice.segments) if (!seen.has(s.marketing_carrier.code)) seen.set(s.marketing_carrier.code, s.marketing_carrier);
  return [...seen.values()];
}

export function carrierName(c: Carrier): string {
  return c.name || c.code;
}

export function flightNumbers(slice: FlightSlice): string {
  return slice.segments.map((s) => `${s.marketing_carrier.code} ${s.flight_number}`).join(" + ");
}

export function sliceDuration(slice: FlightSlice): string {
  return durationLabel(slice.duration_minutes) ?? "";
}

export function tripLabel(it: FlightItinerary): string {
  return it.trip_type === "round_trip" ? "Ida y vuelta" : it.trip_type === "one_way" ? "Solo ida" : "Varios destinos";
}

/** "Neuquén → Buenos Aires" (y la vuelta se sobreentiende). */
export function routeTitle(it: FlightItinerary): string {
  const first = it.slices[0];
  if (it.trip_type === "multi_city") return [cityOf(first.origin), ...it.slices.map((s) => cityOf(s.destination))].join(" → ");
  return `${cityOf(first.origin)} → ${cityOf(first.destination)}`;
}

const WARNING_TEXT: Record<string, string> = {
  airport_change: "Cambia de aeropuerto en la escala",
  self_transfer: "Pasajes separados: hay que retirar la valija y volver a despacharla",
  short_connection: "Conexión corta",
  long_layover: "Escala larga",
  overnight_layover: "Escala con noche",
  different_return_airport: "Vuelve a otro aeropuerto",
  ground_segment: "Incluye un tramo por tierra",
  codeshare: "Vuelo operado por otra aerolínea",
  technical_stop: "Parada técnica",
};

export function warningTexts(it: FlightItinerary): string[] {
  const out = new Set<string>();
  for (const w of it.warnings ?? []) out.add(WARNING_TEXT[w.code] ?? w.code);
  return [...out];
}

type BagKind = "personal_item" | "carry_on" | "checked";

const BAG_WHAT: Record<BagKind, string> = {
  personal_item: "bolso o mochila chica (bajo el asiento)",
  carry_on: "carry-on (valija chica de cabina)",
  checked: "valija despachada",
};

const cap = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;

export function bagText(kind: BagKind, b?: BagAllowance): string {
  const what = BAG_WHAT[kind];
  if (!b || b.status === "unknown") return `${cap(what)}: no informado`;
  if (b.status === "included") {
    const n = b.pieces && b.pieces > 0 ? b.pieces : 1;
    const kg = b.weight_kg ? ` de ${b.weight_kg} kg` : "";
    if (kind === "checked") return `Incluye ${n > 1 ? `${n} valijas despachadas` : "valija despachada"}${kg}`;
    return `Incluye ${what}${kg}`;
  }
  if (b.status === "chargeable") return `${cap(what)}: con cargo`;
  return `Sin ${what}`;
}

export type LegBaggage = { personal_item?: BagAllowance; carry_on?: BagAllowance; checked?: BagAllowance };

/** El equipaje que dice la tarifa para el primer vuelo (lo que se muestra en la tarjeta). */
export function baggageOf(fare: FareDetails): {
  personalItem: BagAllowance | undefined;
  carryOn: BagAllowance | undefined;
  checked: BagAllowance | undefined;
} {
  const first = fare.per_segment?.[0]?.baggage;
  return { personalItem: first?.personal_item, carryOn: first?.carry_on, checked: first?.checked };
}

/** Líneas de equipaje. El bolso chico solo se nombra cuando la tarifa dice algo de él. */
export function bagLines(bags: LegBaggage | undefined): string[] {
  const lines: string[] = [];
  if (bags?.personal_item && bags.personal_item.status !== "unknown") lines.push(bagText("personal_item", bags.personal_item));
  lines.push(bagText("carry_on", bags?.carry_on), bagText("checked", bags?.checked));
  return lines;
}

export function baggageLines(fare: FareDetails): string[] {
  const { personalItem, carryOn, checked } = baggageOf(fare);
  return bagLines({ personal_item: personalItem, carry_on: carryOn, checked });
}

/** Si la tarifa no trae valija despachada, cómo se consigue (la vende la aerolínea, no deviajes). */
export const BUY_BAG_LATER =
  "La valija despachada se puede comprar después en la web de la aerolínea con el código de reserva (la cobra la aerolínea; conviene antes de ir al aeropuerto).";

export function needsBagNote(checked: BagAllowance | undefined): boolean {
  return checked?.status !== "included";
}

export function hasCheckedBag(fare: FareDetails): boolean {
  return baggageOf(fare).checked?.status === "included";
}

function conditionText(label: string, c?: Condition): string {
  if (!c || c.allowed === "unknown") return `${label}: no informado`;
  if (c.allowed === "no") return `${label}: no permite`;
  if (c.penalty && Number(c.penalty.amount) === 0) return `${label}: permite sin multa${label === "Cambios" ? " (más diferencia de tarifa)" : ""}`;
  return `${label}: permite${c.penalty ? ` con multa de ${money(c.penalty)}` : ""}${label === "Cambios" ? " (más diferencia de tarifa)" : ""}`;
}

export function conditionLines(fare: FareDetails): string[] {
  const c = fare.conditions;
  const lines = [conditionText("Cambios", c?.change_before_departure), conditionText("Devolución", c?.refund_before_departure)];
  if (!c || c.source !== "structured") lines.push("Las multas exactas las confirma la agencia antes de emitir.");
  return lines;
}

export function cabinOf(fare: FareDetails): string | null {
  const c = fare.per_segment?.[0]?.cabin;
  return c ? CABIN_LABEL[c] : null;
}

export function seatsLeft(fare: FareDetails): number | null {
  const seats = (fare.per_segment ?? []).map((s) => s.seats_remaining).filter((n): n is number => typeof n === "number");
  return seats.length ? Math.min(...seats) : null;
}

/** Quién emite y qué pasa después: lo que el vendedor tiene que decirle al cliente. */
export function ticketingText(fare: FareDetails): string {
  const t = fare.ticketing;
  if (t?.mode === "instant") return "Se emite al reservar.";
  const who = t?.issuer === "agency" ? "la agencia" : t?.issuer === "consolidator" ? "el consolidador" : "el proveedor";
  return `Queda reservado y lo emite ${who}. El precio no está garantizado hasta la emisión.`;
}

const PAX_TYPE: Record<string, [string, string]> = {
  adult: ["adulto", "adultos"],
  child: ["menor", "menores"],
  infant_lap: ["bebé en brazos", "bebés en brazos"],
  infant_seat: ["bebé con asiento", "bebés con asiento"],
};

export function pricePerType(fare: FareDetails): string[] {
  return (fare.per_passenger_type ?? []).map((p) => {
    const [one, many] = PAX_TYPE[p.type] ?? [p.type, p.type];
    const each = p.currency ? money({ amount: p.total, currency: p.currency }) : p.total;
    return `${plural(p.count, one, many)}: ${each} c/u`;
  });
}

/** Lo que hay que decirle siempre al cliente antes de reservar (decisión de diseño §10). */
export function mustTell(fare: FareDetails): string[] {
  return [
    ...baggageLines(fare),
    ...(needsBagNote(baggageOf(fare).checked) ? [BUY_BAG_LATER] : []),
    ...conditionLines(fare).slice(0, 2),
    ticketingText(fare),
    "Los nombres van exactamente como en el documento.",
    "Documentación, visas y vacunas son responsabilidad del pasajero.",
  ];
}

// ---------------------------------------------------------------------------
// Tipos de pasajero (a la fecha del primer vuelo)

export function ageOn(birthDate: string, onDate: string): number | null {
  if (!ISO.test(birthDate) || !ISO.test(onDate)) return null;
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = onDate.split("-").map(Number);
  let age = y - by;
  if (m < bm || (m === bm && d < bd)) age--;
  return age;
}

export type PaxType = "adult" | "child" | "infant";

export function paxTypeOf(age: number): PaxType {
  return age < 2 ? "infant" : age < 12 ? "child" : "adult";
}

export const PAX_TYPE_LABEL: Record<PaxType, string> = { adult: "Adulto", child: "Menor (2 a 11 años)", infant: "Bebé (menos de 2 años)" };

// ---------------------------------------------------------------------------
// Reserva

/** Un tramo de la reserva como lo guarda el protocolo (segmentos y equipaje desde dic-2026; antes solo lo básico). */
export type FlightOrderLeg = {
  origin: string;
  destination: string;
  departure_local: string;
  arrival_local: string;
  flights: string[];
  segments?: {
    flight: string;
    origin: string;
    destination: string;
    departure_local: string;
    arrival_local: string;
    origin_terminal?: string | null;
    destination_terminal?: string | null;
    operating_carrier?: string | null;
    cabin?: Cabin | null;
  }[];
  baggage?: LegBaggage;
};

export type FlightOrderInfo = {
  approval?: { status?: string; requested_at?: string; decided_at?: string; reason?: string };
  booking_references?: { system?: string; locator: string; kind?: string }[];
  ticketing_status?: string;
  ticketing_time_limit?: string | null;
  time_limit_source?: string;
  tickets?: { traveler_ref: string; number: string }[];
  outcome_unknown?: boolean;
  problem?: string | { note?: string } | null;
  itinerary?: {
    fare_family?: string;
    legs?: FlightOrderLeg[];
  };
};

export function flightInfoOf(order: Order): FlightOrderInfo | null {
  for (const d of order.documents ?? []) {
    const f = (d.raw as { flight?: FlightOrderInfo } | undefined)?.flight;
    if (f) return f;
  }
  return null;
}

/** Estado de una reserva de vuelo en palabras del vendedor. "Confirmada" solo cuando está emitida. */
export function flightStatus(order: Pick<Order, "status">, info: FlightOrderInfo | null): {
  label: string;
  tone: "ok" | "warn" | "bad" | "neutral";
  detail: string;
} {
  const approval = info?.approval?.status;
  switch (order.status) {
    case "draft":
      return {
        label: "Esperando aprobación de la agencia",
        tone: "warn",
        detail: "Todavía no se reservó nada en la aerolínea. Una persona de la agencia la revisa y la aprueba; recién ahí se reserva.",
      };
    case "pending_supplier":
      return info?.outcome_unknown
        ? {
            label: "Verificando con la aerolínea",
            tone: "warn",
            detail: "La aerolínea no respondió a tiempo. El equipo verifica si la reserva quedó hecha antes de hacer nada más.",
          }
        : {
            label: "Reservado, falta emitir",
            tone: "warn",
            detail: "Los lugares están reservados. Falta que se emitan los pasajes: hasta entonces el precio no está garantizado.",
          };
    case "confirmed":
      return { label: "Emitido", tone: "ok", detail: "Los pasajes están emitidos." };
    case "released":
      return approval === "rejected"
        ? { label: "Rechazada por la agencia", tone: "bad", detail: info?.approval?.reason || "La agencia no aprobó la reserva." }
        : { label: "Vencida o dada de baja", tone: "bad", detail: "La reserva no se emitió a tiempo o se dio de baja." };
    case "failed":
      return { label: "No se pudo reservar", tone: "bad", detail: "La aerolínea no tomó la reserva (precio o lugares cambiaron). Volvé a buscar." };
    case "cancelled":
      return { label: "Cancelada", tone: "bad", detail: "Los pasajes se anularon o devolvieron." };
    default:
      return { label: order.status, tone: "neutral", detail: "" };
  }
}
