import "server-only";
import { env } from "./env";
import { PRINCIPAL_HEADER, principalHeader, type Principal } from "./principal";
import type {
  Capabilities,
  Contact,
  FeatureInfo,
  Offer,
  Order,
  ProductKind,
  ProtocolError,
  Room,
  SearchResponse,
  TravelerProfile,
} from "./types";

/** Error del protocolo con un mensaje que un vendedor entiende. */
export class TukiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly retryable = false,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  party_required: "Indicá cuántos pasajeros viajan.",
  search_session_expired: "La búsqueda venció. Volvé a buscar para ver precios actualizados.",
  offer_not_found: "Esta tarifa ya no está disponible. Volvé a buscar para ver precios actualizados.",
  offer_expired: "Esta tarifa venció. Volvé a buscar para ver precios actualizados.",
  price_changed: "El precio cambió desde la búsqueda. Revisá el precio nuevo antes de reservar.",
  sold_out: "Ya no hay disponibilidad para esta opción.",
  missing_bearer_token: "El portal no está conectado al inventario. Avisale al administrador.",
  unknown_token: "El portal no está conectado al inventario. Avisale al administrador.",
  agency_disabled: "La cuenta de inventario está deshabilitada. Avisale al administrador.",
  // Vuelos (§44 del protocolo)
  passenger_limit_exceeded: "Hasta 9 pasajeros por reserva. Para grupos más grandes, consultá al equipo.",
  infant_adult_ratio: "Cada bebé viaja en brazos de un adulto: no puede haber más bebés que adultos.",
  unaccompanied_minor_not_supported: "Un menor no puede viajar sin un adulto en la misma reserva. Consultá al equipo.",
  invalid_passenger_name: "Revisá los nombres: tienen que ser los del documento, sin palabras de prueba.",
  document_expired: "El documento de un pasajero vence antes del último vuelo.",
  passenger_mismatch: "Las edades de los pasajeros no coinciden con la búsqueda. Volvé a buscar con los pasajeros correctos.",
  requirements_missing: "Faltan datos de los pasajeros o del contacto.",
  duplicate_booking: "Ya hay una reserva activa para ese pasajero en un vuelo igual o parecido. No se puede reservar dos veces.",
  book_cancel_limit: "Ese vuelo ya se reservó y se dio de baja varias veces para este pasajero. Consultá al equipo.",
  ticketing_window_too_short: "El vuelo sale muy pronto: no queda tiempo para que la agencia lo emita. Consultá al equipo.",
  daily_limit_reached: "La agencia llegó al tope de reservas de vuelos del día. Consultá al equipo.",
  open_bookings_limit: "La agencia tiene demasiadas reservas de vuelos sin emitir. Consultá al equipo.",
  flight_writes_disabled: "Las reservas de vuelos están pausadas en este momento. Podés seguir buscando.",
  capability_not_supported: "El proveedor no permite esta operación. Consultá al equipo.",
  flight_dates_required: "Elegí la fecha de ida.",
  place_not_recognized: "No reconocemos uno de los aeropuertos. Elegilo de la lista.",
  place_ambiguous: "Hay más de un aeropuerto con ese nombre. Elegilo de la lista.",
  invalid_route: "El origen y el destino tienen que ser distintos.",
  booking_outcome_unknown: "La aerolínea no respondió. No vuelvas a reservar: el equipo verifica si quedó hecha.",
  // Posventa (§45)
  order_access_required: "Esta reserva no es tuya. Pedile al administrador que la gestione.",
  modification_not_supported: "El proveedor no permite este cambio. Consultá al equipo.",
  change_not_supported: "El proveedor no permite este cambio. Consultá al equipo.",
  extra_not_available: "El proveedor no toma pedidos sobre esta reserva. Consultá al equipo.",
  extra_not_found: "Esa opción ya no está disponible para esta reserva. Volvé a cargar las opciones.",
  note_required: "Escribí el detalle del pedido para el hotel.",
  different_supplier: "La reserva solo puede pasar a otra opción del mismo proveedor.",
  order_not_changeable: "Solo se puede cambiar una reserva confirmada.",
  quote_not_found: "La cotización del cambio venció. Volvé a cotizarlo.",
  quote_order_mismatch: "La cotización no corresponde a esta reserva. Volvé a cotizar.",
  item_not_found: "No encontramos esa parte de la reserva.",
  price_unknown: "No sabemos el precio de la opción nueva. Probá con otra.",
};

