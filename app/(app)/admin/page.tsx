import type { Metadata } from "next";
import Link from "next/link";
import { PaymentPill, StatusPill } from "@/components/bookings/StatusPill";
import { GestionTabs } from "@/components/gestion/GestionTabs";
import { requireAdmin } from "@/lib/auth";
import { currentOperator } from "@/lib/operator";
import { listBookings } from "@/lib/bookings";
import { query } from "@/lib/db";
import { env } from "@/lib/env";
import { money, stamp } from "@/lib/format";
import { setSellerStatus } from "./actions";
import { ResetPassword } from "./ResetPassword";

export const metadata: Metadata = { title: "Gestión" };
export const dynamic = "force-dynamic";

type Row = {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  company: string | null;
  city: string | null;
  status: string;
  created_at: string;
  last_login_at: string | null;
  bookings: number;
};

const SELLER_STATUS: Record<string, { label: string; tone: string }> = {
  active: { label: "Activo", tone: "ok" },
  pending: { label: "Pendiente", tone: "warn" },
  blocked: { label: "Suspendido", tone: "bad" },
};

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const admin = await requireAdmin();
  const sp = await searchParams;
  const tab = sp.ver === "reservas" ? "reservas" : "vendedores";
  const sellers = await query<Row>(
    `SELECT s.id, s.email, s.first_name, s.last_name, s.phone, s.company, s.city, s.status, s.created_at, s.last_login_at,
            (SELECT count(*)::int FROM bookings b WHERE b.seller_id = s.id) AS bookings
       FROM sellers s
      ORDER BY (s.status = 'pending') DESC, s.created_at DESC`,
  );
  const bookings = tab === "reservas" ? await listBookings(null, 300) : [];
  const pending = sellers.filter((s) => s.status === "pending").length;
  const operator = await currentOperator(admin);

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-8">
      <h1 className="text-[1.9rem] font-[800]">Gestión</h1>
      <p className="text-muted mt-1">
        {env.requireApproval ? "Las cuentas nuevas de vendedores esperan tu aprobación." : "Las cuentas nuevas de vendedores quedan activas al registrarse."}
      </p>
      <GestionTabs
        active={tab}
        canManagePortal
        pendingSellers={pending}
        backofficeUrl={operator ? env.backofficeWebUrl : undefined}
      />

      {tab === "vendedores" ? (
        <div className="mt-5 card overflow-x-auto">
          <table className="w-full text-[0.93rem]">
            <thead className="text-left text-muted">
              <tr className="border-b border-line">
                <th className="p-3 font-semibold">Vendedor</th>
                <th className="p-3 font-semibold">Contacto</th>
                <th className="p-3 font-semibold">Agencia</th>
                <th className="p-3 font-semibold num">Reservas</th>
                <th className="p-3 font-semibold">Estado</th>
                <th className="p-3" />
              </tr>
            </thead>
            <tbody>
              {sellers.map((s) => {
                const st = SELLER_STATUS[s.status] ?? { label: s.status, tone: "neutral" };
                return (
                  <tr key={s.id} className="border-b border-line last:border-0 align-top">
                    <td className="p-3">
                      <div className="font-bold">
                        {s.first_name} {s.last_name}
                      </div>
                      <div className="hint">Alta {stamp(s.created_at)}</div>
                    </td>
                    <td className="p-3">
                      <div>{s.email}</div>
                      <div className="text-muted">{s.phone}</div>
                    </td>
                    <td className="p-3">
                      {s.company ?? <span className="text-muted">Independiente</span>}
                      {s.city ? <div className="text-muted">{s.city}</div> : null}
                    </td>
                    <td className="p-3 num">{s.bookings}</td>
                    <td className="p-3">
                      <span className={`pill tone-${st.tone}`}>{st.label}</span>
                    </td>
                    <td className="p-3 text-right">
                      {s.id === admin.id ? null : (
                        <div className="inline-flex flex-wrap justify-end gap-2">
                        <ResetPassword id={s.id} />
                        <form action={setSellerStatus} className="inline-flex gap-2">
                          <input type="hidden" name="id" value={s.id} />
                          {s.status !== "active" ? (
                            <button name="status" value="active" className="btn btn-primary btn-sm">
                              {s.status === "pending" ? "Aprobar" : "Reactivar"}
                            </button>
                          ) : null}
                          {s.status !== "blocked" ? (
                            <button name="status" value="blocked" className="btn btn-ghost btn-sm">
                              Suspender
                            </button>
                          ) : null}
                        </form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="mt-5 space-y-2">
          {bookings.length === 0 ? <li className="card p-5 text-muted">Todavía no hay reservas.</li> : null}
          {bookings.map((b) => (
            <li key={b.id}>
              <Link href={`/reservas/${b.id}`} className="card p-4 grid sm:grid-cols-[1fr_auto] gap-2 hover:border-monte">
                <div>
                  <div className="font-[800]">{b.product_title}</div>
                  <div className="text-muted text-[0.92rem]">
                    Vendedor {b.seller_name}, cliente {b.client_name}
                  </div>
                  <div className="mt-2 flex gap-2">
                    <StatusPill status={b.status} kind={b.kind} order={b.order_json} />
                    <PaymentPill status={b.payment_status} />
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="font-[800] num">{money({ amount: b.total_amount, currency: b.currency })}</div>
                  <div className="hint">{stamp(b.created_at)}</div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
