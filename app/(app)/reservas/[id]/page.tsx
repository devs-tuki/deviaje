import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AfterSales } from "@/components/bookings/AfterSales";
import { PaymentBox } from "@/components/bookings/PaymentBox";
import { StatusPill } from "@/components/bookings/StatusPill";
import { VoucherBox } from "@/components/bookings/VoucherBox";
import { isAdmin, requireSeller } from "@/lib/auth";
import { changeCharges, listChanges } from "@/lib/after-sales";
import { getBooking, refreshBooking } from "@/lib/bookings";
import { dayLabel, flightInfoOf, flightStatus } from "@/lib/flights";
import { dateTime, KIND_LABEL, longDate, money, nights, plural, stamp } from "@/lib/format";
import type { ProductKind } from "@/lib/types";
import { voucherReady, voucherUrl } from "@/lib/voucher";

export const metadata: Metadata = { title: "Reserva" };
export const dynamic = "force-dynamic";

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ nueva?: string }>;
}) {
  const seller = await requireSeller();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const found = await getBooking(id, isAdmin(seller) ? null : seller.id);
  if (!found) notFound();
  const b = await refreshBooking(found);
  const changes = await listChanges(b.id).catch(() => []);
  const total = money({ amount: b.total_amount, currency: b.currency });
  const travelers = b.order_json.traveler_data ?? [];
  const isNew = sp.nueva === "1";
  const pending = b.status === "pending_supplier";
  const isFlight = b.kind === "flight";
  const flight = isFlight ? flightInfoOf(b.order_json) : null;
  const fs = isFlight ? flightStatus(b.order_json, flight) : null;
  const locator = isFlight ? (flight?.booking_references?.find((r) => r.kind === "airline") ?? flight?.booking_references?.[0])?.locator : null;
  const tickets = new Map((flight?.tickets ?? []).map((t) => [t.traveler_ref, t.number]));

  return (
    <div className="mx-auto max-w-[1000px] px-4 sm:px-6 py-8">
      <Link href="/reservas" className="inline-flex items-center gap-1 font-semibold text-muted hover:text-ink mb-4">
        <span aria-hidden>‹</span> Mis reservas
      </Link>

      {isNew && isFlight ? (
        <div className="mb-6 rounded-[var(--radius-md)] bg-monte text-white p-5 sm:p-6">
          <h1 className="text-[1.7rem] sm:text-[2rem] font-[800]">
            {b.status === "draft" ? "Reserva enviada para aprobar" : fs?.label}
          </h1>
          <p className="text-white/80 mt-1 max-w-[62ch]">{fs?.detail}</p>
        </div>
      ) : isNew ? (
        <div className="mb-6 rounded-[var(--radius-md)] bg-monte text-white p-5 sm:p-6">
          <h1 className="text-[1.7rem] sm:text-[2rem] font-[800]">{pending ? "Reserva enviada al proveedor" : "Reserva confirmada"}</h1>
          <p className="text-white/80 mt-1 max-w-[60ch]">
            {pending
              ? "El proveedor la confirma a mano. Mientras tanto ya podés mandarle el link de pago a tu cliente."
              : "Mandale el link de pago a tu cliente para completar la venta."}
          </p>
        </div>
      ) : (
        <h1 className="text-[1.8rem] font-[800] mb-6">{b.product_title}</h1>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px] items-start">
        <div className="space-y-6">
          <section className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[0.85rem] text-muted">{KIND_LABEL[b.kind as ProductKind] ?? b.kind}</div>
                <h2 className="text-[1.25rem] font-[800]">{b.product_title}</h2>
                {b.product_place ? <div className="text-muted">{b.product_place}</div> : null}
              </div>
              <StatusPill status={b.status} kind={b.kind} order={b.order_json} />
            </div>
            <dl className="mt-4 grid sm:grid-cols-2 gap-x-6 gap-y-3">
              {b.option_name ? <Item label={b.kind === "accommodation" ? "Habitación" : "Opción"} value={b.option_name} /> : null}
              {b.starts_at ? (
                <Item label="Salida" value={dateTime(b.starts_at)} />
              ) : b.start_date ? (
                <Item
                  label="Fechas"
                  value={`${longDate(b.start_date)} al ${longDate(b.end_date ?? "")}${
                    b.kind === "accommodation" ? ` (${plural(nights(b.start_date, b.end_date ?? ""), "noche", "noches")})` : ""
                  }`}
                />
              ) : null}
              <Item label="Pasajeros" value={plural(b.pax, "pasajero", "pasajeros")} />
              <Item label="Total" value={total} />
              {isFlight ? (
                <Item label="Código de la aerolínea" value={locator ?? "Todavía no hay (se asigna al reservar)"} mono={!!locator} />
              ) : (
                <Item label="Código de reserva" value={b.locator ?? b.order_id} mono />
              )}
              {isFlight && flight?.ticketing_time_limit && b.status === "pending_supplier" ? (
                <Item
                  label={flight.time_limit_source === "estimated" ? "Emitir antes de (estimado)" : "Emitir antes de"}
                  value={dateTime(flight.ticketing_time_limit)}
                />
              ) : null}
              <Item label="Reservada" value={stamp(b.created_at)} />
            </dl>
          </section>

          {isFlight ? (
            <section className="card p-5">
              <h2 className="font-[800] text-[1.1rem] mb-1">Estado</h2>
              <p className="text-muted">{fs?.detail}</p>
              {flight?.itinerary?.legs?.length ? (
                <>
                  <h2 className="font-[800] text-[1.1rem] mt-5 mb-2">Vuelos</h2>
                  <ul className="space-y-2">
                    {flight.itinerary.legs.map((l, i) => (
                      <li key={i} className="grid grid-cols-[110px_1fr] gap-3">
                        <span className="font-bold first-letter:uppercase">{dayLabel(l.departure_local)}</span>
                        <span className="num">
                          {l.departure_local.slice(11, 16)} {l.origin} → {l.arrival_local.slice(11, 16)} {l.destination}
                          <span className="text-muted"> · {l.flights.join(" + ")}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </section>
          ) : null}

          <section className="card p-5">
            <h2 className="font-[800] text-[1.1rem] mb-3">Pasajeros</h2>
            <ul className="space-y-1">
              {travelers.map((t, i) => (
                <li key={t.ref ?? i} className="flex justify-between gap-3">
                  <span className="font-semibold">
                    {t.name?.given} {t.name?.family}
                  </span>
                  <span className="text-muted text-[0.9rem]">
                    {[tickets.get(t.ref) ? `Pasaje ${tickets.get(t.ref)}` : "", t.documents?.[0]?.number ? `Doc. ${t.documents[0].number}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                    {typeof t.age_years === "number" && t.age_years < 18 ? ` ${t.age_years} años` : ""}
                  </span>
                </li>
              ))}
            </ul>
            <h2 className="font-[800] text-[1.1rem] mt-5 mb-2">Contacto del cliente</h2>
            <p>{b.client_name}</p>
            <p className="text-muted">
              {b.client_email}
              {b.client_phone ? `, ${b.client_phone}` : ""}
            </p>
          </section>

          {b.conditions?.length ? (
            <section className="card p-5">
              <h2 className="font-[800] text-[1.1rem] mb-2">{isFlight ? "Condiciones de la tarifa" : "Condiciones de cancelación"}</h2>
              <ul className="text-muted space-y-0.5">
                {b.conditions.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {b.status !== "released" && b.status !== "failed" ? (
            <AfterSales
              closed={b.status === "cancelled"}
              paid={b.payment_status === "completed" || b.payment_status === "paid"}
              bookingId={b.id}
              kind={b.kind}
              itemId={b.order_json.items?.[0]?.id ?? null}
              startDate={b.start_date ?? (b.starts_at ? b.starts_at.slice(0, 10) : null)}
              endDate={b.end_date}
              holderGiven={travelers[0]?.name?.given ?? ""}
              holderFamily={travelers[0]?.name?.family ?? ""}
              clientEmail={b.client_email}
              clientPhone={b.client_phone}
              clientName={b.client_name}
              productTitle={b.product_title}
              charges={changeCharges(b.order_json)}
            />
          ) : null}

          {changes.length ? (
            <section className="card p-5">
              <h2 className="font-[800] text-[1.1rem] mb-2">Historial de cambios</h2>
              <ul className="space-y-1">
                {changes.map((c, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {c.summary}
                      {c.status !== "applied" ? <span className="text-muted"> (pendiente)</span> : null}
                    </span>
                    <span className="text-muted text-[0.9rem]">
                      {c.seller_name} · {stamp(c.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside className="lg:sticky lg:top-24 space-y-6">
          {isFlight ? (
            <VoucherBox
              bookingId={b.id}
              url={voucherUrl(b.id)}
              ready={voucherReady(b)}
              clientName={b.client_name}
              clientPhone={b.client_phone}
              clientEmail={b.client_email}
              route={b.product_title}
            />
          ) : null}
          <PaymentBox
            bookingId={b.id}
            url={b.payment_url}
            closed={["cancelled", "released", "failed"].includes(b.status)}
            status={b.payment_status}
            amount={total}
            clientName={b.client_name}
            clientPhone={b.client_phone}
            productTitle={b.product_title}
          />
        </aside>
      </div>
    </div>
  );
}

function Item({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-[0.85rem] text-muted">{label}</dt>
      <dd className={`font-semibold ${mono ? "num break-all" : ""}`}>{value}</dd>
    </div>
  );
}
