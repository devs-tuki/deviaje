import { money } from "./format";
import type { Money } from "./types";

/**
 * En qué moneda ve los precios el vendedor (el botón USD / ARS del encabezado).
 * Vuelos: el motor (Amadeus) cotiza en las dos monedas: se busca y se reserva en la elegida, sin convertir.
 * Lo demás: se convierte con el tipo de cambio que carga la agencia en Gestión, y se marca "≈".
 */
export type Pref = "USD" | "ARS";
export const PREFS: Pref[] = ["USD", "ARS"];
export const PREF_COOKIE = "moneda";

export type Rate = { arsPerUsd: number; updatedAt: string | null } | null;

export type Shown = {
  text: string;
  /** Convertido con el tipo de cambio de la agencia (no es el precio del proveedor en esa moneda). */
  approx: boolean;
  /** El otro precio: el del proveedor si se convirtió, o el de la otra moneda si el motor cotizó en las dos. */
  original: string | null;
  /** Para ordenar: el monto en la moneda elegida, o en la suya si no se pudo pasar. */
  value: number;
};

export function asPref(v: string | null | undefined, fallback: string): Pref {
  const up = (v ?? "").toUpperCase();
  if (up === "USD" || up === "ARS") return up;
  return fallback.toUpperCase() === "ARS" ? "ARS" : "USD";
}

export function shown(m: Money | null | undefined, pref: Pref, rate: Rate, alt?: Money | null): Shown {
  if (!m) return { text: "", approx: false, original: null, value: 0 };
  const n = Number(m.amount);
  if (m.currency === pref) return { text: money(m), approx: false, original: alt ? money(alt) : null, value: n };
  if (alt && alt.currency === pref) return { text: money(alt), approx: false, original: money(m), value: Number(alt.amount) };
  if (rate && rate.arsPerUsd > 0 && Number.isFinite(n)) {
    const converted =
      m.currency === "USD" && pref === "ARS" ? n * rate.arsPerUsd : m.currency === "ARS" && pref === "USD" ? n / rate.arsPerUsd : null;
    if (converted !== null) {
      const text = money({ amount: converted.toFixed(pref === "ARS" ? 0 : 2), currency: pref }, { decimals: pref !== "ARS" });
      return { text: `≈ ${text}`, approx: true, original: money(m), value: converted };
    }
  }
  return { text: money(m), approx: false, original: null, value: n };
}
