"use server";

import { revalidatePath } from "next/cache";
import { isAdmin, isAgencyAdmin, requireSeller } from "@/lib/auth";
import { saveRate } from "@/lib/currency";

/** "1.950,50", "1950.5" o "1950" → 1950.5. Acepta la forma argentina y la internacional. */
function parseRate(raw: string): number {
  const t = raw.trim().replace(/\s|\$/g, "");
  const normalized = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return Number(normalized);
}

export async function saveRateAction(_prev: { ok?: string; error?: string } | null, form: FormData) {
  const seller = await requireSeller();
  if (!isAdmin(seller) && !(await isAgencyAdmin(seller))) return { error: "Solo un administrador de la agencia puede cambiar el tipo de cambio." };
  const rate = parseRate(String(form.get("rate") ?? ""));
  if (!Number.isFinite(rate) || rate < 1 || rate > 1_000_000) return { error: "Escribí cuántos pesos vale un dólar, por ejemplo 1.950." };
  await saveRate(Math.round(rate * 100) / 100, seller.email);
  revalidatePath("/", "layout");
  return { ok: `Guardado: 1 USD = $ ${rate.toLocaleString("es-AR")}.` };
}
