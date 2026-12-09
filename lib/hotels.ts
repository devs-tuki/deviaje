import "server-only";
import { fold } from "./destinations";
import { query } from "./db";
import { findHotelsByName } from "./tuki";
import type { HotelSuggestion, Product } from "./types";

/**
 * Búsqueda de hoteles por nombre para el buscador único.
 *
 * 1. Protocolo: GET /hotels (búsqueda sobre la base propia de 181 mil hoteles). Está pedido en el plan v2
 *    del protocolo; mientras no exista responde 404 y el portal lo saltea sin romperse.
 * 2. Mientras tanto (y como respaldo): los hoteles que ya aparecieron en búsquedas de cualquier vendedor
 *    del portal (`hotels_seen`). Los IDs de producto de Tuki son estables entre búsquedas.
 */

export async function suggestHotels(q: string, limit = 6): Promise<HotelSuggestion[]> {
  const needle = fold(q);
  if (needle.length < 3) return [];
  const [live, seen] = await Promise.all([
    findHotelsByName(q, limit).catch((e) => {
      console.error("hotels.live_failed", e);
      return [] as HotelSuggestion[];
    }),
    seenHotels(needle, limit),
  ]);
  const out: HotelSuggestion[] = [...live];
  for (const h of seen) if (!out.some((o) => o.id === h.id)) out.push(h);
  return out.slice(0, limit);
}

async function seenHotels(needle: string, limit: number): Promise<HotelSuggestion[]> {
  try {
    const like = needle.replace(/[%_\\]/g, "");
    const rows = await query<{
      product_id: string;
      title: string;
      city: string | null;
      region: string | null;
      stars: number | null;
      dest_id: string | null;
      dest_label: string | null;
      photo: string | null;
    }>(
      `SELECT product_id, title, city, region, stars, dest_id, dest_label, photo
         FROM hotels_seen
        WHERE folded LIKE $1 OR folded LIKE $2
        ORDER BY (folded = $4) DESC, (folded LIKE $1) DESC, length(folded), folded
        LIMIT $3`,
      [`${like}%`, `% ${like}%`, limit, needle],
    );
    return rows.map((r) => ({
      id: r.product_id,
      name: r.title,
      city: r.city ?? undefined,
      label: r.dest_label || [r.city, r.region].filter(Boolean).join(", ") || undefined,
      stars: r.stars ?? undefined,
      destination_id: r.dest_id ?? undefined,
      photo: r.photo ?? undefined,
      source: "seen" as const,
    }));
  } catch (e) {
    console.error("hotels.seen_failed", e);
    return [];
  }
}

/** Guarda los hoteles de una búsqueda (en segundo plano, después de responder). */
export async function rememberHotels(products: Product[], dest?: { id?: string; label?: string }) {
  const hotels = products.filter((p) => p.kind === "accommodation" && p.id && p.title);
  if (!hotels.length) return;
  const starsOf = (p: Product) => {
    const raw = p.attributes?.stars ?? p.attributes?.category;
    const n = typeof raw === "number" ? raw : parseFloat(String(raw ?? ""));
    return Number.isFinite(n) && n > 0 && n <= 5 ? Math.round(n) : null;
  };
  try {
    await query(
      `INSERT INTO hotels_seen (product_id, title, folded, city, region, stars, dest_id, dest_label, photo, seen_at)
       SELECT *, now() FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::text[], $8::text[], $9::text[])
       ON CONFLICT (product_id) DO UPDATE SET title = EXCLUDED.title, folded = EXCLUDED.folded, city = EXCLUDED.city,
         region = EXCLUDED.region, stars = EXCLUDED.stars, dest_id = COALESCE(EXCLUDED.dest_id, hotels_seen.dest_id),
         dest_label = COALESCE(EXCLUDED.dest_label, hotels_seen.dest_label), photo = COALESCE(EXCLUDED.photo, hotels_seen.photo),
         seen_at = now()`,
      [
        hotels.map((p) => p.id),
        hotels.map((p) => p.title!),
        hotels.map((p) => fold(p.title!)),
        hotels.map((p) => p.location?.city ?? null),
        hotels.map((p) => p.location?.region ?? null),
        hotels.map(starsOf),
        hotels.map(() => dest?.id ?? null),
        hotels.map(() => dest?.label ?? null),
        hotels.map((p) => p.media?.find((m) => m.type !== "video")?.url?.replace(/^http:\/\//, "https://") ?? null),
      ],
    );
  } catch (e) {
    console.error("hotels.remember_failed", e);
  }
}
