/**
 * Lo que el portal necesita saber de cada tarifa y de cada hotel para filtrar y comparar.
 *
 * Régimen y cancelación gratis: el protocolo los va a devolver normalizados (segundo bloque de filtros,
 * decisiones D3 y D4 del 23-nov). Este módulo ya lee esos campos con los nombres más probables y,
 * mientras no lleguen, usa lo que hay: los códigos de régimen conocidos (Juniper: AD, MP, PC, TI…) y
 * la política de cancelación cuando el proveedor la manda tramo por tramo. Los códigos que no se pueden
 * traducir con seguridad (iOL manda números: "7", "11", "17") quedan como "sin informar", nunca adivinados.
 */
import type { Offer, Product } from "./types";

export type Board = "room_only" | "breakfast" | "half_board" | "full_board" | "all_inclusive";

export const BOARD_LABEL: Record<Board, string> = {
  room_only: "Solo alojamiento",
  breakfast: "Desayuno incluido",
  half_board: "Media pensión",
  full_board: "Pensión completa",
  all_inclusive: "Todo incluido",
};

export const BOARD_ORDER: Board[] = ["room_only", "breakfast", "half_board", "full_board", "all_inclusive"];

const BOARD_CODES: Record<string, Board> = {
  RO: "room_only",
  OB: "room_only",
  SA: "room_only",
  SC: "room_only",
  ROOM_ONLY: "room_only",
  BB: "breakfast",
  AD: "breakfast",
  CB: "breakfast",
  BREAKFAST: "breakfast",
  HB: "half_board",
  MP: "half_board",
  HALF_BOARD: "half_board",
  FB: "full_board",
  PC: "full_board",
  FULL_BOARD: "full_board",
  AI: "all_inclusive",
  TI: "all_inclusive",
  ALL_INCLUSIVE: "all_inclusive",
  SOFT_ALL_INCLUSIVE: "all_inclusive",
};

function ruleValue(offer: Pick<Offer, "rules">, codes: string[]): unknown {
  for (const c of codes) {
    const r = offer.rules?.find((x) => x.code === c);
    if (r && r.value !== undefined && r.value !== null && r.value !== "") return r.value;
  }
  return undefined;
}

export type BoardInfo = {
  board: Board | null;
  label: string | null;
  code: string | null;
  /** true: el protocolo informó el régimen como "sin confirmar" (meal_plan = unknown). */
  unconfirmed: boolean;
  soft?: boolean;
};

const MEAL_PLANS: Board[] = ["room_only", "breakfast", "half_board", "full_board", "all_inclusive"];

/**
 * Régimen de una tarifa.
 * Protocolo nuevo (26-nov): regla `meal_plan` con value normalizado y `notes` con el nombre en el idioma pedido.
 * `board_basis` es el código propio del proveedor y no se muestra como régimen.
 * Protocolo anterior: solo se traducen los códigos seguros de Juniper; el resto queda sin informar.
 */
export function boardOf(offer: Pick<Offer, "rules">): BoardInfo {
  const raw = ruleValue(offer, ["board_basis"]);
  const code = typeof raw === "string" ? raw : typeof raw === "number" ? String(raw) : null;
  const mp = offer.rules?.find((r) => r.code === "meal_plan");
  if (mp) {
    const v = typeof mp.value === "string" ? mp.value : "";
    const board = (MEAL_PLANS as string[]).includes(v) ? (v as Board) : null;
    const note = typeof mp.notes === "string" && mp.notes.trim() ? mp.notes.trim() : null;
    return {
      board,
      label: board ? note ?? BOARD_LABEL[board] : null,
      code,
      unconfirmed: !board,
    };
  }
  const norm = ruleValue(offer, ["board_type", "board", "board_normalized"]);
  const normStr =
    typeof norm === "string" ? norm : norm && typeof norm === "object" && "code" in norm ? String((norm as { code: unknown }).code) : null;
  const pick = (v: string | null) => (v ? BOARD_CODES[v.toUpperCase().replace(/[\s-]+/g, "_")] : undefined);
  const board = pick(normStr) ?? pick(code) ?? null;
  const soft = !!(normStr && /soft/i.test(normStr));
  return { board, label: board ? BOARD_LABEL[board] + (soft ? " (soft)" : "") : null, code, unconfirmed: !board, soft };
}

/** Texto para el vendedor cuando el régimen no está confirmado. */
export function unconfirmedBoardText(b: BoardInfo): string {
  return b.code ? `Régimen sin confirmar (código del proveedor “${b.code}”)` : "Régimen sin confirmar";
}

export type CancelInfo = { free: boolean; until: string | null; nonRefundable: boolean; known: boolean };

/**
 * Cancelación gratis según D3: la tarifa devuelve el 100 % hasta una fecha que todavía no pasó.
 * Primero lo que diga el protocolo; si no, la política tramo por tramo.
 */
