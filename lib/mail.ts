import "server-only";
import { one } from "./db";
import { env } from "./env";

/**
 * Avisos por mail (Resend). Nunca frenan una venta: si falta la configuración o el envío falla,
 * se registra en el log y el portal sigue. Cada aviso tiene una clave para no mandarlo dos veces.
 */

export type Mail = { to: string[]; subject: string; text: string; html: string; key?: string };

export function mailEnabled() {
  return !!(env.resendKey && env.mailFrom);
}

export async function sendMail(m: Mail): Promise<boolean> {
  const to = [...new Set(m.to.map((t) => t.trim().toLowerCase()).filter((t) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)))];
  if (!to.length) return false;
  if (!mailEnabled()) {
    console.info("mail.skipped_not_configured", { subject: m.subject, to: to.length });
    return false;
  }
  try {
    if (m.key) {
      // Reserva la clave antes de mandar: dos pedidos simultáneos no mandan el mismo aviso.
      const fresh = await one<{ key: string }>("INSERT INTO mail_log (key) VALUES ($1) ON CONFLICT DO NOTHING RETURNING key", [m.key]);
      if (!fresh) return false;
    }
    const res = await fetch(env.mailApiUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.mailFrom, to, subject: m.subject, text: m.text, html: m.html }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error("mail.failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
      if (m.key) await one("DELETE FROM mail_log WHERE key = $1 RETURNING key", [m.key]);
      return false;
    }
    return true;
  } catch (e) {
    console.error("mail.error", e);
    if (m.key) await one("DELETE FROM mail_log WHERE key = $1 RETURNING key", [m.key]).catch(() => null);
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Un mail simple: título, líneas y un botón. Texto plano equivalente para clientes sin HTML. */
export function simpleMail(opts: { title: string; lines: string[]; button?: { label: string; url: string }; footer?: string }): {
  html: string;
  text: string;
} {
  const lines = opts.lines.filter(Boolean);
  const html = `<!doctype html><html><body style="margin:0;background:#f2f4f1;font-family:Arial,Helvetica,sans-serif;color:#17201b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:10px;border:1px solid #dfe3dd">
<tr><td style="padding:22px 26px 6px;font-size:13px;color:#1e4a3a;font-weight:bold">deviajes</td></tr>
<tr><td style="padding:0 26px 8px;font-size:20px;font-weight:bold">${esc(opts.title)}</td></tr>
${lines.map((l) => `<tr><td style="padding:3px 26px;font-size:15px;line-height:1.5">${esc(l)}</td></tr>`).join("")}
${
  opts.button
    ? `<tr><td style="padding:18px 26px 6px"><a href="${esc(opts.button.url)}" style="display:inline-block;background:#1e4a3a;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px">${esc(opts.button.label)}</a></td></tr>`
    : ""
}
<tr><td style="padding:16px 26px 22px;font-size:12px;color:#5d6a62">${esc(opts.footer ?? "Aviso automático de deviajes. No respondas este mail.")}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [opts.title, "", ...lines, ...(opts.button ? ["", `${opts.button.label}: ${opts.button.url}`] : []), "", opts.footer ?? "Aviso automático de deviajes."].join("\n");
  return { html, text };
}
