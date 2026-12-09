import { z } from "zod";
import { sellerOr401 } from "@/lib/auth";
import { currentPref } from "@/lib/currency";
import { flightRooms, partyProblem } from "@/lib/flights";
import { errorResponse } from "@/lib/http";
import { searchFlights, TukiError } from "@/lib/tuki";

export const maxDuration = 60;

const Iata = z.string().regex(/^[A-Z]{3}$/);
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const Body = z.object({
  from: Iata,
  to: Iata,
  out: Day,
  back: Day.optional(),
  adults: z.number().int().min(1).max(9),
  children: z.array(z.number().int().min(0).max(11)).max(8),
  cabin: z.enum(["economy", "premium_economy", "business", "first"]).optional(),
  direct: z.boolean().optional(),
  bag: z.boolean().optional(),
});

export async function POST(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Revisá origen, destino, fechas y pasajeros." }, { status: 400 });
  const b = parsed.data;
  if (b.from === b.to) return Response.json({ error: "El origen y el destino tienen que ser distintos." }, { status: 400 });
  if (b.back && b.back < b.out) return Response.json({ error: "La vuelta tiene que ser igual o posterior a la ida." }, { status: 400 });
  const problem = partyProblem(b);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  try {
    const res = await searchFlights({ ...b, rooms: flightRooms(b), currency: await currentPref() });
    return Response.json({ results: res.results, total: res.results.length });
  } catch (e) {
    // "Sin disponibilidad" no es un error para el vendedor: es un resultado vacío.
    if (e instanceof TukiError && ["no_availability", "no_offers"].includes(e.code)) {
      return Response.json({ results: [], total: 0 });
    }
    return errorResponse(e);
  }
}
