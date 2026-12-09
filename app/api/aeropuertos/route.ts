import { airportLabel, findAirports } from "@/lib/airports";
import { sellerOr401 } from "@/lib/auth";

/** Autocompletado de aeropuertos para el buscador de vuelos (tabla local, sin consultar al protocolo). */
export async function GET(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const airports = findAirports(q.slice(0, 60), 8).map((a) => ({ ...a, label: airportLabel(a) }));
  return Response.json({ airports });
}
