import { after } from "next/server";
import { z } from "zod";
import { sellerOr401 } from "@/lib/auth";
import { rememberHotels } from "@/lib/hotels";
import { errorResponse } from "@/lib/http";
import { toListing } from "@/lib/listing";
import { search, searchAll, TukiError } from "@/lib/tuki";

export const maxDuration = 60;

const Body = z.object({
  kind: z.enum(["accommodation", "flight", "car", "transfer", "activity", "tour", "rail", "insurance", "extra"]),
  dest: z.string().max(80).optional(),
  destName: z.string().max(200).optional(),
  text: z.string().max(120).optional(),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  rooms: z
    .array(z.object({ adults: z.number().int().min(1).max(9), children: z.array(z.number().int().min(0).max(17)).max(6) }))
    .min(1)
    .max(6),
  productIds: z.array(z.string().max(120)).max(20).optional(),
  features: z.array(z.string().max(60)).max(12).optional(),
  minStars: z.number().int().min(1).max(5).optional(),
  sort: z.enum(["price", "recommended", "rating"]).optional(),
  page: z.number().int().min(1).max(50).optional(),
  cursor: z.string().max(400).optional(),
  /** "list": todo el resultado compacto para filtrar en el navegador. Sin modo: respuesta del protocolo tal cual. */
  mode: z.enum(["list"]).optional(),
});

export async function POST(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Revisá los datos de la búsqueda." }, { status: 400 });
  const b = parsed.data;
  if (!b.dest && !b.text && !b.productIds?.length) {
    return Response.json({ error: "Elegí un destino." }, { status: 400 });
  }
  const input = {
    kind: b.kind,
    placeId: b.dest,
    placeText: b.dest ? undefined : b.text,
    start: b.start,
    end: b.end,
    rooms: b.rooms,
    productIds: b.productIds,
    features: b.features,
    minStars: b.minStars,
    sort: b.sort,
    page: b.page,
    cursor: b.cursor,
  };
  try {
    if (b.mode === "list") {
      let res;
      try {
        res = await searchAll(input);
      } catch (e) {
        // "Sin disponibilidad" no es un error para el vendedor: es un resultado vacío.
        if (e instanceof TukiError && e.code === "no_availability") {
          return Response.json({ items: [], total: 0, truncated: false, destination: null, filterReport: null });
        }
        throw e;
      }
      const destLabel = res.destination?.destination?.label ?? b.destName;
      after(() => rememberHotels(res.results.map((r) => r.product), { id: res.destination?.destination?.id ?? b.dest, label: destLabel }));
      return Response.json(toListing(res));
    }
    const res = await search(input);
    after(() => rememberHotels(res.results.map((r) => r.product)));
    return Response.json(res);
  } catch (e) {
    return errorResponse(e);
  }
}
