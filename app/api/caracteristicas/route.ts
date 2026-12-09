import { sellerOr401 } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { features } from "@/lib/tuki";

/** Catálogo de características de Tuki (GET /features del protocolo), para los filtros. */
export async function GET() {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  try {
    return Response.json({ features: await features() }, { headers: { "Cache-Control": "private, max-age=3600" } });
  } catch (e) {
    return errorResponse(e);
  }
}