export function cancelOf(offer: Pick<Offer, "rules" | "policies" | "price">, now = Date.now()): CancelInfo {
  const nonRefundable =
    offer.price?.refundable === "non_refundable" || !!offer.rules?.some((r) => r.code === "non_refundable" && r.value);
  // Protocolo nuevo: `free_cancellation_until` aparece solo si la cancelación es gratis (D3). Si la tarifa ya trae
  // `meal_plan`, la respuesta es del protocolo nuevo y la ausencia de la regla significa "no es gratis".
  const isV2 = !!offer.rules?.some((r) => r.code === "meal_plan");
  const flag = ruleValue(offer, ["free_cancellation_until", "free_cancellation"]);
  if (typeof flag === "string" && !Number.isNaN(Date.parse(flag))) {
    return { free: Date.parse(flag) > now, until: flag, nonRefundable, known: true };
  }
  if (typeof flag === "boolean") return { free: flag, until: null, nonRefundable, known: true };
  if (flag && typeof flag === "object" && "until" in flag) {
    const u = String((flag as { until: unknown }).until);
    return { free: Date.parse(u) > now, until: u, nonRefundable, known: true };
  }
  const policy = offer.policies?.find((p) => p.type === "cancellation");
  if (isV2) return { free: false, until: null, nonRefundable, known: true };
  if (policy?.terms?.length) {
    const free = policy.terms.find((t) => {
      const zero =
        (t.penalty?.kind === "amount" && Number(t.penalty.amount.amount) === 0) ||
        (t.penalty?.kind === "percent" && t.penalty.percent === 0) ||
        (t.penalty == null && t.refundable === true);
      const until = t.effective_to ? Date.parse(t.effective_to) : NaN;
      return zero && Number.isFinite(until) && until > now;
    });
    if (free?.effective_to) return { free: true, until: free.effective_to, nonRefundable: false, known: true };
    return { free: false, until: null, nonRefundable, known: true };
  }
  if (nonRefundable) return { free: false, until: null, nonRefundable: true, known: true };
  return { free: false, until: null, nonRefundable: false, known: false };
}

/** Lo que incluye la tarifa, en palabras: régimen + lo que el proveedor liste en `included`. */
export function inclusionsOf(offer: Pick<Offer, "rules" | "included" | "price">): string[] {
  const out: string[] = [];
  const b = boardOf(offer);
  if (b.label) out.push(b.label);
  for (const i of offer.included ?? []) {
    const text = (i.description || i.code || "").trim();
    if (text && !out.some((o) => o.toLowerCase() === text.toLowerCase())) out.push(text);
  }
  return out;
}

/**
 * Características del catálogo de Tuki (IDs como PILETA, SPA) que el protocolo devuelva en el producto.
 * Hoy la búsqueda no las trae (plan v2 del protocolo, punto 2); cuando lleguen, los filtros cuentan solos.
 * null = el producto no trae ese dato (distinto de "no tiene ninguna").
 */
export function featureIdsOf(product: Pick<Product, "attributes">): string[] | null {
  const a = product.attributes ?? {};
  const fromList = (v: unknown): string[] | null => {
    if (!Array.isArray(v)) return null;
    return v
      .map((x) => (typeof x === "string" ? (/^[A-Z0-9_]+$/.test(x) ? x : null) : x && typeof x === "object" && "id" in x ? String((x as { id: unknown }).id) : null))
      .filter((x): x is string => !!x);
  };
  // Protocolo nuevo (26-nov): `catalog_features` = lo que la base de Tuki sabe del hotel, de todos sus proveedores.
  const ids = fromList(a.catalog_features) ?? fromList(a.feature_ids) ?? fromList(a.tuki_features);
  if (ids) return ids;
  // Sin datos de servicios: para filtrar cuenta como "no declara" (modo estricto, decisión del 21-nov).
  if (a.features_known === false) return [];
  return null;
}

/** false = ningún proveedor manda datos de servicios (mostrar "sin datos", nunca "sin servicios"). */
export function featuresKnownOf(product: Pick<Product, "attributes">): boolean | null {
  const v = product.attributes?.features_known;
  return typeof v === "boolean" ? v : null;
}

/** Servicios del catálogo de Tuki (nombres en el idioma pedido). */
export function catalogServiceNames(product: Pick<Product, "attributes">, catalog?: Map<string, string>): string[] {
  const a = product.attributes ?? {};
  for (const key of ["catalog_features", "tuki_features", "feature_ids"]) {
    const v = a[key];
    if (!Array.isArray(v)) continue;
    const names = v
      .map((x) => (x && typeof x === "object" && "name" in x ? String((x as { name: unknown }).name) : typeof x === "string" ? catalog?.get(x) ?? x : ""))
      .filter(Boolean);
    if (names.length) return [...new Set(names)];
  }
  return [];
}

/** Textos de servicios del proveedor, sin los técnicos que no le sirven al vendedor. */
export function providerServiceTexts(product: Pick<Product, "attributes">): string[] {
  const a = product.attributes ?? {};
  const names: string[] = [];
  if (Array.isArray(a.features)) {
    for (const x of a.features) {
      const t = typeof x === "string" ? x.trim() : x && typeof x === "object" && "name" in x ? String((x as { name: unknown }).name).trim() : "";
      if (t && !names.some((n) => n.toLowerCase() === t.toLowerCase())) names.push(t);
    }
  }
  return names.filter((n) => !/\(pies\)|\(feet\)|^distancia del alojamiento|^number of|^n[uú]mero de .* - 0$/i.test(n));
}

/** Compatibilidad: catálogo si lo hay, si no los textos del proveedor. */
export function serviceNamesOf(product: Pick<Product, "attributes">, catalog?: Map<string, string>): string[] {
  const c = catalogServiceNames(product, catalog);
  return c.length ? c : providerServiceTexts(product);
}

/** Texto plano de una descripción del proveedor (iOL manda HTML: <b>, <br>, <p>, entidades). */
export function plainText(raw: string): string {
  return raw
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\/?\s*(p|div|h[1-6])(\s[^>]*)?>/gi, "\n")
    .replace(/<\/\s*li\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function https(url: string): string {
  return url.replace(/^http:\/\//, "https://");
}
