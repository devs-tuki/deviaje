"use client";

import { useState } from "react";
import { waPhone } from "./PaymentBox";

/** El voucher del pasajero: verlo, copiar el link, mandarlo por WhatsApp o mail. Solo con los pasajes emitidos. */
export function VoucherBox({
  bookingId,
  url,
  ready,
  clientName,
  clientPhone,
  clientEmail,
  route,
}: {
  bookingId: string;
  url: string;
  ready: boolean;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  route: string;
}) {
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState(clientEmail ?? "");
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  if (!ready) {
    return (
      <div className="card p-5">
        <h2 className="font-[800] text-[1.1rem]">Voucher para el pasajero</h2>
        <p className="text-muted mt-1">Se habilita cuando se emiten los pasajes. Antes no sirve para viajar.</p>
      </div>
    );
  }

  const first = clientName.split(" ")[0];
  const message = `Hola ${first}, ya están emitidos tus pasajes ${route}. Acá tenés el voucher con los vuelos, el equipaje y lo que tenés que saber para viajar: ${url}`;
  const wa = `https://wa.me/${waPhone(clientPhone)}?text=${encodeURIComponent(message)}`;

  async function send() {
    setSending(true);
    setResult(null);
    try {
      const res = await fetch(`/api/reservas/${bookingId}/voucher`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setResult(res.ok ? { ok: true, text: `Enviado a ${email}.` } : { ok: false, text: data.error ?? "No se pudo enviar." });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="card p-5 border-monte border-2">
      <h2 className="font-[800] text-[1.1rem]">Voucher para el pasajero</h2>
      <p className="text-muted text-[0.92rem] mt-0.5">Vuelos, código de reserva, pasajes y equipaje. Se puede guardar como PDF.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={wa} target="_blank" rel="noopener noreferrer" className="btn btn-go btn-sm">
          Enviar por WhatsApp
        </a>
        <a href={url} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
          Ver voucher
        </a>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            } catch {
              /* sin portapapeles: queda el botón Ver voucher */
            }
          }}
        >
          {copied ? "Copiado" : "Copiar link"}
        </button>
      </div>
      <div className="mt-4 flex items-stretch gap-2">
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="field !min-h-[44px] text-[0.9rem]"
          aria-label="Mail del pasajero"
          placeholder="mail del pasajero"
        />
        <button type="button" className="btn btn-ghost btn-sm !min-h-[44px]" onClick={send} disabled={sending || !email}>
          {sending ? "Enviando…" : "Enviar por mail"}
        </button>
      </div>
      {result ? <p className={`mt-2 text-[0.9rem] ${result.ok ? "text-ok" : "text-bad"}`}>{result.text}</p> : null}
    </div>
  );
}
