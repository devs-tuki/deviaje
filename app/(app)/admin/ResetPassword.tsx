"use client";

import { useActionState } from "react";
import { resetSellerPassword } from "./actions";

export function ResetPassword({ id }: { id: string }) {
  const [state, action, pending] = useActionState(resetSellerPassword, null);
  if (state?.id === id) {
    return (
      <span className="inline-block text-left text-[0.85rem]">
        Clave temporal: <strong className="num select-all">{state.password}</strong>
        <span className="block text-muted">Pasásela al vendedor. No se vuelve a mostrar.</span>
      </span>
    );
  }
  return (
    <form action={action} className="inline">
      <input type="hidden" name="id" value={id} />
      <button className="btn btn-ghost btn-sm" disabled={pending}>
        {pending ? "Generando…" : "Nueva contraseña"}
      </button>
    </form>
  );
}
