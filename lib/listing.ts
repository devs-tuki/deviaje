/**
 * Resultado de búsqueda compacto para el navegador: todo el resultado de una vez (no de a 20), con lo justo
 * para filtrar, contar y ordenar al instante, como Booking. La ficha vuelve a pedir el producto completo.
 */
import { boardOf, cancelOf, catalogServiceNames, featureIdsOf, featuresKnownOf, https, providerServiceTexts } from "./facts";
import { stars } from "./format";
import type { DestinationResolution, Money, Product, ProductKind, SearchResponse } from "./types";
import type { Board } from "./facts";

export type ListingOffer = {
  id: string;
  total: Money;
  room: string | null;
  board: Board | null;
  /** Nombre del régimen para mostrar (del protocolo); null = sin confirmar. */
  boardLabel: string | null;
  boardCode: string | null;
  free: boolean;
  freeUntil: string | null;
  nonRefundable: boolean;
  cancelKnown: boolean;
  payAtDestination: boolean;
  onRequest: boolean;
  startsAt: string | null;
};

export type ListingItem = {
  id: string;
  kind: ProductKind;
  title: string;
  stars: number | null;
  city: string | null;
  region: string | null;
  address: string | null;
  geo: { lat: number; lon: number } | null;
  photos: string[];
  /** IDs del catálogo de características; null = el protocolo todavía no los manda en el producto. */
  featureIds: string[] | null;
  /** Servicios para mostrar en la tarjeta: catálogo de Tuki si viene, si no textos del proveedor. */
  services: string[];
  /** false = ningún proveedor manda datos de servicios. */
  featuresKnown: boolean | null;
  hasDescription: boolean;
  durationMinutes: number | null;
  timezone: string | null;
  offers: ListingOffer[];
};

export type Listing = {
  items: ListingItem[];
  total: number;
  truncated: boolean;
  destination: DestinationResolution | null;
  filterReport: SearchResponse["filter_report"] | null;
};

function str(v: unknown): string | null {
  return typeof v === "string" && v.trim() ? v : null;
}

export function toListingItem(product: Product, offers: SearchResponse["results"][number]["offers"]): ListingItem {
  const a = product.attributes ?? {};
  const catalogNames = catalogServiceNames(product);
  const services = (catalogNames.length ? catalogNames : providerServiceTexts(product)).slice(0, 12);
  const compact: ListingOffer[] = (offers ?? []).map((o) => {
    const b = boardOf(o);
    const c = cancelOf(o);
    const room = o.rules?.find((r) => r.code === "room_name")?.value;
    const optionName = o.allocation?.kind === "other" ? o.allocation.payload?.option_name : undefined;
    return {
      id: o.id,
      total: o.price.total,
      room: str(room) ?? str(optionName),
      board: b.board,
      boardLabel: b.label,
      boardCode: b.code,
      free: c.free,
      freeUntil: c.until,
      nonRefundable: c.nonRefundable,
      cancelKnown: c.known,
      payAtDestination: !!o.price.pay_at_destination,
      onRequest: o.availability?.status === "on_request",
      startsAt: o.travel_window?.kind === "timeslot" ? o.travel_window.starts_at : null,
    };
  });
  compact.sort((x, y) => Number(x.total.amount) - Number(y.total.amount));
  const dur = Number(a.duration_minutes);
  return {
    id: product.id,
    kind: product.kind,
    title: product.title || "Sin nombre",
    stars: stars(product),
    city: product.location?.city ?? null,
    region: product.location?.region ?? null,
    address: product.location?.address ?? null,
    geo: product.location?.geo ?? null,
    photos: (product.media ?? []).filter((m) => m.type !== "video" && m.url).slice(0, 5).map((m) => https(m.url)),
    featureIds: featureIdsOf(product),
    services,
    featuresKnown: featuresKnownOf(product),
    hasDescription: !!product.description?.trim(),
    durationMinutes: Number.isFinite(dur) && dur > 0 ? dur : null,
    timezone: str(a.timezone),
    offers: compact,
  };
}

export function toListing(res: SearchResponse): Listing {
  return {
    items: res.results.map((r) => toListingItem(r.product, r.offers)),
    total: res.pagination.total_products,
    truncated: res.results.length < res.pagination.total_products,
    destination: res.destination ?? null,
    filterReport: res.filter_report ?? null,
  };
}

/** Lo mínimo para que la ficha muestre nombre y fotos mientras carga el producto completo. */
export function itemAsProduct(i: ListingItem): Product {
  return {
    id: i.id,
    kind: i.kind,
    title: i.title,
    location: { city: i.city ?? undefined, region: i.region ?? undefined, address: i.address ?? undefined, geo: i.geo ?? undefined },
    media: i.photos.map((url) => ({ url })),
    attributes: { ...(i.stars ? { stars: i.stars } : {}), ...(i.timezone ? { timezone: i.timezone } : {}) },
  };
}
