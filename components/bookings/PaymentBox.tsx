"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PAYMENT_STATUS } from "@/lib/format";

/** El link de pago, listo para mandar. Es lo que el vendedor viene a buscar después de reservar. */
export function PaymentBox({
  bookingId,
  url,
  status,
  amount,
  clientName,
  clientPhone,
  productTitle,
  closed = false,
}: {
  bookingId: string;
  url: string | null;
  status: string | null;
  amount: string;
  clientName: string;
  clientPhone: string | null;
  productTitle: string;
  closed?: boolean;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const st = status ? PAYMENT_STATUS[status] ?? { label: status, tone: "neutral" as const } : null;
  const paid = status === "completed" || status === "paid";

  async function refresh() {
    setRefreshing(true);
    try {
      await fetch(`/api/reservas/${bookingId}`, { cache: "no-store" });
      router.refresh();
    } finally {
      setRefreshing(false);
    }
  }

  if (closed) {
    return (
      <div className="card p-5">
        <h2 className="font-[800] text-[1.1rem]">Pago</h2>
        <p className="text-muted mt-1">La reserva no está activa: no hay nada para cobrar.</p>
      </div>
    );
  }

  if (!url) {
    return (
      <div className="card p-5">
        <h2 className="font-[800] text-[1.1rem]">Pago</h2>
        <p className="text-muted mt-1">
          Esta reserva no generó un link de pago. Coordiná el cobro con el equipo antes de confirmarle al cliente.
        </p>
        <button type="button" className="btn btn-ghost btn-sm mt-3" onClick={refresh} disabled={refreshing}>
          {refreshing ? "Actualizando…" : "Volver a consultar"}
        </button>
      </div>
    );
  }

  const first = clientName.split(" ")[0];
  const message = `Hola ${first}, te paso el link para pagar tu reserva de ${productTitle} por ${amount}: ${url}`;
  const phone = waPhone(clientPhone);
  const wa = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

  return (
    <div className={`card p-5 ${paid ? "" : "border-ruta border-2"}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-[800] text-[1.1rem]">{paid ? "Pago recibido" : "Link de pago para tu cliente"}</h2>
          <p className="text-muted text-[0.92rem] mt-0.5 num">Monto: {amount}</p>
        </div>
        {st ? <span className={`pill tone-${st.tone} shrink-0`}>{st.label}</span> : null}
      </div>
      {!paid ? (
        <>
          <div className="mt-4 flex items-stretch gap-2">
            <input readOnly value={url} className="field !min-h-[44px] text-[0.9rem] truncate" aria-label="Link de pago" onFocus={(e) => e.currentTarget.select()} />
            <button
              type="button"
              className="btn btn-ghost btn-sm !min-h-[44px]"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                } catch {
                  /* el input queda seleccionable */
                }
              }}
            >
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-go btn-sm">
              Enviar por WhatsApp
            </a>
            <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
              Abrir link
            </a>
            <button type="button" className="btn btn-ghost btn-sm" onClick={refresh} disabled={refreshing}>
              {refreshing ? "Actualizando…" : "Ver si ya pagó"}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}

/** Celular para wa.me: solo dígitos y con código de país. Un número argentino de 10 dígitos (11 1234 5678) pasa a 549…. */
export function waPhone(raw: string | null): string {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 10) d = `549${d}`;
  return d;
}
