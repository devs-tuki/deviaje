import "server-only";
import type { Seller } from "./auth";
import { one, query } from "./db";
import { getOrder } from "./tuki";
import type { Order, Room } from "./types";

export type Booking = {
  id: string;
  seller_id: string;
  order_id: string;
  kind: string;
  product_id: string | null;
  product_title: string;
  product_place: string | null;
  option_name: string | null;
  start_date: string | null;
  end_date: string | null;
  starts_at: string | null;
  pax: number;
  total_amount: string;
  currency: string;
  status: string;
  locator: string | null;
  payment_url: string | null;
  payment_status: string | null;
  client_name: string;
  client_email: string | null;
  client_phone: string | null;
  conditions: string[];
  order_json: Order;
  /** Habitaciones de la búsqueda (para cambiar fechas con el mismo grupo). Null en reservas viejas. */
  rooms: Room[] | null;
  created_at: string;
  updated_at: string;
};

export function paymentOf(order: Order): { url: string | null; status: string | null } {
  const req = order.payment_requests?.find((p) => typeof p.payload?.url === "string");
  return { url: (req?.payload?.url as string) ?? null, status: (req?.payload?.status as string) ?? null };
}

export function locatorOf(order: Order): string | null {
  return order.documents?.find((d) => d.locator)?.locator ?? null;
}

export async function saveBooking(
  seller: Seller,
  order: Order,
  meta: {
    kind: string;
    productId?: string;
    productTitle: string;
    productPlace?: string;
    optionName?: string;
    startDate?: string;
    endDate?: string;
    startsAt?: string;
    pax: number;
    clientName: string;
    clientEmail?: string;
    clientPhone?: string;
    conditions?: string[];
    rooms?: Room[];
  },
): Promise<Booking> {
  const pay = paymentOf(order);
  const row = await one<Booking>(
    `INSERT INTO bookings (seller_id, order_id, kind, product_id, product_title, product_place, option_name,
       start_date, end_date, starts_at, pax, total_amount, currency, status, locator, payment_url, payment_status,
       client_name, client_email, client_phone, conditions, order_json, rooms)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)
     ON CONFLICT (order_id) DO UPDATE SET status = EXCLUDED.status, order_json = EXCLUDED.order_json, updated_at = now()
     RETURNING *`,
    [
      seller.id,
      order.id,
      meta.kind,
      meta.productId ?? null,
      meta.productTitle,
      meta.productPlace ?? null,
      meta.optionName ?? null,
      meta.startDate ?? null,
      meta.endDate ?? null,
      meta.startsAt ?? null,
      meta.pax,
      order.total_price.total.amount,
      order.total_price.total.currency,
      order.status,
      locatorOf(order),
      pay.url,
      pay.status,
      meta.clientName,
      meta.clientEmail ?? null,
      meta.clientPhone ?? null,
      JSON.stringify(meta.conditions ?? []),
      JSON.stringify(order),
      meta.rooms ? JSON.stringify(meta.rooms) : null,
    ],
  );
  return row!;
}

export async function listBookings(
  sellerId: string | null,
  limit = 100,
  q?: string,
): Promise<(Booking & { seller_name?: string })[]> {
  if (sellerId) {
    const like = q?.trim() ? `%${q.trim().replace(/[%_\\]/g, "")}%` : null;
    return query<Booking>(
      `SELECT * FROM bookings WHERE seller_id = $1
         AND ($3::text IS NULL OR client_name ILIKE $3 OR product_title ILIKE $3 OR locator ILIKE $3 OR order_id ILIKE $3 OR client_email ILIKE $3)
       ORDER BY created_at DESC LIMIT $2`,
      [sellerId, limit, like],
    );
  }
  return query<Booking & { seller_name: string }>(
    `SELECT b.*, s.first_name || ' ' || s.last_name AS seller_name
       FROM bookings b JOIN sellers s ON s.id = b.seller_id
      ORDER BY b.created_at DESC LIMIT $1`,
    [limit],
  );
}

export async function getBooking(id: string, sellerId: string | null): Promise<Booking | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return sellerId
    ? one<Booking>(`SELECT * FROM bookings WHERE id = $1 AND seller_id = $2`, [id, sellerId])
    : one<Booking>(`SELECT * FROM bookings WHERE id = $1`, [id]);
}

/** Trae el estado actualizado de la reserva y del pago desde el protocolo. Si falla, queda lo último conocido. */
export async function refreshBooking(b: Booking): Promise<Booking> {
  if (["cancelled", "released", "failed"].includes(b.status) && b.payment_status !== "pending") return b;
  try {
    const order = await getOrder(b.order_id);
    const pay = paymentOf(order);
    const row = await one<Booking>(
      `UPDATE bookings SET status = $2, locator = COALESCE($3, locator), payment_url = COALESCE($4, payment_url),
         payment_status = COALESCE($5, payment_status), order_json = $6, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [b.id, order.status, locatorOf(order), pay.url, pay.status, JSON.stringify(order)],
    );
    return row ?? b;
  } catch (e) {
    console.error("bookings.refresh_failed", { id: b.id, e });
    return b;
  }
}

/** Guarda en el portal el estado nuevo de una reserva que cambió afuera (la agencia la aprobó o emitió). */
export async function syncBookingFromOrder(order: Order): Promise<(Booking & { seller_email: string }) | null> {
  const pay = paymentOf(order);
  return one<Booking & { seller_email: string }>(
    `UPDATE bookings b SET status = $2, locator = COALESCE($3, b.locator), payment_url = COALESCE($4, b.payment_url),
       payment_status = COALESCE($5, b.payment_status), order_json = $6, updated_at = now()
       FROM sellers s
      WHERE b.order_id = $1 AND s.id = b.seller_id
      RETURNING b.*, s.email AS seller_email`,
    [order.id, order.status, locatorOf(order), pay.url, pay.status, JSON.stringify(order)],
  );
}

/** Reservas del portal por número de orden del protocolo, con quién las vendió. */
export async function bookingsByOrder(orderIds: string[]): Promise<Map<string, Booking & { seller_name: string; seller_company: string | null }>> {
  if (!orderIds.length) return new Map();
  const rows = await query<Booking & { seller_name: string; seller_company: string | null }>(
    `SELECT b.*, trim(s.first_name || ' ' || s.last_name) AS seller_name, s.company AS seller_company
       FROM bookings b JOIN sellers s ON s.id = b.seller_id
      WHERE b.order_id = ANY($1::text[])`,
    [orderIds],
  );
  return new Map(rows.map((r) => [r.order_id, r]));
}

/** Vuelos del portal sin resolver (para el resumen diario a la agencia). */
export async function openFlightBookings(): Promise<Booking[]> {
  return query<Booking>(
    `SELECT * FROM bookings WHERE kind = 'flight' AND status IN ('draft', 'pending_supplier') ORDER BY created_at ASC LIMIT 200`,
  );
}
