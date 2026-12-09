import { boardOf, cancelOf } from "./facts";
import type { Money, Offer, OrderStatus, Policy, Product, ProductKind, Room } from "./types";

export const KIND_LABEL: Record<ProductKind, string> = {
  accommodation: "Alojamiento",
  activity: "Actividades",
  tour: "Paquetes",
  flight: "Vuelos",
  transfer: "Traslados",
  car: "Autos",
  rail: "Trenes",
  insurance: "Asistencia",
  extra: "Extras",
};

/** Orden en que aparecen las pestañas, si el protocolo las ofrece. */
export const KIND_ORDER: ProductKind[] = [
  "accommodation",
  "activity",
  "flight",
  "tour",
  "transfer",
  "car",
  "insurance",
  "rail",
  "extra",
];

export function money(m?: Money | null, opts: { decimals?: boolean } = {}): string {
  if (!m) return "";
  const n = Number(m.amount);
  if (!Number.isFinite(n)) return `${m.currency} ${m.amount}`;
  const decimals = opts.decimals ?? !Number.isInteger(n);
  try {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: m.currency,
      currencyDisplay: "code",
      minimumFractionDigits: decimals ? 2 : 0,
      maximumFractionDigits: decimals ? 2 : 0,
    })
      .format(n)
      .replace(/ /g, " ");
  } catch {
    return `${m.currency} ${n.toFixed(2)}`;
  }
}

const DATE_FMT = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("es-AR", { month: "short", timeZone: "UTC" });

/** "2026-12-12" → "12 dic." */
export function shortDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : DATE_FMT.format(d);
}

/** "2026-12-25" → "vie 25 dic" (con el año si no es el actual). */
export function longDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const clean = (x: string) => x.replace(/\./g, "");
  const year = d.getUTCFullYear() !== new Date().getFullYear() ? ` ${d.getUTCFullYear()}` : "";
  return `${clean(WEEKDAY.format(d))} ${d.getUTCDate()} ${clean(MONTH.format(d))}${year}`;
}

/** Fecha y hora de un registro (alta, reserva), en hora de Argentina. */
export function stamp(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "America/Argentina/Buenos_Aires",
  })
    .format(d)
    .replace(/\./g, "");
}

/** Fecha y hora de una salida, en la zona horaria del lugar si la tenemos. */
export function dateTime(iso?: string, timeZone?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("es-AR", {
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: timeZone || "America/Argentina/Buenos_Aires",
    })
      .format(d)
      .replace(/\./g, "") + " h";
  } catch {
    return d.toISOString();
  }
}

export function timeOnly(iso?: string, timeZone?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("es-AR", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: timeZone || "America/Argentina/Buenos_Aires",
    }).format(d);
  } catch {
    return "";
  }
}

