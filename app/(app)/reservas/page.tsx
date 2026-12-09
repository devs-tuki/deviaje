import type { Metadata } from "next";
import Link from "next/link";
import { PaymentPill, StatusPill } from "@/components/bookings/StatusPill";
import { requireSeller } from "@/lib/auth";
import { listBookings } from "@/lib/bookings";
import { dateTime, KIND_LABEL, longDate, money, stamp } from "@/lib/format";
import type { ProductKind } from "@/lib/types";

export const metadata: Metadata = { title: "Mis reservas" };
export const dynamic = "force-dynamic";

export default async function BookingsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const seller = await requireSeller();
  const { q } = await searchParams;
  const bookings = await listBookings(seller.id, 200, q?.slice(0, 80));
  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-8">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
        <h1 className="text-[1.9rem] font-[800]">Mis reservas</h1>
        <form className="flex gap-2" role="search">
          <label className="sr-only" htmlFor="q">
            Buscar reserva
          </label>
          <input id="q" name="q" defaultValue={q ?? ""} placeholder="Cliente, hotel o código" className="field !min-h-[42px] w-[240px]" />
          <button className="btn btn-ghost btn-sm !min-h-[42px]">Buscar</button>
        </form>
      </div>
      {bookings.length === 0 && q ? (
        <div className="card p-6">
          <p className="font-bold">No hay reservas que coincidan con “{q}”.</p>
          <Link href="/reservas" className="btn btn-ghost btn-sm mt-4">
            Ver todas
          </Link>
        </div>
      ) : bookings.length === 0 ? (
        <div className="card p-6">
          <p className="font-bold">Todavía no hiciste reservas.</p>
          <p className="text-muted mt-1">Cuando reserves, acá vas a ver el estado de cada una y el link de pago para tu cliente.</p>
          <Link href="/buscar" className="btn btn-primary btn-sm mt-4">
            Buscar
          </Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {bookings.map((b) => (
            <li key={b.id}>
              <Link href={`/reservas/${b.id}`} className="card p-4 grid gap-2 sm:grid-cols-[1fr_auto] hover:border-monte">
                <div className="min-w-0">
                  <div className="font-[800] truncate">{b.product_title}</div>
                  <div className="text-[0.92rem] text-muted">
                    {KIND_LABEL[b.kind as ProductKind] ?? b.kind}:{" "}
                    {b.starts_at ? dateTime(b.starts_at) : `${longDate(b.start_date ?? "")}${b.end_date && b.end_date !== b.start_date ? ` al ${longDate(b.end_date)}` : ""}`}
                    , cliente {b.client_name}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <StatusPill status={b.status} kind={b.kind} order={b.order_json} />
                    <PaymentPill status={b.payment_status} />
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-[1.2rem] font-[800] num">{money({ amount: b.total_amount, currency: b.currency })}</div>
                  <div className="hint num">Reservada el {stamp(b.created_at)}</div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
