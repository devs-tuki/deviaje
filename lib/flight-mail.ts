import "server-only";
import type { Booking } from "./bookings";
import { env } from "./env";
import { dayLabel, flightInfoOf, flightStatus } from "./flights";
import { dateTime, money } from "./format";
import { sendMail, simpleMail } from "./mail";
import type { Order } from "./types";
import { voucherUrl } from "./voucher";

/** Avisos de vuelos: a la agencia (aprobar, emitir, vencimientos) y al vendedor (qué pasó con su reserva). */

function legLines(order: Order): string[] {
  const legs = flightInfoOf(order)?.itinerary?.legs ?? [];
  return legs.map(
    (l) =>
      `${dayLabel(l.departure_local)}: ${l.departure_local.slice(11, 16)} ${l.origin} → ${l.arrival_local.slice(11, 16)} ${l.destination} (${l.flights.join(" + ")})`,
  );
}

function total(order: Order) {
  return money(order.total_price.total);
}

export async function notifyAgencyNewFlight(b: Booking, seller: { first_name: string; last_name: string; company: string | null }) {
  const to = env.agencyNotifyEmails;
  if (!to.length) return;
  const who = `${seller.first_name} ${seller.last_name}`.trim() + (seller.company ? ` (${seller.company})` : "");
  const { html, text } = simpleMail({
    title: `Vuelo para aprobar: ${b.product_title}`,
    lines: [
      `Vendedor: ${who}`,
      `Cliente: ${b.client_name}, ${b.pax} ${b.pax === 1 ? "pasajero" : "pasajeros"}`,
      ...legLines(b.order_json),
      `Tarifa: ${b.option_name ?? "-"}. Total ${total(b.order_json)}.`,
      "Todavía no se reservó nada en la aerolínea: se reserva cuando la aprobás.",
    ],
    button: { label: "Aprobar o rechazar", url: `${env.appUrl}/gestion` },
  });
  await sendMail({ to, subject: `Vuelo para aprobar: ${b.product_title}`, html, text, key: `flight-new:${b.order_id}` });
}

/** Al vendedor, cuando la agencia resuelve: reservado, rechazado, emitido, vencido, problema. */
export async function notifySellerFlight(b: Booking, order: Order, sellerEmail: string) {
  const info = flightInfoOf(order);
  const st = flightStatus(order, info);
  const locator = (info?.booking_references?.find((r) => r.kind === "airline") ?? info?.booking_references?.[0])?.locator;
  const lines = [
    st.detail,
    ...legLines(order),
    locator ? `Código de la aerolínea: ${locator}` : "",
    info?.ticketing_time_limit && order.status === "pending_supplier" ? `Se tiene que emitir antes de: ${dateTime(info.ticketing_time_limit)}` : "",
    (info?.tickets ?? []).length ? `Pasajes: ${(info?.tickets ?? []).map((t) => t.number).join(", ")}` : "",
  ];
  const issued = order.status === "confirmed";
  const { html, text } = simpleMail({
    title: `${st.label}: ${b.product_title}`,
    lines: [
      `Cliente: ${b.client_name}`,
      ...lines,
      issued ? `Voucher para el pasajero (mandáselo por WhatsApp o mail): ${voucherUrl(b.id)}` : "",
    ],
    button: { label: "Ver la reserva", url: `${env.appUrl}/reservas/${b.id}` },
  });
  const key = `flight-${order.status}-${info?.ticketing_status ?? ""}:${b.order_id}`;
  await sendMail({ to: [sellerEmail], subject: `${st.label}: ${b.product_title}`, html, text, key });
}

/** Resumen diario a la agencia: reservas de vuelos sin resolver, las que vencen primero arriba. */
export async function sendAgencyDigest(open: Booking[]) {
  const to = env.agencyNotifyEmails;
  if (!to.length || !open.length) return false;
  const toApprove = open.filter((b) => b.status === "draft");
  const toIssue = open
    .filter((b) => b.status === "pending_supplier")
    .sort((a, c) => (flightInfoOf(a.order_json)?.ticketing_time_limit ?? "9").localeCompare(flightInfoOf(c.order_json)?.ticketing_time_limit ?? "9"));
  const soon = toIssue.filter((b) => {
    const tl = flightInfoOf(b.order_json)?.ticketing_time_limit;
    return tl && new Date(tl).getTime() - Date.now() < 24 * 3600 * 1000;
  });
  const lines = [
    toApprove.length ? `Para aprobar (${toApprove.length}):` : "",
    ...toApprove.map((b) => `• ${b.product_title}, ${b.client_name}, ${total(b.order_json)}`),
    toIssue.length ? `Para emitir (${toIssue.length}):` : "",
    ...toIssue.map((b) => {
      const tl = flightInfoOf(b.order_json)?.ticketing_time_limit;
      return `• ${b.product_title}, ${b.client_name}${tl ? `, emitir antes de ${dateTime(tl)}` : ""}`;
    }),
    soon.length ? `Ojo: ${soon.length} ${soon.length === 1 ? "vence" : "vencen"} en menos de 24 horas. Si no se emiten, la aerolínea las cancela.` : "",
  ];
  const subject = soon.length
    ? `Vuelos por vencer: ${soon.length} sin emitir`
    : `Vuelos pendientes: ${toApprove.length} para aprobar, ${toIssue.length} para emitir`;
  const { html, text } = simpleMail({ title: subject, lines, button: { label: "Abrir Gestión", url: `${env.appUrl}/gestion` } });
  const day = new Date().toISOString().slice(0, 10);
  return sendMail({ to, subject, html, text, key: `flight-digest:${day}` });
}
