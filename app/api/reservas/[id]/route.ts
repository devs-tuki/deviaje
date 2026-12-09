import { isAdmin, sellerOr401 } from "@/lib/auth";
import { getBooking, refreshBooking } from "@/lib/bookings";

export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const { id } = await params;
  const booking = await getBooking(id, isAdmin(seller) ? null : seller.id);
  if (!booking) return Response.json({ error: "No encontramos esa reserva." }, { status: 404 });
  const fresh = await refreshBooking(booking);
  return Response.json({
    status: fresh.status,
    payment_status: fresh.payment_status,
    payment_url: fresh.payment_url,
    locator: fresh.locator,
  });
}
