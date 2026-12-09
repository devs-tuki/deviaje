// Tipos del protocolo que usa el portal (subconjunto de schemas/tuki_protocol.json).

export type ProductKind =
  | "accommodation"
  | "flight"
  | "car"
  | "transfer"
  | "activity"
  | "tour"
  | "rail"
  | "insurance"
  | "extra";

export type Money = { amount: string; currency: string };

export type TravelerProfile = {
  ref: string;
  age_years?: number;
  birth_date?: string;
  name?: { given?: string; family?: string };
  nationality?: string;
  /** Como figura en el documento. Vuelos lo necesitan para reservar. */
  gender?: "female" | "male" | "unspecified";
  documents?: { type?: string; number?: string; country?: string; issuing_country?: string; expiry_date?: string }[];
};

export type Contact = { email?: string; phone?: string; name?: string };

export type Location = {
  name?: string;
  address?: string;
  city?: string;
  region?: string;
  country?: string;
  geo?: { lat: number; lon: number };
  timezone?: string;
};

export type Product = {
  id: string;
  kind: ProductKind;
  title?: string;
  description?: string;
  location?: Location;
  media?: { url: string; type?: string; caption?: string }[];
  attributes?: Record<string, unknown>;
};

export type PolicyTerm = {
  effective_from?: string;
  effective_to?: string;
  penalty?:
    | { kind: "amount"; amount: Money }
    | { kind: "percent"; percent: number }
    | { kind: "nights"; nights: number }
    | { kind: "fare_component"; component_code: string };
  refundable?: boolean;
  change_allowed?: boolean;
};

export type Policy = { type: string; terms: PolicyTerm[]; notes?: string };

export type TravelWindow =
  | { kind: "stay"; check_in: string; check_out: string }
  | { kind: "segment"; departure_at: string; arrival_at?: string; from?: Location; to?: Location }
  | { kind: "timeslot"; starts_at: string; ends_at?: string; location?: Location };

export type Price = {
  total: Money;
  base?: Money;
  taxes?: Money;
  fees?: Money;
  refundable?: "refundable" | "non_refundable" | "partially_refundable" | "unknown";
  deposit?: Money;
  pay_at_destination?: boolean;
};

export type Offer = {
  id: string;
  product_id: string;
  validity?: { starts_at?: string; ends_at?: string };
  travel_window?: TravelWindow;
  party?: TravelerProfile[];
  allocation?:
    | { kind: "accommodation"; rooms: { room_index: number; traveler_refs: string[] }[] }
    | { kind: "other"; payload?: Record<string, unknown> };
  price: Price;
  availability: {
    status: "available" | "on_request" | "sold_out" | "unknown";
    quantity_remaining?: number;
    hold_supported?: boolean;
    instant_confirmation?: boolean;
  };
  included?: { code: string; description?: string }[];
  requirements?: { code: string; level?: string; notes?: string }[];
  rules?: { code: string; value?: unknown; notes?: string | null }[];
  policies?: Policy[];
  terms_url?: string;
  /** Datos propios de la vertical (vuelos: attributes.flight con equipaje, condiciones y emisión). */
  attributes?: Record<string, unknown>;
};

export type DestinationSummary = {
  id: string;
  name: string;
  label: string;
  kind: "country" | "province" | "locality" | "zone" | "region";
  country_code?: string;
  parent_id?: string;
  hotel_count: number;
  latitude?: number;
  longitude?: number;
};

export type DestinationResolution = {
  status: "resolved" | "too_broad" | "ambiguous" | "no_hotels" | "not_recognized";
  input: string;
  searched_by: string;
  message: string;
  destination?: DestinationSummary;
  subdestinations?: DestinationSummary[];
  candidates?: DestinationSummary[];
};

export type SearchResponse = {
  results: { product: Product; offers?: Offer[] }[];
  pagination: {
    page: number;
    page_size: number;
    total_products: number;
    total_pages: number;
    has_more: boolean;
    cursor?: string | null;
  };
  destination?: DestinationResolution;
  filter_report?: {
    mode?: string;
    features?: string[];
    unrecognized?: string[];
    hotels?: {
      candidates?: number;
      kept?: number;
      excluded_not_declared?: number;
      excluded_stars?: number;
      excluded_no_data?: number;
      unconfirmed?: number;
    } | null;
  } | null;
};

export type PaymentRequest = {
  id: string;
  scheme: string;
  amount?: Money;
  purpose?: string;
  requires_user_action?: boolean;
  expires_at?: string;
  payload?: { provider?: string; url?: string; link_id?: string; status?: string; [k: string]: unknown };
};

export type OrderStatus =
  | "draft"
  | "held"
  | "confirmed"
  | "cancelled"
  | "failed"
  | "pending_supplier"
  | "pending_payment"
  | "released";

export type Order = {
  id: string;
  status: OrderStatus;
  items: { id: string; offer_id: string; price_at_purchase: Price }[];
  total_price: Price;
  traveler_data?: TravelerProfile[];
  contact?: Contact;
  payment_requests?: PaymentRequest[];
  documents?: { type: string; locator?: string; url?: string; raw?: Record<string, unknown> }[];
  created_at: string;
  updated_at: string;
};

export type Capabilities = {
  supported_kinds: ProductKind[];
  operations: Record<string, boolean>;
  payments: { supported_schemes: string[]; supported_currencies?: string[] };
};

export type FeatureInfo = { id: string; name: string; scope: string; group: string; parent?: string };

export type ProtocolError = {
  code: string;
  category: string;
  message: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
};

/** Lo que el portal entiende por "pasajeros": habitaciones con adultos y edades de menores. */
export type Room = { adults: number; children: number[] };

/** Un hotel en el buscador único (por nombre). */
export type HotelSuggestion = {
  id: string; // ID de producto de Tuki
  name: string;
  city?: string;
  label?: string;
  stars?: number;
  destination_id?: string;
  photo?: string;
  source: "protocol" | "seen";
};

export type Suggestion =
  | ({ type: "destination" } & DestinationSummary)
  | ({ type: "hotel" } & HotelSuggestion);
