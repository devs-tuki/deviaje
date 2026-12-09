import { z } from "zod";
import { isAdmin, sellerOr401 } from "@/lib/auth";
import { getBooking, refreshBooking } from "@/lib/bookings";
import { mailVoucher } from "@/lib/voucher";

export const maxDuration = 30;

const Body = z.object({ email: z.string().trim().email("Revisá el mail") });

/** El vendedor le manda el voucher al pasajero por mail (a la dirección que elija; por defecto la del cliente). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const { id } = await params;
  const booking = await getBooking(id, isAdmin(seller) ? null : seller.id);
  if (!booking) return Response.json({ error: "No encontramos esa reserva." }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Revisá el mail" }, { status: 400 });
  const result = await mailVoucher(await refreshBooking(booking), parsed.data.email);
  return "error" in result ? Response.json(result, { status: 409 }) : Response.json({ ok: true });
}
