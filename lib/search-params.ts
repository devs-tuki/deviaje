import type { Board } from "./facts";
import type { ProductKind, Room } from "./types";

export type SortKey = "price" | "price_desc" | "recommended" | "rating";
const BOARDS: Board[] = ["room_only", "breakfast", "half_board", "full_board", "all_inclusive"];

/** Estado de una búsqueda, tal como viaja en la URL (compartible y con "atrás" funcionando). */
export type SearchState = {
  kind: ProductKind;
  dest?: string; // id del árbol de destinos
  destName?: string; // etiqueta para mostrar
  start?: string;
  end?: string;
  rooms: Room[];
  /** IDs del catálogo de características (PILETA, SPA…). */
  features: string[];
  /** Ya no se usa en la búsqueda (las estrellas se filtran en el navegador); se mantiene por links viejos. */
  minStars?: number;
  /** Estrellas elegidas (0 = sin categoría). */
  stars: number[];
  /** Presupuesto por noche (alojamiento) o por persona (actividades), en la moneda del resultado. */
  priceMin?: number;
  priceMax?: number;
  boards: Board[];
  freeCancel: boolean;
  sort: SortKey;
};

export const DEFAULT_ROOMS: Room[] = [{ adults: 2, children: [] }];

/** "2-5.8_1" → [{adults:2, children:[5,8]}, {adults:1, children:[]}] */
export function parseRooms(raw?: string | null): Room[] {
  if (!raw) return DEFAULT_ROOMS;
  const rooms = raw
    .split("_")
    .map((part) => {
      const [a, kids] = part.split("-");
      const adults = Math.min(9, Math.max(1, parseInt(a, 10) || 1));
      const children = (kids ? kids.split(".") : [])
        .map((k) => parseInt(k, 10))
        .filter((k) => Number.isFinite(k) && k >= 0 && k <= 17)
        .slice(0, 6);
      return { adults, children };
    })
    .slice(0, 6);
  return rooms.length ? rooms : DEFAULT_ROOMS;
}

export function serializeRooms(rooms: Room[]): string {
  return rooms.map((r) => (r.children.length ? `${r.adults}-${r.children.join(".")}` : `${r.adults}`)).join("_");
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function parseSearch(params: URLSearchParams | Record<string, string | string[] | undefined>): SearchState {
  const get = (k: string): string | undefined => {
    if (params instanceof URLSearchParams) return params.get(k) ?? undefined;
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const sort = get("orden");
  const rawStars = get("estrellas") ?? "";
  const minStars = /^\d$/.test(rawStars) ? parseInt(rawStars, 10) : NaN;
  const starList = rawStars.includes(",") || rawStars.startsWith("=")
    ? rawStars.replace("=", "").split(",").map((x) => parseInt(x, 10)).filter((x) => x >= 0 && x <= 5)
    : Number.isFinite(minStars) && minStars >= 1 && minStars <= 5
      ? [5, 4, 3, 2, 1].filter((x) => x >= minStars)
      : [];
  const [pmin, pmax] = (get("precio") ?? "").split("-").map((x) => (x === "" ? NaN : Number(x)));
  return {
    kind: (get("tipo") as ProductKind) || "accommodation",
    dest: get("destino") || undefined,
    destName: get("lugar") || undefined,
    start: ISO.test(get("desde") ?? "") ? get("desde") : undefined,
    end: ISO.test(get("hasta") ?? "") ? get("hasta") : undefined,
    rooms: parseRooms(get("pax")),
    features: (get("servicios") ?? "").split(",").filter(Boolean),
    minStars: undefined,
    stars: [...new Set(starList)],
    priceMin: Number.isFinite(pmin) && pmin > 0 ? pmin : undefined,
    priceMax: Number.isFinite(pmax) && pmax > 0 ? pmax : undefined,
    boards: (get("regimen") ?? "").split(",").filter((b): b is Board => (BOARDS as string[]).includes(b)),
    freeCancel: get("cancelacion") === "gratis",
    sort: sort === "recomendados" ? "recommended" : sort === "categoria" ? "rating" : sort === "mayor-precio" ? "price_desc" : "price",
  };
}

export function searchQueryString(s: Partial<SearchState>): string {
  const p = new URLSearchParams();
  if (s.kind) p.set("tipo", s.kind);
  if (s.dest) p.set("destino", s.dest);
  if (s.destName) p.set("lugar", s.destName);
  if (s.start) p.set("desde", s.start);
  if (s.end) p.set("hasta", s.end);
  if (s.rooms) p.set("pax", serializeRooms(s.rooms));
  if (s.features?.length) p.set("servicios", s.features.join(","));
  if (s.stars?.length) p.set("estrellas", `=${[...s.stars].sort().join(",")}`);
  if (s.priceMin || s.priceMax) p.set("precio", `${s.priceMin ?? ""}-${s.priceMax ?? ""}`);
  if (s.boards?.length) p.set("regimen", s.boards.join(","));
  if (s.freeCancel) p.set("cancelacion", "gratis");
  if (s.sort && s.sort !== "price")
    p.set("orden", s.sort === "recommended" ? "recomendados" : s.sort === "rating" ? "categoria" : "mayor-precio");
  return p.toString();
}

export function todayIso(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
