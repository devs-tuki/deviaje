/**
 * Filtros y cantidades al estilo Booking, sobre el resultado completo en el navegador.
 * Cada cantidad se cuenta con todos los demás filtros aplicados (la opción misma no se cuenta a sí misma),
 * así el vendedor ve cuántos alojamientos quedan si la marca.
 */
import type { Board } from "./facts";
import { BOARD_ORDER } from "./facts";
import { nights } from "./format";
import type { ListingItem, ListingOffer } from "./listing";
import type { SearchState } from "./search-params";

type Group = "price" | "stars" | "boards" | "cancel" | "features";

export type Match = { item: ListingItem; offer: ListingOffer | null; unit: number | null };

/** Divisor del precio: noches para alojamiento, personas no (el total ya es del grupo). */
export function unitDivisor(state: Pick<SearchState, "kind" | "start" | "end">): number {
  return state.kind === "accommodation" ? Math.max(1, nights(state.start, state.end)) : 1;
}

function offerPasses(o: ListingOffer, s: SearchState, skip?: Group) {
  if (skip !== "boards" && s.boards.length && !(o.board && s.boards.includes(o.board))) return false;
  if (skip !== "cancel" && s.freeCancel && !o.free) return false;
  return true;
}

/** La tarifa más barata del alojamiento que cumple los filtros de tarifa, o null. */
export function bestOffer(item: ListingItem, s: SearchState, skip?: Group): ListingOffer | null {
  for (const o of item.offers) if (offerPasses(o, s, skip)) return o; // ya vienen ordenadas por precio
  return null;
}

export function matchItem(item: ListingItem, s: SearchState, opts: { skip?: Group; clientFeatures: boolean; divisor: number }): Match | null {
  const { skip, clientFeatures, divisor } = opts;
  if (skip !== "stars" && s.stars.length && !s.stars.includes(item.stars ?? 0)) return null;
  if (skip !== "features" && clientFeatures && s.features.length) {
    if (!item.featureIds || !s.features.every((f) => item.featureIds!.includes(f))) return null;
  }
  const offer = bestOffer(item, s, skip);
  if (item.offers.length && !offer) return null;
  const unit = offer ? Number(offer.total.amount) / divisor : null;
  if (skip !== "price" && (s.priceMin || s.priceMax)) {
    if (unit === null) return null;
    if (s.priceMin && unit < s.priceMin) return null;
    if (s.priceMax && unit > s.priceMax) return null;
  }
  return { item, offer, unit };
}

export function applyFilters(items: ListingItem[], s: SearchState, clientFeatures: boolean): Match[] {
  const divisor = unitDivisor(s);
  const out: Match[] = [];
  for (const i of items) {
    const m = matchItem(i, s, { clientFeatures, divisor });
    if (m) out.push(m);
  }
  return sortMatches(out, s.sort);
}

export function sortMatches(list: Match[], sort: SearchState["sort"]): Match[] {
  const price = (m: Match) => (m.unit === null ? Number.POSITIVE_INFINITY : m.unit);
  const copy = [...list];
  if (sort === "price") copy.sort((a, b) => price(a) - price(b));
  else if (sort === "price_desc") copy.sort((a, b) => (b.unit ?? -1) - (a.unit ?? -1));
  else if (sort === "rating") copy.sort((a, b) => (b.item.stars ?? 0) - (a.item.stars ?? 0) || price(a) - price(b));
  return copy; // "recommended": el orden del protocolo
}

export type Facets = {
  stars: { value: number; count: number }[];
  boards: { value: Board; count: number }[];
  boardsUnknown: number;
  freeCancel: number;
  cancelUnknown: number;
  features: Map<string, number> | null;
  prices: number[];
  currency: string | null;
};

export function facets(items: ListingItem[], s: SearchState, clientFeatures: boolean): Facets {
  const divisor = unitDivisor(s);
  const pass = (skip: Group) => items.map((i) => matchItem(i, s, { skip, clientFeatures, divisor })).filter((m): m is Match => !!m);

  const starCount = new Map<number, number>();
  for (const m of pass("stars")) starCount.set(m.item.stars ?? 0, (starCount.get(m.item.stars ?? 0) ?? 0) + 1);

  const boardCount = new Map<Board, number>();
  let boardsUnknown = 0;
  for (const m of pass("boards")) {
    const set = new Set(m.item.offers.filter((o) => offerPasses(o, s, "boards")).map((o) => o.board));
    for (const b of set) if (b) boardCount.set(b, (boardCount.get(b) ?? 0) + 1);
    if ([...set].every((b) => !b)) boardsUnknown++;
  }

  let freeCancel = 0;
  let cancelUnknown = 0;
  for (const m of pass("cancel")) {
    const offers = m.item.offers.filter((o) => offerPasses(o, s, "cancel"));
    if (offers.some((o) => o.free)) freeCancel++;
    else if (offers.some((o) => !o.cancelKnown)) cancelUnknown++;
  }

  let featureCount: Map<string, number> | null = null;
  if (clientFeatures) {
    featureCount = new Map();
    for (const m of pass("features")) for (const f of m.item.featureIds ?? []) featureCount.set(f, (featureCount.get(f) ?? 0) + 1);
  }

  const prices = pass("price")
    .map((m) => m.unit)
    .filter((u): u is number => u !== null && Number.isFinite(u));
  const currency = items.find((i) => i.offers[0])?.offers[0].total.currency ?? null;

  return {
    stars: [5, 4, 3, 2, 1, 0].map((value) => ({ value, count: starCount.get(value) ?? 0 })),
    boards: BOARD_ORDER.map((value) => ({ value, count: boardCount.get(value) ?? 0 })),
    boardsUnknown,
    freeCancel,
    cancelUnknown,
    features: featureCount,
    prices,
    currency,
  };
}

/** Los filtros de características se aplican en el navegador solo si todos los productos traen el dato. */
export function featuresInClient(items: ListingItem[]): boolean {
  return items.length > 0 && items.every((i) => i.featureIds !== null);
}

export function activeFilterCount(s: SearchState): number {
  return s.features.length + s.stars.length + s.boards.length + (s.freeCancel ? 1 : 0) + (s.priceMin || s.priceMax ? 1 : 0);
}
