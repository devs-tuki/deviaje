import { refreshDestinationIndex } from "@/lib/destinations";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Refresco diario del índice de destinos (cron de Vercel, vercel.json).
 * Si CRON_SECRET está cargado, Vercel lo manda como "Authorization: Bearer ..." y se exige.
 * Sin secreto igual es inofensivo: no devuelve datos y no corre más de una vez por hora.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const res = await refreshDestinationIndex();
    return Response.json(res);
  } catch (e) {
    console.error("cron.destinations_failed", e);
    return Response.json({ status: "failed" }, { status: 500 });
  }
}
