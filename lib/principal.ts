import "server-only";
import { isAdmin, isAgencyAdmin, type Seller } from "./auth";

/**
 * Quién opera en el protocolo (§45 de Tuki Protocol). El portal habla con el token de la agencia;
 * este encabezado le dice al protocolo qué vendedor es, para que cada reserva quede a su nombre
 * y nadie toque reservas ajenas (también desde Agentuki). Los administradores operan como la agencia.
 */
export type Principal = {
  role: "operator" | "seller";
  channel: "deviajes";
  subject: string;
  name?: string;
};

export const PRINCIPAL_HEADER = "X-Tuki-Principal";

/** JSON en ASCII (un encabezado HTTP no admite tildes sin escapar). */
export function principalHeader(p: Principal): string {
  return JSON.stringify(p).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export async function principalFor(seller: Seller): Promise<Principal> {
  const name = `${seller.first_name} ${seller.last_name}`.trim().slice(0, 120);
  const admin = isAdmin(seller) || (await isAgencyAdmin(seller));
  return { role: admin ? "operator" : "seller", channel: "deviajes", subject: seller.id, name };
}

/** El vendedor como vendedor, sin mirar si es administrador (para Agentuki: cada uno con lo suyo). */
export function sellerPrincipal(seller: Seller): Principal {
  return {
    role: "seller",
    channel: "deviajes",
    subject: seller.id,
    name: `${seller.first_name} ${seller.last_name}`.trim().slice(0, 120),
  };
}
