"use client";

import { useCurrency } from "./CurrencyProvider";
import { PREF_COOKIE, PREFS, type Pref } from "@/lib/money-display";

/** USD / ARS en el encabezado. Recarga la página: los vuelos se vuelven a buscar en la moneda elegida. */
export function CurrencySwitch() {
  const { pref, rate } = useCurrency();
  function pick(p: Pref) {
    if (p === pref) return;
    document.cookie = `${PREF_COOKIE}=${p}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    window.location.reload();
  }
  return (
    <div
      role="group"
      aria-label="Moneda de los precios"
      title={rate ? `Hoteles y actividades se convierten a ${rate.arsPerUsd.toLocaleString("es-AR")} pesos por dólar (lo carga la agencia). Los vuelos vienen en las dos monedas del motor.` : "Los vuelos vienen en las dos monedas del motor. Para convertir hoteles y actividades, la agencia carga el tipo de cambio en Gestión."}
      className="inline-flex rounded-full border border-line-strong p-0.5 text-[0.8rem] font-[800]"
    >
      {PREFS.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => pick(p)}
          aria-pressed={p === pref}
          className={`px-2.5 py-1 rounded-full ${p === pref ? "bg-monte text-white" : "text-muted hover:text-ink"}`}
        >
          {p}
        </button>
      ))}
    </div>
  );
}
