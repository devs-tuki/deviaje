import { openFlightBookings, refreshBooking } from "@/lib/bookings";
import { sendAgencyDigest } from "@/lib/flight-mail";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

/**
 * Resumen diario a la agencia (cron de Vercel, vercel.json): vuelos del portal para aprobar y para emitir,
 * con los que vencen en menos de 24 horas destacados. Antes trae el estado real de cada uno desde el protocolo.
 * Si CRON_SECRET está cargado se exige; sin él es inofensivo (no devuelve datos y manda como mucho un mail por día).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const open = [];
    for (const b of await openFlightBookings()) {
      const fresh = await refreshBooking(b);
      if (["draft", "pending_supplier"].includes(fresh.status)) open.push(fresh);
    }
    const sent = await sendAgencyDigest(open);
    return Response.json({ open: open.length, sent });
  } catch (e) {
    console.error("cron.flights_digest_failed", e);
    return Response.json({ status: "failed" }, { status: 500 });
  }
}
