"use client";

import { createContext, useCallback, useContext } from "react";
import { shown, type Pref, type Rate, type Shown } from "@/lib/money-display";
import type { Money } from "@/lib/types";

const Ctx = createContext<{ pref: Pref; rate: Rate }>({ pref: "USD", rate: null });

export function CurrencyProvider({ pref, rate, children }: { pref: Pref; rate: Rate; children: React.ReactNode }) {
  return <Ctx.Provider value={{ pref, rate }}>{children}</Ctx.Provider>;
}

export function useCurrency() {
  return useContext(Ctx);
}

/** Pasa un precio a la moneda elegida en el encabezado. */
export function usePrice(): (m: Money | null | undefined, alt?: Money | null) => Shown {
  const { pref, rate } = useContext(Ctx);
  return useCallback((m, alt) => shown(m, pref, rate, alt), [pref, rate]);
}

/** Un precio en la moneda elegida. Si se convirtió, lleva "≈" y (con withOriginal) el precio del proveedor abajo. */
export function Price({ m, alt, withOriginal = false }: { m: Money | null | undefined; alt?: Money | null; withOriginal?: boolean }) {
  const { rate } = useContext(Ctx);
  const s = shown(m, useContext(Ctx).pref, rate, alt);
  const title = s.approx && rate ? `Convertido a ${rate.arsPerUsd.toLocaleString("es-AR")} pesos por dólar. Precio del proveedor: ${s.original}` : s.original ? `Precio del proveedor en la otra moneda: ${s.original}` : undefined;
  return (
    <span title={title}>
      {s.text}
      {withOriginal && s.original ? <span className="block text-[0.75rem] font-semibold text-muted">{s.approx ? `Precio del proveedor: ${s.original}` : `También ${s.original}`}</span> : null}
    </span>
  );
}
