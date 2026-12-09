"use server";

import { revalidatePath } from "next/cache";
import { randomBytes } from "node:crypto";
import { hashPassword, requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";

export async function setSellerStatus(form: FormData) {
  const admin = await requireAdmin();
  const id = String(form.get("id") ?? "");
  const status = String(form.get("status") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["active", "pending", "blocked"].includes(status)) return;
  if (id === admin.id) return; // nadie se bloquea a sí mismo
  await query("UPDATE sellers SET status = $2 WHERE id = $1", [id, status]);
  revalidatePath("/admin");
}

/** Clave temporal para un vendedor que se olvidó la suya. Se muestra una sola vez al admin. */
export async function resetSellerPassword(_prev: { id: string; password: string } | null, form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const password = Array.from(randomBytes(10), (b) => alphabet[b % alphabet.length]).join("");
  await query("UPDATE sellers SET password_hash = $2 WHERE id = $1", [id, await hashPassword(password)]);
  await query("DELETE FROM login_failures WHERE email = (SELECT email FROM sellers WHERE id = $1)", [id]);
  return { id, password };
}
