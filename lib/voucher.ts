import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { airportByCode } from "./airports";
import type { Booking } from "./bookings";
import { getBooking, refreshBooking } from "./bookings";
import { one } from "./db";
import { env } from "./env";
import { BUY_BAG_LATER, bagLines, CABIN_LABEL, dayLabel, flightInfoOf, needsBagNote, type Cabin, type FlightOrderLeg } from "./flights";
import { sendMail, simpleMail } from "./mail";

/**
 * Voucher de vuelo para el pasajero. Se abre con un link que no pide usuario (el vendedor lo manda
 * por WhatsApp o mail), firmado con SESSION_SECRET: nadie puede adivinar el de otra reserva.
 * Solo existe cuando los pasajes están emitidos: antes no sirve para viajar.
 */

const sign = (id: string) => createHmac("sha256", `deviajes:voucher:${env.sessionSecret}`).update(id).digest("base64url").slice(0, 32);

export function voucherToken(bookingId: string): string {
  return `${bookingId}.${sign(bookingId)}`;
}

export function voucherUrl(bookingId: string): string {
  return `${env.appUrl}/voucher/${voucherToken(bookingId)}`;
}

function bookingIdOf(token: string): string | null {
  const [id, mac] = token.split(".");
  if (!id || !mac || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const want = Buffer.from(sign(id));
  const got = Buffer.from(mac);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

export function voucherReady(b: Pick<Booking, "kind" | "status">): boolean {
  return b.kind === "flight" && b.status === "confirmed";
}

export type VoucherSegment = {
  flight: string;
  operatedBy: string | null;
  day: string;
  departs: string;
  arrives: string;
  nextDay: boolean;
  from: { iata: string; city: string; airport: string; terminal: string | null };
  to: { iata: string; city: string; airport: string; terminal: string | null };
  cabin: string | null;
};

export type VoucherLeg = { title: string; day: string; segments: VoucherSegment[]; connections: string[]; bags: string[] };

export type Voucher = {
  status: "ready" | "not_issued" | "cancelled";
  route: string;
  tripType: string;
  locator: string | null;
  fareFamily: string | null;
  passengers: { name: string; ticket: string | null; document: string | null }[];
  legs: VoucherLeg[];
  notes: string[];
  agent: { name: string; company: string | null; email: string; phone: string };
  issuedAt: string;
};

function place(iata: string, terminal?: string | null) {
  const a = airportByCode(iata);
  return { iata, city: a?.city ?? iata, airport: a?.name ?? iata, terminal: terminal || null };
}

function minutesBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}:00Z`) - Date.parse(`${a}:00Z`)) / 60000);
}

function legOf(l: FlightOrderLeg, i: number, total: number): VoucherLeg {
  const segs = l.segments?.length
    ? l.segments
    : [{ flight: l.flights.join(" + "), origin: l.origin, destination: l.destination, departure_local: l.departure_local, arrival_local: l.arrival_local }];
  const segments: VoucherSegment[] = segs.map((s) => {
    const operating = "operating_carrier" in s ? s.operating_carrier : null;
    const cabin = "cabin" in s ? (s.cabin as Cabin | null | undefined) : null;
    return {
      flight: s.flight,
      operatedBy: operating && !s.flight.startsWith(`${operating} `) ? operating : null,
      day: dayLabel(s.departure_local),
      departs: s.departure_local.slice(11, 16),
      arrives: s.arrival_local.slice(11, 16),
      nextDay: s.arrival_local.slice(0, 10) > s.departure_local.slice(0, 10),
      from: place(s.origin, "origin_terminal" in s ? s.origin_terminal : null),
      to: place(s.destination, "destination_terminal" in s ? s.destination_terminal : null),
      cabin: cabin && cabin in CABIN_LABEL ? CABIN_LABEL[cabin] : null,
    };
  });
  const connections = segs.slice(1).map((s, j) => {
    const prev = segs[j];
    const mins = minutesBetween(prev.arrival_local, s.departure_local);
    const h = Math.floor(mins / 60);
    const wait = mins > 0 ? ` (${h ? `${h} h ` : ""}${mins % 60} min)` : "";
    const airportChange = prev.destination !== s.origin ? `: llegás a ${prev.destination} y salís de ${s.origin}, hay que cambiar de aeropuerto` : "";
    return `Escala en ${place(s.origin).city}${wait}${airportChange}.`;
  });
  const title = total === 2 ? (i === 0 ? "Ida" : "Vuelta") : total === 1 ? "Vuelo" : `Tramo ${i + 1}`;
  return { title, day: dayLabel(l.departure_local), segments, connections, bags: l.baggage ? bagLines(l.baggage) : [] };
}

async function sellerOf(id: string) {
  return one<{ first_name: string; last_name: string; company: string | null; email: string; phone: string }>(
    "SELECT first_name, last_name, company, email, phone FROM sellers WHERE id = $1",
    [id],
  );
}

export async function buildVoucher(b: Booking): Promise<Voucher> {
  const info = flightInfoOf(b.order_json);
  const legs = info?.itinerary?.legs ?? [];
  const tickets = new Map((info?.tickets ?? []).map((t) => [t.traveler_ref, t.number]));
  const locator = (info?.booking_references?.find((r) => r.kind === "airline") ?? info?.booking_references?.[0])?.locator ?? null;
  const seller = await sellerOf(b.seller_id);
  const international = legs.some((l) => [l.origin, l.destination].some((c) => (airportByCode(c)?.country ?? "AR") !== "AR"));
  const noBag = legs.some((l) => l.baggage && needsBagNote(l.baggage.checked));
  const first = legs[0];
  const route = first ? `${place(first.origin).city} → ${place(first.destination).city}` : b.product_title;
  return {
    status: voucherReady(b) ? "ready" : ["cancelled", "released", "failed"].includes(b.status) ? "cancelled" : "not_issued",
    route,
    tripType: legs.length === 2 ? "Ida y vuelta" : legs.length === 1 ? "Solo ida" : "Varios tramos",
    locator,
    fareFamily: info?.itinerary?.fare_family ?? b.option_name,
    passengers: (b.order_json.traveler_data ?? []).map((t) => ({
      name: `${t.name?.given ?? ""} ${t.name?.family ?? ""}`.trim(),
      ticket: (t.ref && tickets.get(t.ref)) || null,
      document: t.documents?.[0]?.number ?? null,
    })),
    legs: legs.map((l, i) => legOf(l, i, legs.length)),
    notes: [
      `Hacé el check-in online en la web o la app de la aerolínea con el código de reserva${locator ? ` ${locator}` : ""} (suele abrir 24 a 48 h antes).`,
      international
        ? "Presentate en el aeropuerto 3 horas antes de la salida."
        : "Presentate en el aeropuerto 2 horas antes de la salida.",
      ...(noBag ? [BUY_BAG_LATER] : []),
      international
        ? "Llevá el pasaporte (o el documento que pida el país) vigente, y revisá visas y vacunas."
        : "Llevá el DNI vigente: es el documento con el que se viaja.",
      "Los nombres del pasaje tienen que coincidir con el documento.",
      "Ante cambios o problemas con el vuelo, avisanos enseguida con el código de reserva.",
    ],
    agent: {
      name: seller ? `${seller.first_name} ${seller.last_name}`.trim() : "",
      company: seller?.company ?? null,
      email: seller?.email ?? "",
      phone: seller?.phone ?? "",
    },
    issuedAt: b.updated_at,
  };
}

/** El voucher detrás de un link firmado, con el estado al día. null si el link no es válido. */
export async function voucherFromToken(token: string): Promise<Voucher | null> {
  const id = bookingIdOf(token);
  if (!id) return null;
  const found = await getBooking(id, null);
  if (!found || found.kind !== "flight") return null;
  return buildVoucher(await refreshBooking(found));
}

/** Manda el voucher al mail del cliente. Devuelve por qué no se pudo, si no se pudo. */
export async function mailVoucher(b: Booking, to: string): Promise<{ ok: true } | { error: string }> {
  if (!voucherReady(b)) return { error: "El voucher se habilita cuando los pasajes están emitidos." };
  const v = await buildVoucher(b);
  const first = b.client_name.split(" ")[0];
  const { html, text } = simpleMail({
    title: `Tu vuelo ${v.route}`,
    lines: [
      `Hola ${first}, tus pasajes están emitidos. En el voucher tenés los vuelos, el equipaje y lo que tenés que saber para viajar.`,
      v.locator ? `Código de reserva: ${v.locator}` : "",
      ...v.legs.map((l) => `${l.title}, ${l.day}: ${l.segments.map((s) => `${s.departs} ${s.from.iata} → ${s.arrives} ${s.to.iata} (${s.flight})`).join(", ")}`),
    ],
    button: { label: "Ver el voucher", url: voucherUrl(b.id) },
    footer: v.agent.name
      ? `Te atiende ${v.agent.name}${v.agent.company ? ` (${v.agent.company})` : ""}: ${v.agent.email}${v.agent.phone ? `, ${v.agent.phone}` : ""}.`
      : undefined,
  });
  const sent = await sendMail({ to: [to], subject: `Tu vuelo ${v.route}: voucher`, html, text });
  return sent ? { ok: true } : { error: "No se pudo mandar el mail (el envío de mails todavía no está configurado o falló). Mandalo por WhatsApp." };
}
