"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { checkPassword, currentSeller, endSession, hashPassword, startSession } from "@/lib/auth";
import { one, query } from "@/lib/db";
import { env } from "@/lib/env";
import { signInOperator, signOutOperator } from "@/lib/operator";

export type FormState = { error?: string; fields?: Record<string, string>; fieldErrors?: Record<string, string> } | null;

const Signup = z.object({
  first_name: z.string().trim().min(1, "Ingresá tu nombre.").max(60),
  last_name: z.string().trim().min(1, "Ingresá tu apellido.").max(60),
  email: z.string().trim().toLowerCase().email("Ingresá un email válido.").max(160),
  phone: z
    .string()
    .trim()
    .min(8, "Ingresá tu celular con código de área.")
    .max(30)
    .regex(/^[+\d\s()-]+$/, "Usá solo números, espacios y +."),
  company: z.string().trim().max(120).optional(),
  city: z.string().trim().max(120).optional(),
  password: z.string().min(8, "La contraseña tiene que tener al menos 8 caracteres.").max(200),
  terms: z.literal("on", { message: "Tenés que aceptar las condiciones." }),
});

function safeNext(raw: FormDataEntryValue | null): string {
  const v = typeof raw === "string" ? raw : "";
  return v.startsWith("/") && !v.startsWith("//") ? v : "/buscar";
}

export async function signup(_prev: FormState, form: FormData): Promise<FormState> {
  const data = Object.fromEntries(form.entries()) as Record<string, string>;
  const parsed = Signup.safeParse(data);
  const fields = { ...data, password: "" };
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    return { fieldErrors, fields };
  }
  const v = parsed.data;
  const exists = await one<{ id: string }>("SELECT id FROM sellers WHERE email = $1", [v.email]);
  if (exists) return { fieldErrors: { email: "Ya hay una cuenta con ese email. Ingresá con tu contraseña." }, fields };
  const adminEmail = env.adminEmails.includes(v.email);
  if (adminEmail && (!env.adminSignupCode || String(data.admin_code ?? "") !== env.adminSignupCode)) {
    return { fieldErrors: { email: "Este email no se puede registrar desde acá." }, fields };
  }
  const status = env.requireApproval && !adminEmail ? "pending" : "active";
  const row = await one<{ id: string }>(
    `INSERT INTO sellers (email, password_hash, first_name, last_name, phone, company, city, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [v.email, await hashPassword(v.password), v.first_name, v.last_name, v.phone, v.company || null, v.city || null, status],
  );
  await startSession(row!.id);
  redirect(status === "pending" ? "/pendiente" : "/buscar");
}

export async function login(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const fields = { email };
  if (!email || !password) return { error: "Ingresá tu email y tu contraseña.", fields };
  const recent = await one<{ n: number }>(
    "SELECT count(*)::int AS n FROM login_failures WHERE email = $1 AND at > now() - interval '15 minutes'",
    [email],
  );
  if ((recent?.n ?? 0) >= 8) {
    return { error: "Demasiados intentos fallidos. Esperá 15 minutos y probá de nuevo.", fields };
  }
  const seller = await one<{ id: string; password_hash: string; status: string }>(
    "SELECT id, password_hash, status FROM sellers WHERE email = $1",
    [email],
  );
  if (!seller || !(await checkPassword(password, seller.password_hash))) {
    await query("INSERT INTO login_failures (email) VALUES ($1)", [email]);
    return { error: "El email o la contraseña no coinciden.", fields };
  }
  await query("DELETE FROM login_failures WHERE email = $1 OR at < now() - interval '1 day'", [email]);
  if (seller.status === "blocked") return { error: "Tu cuenta está suspendida. Escribinos para revisarla.", fields };
  await query("UPDATE sellers SET last_login_at = now() WHERE id = $1", [seller.id]);
  await startSession(seller.id);
  redirect(seller.status === "pending" ? "/pendiente" : safeNext(form.get("volver")));
}

/** Ingreso de la agencia: con el usuario del backoffice del protocolo. Abre la pestaña Gestión. */
export async function loginAgency(_prev: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const fields = { email };
  if (!email || !password) return { error: "Ingresá el email y la contraseña de tu usuario de la agencia.", fields };
  const res = await signInOperator(email, password);
  if ("error" in res) return { error: res.error, fields };
  await startSession(res.sellerId);
  const next = safeNext(form.get("volver"));
  redirect(next === "/buscar" ? "/gestion" : next);
}

export async function logout() {
  const seller = await currentSeller();
  if (seller) await signOutOperator(seller.id);
  await endSession();
  redirect("/ingresar");
}
