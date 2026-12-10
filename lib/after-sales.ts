import "server-only";
import type { Seller } from "./auth";
import type { Booking } from "./bookings";
import { query } from "./db";
import type { Principal } from "./principal";
import { principalFor } from "./principal";
import { callAs, partyFromRooms, portalContext, search, TukiError } from "./tuki";
import type { Money, Offer, Order, Price, Room } from "./types";

/**
 * Posventa de una reserva (§45 del protocolo): cancelar, cambiar fechas, mejorar (régimen u otra
 * habitación), pedidos al hotel y datos del titular. El portal ya verificó que la reserva es del
 * vendedor (o que es administrador); el protocolo lo vuelve a verificar con el encabezado de quién opera.
 */

export type Extra = {
  id: string;
  order_id: string;
  item_id?: string;
  category: "meal_plan" | "room" | "request" | "transfer" | "activity_option" | "other";
  mode: "change" | "request";
  code?: string;
  title: string;
  description?: string;
  price?: Price;
  additional_charge?: Money;
  guaranteed: boolean;
  requires_note?: boolean;
};

export type ChangeSpec =
  | { kind: "cancel"; reason?: string }
  | { kind: "add_extra"; extra_id: string; note?: string }
  | { kind: "replace_offer"; item_id: string; new_offer_id: string }
  | {
      kind: "update_fields";
      scope: "order";
      fields: {
        customer_note?: string;
        holder_name?: { given: string; family: string };
        contact?: { email?: string; phone?: string };
      };
    };

export type ChangeQuote = {
  id: string;
  order_id: string;
  spec: ChangeSpec;
  resulting_order_preview: { items: unknown[]; total_price: Price; notes?: string[] };
  delta: { additional_charge?: Money; refund_amount?: Money };
  valid_until?: string;
};

export type ChangeResult = {
  id: string;
  order_id: string;
  status: "applied" | "pending_supplier" | "rejected" | "failed";
  order?: Order;
  error?: { code: string; message: string; retryable?: boolean };
};

/** Lo que el vendedor ve de un cambio antes de confirmarlo. */
export type QuoteSummary = {
  quoteId: string;
  kind: ChangeSpec["kind"];
  /** Lo que paga el cliente de más (cambio) o lo que pierde (cancelación). */
  charge: Money | null;
  /** Lo que la agencia le devuelve. */
  refund: Money | null;
  newTotal: Money | null;
  notes: string[];
  validUntil: string | null;
};

/** Una alternativa de fecha para la misma reserva. */
export type DateOption = {
  offerId: string;
  label: string;
  detail: string;
  total: Money;
  startsAt?: string;
  freeCancellation?: string;
};

/**
 * Corre una operación como quien opera. Una reserva hecha antes de la posventa no tiene dueño en el
 * protocolo: si el vendedor es el dueño según el portal, la operación sale como la agencia (queda
 * registrado quién fue).
 */
async function asOwner<T>(seller: Seller, booking: Booking, fn: (p: Principal) => Promise<T>): Promise<T> {
  const principal = await principalFor(seller);
  try {
    return await fn(principal);
  } catch (e) {
    if (e instanceof TukiError && e.code === "order_access_required" && booking.seller_id === seller.id) {
      return fn({ ...principal, role: "operator", name: `${principal.name ?? ""} (dueño en deviajes)`.trim() });
    }
    throw e;
  }
}

export async function listExtras(seller: Seller, booking: Booking): Promise<{ extras: Extra[]; notes: string[] }> {
  const res = await asOwner(seller, booking, (p) =>
    callAs<{ extras: Extra[]; notes?: string[] }>(p, "POST", "/list_extras", {
      context: portalContext(undefined, booking.currency),
      order_id: booking.order_id,
    }),
  );
  return { extras: res.extras ?? [], notes: res.notes ?? [] };
}

export async function quoteChange(seller: Seller, booking: Booking, spec: ChangeSpec): Promise<QuoteSummary> {
  const q = await asOwner(seller, booking, (p) =>
    callAs<ChangeQuote>(p, "POST", "/quote_change", {
      context: portalContext(undefined, booking.currency),
      order_id: booking.order_id,
      spec,
    }),
  );
  return {
    quoteId: q.id,
    kind: spec.kind,
    charge: q.delta?.additional_charge ?? null,
    refund: q.delta?.refund_amount ?? null,
    newTotal: spec.kind === "cancel" ? null : (q.resulting_order_preview?.total_price?.total ?? null),
    notes: translateNotes(q.resulting_order_preview?.notes ?? []),
    validUntil: q.valid_until ?? null,
  };
}

export async function applyChange(seller: Seller, booking: Booking, quoteId: string, idempotencyKey: string): Promise<ChangeResult> {
  return asOwner(seller, booking, (p) =>
    callAs<ChangeResult>(p, "POST", "/apply_change", {
      context: portalContext(undefined, booking.currency),
      order_id: booking.order_id,
      quote_id: quoteId,
      idempotency_key: idempotencyKey,
    }),
  );
}

