import "server-only";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { one } from "./db";
import { env } from "./env";
import { SESSION_COOKIE, SESSION_DAYS, signSession, verifySession } from "./session";

export type Seller = {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  phone: string;
  company: string | null;
  city: string | null;
  status: "active" | "pending" | "blocked";
  agent_contact_sent: boolean;
  created_at: string;
};

const SELLER_COLUMNS =
  "id, email, first_name, last_name, phone, company, city, status, agent_contact_sent, created_at";

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 11);
}

export async function checkPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export async function startSession(sellerId: string) {
  const token = await signSession(sellerId);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

/** El vendedor logueado, o null. No redirige. */
export async function currentSeller(): Promise<Seller | null> {
  const jar = await cookies();
  const id = await verifySession(jar.get(SESSION_COOKIE)?.value);
  if (!id) return null;
  return one<Seller>(`SELECT ${SELLER_COLUMNS} FROM sellers WHERE id = $1`, [id]);
}

/** Para páginas: exige un vendedor activo. */
export async function requireSeller(): Promise<Seller> {
  const seller = await currentSeller();
  if (!seller) redirect("/ingresar");
  if (seller.status === "pending") redirect("/pendiente");
  if (seller.status === "blocked") redirect("/ingresar?bloqueado=1");
  return seller;
}

export function isAdmin(seller: Pick<Seller, "email">) {
  return env.adminEmails.includes(seller.email.toLowerCase());
}

/** ¿Es admin de la agencia en el backoffice, con la sesión vigente? (entró por "Ingresar como agencia") */
export async function isAgencyAdmin(seller: Pick<Seller, "id">): Promise<boolean> {
  if (env.agencyId === null) return false;
  const row = await one<{ n: number }>(
    `SELECT 1 AS n FROM operator_sessions
      WHERE seller_id = $1 AND role = 'admin' AND agency_id = $2 AND expires_at > now() AND token_enc <> ''`,
    [seller.id, env.agencyId],
  );
  return !!row;
}

/** Vendedores y todas las reservas: los admins del portal (ADMIN_EMAILS) y los admins de la agencia. */
export async function requireAdmin(): Promise<Seller> {
  const seller = await requireSeller();
  if (!isAdmin(seller) && !(await isAgencyAdmin(seller))) redirect("/gestion");
  return seller;
}

/** Para route handlers: devuelve el vendedor activo o una respuesta 401. */
export async function sellerOr401(): Promise<Seller | Response> {
  const seller = await currentSeller();
  if (!seller || seller.status !== "active") {
    return Response.json({ error: "Tu sesión venció. Volvé a ingresar." }, { status: 401 });
  }
  return seller;
}
