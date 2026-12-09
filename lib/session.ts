// Firma y verificación de la sesión. Sin "server-only": lo usa también el middleware (edge).
import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "dv_session";
export const SESSION_DAYS = 30;

function key(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET falta o tiene menos de 32 caracteres");
  return new TextEncoder().encode(secret);
}

export async function signSession(sellerId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sellerId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(key());
}

export async function verifySession(token: string | undefined): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key(), { algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
