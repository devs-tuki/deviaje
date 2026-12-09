import { z } from "zod";
import { sellerOr401 } from "@/lib/auth";
import { saveBooking } from "@/lib/bookings";
import { errorResponse } from "@/lib/http";
import { sellerPrincipal } from "@/lib/principal";
import { createOrder, partyFromRooms } from "@/lib/tuki";

export const maxDuration = 90;

const Name = z.string().trim().min(1).max(60);

const Body = z.object({
  offerId: z.string().min(1).max(120),
  idempotencyKey: z.string().min(8).max(80),
  rooms: z.array(z.object({ adults: z.number().int().min(1).max(9), children: z.array(z.number().int().min(0).max(17)) })).min(1).max(6),
  travelers: z
    .array(
      z.object({
        given: Name,
        family: Name,
        document: z.string().trim().max(30).optional(),
        nationality: z.string().trim().length(2).optional(),
      }),
    )
    .min(1)
    .max(54),
  contact: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().min(6).max(30),
  }),
  meta: z.object({
    kind: z.string().max(20),
    productId: z.string().max(120).optional(),
    productTitle: z.string().max(200),
    productPlace: z.string().max(200).optional(),
    optionName: z.string().max(200).optional(),
    startDate: z.string().max(10).optional(),
    endDate: z.string().max(10).optional(),
    startsAt: z.string().max(40).optional(),
    conditions: z.array(z.string().max(300)).max(12).optional(),
  }),
});

export async function POST(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Revisá los datos de los pasajeros y del contacto." }, { status: 400 });
  }
  const b = parsed.data;
  const { party } = partyFromRooms(b.rooms);
  if (b.travelers.length !== party.length) {
    return Response.json({ error: "Cargá los datos de todos los pasajeros." }, { status: 400 });
  }
  const travelers = party.map((p, i) => {
    const t = b.travelers[i];
    return {
      ...p,
      name: { given: t.given, family: t.family },
      ...(t.nationality ? { nationality: t.nationality.toUpperCase() } : {}),
      ...(t.document ? { documents: [{ type: "id_card", number: t.document }] } : {}),
    };
  });
  try {
    const order = await createOrder({
      offerId: b.offerId,
      rooms: b.rooms,
      travelers,
      contact: b.contact,
      idempotencyKey: b.idempotencyKey,
      // La reserva queda a nombre del vendedor en el protocolo (§45): solo él (y la agencia) la gestionan.
      principal: sellerPrincipal(seller),
    });
    const booking = await saveBooking(seller, order, {
      rooms: b.rooms,
      ...b.meta,
      pax: party.length,
      clientName: b.contact.name,
      clientEmail: b.contact.email,
      clientPhone: b.contact.phone,
    });
    return Response.json({ bookingId: booking.id, status: order.status });
  } catch (e) {
    return errorResponse(e);
  }
}
