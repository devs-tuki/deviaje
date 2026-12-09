import { after } from "next/server";
import { sellerOr401 } from "@/lib/auth";
import { indexState, refreshDestinationIndex, suggestDestinations } from "@/lib/destinations";
import { suggestHotels } from "@/lib/hotels";
import { errorResponse } from "@/lib/http";
import type { Suggestion } from "@/lib/types";

// El refresco en segundo plano (primera vez o índice viejo) corre después de responder.
export const maxDuration = 300;

/** Buscador único: destinos y hoteles en la misma lista. */
export async function GET(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const q = (new URL(req.url).searchParams.get("q") ?? "").slice(0, 80);
  try {
    const [destinations, hotels, state] = await Promise.all([
      suggestDestinations(q, 7),
      suggestHotels(q, 5),
      indexState().catch(() => ({ ready: false, stale: true })),
    ]);
    if (state.stale) {
      after(() =>
        refreshDestinationIndex().catch((e) => {
          console.error("destinations.refresh_failed", e);
        }),
      );
    }
    const suggestions: Suggestion[] = [
      ...destinations.map((d) => ({ type: "destination" as const, ...d })),
      ...hotels.map((h) => ({ type: "hotel" as const, ...h })),
    ];
    return Response.json({ suggestions, destinations });
  } catch (e) {
    return errorResponse(e);
  }
}