/** Las habitaciones de la reserva; en reservas viejas, todos juntos en una (como se buscó casi siempre). */
export function roomsOf(booking: Booking): Room[] {
  if (booking.rooms?.length) return booking.rooms;
  const ages = (booking.order_json.traveler_data ?? []).map((t) => t.age_years);
  const children = ages.filter((a): a is number => typeof a === "number" && a < 18);
  const adults = Math.max(1, (ages.length || booking.pax) - children.length);
  return [{ adults, children }];
}

/** Otras fechas del mismo hotel o actividad, con el mismo grupo. */
export async function dateOptions(booking: Booking, start: string, end: string): Promise<DateOption[]> {
  if (!booking.product_id) throw new TukiError(400, "no_product", "Esta reserva no guarda el producto: el cambio lo hace el equipo.");
  const rooms = roomsOf(booking);
  partyFromRooms(rooms); // valida el grupo
  const res = await search({
    kind: booking.kind === "activity" ? "activity" : "accommodation",
    productIds: [booking.product_id],
    start,
    end: booking.kind === "activity" ? start : end,
    rooms,
    pageSize: 5,
  });
  const out: DateOption[] = [];
  for (const item of res.results) {
    for (const offer of item.offers ?? []) {
      if (offer.availability?.status === "sold_out") continue;
      out.push(optionOf(offer));
    }
  }
  return out.sort((a, b) => Number(a.total.amount) - Number(b.total.amount)).slice(0, 12);
}

function rule(offer: Offer, code: string): { value?: string; notes?: string } | undefined {
  const r = offer.rules?.find((x) => x.code === code);
  return r ? { value: r.value === undefined || r.value === null ? undefined : String(r.value), notes: r.notes ?? undefined } : undefined;
}

function optionOf(offer: Offer): DateOption {
  const room = rule(offer, "room_name")?.value;
  const meal = rule(offer, "meal_plan");
  const free = rule(offer, "free_cancellation_until")?.value;
  const window = offer.travel_window;
  const startsAt = window?.kind === "timeslot" ? window.starts_at : undefined;
  const label = startsAt
    ? new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(startsAt))
    : room || "Tarifa";
  const detail = [startsAt ? room : undefined, meal?.notes].filter(Boolean).join(" · ");
  return { offerId: offer.id, label, detail, total: offer.price.total, startsAt, freeCancellation: free };
}

/** Notas del protocolo (en inglés) a castellano. Lo que no reconoce, pasa tal cual. */
function translateNotes(notes: string[]): string[] {
  const map: [RegExp, string | ((m: RegExpMatchArray) => string)][] = [
    [/^The new option is booked first and then the current booking is cancelled\.$/, "Primero se reserva la opción nueva y después se cancela la actual: tu cliente nunca queda sin reserva."],
    // El total nuevo ya se muestra aparte, con formato.
    [/^New total: (.+)\.$/, ""],
    [/^Cancelling the current booking costs (.+)\.$/, (m) => `Cancelar la reserva actual tiene un costo de ${m[1]}.`],
    [/^The difference in favour of the traveller is given back by the agency\.$/, "La diferencia a favor del cliente la devuelve la agencia."],
    [/^Request to the hotel, subject to availability; not charged by the agency\.$/, "Es un pedido al hotel, sujeto a disponibilidad. No tiene costo."],
    [/^Free cancellation$/, "Cancelación sin costo."],
    [/^Past the cancellation deadline: nothing is refunded$/, "Ya pasó el plazo de cancelación: no hay devolución."],
  ];
  return notes
    .map((n) => {
      for (const [re, out] of map) {
        const m = n.match(re);
        if (m) return typeof out === "string" ? out : out(m);
      }
      return n;
    })
    .filter(Boolean);
}

/** Guarda el cambio en el historial del portal (además del registro del protocolo). */
export async function recordChange(
  booking: Booking,
  seller: Seller,
  entry: { kind: string; summary: string; amount?: string | null; currency?: string | null; status: string; detail?: unknown },
): Promise<void> {
  try {
    await query(
      `INSERT INTO booking_changes (booking_id, seller_id, kind, summary, amount, currency, status, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [booking.id, seller.id, entry.kind, entry.summary.slice(0, 400), entry.amount ?? null, entry.currency ?? null, entry.status, JSON.stringify(entry.detail ?? {})],
    );
  } catch (e) {
    console.error("after_sales.record_failed", { booking: booking.id, e });
  }
}

export type ChangeRow = { kind: string; summary: string; amount: string | null; currency: string | null; status: string; created_at: string; seller_name: string };

export async function listChanges(bookingId: string): Promise<ChangeRow[]> {
  return query<ChangeRow>(
    `SELECT c.kind, c.summary, c.amount, c.currency, c.status, c.created_at, trim(s.first_name || ' ' || s.last_name) AS seller_name
       FROM booking_changes c JOIN sellers s ON s.id = c.seller_id
      WHERE c.booking_id = $1 ORDER BY c.created_at DESC LIMIT 50`,
    [bookingId],
  );
}

/** Links de pago por diferencias de cambios (además del link de la reserva). */
export function changeCharges(order: Order): { amount?: Money; url: string; status?: string }[] {
  return (order.payment_requests ?? [])
    .filter((p) => p.purpose === "additional_charge" && typeof p.payload?.url === "string")
    .map((p) => ({ amount: p.amount, url: p.payload!.url as string, status: p.payload?.status as string | undefined }));
}