export function nights(start?: string, end?: string): number {
  if (!start || !end) return 0;
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export function paxCount(rooms: Room[]): number {
  return rooms.reduce((s, r) => s + r.adults + r.children.length, 0);
}

export function paxSummary(rooms: Room[], kind: ProductKind = "accommodation"): string {
  const adults = rooms.reduce((s, r) => s + r.adults, 0);
  const kids = rooms.reduce((s, r) => s + r.children.length, 0);
  const parts = [plural(adults, "adulto", "adultos")];
  if (kids) parts.push(plural(kids, "menor", "menores"));
  if (kind === "accommodation") parts.push(plural(rooms.length, "habitación", "habitaciones"));
  return parts.join(", ");
}

// ---------------------------------------------------------------------------
// Ofertas

export function rule(offer: Offer, code: string): unknown {
  return offer.rules?.find((r) => r.code === code)?.value;
}

/** Régimen en palabras, o null si el proveedor manda un código que no se puede traducir con seguridad. */
export function boardLabel(offer: Offer): string | null {
  return boardOf(offer).label;
}

export function offerTitle(offer: Offer): string {
  const room = rule(offer, "room_name");
  if (typeof room === "string" && room) return room;
  if (offer.allocation?.kind === "other") {
    const name = offer.allocation.payload?.option_name;
    if (typeof name === "string" && name) return name;
  }
  return "Tarifa";
}

export type CancelSummary = { tone: "ok" | "warn" | "bad" | "neutral"; text: string };

/** Resume la política de cancelación en una línea que el vendedor pueda repetirle al cliente. */
export function cancellation(offer: Pick<Offer, "policies" | "price" | "rules">): CancelSummary {
  const c = cancelOf(offer);
  if (c.free) return { tone: "ok", text: c.until ? `Cancelación gratis hasta el ${dateTime(c.until)}` : "Cancelación gratis" };
  if (c.nonRefundable) return { tone: "bad", text: "No reembolsable" };
  const policy: Policy | undefined = offer.policies?.find((p) => p.type === "cancellation");
  if (policy?.terms?.length) {
    if (policy.terms.every((t) => t.refundable === false)) return { tone: "bad", text: "No reembolsable" };
    return { tone: "warn", text: "Cancelación con cargo" };
  }
  if (offer.price?.refundable === "refundable") return { tone: "neutral", text: "Reembolsable (consultar plazos)" };
  return { tone: "neutral", text: "Consultar condiciones de cancelación" };
}

/** Detalle de cada tramo de la política, para la pantalla de reserva. */
export function cancellationTerms(offer: Pick<Offer, "policies">): string[] {
  const policy = offer.policies?.find((p) => p.type === "cancellation");
  if (!policy) return [];
  return policy.terms.map((t) => {
    const from = t.effective_from ? dateTime(t.effective_from) : null;
    const to = t.effective_to ? dateTime(t.effective_to) : null;
    const when = from && to ? `Del ${from} al ${to}` : to ? `Hasta el ${to}` : from ? `Desde el ${from}` : "Si se cancela";
    let cost = "";
    const p = t.penalty;
    if (!p) cost = t.refundable === false ? "sin reembolso" : "sin cargo";
    else if (p.kind === "amount") cost = Number(p.amount.amount) === 0 ? "sin cargo" : `cargo de ${money(p.amount)}`;
    else if (p.kind === "percent") cost = p.percent === 0 ? "sin cargo" : p.percent === 100 ? "se cobra el total" : `cargo del ${p.percent}%`;
    else if (p.kind === "nights") cost = `cargo de ${plural(p.nights, "noche", "noches")}`;
    else cost = "cargo según tarifa";
    return `${when}: ${cost}.`;
  });
}

export function perNight(m: Money, n: number): Money | null {
  const v = Number(m.amount);
  if (!n || n < 2 || !Number.isFinite(v)) return null;
  return { amount: (v / n).toFixed(2), currency: m.currency };
}

export function cheapest(offers?: Offer[]): Offer | null {
  if (!offers?.length) return null;
  return offers.reduce((a, b) => (Number(b.price.total.amount) < Number(a.price.total.amount) ? b : a));
}

export function stars(product: Product): number | null {
  const raw = product.attributes?.stars ?? product.attributes?.category;
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? parseFloat(raw) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 5 ? Math.round(n) : null;
}

export function place(product: Product): string {
  const l = product.location;
  if (!l) return "";
  const meeting = product.attributes?.meeting_point;
  return [l.city || (typeof meeting === "string" ? meeting : ""), l.region].filter(Boolean).join(", ");
}

export function durationLabel(minutes: unknown): string | null {
  const m = typeof minutes === "number" ? minutes : Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return null;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h >= 24) return plural(Math.round(h / 24), "día", "días");
  return r ? `${h} h ${r} min` : `${h} h`;
}

export const ORDER_STATUS: Record<OrderStatus | string, { label: string; tone: "ok" | "warn" | "bad" | "neutral" }> = {
  confirmed: { label: "Confirmada", tone: "ok" },
  pending_supplier: { label: "Esperando confirmación del proveedor", tone: "warn" },
  pending_payment: { label: "Pendiente de pago", tone: "warn" },
  held: { label: "Bloqueada", tone: "warn" },
  draft: { label: "Borrador", tone: "neutral" },
  cancelled: { label: "Cancelada", tone: "bad" },
  released: { label: "Liberada", tone: "bad" },
  failed: { label: "Falló", tone: "bad" },
};

export const PAYMENT_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "neutral" }> = {
  completed: { label: "Pagado", tone: "ok" },
  paid: { label: "Pagado", tone: "ok" },
  pending: { label: "Esperando pago", tone: "warn" },
  created: { label: "Esperando pago", tone: "warn" },
  active: { label: "Esperando pago", tone: "warn" },
  expired: { label: "Link vencido", tone: "bad" },
  cancelled: { label: "Link cancelado", tone: "bad" },
};
