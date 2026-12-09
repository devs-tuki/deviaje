"use client";

import { useActionState } from "react";
import { saveRateAction } from "@/app/(app)/gestion/actions";

/** Tipo de cambio con el que deviajes convierte hoteles y actividades cuando el vendedor elige la otra moneda. */
export function RateForm({ current, updatedAt }: { current: number | null; updatedAt: string | null }) {
  const [state, action, pending] = useActionState(saveRateAction, null);
  return (
    <form action={action} className="card p-5 mt-6 max-w-[640px]">
      <h2 className="font-[800] text-[1.1rem]">Tipo de cambio para mostrar precios</h2>
      <p className="text-muted text-[0.92rem] mt-1">
        Cuando un vendedor elige ver precios en la otra moneda (botón USD / ARS de arriba), hoteles y actividades se convierten con este
        valor y se marcan con &quot;≈&quot;. Los vuelos no: el motor los cotiza en pesos y en dólares. La reserva se hace siempre en la
        moneda del proveedor.
      </p>
      <div className="mt-3 flex items-end gap-2">
        <label className="flex-1">
          <span className="text-[0.85rem] font-semibold">Pesos por dólar</span>
          <input name="rate" inputMode="decimal" defaultValue={current ? String(current).replace(".", ",") : ""} placeholder="ej. 1.950" className="field" required />
        </label>
        <button className="btn btn-primary btn-sm !min-h-[44px]" disabled={pending}>
          {pending ? "Guardando…" : "Guardar"}
        </button>
      </div>
      {updatedAt ? <p className="hint mt-2">Última actualización: {new Date(updatedAt).toLocaleString("es-AR")}</p> : null}
      {state?.ok ? <p className="text-ok mt-2 text-[0.9rem]">{state.ok}</p> : null}
      {state?.error ? <p className="text-bad mt-2 text-[0.9rem]">{state.error}</p> : null}
    </form>
  );
}
