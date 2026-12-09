import { after } from "next/server";
import { z } from "zod";
import { sellerOr401 } from "@/lib/auth";
import { approveFlight, BackofficeError, issuerAction, rejectFlight } from "@/lib/backoffice";
import { syncBookingFromOrder } from "@/lib/bookings";
import { notifySellerFlight } from "@/lib/flight-mail";
import { flightInfoOf, flightStatus } from "@/lib/flights";
import { currentOperator, dropOperatorSession } from "@/lib/operator";
import type { Order } from "@/lib/types";

export const maxDuration = 90;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), orderId: z.string().min(1).max(120) }),
  z.object({ action: z.literal("reject"), orderId: z.string().min(1).max(120), reason: z.string().trim().max(500).optional() }),
  z.object({
    action: z.literal("ticketed"),
    orderId: z.string().min(1).max(120),
    tickets: z
      .array(z.object({ traveler_ref: z.string().min(1).max(64), number: z.string().trim().regex(/^[0-9A-Za-z-]{6,20}$/) }))
      .min(1)
      .max(9),
    note: z.string().trim().max(1000).optional(),
  }),
  z.object({
    action: z.enum(["cancelled", "expired", "problem"]),
    orderId: z.string().min(1).max(120),
    note: z.string().trim().max(1000).optional(),
  }),
]);

/** Gestión de vuelos de la agencia: aprobar, rechazar y lo que pasó al emitir. El permiso lo decide el backoffice. */
export async function POST(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const operator = await currentOperator(seller);
  if (!operator) {
    return Response.json({ error: "Tu sesión de la agencia venció. Volvé a ingresar con tu usuario de la agencia.", relogin: true }, { status: 401 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Revisá los datos (los números de pasaje van de 6 a 20 caracteres)." }, { status: 400 });
  const b = parsed.data;
  try {
    let res: { order: Order };
    if (b.action === "approve") res = await approveFlight(operator.token, b.orderId);
    else if (b.action === "reject") res = await rejectFlight(operator.token, b.orderId, b.reason || undefined);
    else if (b.action === "ticketed") res = await issuerAction(operator.token, b.orderId, "ticketed", b.tickets, b.note || undefined);
    else res = await issuerAction(operator.token, b.orderId, b.action, [], b.note || undefined);
    const order = res.order;
    const booking = await syncBookingFromOrder(order);
    if (booking) after(() => notifySellerFlight(booking, order, booking.seller_email));
    const st = flightStatus(order, flightInfoOf(order));
    return Response.json({ status: order.status, label: st.label, detail: st.detail });
  } catch (e) {
    if (e instanceof BackofficeError) {
      if (e.status === 401) {
        await dropOperatorSession(seller.id);
        return Response.json({ error: e.message, relogin: true }, { status: 401 });
      }
      return Response.json({ error: e.message, code: e.code }, { status: e.status >= 500 ? 502 : e.status });
    }
    console.error("gestion.flight_action_failed", e);
    return Response.json({ error: "No pudimos hacerlo. Probá de nuevo en un momento." }, { status: 500 });
  }
}
