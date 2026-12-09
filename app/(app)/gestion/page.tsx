import type { Metadata } from "next";
import Link from "next/link";
import { FlightOps, type OpsItem } from "@/components/gestion/FlightOps";
import { GestionTabs } from "@/components/gestion/GestionTabs";
import { RateForm } from "@/components/gestion/RateForm";
import { isAdmin, requireSeller } from "@/lib/auth";
import { BackofficeError, listAgencyOrders } from "@/lib/backoffice";
import { bookingsByOrder } from "@/lib/bookings";
import { currentRate } from "@/lib/currency";
import { env } from "@/lib/env";
import { flightInfoOf } from "@/lib/flights";
import { currentOperator, dropOperatorSession, loginAgencyUrl } from "@/lib/operator";
import type { Order } from "@/lib/types";

export const metadata: Metadata = { title: "Gestión" };
export const dynamic = "force-dynamic";

const OPEN = ["draft", "pending_supplier"];
const ROLE: Record<string, string> = { admin: "administrador", agent: "agente", read_only: "solo lectura" };

export default async function GestionPage() {
  const seller = await requireSeller();
  const portalAdmin = isAdmin(seller);
  const operator = await currentOperator(seller);
  const canManagePortal = portalAdmin || operator?.role === "admin";
  const rate = canManagePortal ? await currentRate() : null;

  let orders: Order[] | null = null;
  let error: string | null = null;
  let relogin = !operator;
  if (operator) {
    try {
      orders = (await listAgencyOrders(operator.token)).orders;
    } catch (e) {
      if (e instanceof BackofficeError && e.status === 401) {
        await dropOperatorSession(seller.id);
        relogin = true;
      } else {
        error = e instanceof BackofficeError ? e.message : "No pudimos traer las reservas de la agencia.";
        console.error("gestion.list_failed", e);
      }
    }
  }

  const flights = (orders ?? []).filter((o) => flightInfoOf(o));
  const open = flights.filter((o) => OPEN.includes(o.status));
  const closed = flights
    .filter((o) => !OPEN.includes(o.status))
    .sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""))
    .slice(0, 10);
  const byOrder = await bookingsByOrder([...open, ...closed].map((o) => o.id));
  const item = (o: Order): OpsItem => {
    const b = byOrder.get(o.id);
    return {
      order: o,
      bookingId: b?.id ?? null,
      title: b?.product_title ?? null,
      fare: b?.option_name ?? null,
      seller: b ? `${b.seller_name}${b.seller_company ? ` (${b.seller_company})` : ""}` : "Otro canal (agente o WhatsApp)",
    };
  };

  return (
    <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-8">
      <h1 className="text-[1.9rem] font-[800]">Gestión</h1>
      <p className="text-muted mt-1">
        {operator
          ? `Entraste como ${operator.role === "admin" ? "administrador" : ROLE[operator.role] ?? operator.role} de la agencia.`
          : "Lo que hace la agencia: aprobar y emitir vuelos, y administrar a los vendedores."}
      </p>
      <GestionTabs active="vuelos" canManagePortal={canManagePortal} backofficeUrl={operator ? env.backofficeWebUrl : undefined} />

      {relogin ? (
        <div className="card p-6 mt-6 max-w-[640px]">
          <h2 className="font-[800] text-[1.2rem]">Ingresá con tu usuario de la agencia</h2>
          <p className="text-muted mt-1">
            Para aprobar y emitir vuelos usás tu usuario de la agencia (el del backoffice de Tuki). Así cada aprobación queda a tu nombre y el
            backoffice controla qué podés hacer.
            {operator === null && !portalAdmin ? " Si sos vendedor, esto no es para vos: tus reservas las ves en Mis reservas." : ""}
          </p>
          <Link href={loginAgencyUrl("/gestion")} className="btn btn-primary mt-4">
            Ingresar como agencia
          </Link>
        </div>
      ) : error ? (
        <div role="alert" className="card p-5 mt-6 border-bad/30">
          <p className="font-bold text-bad">{error}</p>
        </div>
      ) : (
        <FlightOps open={open.map(item)} closed={closed.map(item)} readOnly={operator?.role === "read_only"} />
      )}
      {canManagePortal ? <RateForm current={rate?.arsPerUsd ?? null} updatedAt={rate?.updatedAt ?? null} /> : null}
    </div>
  );
}
