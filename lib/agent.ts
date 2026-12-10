import "server-only";
import type { Seller } from "./auth";
import { query } from "./db";
import { env } from "./env";
import { PRINCIPAL_HEADER, principalHeader, sellerPrincipal } from "./principal";

/**
 * Agentuki dentro del portal. Usa los endpoints públicos del widget web del protocolo
 * (misma agencia, mismo agente, misma base de conocimiento y mismos productos),
 * pero desde el servidor: así cada vendedor tiene su propia conversación y el operador
 * ve quién escribe cuando el agente deriva.
 */

export type AgentMessage = { role: "user" | "assistant"; text: string; images?: string[]; at?: string };

export class AgentError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
  }
}

/**
 * El agente de la agencia está escrito para viajeros. En el portal habla con vendedores: cada mensaje
 * viaja con esta indicación al principio (no se muestra en el chat). Cuando el protocolo permita un estilo
 * por canal, esto pasa a la configuración del agente y se saca de acá.
 */
const SELLER_TAG_START = "[Contexto deviajes:";
const SELLER_TAG = `${SELLER_TAG_START} te escribe un vendedor de una agencia de viajes, no el viajero. Respondé como colega: directo, sin saludos largos. Cuando haya opciones, comparalas en una lista corta con precio total y por noche, régimen (qué incluye), condiciones de cancelación con fechas, si se paga en destino y diferencias clave. Los precios son costo del proveedor, sin margen de la agencia. Si un dato no está informado (por ejemplo un régimen con código del proveedor), decilo en vez de suponerlo.]`;
export const MAX_SELLER_TEXT = 2000 - SELLER_TAG.length - 2;

function stripTag(text: string): string {
  if (!text.startsWith(SELLER_TAG_START)) return text;
  const end = text.indexOf("]\n");
  return end >= 0 ? text.slice(end + 2) : text;
}

export function agentEnabled(): boolean {
  return Boolean(env.widgetApi && env.widgetKey);
}

/** Id de visitante estable por vendedor (el widget acepta 16 a 64 caracteres [A-Za-z0-9_-]). */
export function visitorId(seller: Pick<Seller, "id">): string {
  return `dv_${seller.id.replace(/-/g, "")}`;
}

const MESSAGES: Record<string, string> = {
  widget_not_found: "Agentuki no está configurado para este portal.",
  widget_disabled: "Agentuki está apagado en este momento.",
  origin_not_allowed: "Agentuki no tiene habilitado este portal. Avisale al administrador.",
  too_many_messages: "Mandaste muchos mensajes seguidos. Esperá un minuto.",
  daily_limit_reached: "Agentuki llegó al límite de mensajes de hoy. Probá mañana o seguí con la búsqueda.",
  agency_limit_reached: "Agentuki llegó al límite de uso del mes. Avisale al administrador.",
  invalid_text: "El mensaje tiene que tener entre 1 y 2000 caracteres.",
  agent_turn_failed: "Agentuki no pudo responder esta vez. Probá de nuevo.",
  agent_service_unavailable: "Agentuki no está disponible en este momento.",
};

async function widget<T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  timeoutMs = 58_000,
  extraHeaders: Record<string, string> = {},
): Promise<T> {
  if (!agentEnabled()) throw new AgentError(503, "Agentuki no está configurado para este portal.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${env.widgetApi}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Origin: env.widgetOrigin, ...extraHeaders },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const code = typeof data.error === "string" ? data.error : `http_${res.status}`;
      console.error("agent.error", { path, status: res.status, code });
      throw new AgentError(res.status, MESSAGES[code] ?? "Agentuki no pudo responder. Probá de nuevo.");
    }
    return data as T;
  } catch (e) {
    if (e instanceof AgentError) throw e;
    const aborted = e instanceof Error && e.name === "AbortError";
    throw new AgentError(504, aborted ? "Agentuki tardó demasiado. Probá de nuevo." : "No pudimos hablar con Agentuki.");
  } finally {
    clearTimeout(timer);
  }
}

export async function agentConfig() {
  const key = encodeURIComponent(env.widgetKey);
  const raw = await widget<{
    assistant_name?: string;
    welcome_message?: string | null;
    suggested_questions?: string[];
    avatar_url?: string | null;
  }>("GET", `/v1/config?key=${key}`, undefined, 10_000);
  return {
    name: raw.assistant_name || "Agentuki",
    welcome: raw.welcome_message || null,
    suggestions: raw.suggested_questions ?? [],
    avatar: raw.avatar_url || null,
  };
}

export async function agentHistory(seller: Seller): Promise<{ messages: AgentMessage[]; handed_off: boolean }> {
  const params = new URLSearchParams({ key: env.widgetKey, visitor_id: visitorId(seller) });
  const raw = await widget<{ messages?: Record<string, unknown>[]; handed_off?: boolean }>(
    "GET",
    `/v1/history?${params}`,
    undefined,
    15_000,
  );
  return { messages: (raw.messages ?? []).map(normalizeMessage).filter((m) => m.text || m.images?.length), handed_off: !!raw.handed_off };
}

function normalizeMessage(m: Record<string, unknown>): AgentMessage {
  const role = m.role === "user" || m.role === "visitor" ? "user" : "assistant";
  const raw = typeof m.text === "string" ? m.text : typeof m.content === "string" ? m.content : "";
  const text = role === "user" ? stripTag(raw) : raw;
  const images = imageUrls(m.images);
  const at = typeof m.created_at === "string" ? m.created_at : typeof m.at === "string" ? m.at : undefined;
  return { role, text, images, at };
}

function imageUrls(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const urls = raw
    .map((i) => (typeof i === "string" ? i : i && typeof i === "object" && "url" in i ? String((i as { url: unknown }).url) : ""))
    .filter((u) => /^https?:\/\//.test(u));
  return urls.length ? urls : undefined;
}

/** La primera vez que un vendedor le escribe, se deja su contacto para que el operador sepa quién es. */
async function ensureContact(seller: Seller) {
  if (seller.agent_contact_sent) return;
  try {
    await widget("POST", "/v1/contact", {
      key: env.widgetKey,
      visitor_id: visitorId(seller),
      name: `${seller.first_name} ${seller.last_name} (vendedor${seller.company ? `, ${seller.company}` : ""})`,
      email: seller.email,
      phone: seller.phone,
    });
    await query("UPDATE sellers SET agent_contact_sent = true WHERE id = $1", [seller.id]);
  } catch (e) {
    console.error("agent.contact_failed", e);
  }
}

export async function agentSend(seller: Seller, text: string) {
  await ensureContact(seller);
  const res = await widget<{ reply?: string | null; images?: unknown; handed_off?: boolean }>("POST", "/v1/messages", {
    key: env.widgetKey,
    visitor_id: visitorId(seller),
    text: `${SELLER_TAG}\n${text}`,
  }, 58_000, {
    // El servidor del portal, con el token de la agencia, le dice al agente qué vendedor escribe:
    // así Agentuki solo ve y cambia las reservas de ese vendedor (§45 del protocolo).
    Authorization: `Bearer ${env.protocolToken}`,
    [PRINCIPAL_HEADER]: principalHeader(sellerPrincipal(seller)),
  });
  return { reply: res.reply ?? null, images: imageUrls(res.images) ?? [], handed_off: !!res.handed_off };
}
