import { z } from "zod";
import {
  applyChange,
  changeCharges,
  type ChangeSpec,
  dateOptions,
  listExtras,
  quoteChange,
  recordChange,
} from "@/lib/after-sales";
import { isAdmin, isAgencyAdmin, sellerOr401 } from "@/lib/auth";
import { getBooking, locatorOf, paymentOf, type Booking } from "@/lib/bookings";
import { one } from "@/lib/db";
import { errorResponse } from "@/lib/http";

export const maxDuration = 120;

const Date10 = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Text = (max: number) => z.string().trim().min(1).max(max);

const Spec = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("cancel"), reason: z.string().trim().max(200).optional() }),
  z.object({ kind: z.literal("add_extra"), extra_id: Text(120), note: z.string().trim().max(300).optional() }),
  z.object({ kind: z.literal("replace_offer"), item_id: Text(120), new_offer_id: Text(120) }),
  z.object({
    kind: z.literal("update_fields"),
    scope: z.literal("order"),
    fields: z
      .object({
        customer_note: z.string().trim().max(300).optional(),
        holder_name: z.object({ given: Text(60), family: Text(60) }).optional(),
        contact: z.object({ email: z.string().trim().email().max(160).optional(), phone: z.string().trim().min(6).max(30).optional() }).optional(),
      })
      .refine((f) => f.customer_note || f.holder_name || f.contact?.email || f.contact?.phone, "Cargá al menos un dato."),
  }),
]);

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("dates"), start: Date10, end: Date10 }),
  z.object({ action: z.literal("quote"), spec: Spec }),
  z.object({
    action: z.literal("apply"),
    quoteId: Text(120),
    idempotencyKey: z.string().min(8).max(80),
    spec: Spec,
    summary: Text(400),
    /** Lo que cambia en la ficha del portal si el cambio sale bien (fechas, habitación). */
    meta: z
      .object({
        startDate: Date10.optional(),
        endDate: Date10.optional(),
        startsAt: z.string().max(40).optional(),
        optionName: z.string().max(200).optional(),
      })
      .optional(),
  }),
]);

const CLOSED = ["cancelled", "released", "failed"];

async function load(params: Promise<{ id: string }>) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return { error: seller } as const;
  const { id } = await params;
  const admin = isAdmin(seller) || (await isAgencyAdmin(seller));
  const booking = await getBooking(id, admin ? null : seller.id);
  if (!booking) return { error: Response.json({ error: "No encontramos esa reserva." }, { status: 404 }) } as const;
  return { seller, booking } as const;
}

/** Qué se le puede agregar a la reserva (régimen, habitación, pedidos al hotel). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await load(params);
  if ("error" in loaded) return loaded.error;
  const { seller, booking } = loaded;
  if (CLOSED.includes(booking.status) || booking.kind === "flight") return Response.json({ extras: [], notes: [] });
  try {
    return Response.json(await listExtras(seller, booking));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await load(params);
  if ("error" in loaded) return loaded.error;
  const { seller, booking } = loaded;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues[0]?.message ?? "Revisá los datos del cambio." }, { status: 400 });
  }
  const body = parsed.data;
  if (CLOSED.includes(booking.status)) {
    return Response.json({ error: "La reserva no está activa: no se puede cambiar." }, { status: 409 });
  }
  try {
    if (body.action === "dates") {
      if (body.end < body.start) return Response.json({ error: "La fecha de salida tiene que ser después de la de entrada." }, { status: 400 });
      return Response.json({ options: await dateOptions(booking, body.start, body.end) });
    }
    if (body.action === "quote") {
      return Response.json(await quoteChange(seller, booking, body.spec as ChangeSpec));
    }
    const result = await applyChange(seller, booking, body.quoteId, body.idempotencyKey);
    const order = result.order;
    let updated: Booking = booking;
    if (order) {
      const pay = paymentOf(order);
      const meta = result.status === "applied" || result.status === "pending_supplier" ? body.meta ?? {} : {};
      updated =
        (await one<Booking>(
          `UPDATE bookings SET status = $2, total_amount = $3, currency = $4, locator = COALESCE($5, locator),
             payment_url = COALESCE(payment_url, $6), payment_status = COALESCE($7, payment_status), order_json = $8,
             start_date = COALESCE($9, start_date), end_date = COALESCE($10, end_date), starts_at = COALESCE($11, starts_at),
             option_name = COALESCE($12, option_name), updated_at = now()
           WHERE id = $1 RETURNING *`,
          [
            booking.id,
            order.status,
            order.total_price.total.amount,
            order.total_price.total.currency,
            locatorOf(order),
            pay.url,
            pay.status,
            JSON.stringify(order),
            meta.startDate ?? null,
            meta.endDate ?? null,
            meta.startsAt ?? null,
            meta.optionName ?? null,
          ],
        )) ?? booking;
    }
    const charges = order ? changeCharges(order) : [];
    // Solo el link que generó este cambio (los anteriores ya los vio).
    const lastCharge = charges.length > changeCharges(booking.order_json).length ? (charges.at(-1) ?? null) : null;
    await recordChange(booking, seller, {
      kind: body.spec.kind,
      summary: body.summary,
      amount: lastCharge?.amount?.amount ?? null,
      currency: lastCharge?.amount?.currency ?? null,
      status: result.status,
      detail: { quote_id: body.quoteId, error: result.error ?? null },
    });
    return Response.json({
      status: result.status,
      error: result.error?.message ?? null,
      bookingStatus: updated.status,
      charge: lastCharge,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
