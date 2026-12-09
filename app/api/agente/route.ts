import { z } from "zod";
import { agentConfig, agentEnabled, agentHistory, agentSend, MAX_SELLER_TEXT } from "@/lib/agent";
import { sellerOr401 } from "@/lib/auth";
import { errorResponse } from "@/lib/http";

export const maxDuration = 60;

export async function GET() {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  if (!agentEnabled()) return Response.json({ enabled: false });
  try {
    const [config, history] = await Promise.all([agentConfig(), agentHistory(seller)]);
    return Response.json({ enabled: true, config, ...history });
  } catch (e) {
    return errorResponse(e);
  }
}

const Body = z.object({ text: z.string().trim().min(1).max(MAX_SELLER_TEXT) });

export async function POST(req: Request) {
  const seller = await sellerOr401();
  if (seller instanceof Response) return seller;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: `Escribí un mensaje de hasta ${MAX_SELLER_TEXT} caracteres.` }, { status: 400 });
  try {
    return Response.json(await agentSend(seller, parsed.data.text));
  } catch (e) {
    return errorResponse(e);
  }
}