function friendly(status: number, err: Partial<ProtocolError>): string {
  if (err.code && FRIENDLY[err.code]) return FRIENDLY[err.code];
  if (status === 504 || err.category === "timeout")
    return "El proveedor tardó demasiado en responder. Probá de nuevo en un momento.";
  if (status === 502 || err.category === "supplier" || err.category === "network")
    return "El proveedor no respondió bien. Probá de nuevo en un momento.";
  if (status === 429) return "Demasiadas consultas seguidas. Esperá unos segundos y probá de nuevo.";
  if (status === 404) return "No encontramos lo que buscabas. Puede haber vencido: volvé a buscar.";
  return err.message || "No pudimos completar la operación.";
}

async function call<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  timeoutMs = 55_000,
  principal?: Principal,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${env.protocolApi}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${env.protocolToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(principal ? { [PRINCIPAL_HEADER]: principalHeader(principal) } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = e instanceof Error && e.name === "AbortError";
    throw new TukiError(
      504,
      aborted ? "timeout" : "network",
      aborted
        ? "El proveedor tardó demasiado en responder. Probá de nuevo en un momento."
        : "No pudimos conectarnos con el inventario. Probá de nuevo en un momento.",
      true,
    );
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const err = (data ?? {}) as Partial<ProtocolError>;
    // /hotels responde 404 mientras demo no tenga el protocolo nuevo: no es un error del portal.
    if (!(path.startsWith("/hotels") && res.status === 404) && err.code !== "no_availability") {
      console.error("tuki.error", { path, status: res.status, code: err.code, message: err.message });
    }
    throw new TukiError(res.status, err.code ?? `http_${res.status}`, friendly(res.status, err), !!err.retryable, err.details);
  }
  return data as T;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Pasajeros

/** Habitaciones → party (lista plana) + allocation. Adultos sin edad cargada: 30 años. */
export function partyFromRooms(rooms: Room[]): {
  party: TravelerProfile[];
  allocation: { kind: "accommodation"; rooms: { room_index: number; traveler_refs: string[] }[] };
} {
  const party: TravelerProfile[] = [];
  const alloc: { room_index: number; traveler_refs: string[] }[] = [];
  let n = 0;
  rooms.forEach((room, i) => {
    const refs: string[] = [];
    for (let a = 0; a < room.adults; a++) {
      const ref = `PAX_${++n}`;
      party.push({ ref, age_years: 30 });
      refs.push(ref);
    }
    for (const age of room.children) {
      const ref = `PAX_${++n}`;
      party.push({ ref, age_years: age });
      refs.push(ref);
    }
    alloc.push({ room_index: i, traveler_refs: refs });
  });
  return { party, allocation: { kind: "accommodation", rooms: alloc } };
}

function context(party?: TravelerProfile[], currency?: string) {
  return {
    locale: "es-AR",
    currency: currency ?? env.currency,
    channel: "agency" as const,
    country_of_residence: "AR",
    ...(party && party.length ? { party } : {}),
  };
}

// ---------------------------------------------------------------------------
// Operaciones

export type SearchInput = {
  kind: ProductKind;
  placeId?: string;
  placeText?: string;
  start?: string;
  end?: string;
  rooms: Room[];
  productIds?: string[];
  features?: string[];
  /** strict (por defecto, decisión de Carlos 21-nov): solo hoteles que declaran la característica. */
  featureMatch?: "strict" | "lenient";
  minStars?: number;
  sort?: "price" | "recommended" | "rating";
  page?: number;
  pageSize?: number;
  cursor?: string;
};

export async function search(input: SearchInput): Promise<SearchResponse> {
  const { party, allocation } = partyFromRooms(input.rooms);
  const query: Record<string, unknown> = { kind: input.kind };
  if (input.placeId) query.intent = { kind: "near_place", place: { kind: "place_id", id: input.placeId } };
  else if (input.placeText) query.intent = { kind: "near_place", place: { kind: "text", text: input.placeText } };
  if (input.productIds?.length) query.product_ids = input.productIds;
  if (input.start && input.end) query.time = { kind: "date_range", start: input.start, end: input.end };
  if (input.kind === "accommodation" && query.time) query.allocation = allocation;
  if (input.kind === "accommodation" && (input.features?.length || input.minStars)) {
    query.filters = {
      ...(input.features?.length ? { features: input.features } : {}),
      ...(input.minStars ? { min_stars: input.minStars } : {}),
      feature_match: input.featureMatch ?? "strict",
    };
  }
  if (input.sort) query.sort = { by: input.sort, order: input.sort === "rating" ? "desc" : "asc" };
  return call<SearchResponse>("POST", "/search", {
    context: context(query.time ? party : undefined),
    query,
    pagination: { page: input.page ?? 1, page_size: input.pageSize ?? 20, ...(input.cursor ? { cursor: input.cursor } : {}) },
  });
}

/**
 * Búsqueda completa: primera página grande y el resto con el cursor de la sesión del protocolo
 * (las páginas siguientes salen de la foto guardada, sin volver a consultar a los proveedores).
 * Con todo el resultado en la mano, el portal arma los filtros con cantidades y ordena al instante.
 */
export async function searchAll(input: SearchInput, maxProducts = 500): Promise<SearchResponse> {
  const first = await search({ ...input, page: 1, pageSize: 100 });
  const results = [...first.results];
  let pag = first.pagination;
  while (pag.has_more && pag.cursor && results.length < maxProducts) {
    const next = await search({ ...input, page: pag.page + 1, pageSize: 100, cursor: pag.cursor });
    if (!next.results.length) break;
    results.push(...next.results);
    pag = next.pagination;
  }
  return {
    ...first,
    results,
    pagination: { ...pag, page: 1, page_size: results.length, has_more: results.length < pag.total_products },
  };
}

export async function quoteOffer(offerId: string, rooms: Room[]): Promise<Offer> {
  const { party } = partyFromRooms(rooms);
  return call<Offer>("POST", "/quote_offer", { context: context(party), offer_id: offerId });
}

export async function createOrder(input: {
  offerId: string;
  rooms: Room[];
  travelers: TravelerProfile[];
  contact: Contact;
  idempotencyKey: string;
  /** Quién reserva: la reserva queda a su nombre en el protocolo (§45). */
  principal?: Principal;
}): Promise<Order> {
  const { party } = partyFromRooms(input.rooms);
  return call<Order>(
    "POST",
    "/create_order",
    {
      context: context(party),
      offer_ids: [input.offerId],
      traveler_data: input.travelers,
      contact: input.contact,
      idempotency_key: input.idempotencyKey,
    },
    90_000,
    input.principal,
  );
}

// ---------------------------------------------------------------------------
// Vuelos (§44 del protocolo): la búsqueda es por ruta y los pasajeros van como "habitación" única,
// así la búsqueda, la cotización y la reserva mandan siempre el mismo grupo.

export type FlightSearchInput = {
  from: string;
  to: string;
  out: string;
  back?: string;
  rooms: Room[];
  cabin?: "economy" | "premium_economy" | "business" | "first";
  direct?: boolean;
  bag?: boolean;
  /** La moneda del encabezado: el motor de vuelos cotiza y reserva en ella si puede. */
  currency?: string;
};

export async function searchFlights(input: FlightSearchInput, maxProducts = 60): Promise<SearchResponse> {
  const { party } = partyFromRooms(input.rooms);
  const options: Record<string, unknown> = {};
  if (input.cabin && input.cabin !== "economy") options.cabin = input.cabin;
  if (input.direct) options.max_stops = 0;
  if (input.bag) options.checked_bag_required = true;
  const query: Record<string, unknown> = {
    kind: "flight",
    intent: {
      kind: "route",
      route: { origin: { kind: "iata", iata: input.from }, destination: { kind: "iata", iata: input.to } },
    },
    time: input.back ? { kind: "date_range", start: input.out, end: input.back } : { kind: "depart_on", date: input.out },
    ...(Object.keys(options).length ? { flight_options: options } : {}),
    sort: { by: "price", order: "asc" },
  };
  const page = (n: number, cursor?: string) =>
    call<SearchResponse>("POST", "/search", {
      context: context(party, input.currency),
      query,
      pagination: { page: n, page_size: 30, ...(cursor ? { cursor } : {}) },
      max_offers_per_product: 4,
    });
  const first = await page(1);
  const results = [...first.results];
  let pag = first.pagination;
  while (pag.has_more && pag.cursor && results.length < maxProducts) {
    const next = await page(pag.page + 1, pag.cursor);
    if (!next.results.length) break;
    results.push(...next.results);
    pag = next.pagination;
  }
  return { ...first, results, pagination: { ...pag, page: 1, page_size: results.length, has_more: false } };
}

export async function getOrder(orderId: string, principal?: Principal): Promise<Order> {
  return call<Order>("POST", "/get_order", { context: context(), order_id: orderId }, 55_000, principal);
}

/** Llamada al protocolo en nombre de alguien (posventa, §45). */
export async function callAs<T>(principal: Principal, method: "GET" | "POST", path: string, body?: unknown, timeoutMs = 90_000): Promise<T> {
  return call<T>(method, path, body, timeoutMs, principal);
}

/** El contexto que el portal manda siempre (idioma, moneda, canal). */
export function portalContext(party?: TravelerProfile[], currency?: string) {
  return context(party, currency);
}

let capsCache: { at: number; value: Capabilities } | null = null;
export async function capabilities(): Promise<Capabilities> {
  if (capsCache && Date.now() - capsCache.at < 10 * 60_000) return capsCache.value;
  const value = await call<Capabilities>("GET", "/capabilities");
  capsCache = { at: Date.now(), value };
  return value;
}

let featuresCache: { at: number; value: FeatureInfo[] } | null = null;
export async function features(): Promise<FeatureInfo[]> {
  if (featuresCache && Date.now() - featuresCache.at < 60 * 60_000) return featuresCache.value;
  const res = await call<{ features: FeatureInfo[] }>("GET", "/features?language=es");
  featuresCache = { at: Date.now(), value: res.features };
  return res.features;
}

export async function findDestinations(q: string, limit = 8) {
  const params = new URLSearchParams({ q, language: "es", limit: String(limit) });
  return call<{ destinations: import("./types").DestinationSummary[]; total: number }>(
    "GET",
    `/destinations?${params}`,
  );
}

// Búsqueda de hoteles por nombre (plan v2 del protocolo). Mientras no exista, el protocolo responde 404
// y el portal deja de preguntar por 10 minutos.
let hotelSearchMissingUntil = 0;
export async function findHotelsByName(q: string, limit = 6): Promise<import("./types").HotelSuggestion[]> {
  if (Date.now() < hotelSearchMissingUntil) return [];
  // El protocolo exige al menos una palabra de 3 letras (hotel_name_too_short).
  if (!q.split(/\s+/).some((w) => w.replace(/[^\p{L}\p{N}]/gu, "").length >= 3)) return [];
  const params = new URLSearchParams({ q, language: "es", limit: String(limit) });
  let raw: unknown;
  try {
    raw = await call<unknown>("GET", `/hotels?${params}`, undefined, 6_000);
  } catch (e) {
    if (e instanceof TukiError && [404, 405, 501].includes(e.status)) {
      hotelSearchMissingUntil = Date.now() + 10 * 60_000;
      return [];
    }
    throw e;
  }
  const obj = (raw ?? {}) as Record<string, unknown>;
  const list = (obj.hotels ?? obj.results ?? obj.items ?? (Array.isArray(raw) ? raw : [])) as Record<string, unknown>[];
  const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  return list
    .map((h) => {
      const dest = (h.destination ?? {}) as Record<string, unknown>;
      const loc = (h.location ?? {}) as Record<string, unknown>;
      const stars = Number(h.stars ?? h.category);
      return {
        id: str(h.product_id) ?? str(h.id) ?? "",
        name: str(h.name) ?? str(h.title) ?? "",
        city: str(h.city) ?? str(loc.city),
        label:
          str(h.destination_label) ??
          str(dest.label) ??
          ([str(h.city) ?? str(loc.city), str(h.region) ?? str(loc.region) ?? str(h.country)].filter(Boolean).join(", ") || undefined),
        stars: Number.isFinite(stars) && stars > 0 ? Math.round(stars) : undefined,
        destination_id: str(h.destination_id) ?? str(dest.id),
        photo: str(h.image_url) ?? str(h.photo) ?? str(h.image),
        source: "protocol" as const,
      };
    })
    .filter((h) => h.id && h.name);
}

/** Tabla completa de destinos con hoteles de la agencia (CSV), para el autocompletado. */
export async function exportDestinationsCsv(minHotels = 1): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 240_000);
  try {
    const res = await fetch(`${env.protocolApi}/destinations/export.csv?language=es&min_hotels=${minHotels}`, {
      headers: { Authorization: `Bearer ${env.protocolToken}` },
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) throw new TukiError(res.status, `http_${res.status}`, "No pudimos bajar la tabla de destinos.");
    return await res.text();
  } catch (e) {
    if (e instanceof TukiError) throw e;
    throw new TukiError(504, "timeout", "No pudimos bajar la tabla de destinos.", true);
  } finally {
    clearTimeout(timer);
  }
}
