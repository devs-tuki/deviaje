import { z } from "zod";
import { sellerOr401 } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { quoteOffer } from "@/lib/tuki";

export const maxDuration = 60;

const Body = z.object({
  offerId: z.string().min(1).max(120),
  rooms: z.array(z.object({ adults: z.number().int().min(1).max(9), children: z.array(z.number().int().min(0).max(17)) })).min(1).max(6),
});

export async function POST(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Faltan datos de la tarifa." }, { status: 400 });
  try {
    return Response.json(await quoteOffer(parsed.data.offerId, parsed.data.rooms));
  } catch (e) {
    return errorResponse(e);
  }
}
