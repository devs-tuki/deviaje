import { after } from "next/server";
import { z } from "zod";
import { sellerOr401 } from "@/lib/auth";
import { saveBooking } from "@/lib/bookings";
import { notifyAgencyNewFlight } from "@/lib/flight-mail";
import { ageOn, flightRooms, paxTypeOf } from "@/lib/flights";
import { errorResponse } from "@/lib/http";
import { sellerPrincipal } from "@/lib/principal";
import { createOrder, partyFromRooms } from "@/lib/tuki";
import type { TravelerProfile } from "@/lib/types";

export const maxDuration = 90;

// Nombres como en el documento: letras, espacios, apóstrofo y guion. El protocolo saca las tildes.
const Name = z
  .string()
  .trim()
  .min(2)
  .max(40)
  .regex(/^[\p{L}][\p{L}' -]*$/u);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Traveler = z.object({
  given: Name,
  family: Name,
  birthDate: Day,
  gender: z.enum(["female", "male"]),
  nationality: z.string().trim().length(2).optional(),
  document: z
    .object({
      type: z.enum(["passport", "id_card"]),
      number: z.string().trim().min(4).max(20).regex(/^[A-Za-z0-9]+$/),
      expiry: Day.optional(),
      country: z.string().trim().length(2),
    })
    .optional(),
});

const Body = z.object({
  offerId: z.string().min(1).max(120),
  idempotencyKey: z.string().min(8).max(80),
  adults: z.number().int().min(1).max(9),
  children: z.array(z.number().int().min(0).max(11)).max(8),
  firstFlightDate: Day,
  documentRequired: z.boolean(),
  travelers: z.array(Traveler).min(1).max(9),
  contact: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().trim().min(6).max(30),
  }),
  meta: z.object({
    productId: z.string().max(120),
    productTitle: z.string().max(200),
    productPlace: z.string().max(200).optional(),
    optionName: z.string().max(200).optional(),
    startDate: Day,
    endDate: Day.optional(),
    conditions: z.array(z.string().max(300)).max(12),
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
  const rooms = flightRooms(b);
  const { party } = partyFromRooms(rooms);
  if (b.travelers.length !== party.length) {
    return Response.json({ error: "Cargá los datos de todos los pasajeros." }, { status: 400 });
  }
  if (b.documentRequired && b.travelers.some((t) => !t.document)) {
    return Response.json({ error: "Este vuelo pide el documento de cada pasajero." }, { status: 400 });
  }
  // La edad a la fecha del primer vuelo tiene que dar el mismo tipo de pasajero que se cotizó.
  for (let i = 0; i < party.length; i++) {
    const age = ageOn(b.travelers[i].birthDate, b.firstFlightDate);
    const expected = paxTypeOf(party[i].age_years ?? 30);
    if (age === null || age < 0 || paxTypeOf(age) !== expected) {
      return Response.json(
        { error: `La fecha de nacimiento del pasajero ${i + 1} no corresponde al tipo de pasajero que se buscó.` },
        { status: 400 },
      );
    }
  }
  const travelers: TravelerProfile[] = party.map((p, i) => {
    const t = b.travelers[i];
    return {
      ref: p.ref,
      age_years: p.age_years,
      birth_date: t.birthDate,
      gender: t.gender,
      name: { given: t.given, family: t.family },
      ...(t.nationality ? { nationality: t.nationality.toUpperCase() } : {}),
      ...(t.document
        ? {
            documents: [
              {
                type: t.document.type,
                number: t.document.number.toUpperCase(),
                issuing_country: t.document.country.toUpperCase(),
                ...(t.document.expiry ? { expiry_date: t.document.expiry } : {}),
              },
            ],
          }
        : {}),
    };
  });
  try {
    const order = await createOrder({
      offerId: b.offerId,
      rooms,
      travelers,
      contact: { email: b.contact.email, phone: b.contact.phone, name: b.contact.name },
      idempotencyKey: b.idempotencyKey,
      // La reserva queda a nombre del vendedor en el protocolo (§45): solo él (y la agencia) la gestionan.
      principal: sellerPrincipal(seller),
    });
    const booking = await saveBooking(seller, order, {
      rooms: rooms,
      kind: "flight",
      ...b.meta,
      pax: party.length,
      clientName: b.contact.name,
      clientEmail: b.contact.email,
      clientPhone: b.contact.phone,
    });
    // Aviso a la agencia para que la apruebe. Después de responder: el vendedor no espera al mail.
    if (order.status === "draft") after(() => notifyAgencyNewFlight(booking, seller));
    return Response.json({ bookingId: booking.id, status: order.status });
  } catch (e) {
    return errorResponse(e);
  }
}
