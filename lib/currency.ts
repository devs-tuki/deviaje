import "server-only";
import { cookies } from "next/headers";
import { one } from "./db";
import { env } from "./env";
import { asPref, PREF_COOKIE, type Pref, type Rate } from "./money-display";

const RATE_KEY = "usd_ars_rate";

/** La moneda que eligió el vendedor en el encabezado (cookie); si no eligió, la del portal. */
export async function currentPref(): Promise<Pref> {
  return asPref((await cookies()).get(PREF_COOKIE)?.value, env.currency);
}

/** Pesos por dólar para convertir lo que no son vuelos. Lo carga la agencia en Gestión; si no, USD_ARS_RATE. */
export async function currentRate(): Promise<Rate> {
  const row = await one<{ value: string; updated_at: string }>(
    "SELECT value, updated_at::text FROM portal_settings WHERE key = $1",
    [RATE_KEY],
  ).catch(() => null);
  const fromDb = row ? Number(row.value) : NaN;
  if (Number.isFinite(fromDb) && fromDb > 0) return { arsPerUsd: fromDb, updatedAt: row!.updated_at };
  const fromEnv = Number(process.env.USD_ARS_RATE ?? "");
  return Number.isFinite(fromEnv) && fromEnv > 0 ? { arsPerUsd: fromEnv, updatedAt: null } : null;
}

export async function saveRate(arsPerUsd: number, by: string): Promise<void> {
  await one(
    `INSERT INTO portal_settings (key, value, updated_by, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()
     RETURNING key`,
    [RATE_KEY, String(arsPerUsd), by],
  );
}
