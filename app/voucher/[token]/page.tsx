import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/bookings/PrintButton";
import { voucherFromToken, type VoucherLeg } from "@/lib/voucher";

export const metadata: Metadata = { title: "Voucher de vuelo", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Voucher para el pasajero: se abre sin usuario con el link firmado que le manda el vendedor. */
export default async function VoucherPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await voucherFromToken(token);
  if (!v) notFound();

  if (v.status !== "ready") {
    return (
      <main className="mx-auto max-w-[640px] px-5 py-16">
        <div className="card p-6">
          <h1 className="text-[1.4rem] font-[800]">{v.status === "cancelled" ? "Esta reserva no está activa" : "Los pasajes todavía no están emitidos"}</h1>
          <p className="text-muted mt-2">
            {v.status === "cancelled"
              ? "La reserva se canceló o no se emitió. Consultá a quien te la vendió."
              : "El voucher aparece acá apenas se emitan. Mientras tanto no sirve para viajar."}
          </p>
          {v.agent.name ? (
            <p className="mt-4 text-[0.95rem]">
              Te atiende {v.agent.name}
              {v.agent.company ? ` (${v.agent.company})` : ""}: {v.agent.email}
              {v.agent.phone ? `, ${v.agent.phone}` : ""}
            </p>
          ) : null}
        </div>
      </main>
    );
  }

  return (
    <main className="voucher mx-auto max-w-[820px] px-4 sm:px-6 py-8 print:py-0 print:px-0">
      <div className="flex items-center justify-between gap-3 mb-5 print:hidden">
        <span className="font-[800] text-monte">deviajes</span>
        <PrintButton />
      </div>

      <article className="card p-6 sm:p-8 print:border-0 print:shadow-none print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
          <div>
            <div className="text-[0.85rem] font-bold text-muted uppercase tracking-wide">Voucher de vuelo · {v.tripType}</div>
            <h1 className="text-[1.8rem] font-[800] leading-tight mt-1">{v.route}</h1>
            {v.fareFamily ? <div className="text-muted">Tarifa {v.fareFamily}</div> : null}
          </div>
          <div className="text-right">
            <div className="text-[0.85rem] text-muted">Código de reserva</div>
            <div className="num text-[2rem] font-[800] tracking-wider leading-none mt-1">{v.locator ?? "—"}</div>
            <div className="text-[0.8rem] text-ok font-bold mt-1">Pasajes emitidos</div>
          </div>
        </header>

        <section className="py-5 border-b border-line">
          <h2 className="font-[800] mb-2">Pasajeros</h2>
          <table className="w-full text-[0.95rem]">
            <thead>
              <tr className="text-left text-muted text-[0.8rem]">
                <th className="font-semibold pb-1">Nombre</th>
                <th className="font-semibold pb-1">Pasaje (e-ticket)</th>
                <th className="font-semibold pb-1">Documento</th>
              </tr>
            </thead>
            <tbody>
              {v.passengers.map((p, i) => (
                <tr key={i} className="align-top">
                  <td className="py-1 font-semibold uppercase">{p.name}</td>
                  <td className="py-1 num">{p.ticket ?? "—"}</td>
                  <td className="py-1 num">{p.document ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {v.legs.map((l, i) => (
          <Leg key={i} leg={l} />
        ))}

        <section className="pt-5">
          <h2 className="font-[800] mb-2">Para tener en cuenta</h2>
          <ul className="list-disc pl-5 space-y-1 text-[0.95rem]">
            {v.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </section>

        {v.agent.name ? (
          <footer className="mt-6 rounded-[var(--radius-md)] bg-monte-50 p-4 text-[0.95rem] print:bg-transparent print:border print:border-line">
            <div className="font-bold">Te atiende {v.agent.name}{v.agent.company ? ` · ${v.agent.company}` : ""}</div>
            <div className="text-muted">
              {v.agent.email}
              {v.agent.phone ? ` · ${v.agent.phone}` : ""}
            </div>
          </footer>
        ) : null}
      </article>
    </main>
  );
}

function Leg({ leg }: { leg: VoucherLeg }) {
  return (
    <section className="py-5 border-b border-line break-inside-avoid">
      <h2 className="font-[800] mb-3">
        {leg.title} <span className="text-muted font-semibold first-letter:uppercase">· {leg.day}</span>
      </h2>
      <ol className="space-y-3">
        {leg.segments.map((s, i) => (
          <li key={i} className="grid grid-cols-[1fr_auto_1fr] gap-3 items-start">
            <div>
              <div className="num text-[1.4rem] font-[800] leading-none">{s.departs}</div>
              <div className="font-bold">{s.from.city} ({s.from.iata})</div>
              <div className="text-muted text-[0.85rem]">
                {s.from.airport}
                {s.from.terminal ? ` · Terminal ${s.from.terminal}` : ""}
              </div>
            </div>
            <div className="text-center text-[0.85rem] pt-1">
              <div className="font-bold num">{s.flight}</div>
              <div className="text-muted first-letter:uppercase">{s.day}</div>
              {s.cabin ? <div className="text-muted">{s.cabin}</div> : null}
              {s.operatedBy ? <div className="text-muted">Operado por {s.operatedBy}</div> : null}
            </div>
            <div className="text-right">
              <div className="num text-[1.4rem] font-[800] leading-none">
                {s.arrives}
                {s.nextDay ? <sup className="text-[0.7rem] text-bad ml-0.5">+1</sup> : null}
              </div>
              <div className="font-bold">{s.to.city} ({s.to.iata})</div>
              <div className="text-muted text-[0.85rem]">
                {s.to.airport}
                {s.to.terminal ? ` · Terminal ${s.to.terminal}` : ""}
              </div>
            </div>
          </li>
        ))}
      </ol>
      {leg.connections.length ? (
        <ul className="mt-3 text-[0.9rem] text-warn font-semibold">
          {leg.connections.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      ) : null}
      {leg.bags.length ? (
        <div className="mt-3 text-[0.9rem]">
          <span className="font-bold">Equipaje por pasajero: </span>
          {leg.bags.join(" · ")}
        </div>
      ) : null}
    </section>
  );
}
