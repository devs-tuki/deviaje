import "server-only";
import { KIND_ORDER } from "./format";
import { capabilities } from "./tuki";
import type { ProductKind } from "./types";

/**
 * Pestañas del buscador: las verticales que el protocolo le ofrece a esta agencia.
 * Cuando el protocolo sume una vertical, aparece sola. Vuelos tiene su propio buscador por ruta
 * (components/flights); trenes todavía no.
 */
const NEEDS_ROUTE_FORM: ProductKind[] = ["rail"];

export async function availableKinds(): Promise<ProductKind[]> {
  try {
    const caps = await capabilities();
    const kinds = KIND_ORDER.filter((k) => caps.supported_kinds.includes(k) && !NEEDS_ROUTE_FORM.includes(k));
    return kinds.length ? kinds : ["accommodation"];
  } catch (e) {
    console.error("capabilities_failed", e);
    return ["accommodation", "activity"];
  }
}
