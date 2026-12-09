import "server-only";
import { randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { hashPassword, requireSeller, type Seller } from "./auth";
import { BackofficeError, loginSeat, logoutSeat, seal, unseal, type Seat } from "./backoffice";
import { one, query } from "./db";
import { env } from "./env";

/**
 * Personas de la agencia en deviajes: entran con su usuario del backoffice del protocolo y ven la pestaña Gestión.
 * Para el resto del portal son un vendedor más (buscan y venden igual). El permiso real lo controla el backoffice.
 */

export type Operator = { sellerId: string; seatId: number; agencyId: number; role: Seat["role"]; token: string; expiresAt: Date };

type Row = { seat_id: number; agency_id: number; role: Seat["role"]; token_enc: string; expires_at: string };

/** La sesión de agencia vigente de este vendedor, o null (nunca entró como agencia, o venció). */
export async function currentOperator(seller: Pick<Seller, "id">): Promise<Operator | null> {
  const row = await one<Row>("SELECT seat_id, agency_id, role, token_enc, expires_at FROM operator_sessions WHERE seller_id = $1", [seller.id]);
  if (!row) return null;
  const expiresAt = new Date(row.expires_at);
  const token = unseal(row.token_enc);
  if (!token || expiresAt.getTime() <= Date.now() || row.agency_id !== env.agencyId) return null;
  return { sellerId: seller.id, seatId: row.seat_id, agencyId: row.agency_id, role: row.role, token, expiresAt };
}

/** ¿Se le muestra la pestaña Gestión? A los admins del portal y a quien entró alguna vez como agencia. */
export async function canSeeManagement(seller: Pick<Seller, "id">, portalAdmin: boolean): Promise<boolean> {
  if (portalAdmin) return true;
  const row = await one<{ n: number }>("SELECT 1 AS n FROM operator_sessions WHERE seller_id = $1", [seller.id]);
  return !!row;
}

export async function requireOperatorPage(): Promise<{ seller: Seller; operator: Operator | null }> {
  const seller = await requireSeller();
  return { seller, operator: await currentOperator(seller) };
}

export function loginAgencyUrl(next = "/gestion") {
  return `/ingresar?agencia=1&volver=${encodeURIComponent(next)}`;
}

export function redirectToAgencyLogin(next = "/gestion"): never {
  redirect(loginAgencyUrl(next));
}

/**
 * Ingreso con el usuario del backoffice. Si la persona no tenía cuenta en el portal, se le crea una
 * (sin contraseña propia: siempre entra con la del backoffice). Devuelve el id de vendedor para la sesión.
 */
export async function signInOperator(email: string, password: string): Promise<{ sellerId: string } | { error: string }> {
  if (env.agencyId === null) return { error: "Este portal no tiene configurada la agencia (TUKI_AGENCY_ID). Avisale al equipo de Tuki." };
  let res;
  try {
    res = await loginSeat(email, password);
  } catch (e) {
    if (e instanceof BackofficeError) return { error: e.message };
    console.error("backoffice.login_failed", e);
    return { error: "No pudimos validar tu usuario con la agencia. Probá de nuevo en un momento." };
  }
  const { token, seat, expiresAt } = res;
  if (seat.agency_id !== env.agencyId) {
    await logoutSeat(token);
    return { error: "Tu usuario es de otra agencia: no puede gestionar este portal." };
  }
  const mail = seat.email.toLowerCase();
  let seller = await one<{ id: string; status: string }>("SELECT id, status FROM sellers WHERE email = $1", [mail]);
  if (seller?.status === "blocked") {
    await logoutSeat(token);
    return { error: "Tu cuenta del portal está suspendida. Escribinos para revisarla." };
  }
  if (!seller) {
    const name = mail.split("@")[0].replace(/[._-]+/g, " ").trim() || "Agencia";
    seller = await one<{ id: string; status: string }>(
      `INSERT INTO sellers (email, password_hash, first_name, last_name, phone, company, status)
       VALUES ($1, $2, $3, '', '-', $4, 'active') RETURNING id, status`,
      [mail, await hashPassword(randomBytes(24).toString("hex")), name.charAt(0).toUpperCase() + name.slice(1), seat.agency_name ?? "Agencia"],
    );
  } else if (seller.status === "pending") {
    await query("UPDATE sellers SET status = 'active' WHERE id = $1", [seller.id]);
  }
  const previous = await one<{ token_enc: string }>("SELECT token_enc FROM operator_sessions WHERE seller_id = $1", [seller!.id]);
  await query(
    `INSERT INTO operator_sessions (seller_id, seat_id, agency_id, role, token_enc, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (seller_id) DO UPDATE SET seat_id = EXCLUDED.seat_id, agency_id = EXCLUDED.agency_id, role = EXCLUDED.role,
       token_enc = EXCLUDED.token_enc, expires_at = EXCLUDED.expires_at, created_at = now()`,
    [seller!.id, seat.user_id, seat.agency_id, seat.role, seal(token), expiresAt.toISOString()],
  );
  const old = previous ? unseal(previous.token_enc) : null;
  if (old) await logoutSeat(old);
  await query("UPDATE sellers SET last_login_at = now() WHERE id = $1", [seller!.id]);
  return { sellerId: seller!.id };
}

/** Al salir del portal, también se cierra la sesión en el backoffice (no queda abierta 24 h). */
export async function signOutOperator(sellerId: string): Promise<void> {
  const row = await one<{ token_enc: string }>("SELECT token_enc FROM operator_sessions WHERE seller_id = $1", [sellerId]);
  const token = row ? unseal(row.token_enc) : null;
  if (token) await logoutSeat(token);
  await query("UPDATE operator_sessions SET token_enc = '', expires_at = now() WHERE seller_id = $1", [sellerId]);
}

/** El backoffice dijo que la sesión ya no sirve (venció, cambió la clave, la desactivaron). */
export async function dropOperatorSession(sellerId: string): Promise<void> {
  await query("UPDATE operator_sessions SET token_enc = '', expires_at = now() WHERE seller_id = $1", [sellerId]);
}
