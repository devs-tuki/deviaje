import { flightInfoOf, flightStatus } from "@/lib/flights";
import { ORDER_STATUS, PAYMENT_STATUS } from "@/lib/format";
import type { Order } from "@/lib/types";

/** Estado de la reserva. Vuelos tienen sus propios estados ("confirmada" solo cuando está emitida). */
export function StatusPill({ status, kind, order }: { status: string; kind?: string; order?: Order }) {
  const s =
    kind === "flight"
      ? flightStatus({ status: status as Order["status"] }, order ? flightInfoOf(order) : null)
      : (ORDER_STATUS[status] ?? { label: status, tone: "neutral" as const });
  return <span className={`pill tone-${s.tone}`}>{s.label}</span>;
}

export function PaymentPill({ status }: { status: string | null }) {
  if (!status) return null;
  const s = PAYMENT_STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <span className={`pill tone-${s.tone}`}>{s.label}</span>;
}
