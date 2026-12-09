import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "./env";
import type { Order } from "./types";

/**
 * Cliente del backoffice del protocolo (§24 de tuki-protocol), con el usuario de la persona de la agencia.
 * deviajes no decide permisos: manda la sesión de esa persona y el backoffice controla rol y agencia en cada pedido.
 * La sesión vive solo en el servidor, cifrada en la base (operator_sessions). Nunca llega al navegador.
 */

const COOKIE = "tuki_session";

export class BackofficeError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: "El email o la contraseña no coinciden con un usuario de la agencia.",
  too_many_attempts: "Demasiados intentos. Esperá 15 minutos y probá de nuevo.",
  forbidden_role: "Tu usuario es de solo lectura: no puede aprobar ni emitir.",
  order_not_found: "No encontramos esa reserva en la agencia.",
  not_a_draft: "Esa reserva ya no está para aprobar (otra persona la resolvió). Actualizá la pantalla.",
  auth_not_configured: "El backoffice no tiene el ingreso configurado.",
  invalid_order_state: "Esa reserva ya no está en ese estado (otra persona la resolvió). Actualizá la pantalla.",
  price_changed: "El precio cambió en la aerolínea, así que no se reservó. El vendedor tiene que cotizar de nuevo.",
  sold_out: "Ya no quedan lugares en esa tarifa, así que no se reservó. El vendedor tiene que buscar de nuevo.",
  offer_expired: "La tarifa venció, así que no se reservó. El vendedor tiene que cotizar de nuevo.",
  duplicate_booking: "Ese pasajero ya tiene una reserva activa en un vuelo igual o parecido. No se reservó.",
  ticketing_window_too_short: "El vuelo sale muy pronto: no queda tiempo para emitir. No se reservó.",
  flight_writes_disabled: "Las reservas de vuelos están pausadas para la agencia.",
  flight_bookings_not_configured: "El servidor del protocolo no tiene vuelos activos.",
  tickets_required: "Cargá un número de pasaje por cada pasajero.",
};

function message(code: string, status: number): string {
  if (MESSAGES[code]) return MESSAGES[code];
  if (status === 401) return "Tu sesión de la agencia venció. Volvé a ingresar con tu usuario de la agencia.";
  if (status === 409) return MESSAGES.not_a_draft;
  if (status === 503) return "El backoffice no está disponible en este momento.";
  return "El backoffice no pudo hacerlo. Probá de nuevo en un momento.";
}

async function parse(res: Response): Promise<{ data: Record<string, unknown> | null; code: string }> {
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const detail = (data?.detail ?? data) as Record<string, unknown> | string | null;
  const code =
    typeof detail === "string" ? detail : typeof detail?.error === "string" ? (detail.error as string) : res.ok ? "" : `http_${res.status}`;
  return { data, code };
}

export type Seat = {
  user_id: number;
  email: string;
  role: "admin" | "agent" | "read_only";
  agency_id: number;
  agency_name?: string;
};

/** Valida email y contraseña contra el backoffice. Devuelve la sesión (24 h) y quién es. */
export async function loginSeat(email: string, password: string): Promise<{ token: string; seat: Seat; expiresAt: Date }> {
  const res = await fetch(`${env.backofficeApi}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const { data, code } = await parse(res);
  if (!res.ok || !data) throw new BackofficeError(res.status, code, message(code, res.status));
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(`${COOKIE}=`));
  const token = cookie?.slice(COOKIE.length + 1).split(";")[0];
  if (!token) throw new BackofficeError(502, "no_session", "El backoffice no devolvió la sesión.");
  return { token, seat: data as unknown as Seat, expiresAt: new Date(Date.now() + 23.5 * 3600 * 1000) };
}

export async function backoffice<T>(token: string, method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${env.backofficeApi}${path}`, {
    method,
    headers: { Cookie: `${COOKIE}=${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
  const { data, code } = await parse(res);
  if (!res.ok) throw new BackofficeError(res.status, code, message(code, res.status));
  return data as T;
}

export async function logoutSeat(token: string): Promise<void> {
  await fetch(`${env.backofficeApi}/auth/logout`, {
    method: "POST",
    headers: { Cookie: `${COOKIE}=${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}

// --- Vuelos de la agencia (§44.8) ---

export type BackofficeOrders = { orders: Order[]; summaries: Record<string, unknown>; notes: Record<string, unknown> };

export function listAgencyOrders(token: string, limit = 300) {
  return backoffice<BackofficeOrders>(token, "GET", `/orders?limit=${limit}`);
}

const ORDER_ID = /^[A-Za-z0-9:_-]{1,120}$/;

function orderPath(orderId: string, action: string) {
  if (!ORDER_ID.test(orderId)) throw new BackofficeError(400, "bad_order_id", "Reserva inválida.");
  return `/orders/${encodeURIComponent(orderId)}/${action}`;
}

export function approveFlight(token: string, orderId: string) {
  return backoffice<{ order: Order }>(token, "POST", orderPath(orderId, "approve"), {});
}

export function rejectFlight(token: string, orderId: string, reason?: string) {
  return backoffice<{ order: Order }>(token, "POST", orderPath(orderId, "reject"), reason ? { reason } : {});
}

export type IssuerAction = "ticketed" | "cancelled" | "expired" | "problem";

export function issuerAction(
  token: string,
  orderId: string,
  action: IssuerAction,
  tickets: { traveler_ref: string; number: string }[],
  note?: string,
) {
  return backoffice<{ order: Order }>(token, "POST", orderPath(orderId, "issuer-action"), {
    action,
    ...(tickets.length ? { tickets } : {}),
    ...(note ? { note } : {}),
  });
}

// --- La sesión del backoffice se guarda cifrada (AES-256-GCM, clave derivada de SESSION_SECRET) ---

function key(): Buffer {
  return createHash("sha256").update(`deviajes:backoffice:${env.sessionSecret}`).digest();
}

export function seal(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64url")).join(".");
}

export function unseal(sealed: string): string | null {
  try {
    const [iv, tag, enc] = sealed.split(".").map((p) => Buffer.from(p, "base64url"));
    const d = createDecipheriv("aes-256-gcm", key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
