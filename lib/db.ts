import "server-only";
import { Pool, type QueryResultRow } from "pg";
import { env } from "./env";

declare global {
  // eslint-disable-next-line no-var
  var __dvPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __dvMigrated: Promise<void> | undefined;
}

function pool(): Pool {
  if (!globalThis.__dvPool) {
    const url = env.databaseUrl;
    const local = /localhost|127\.0\.0\.1/.test(url);
    globalThis.__dvPool = new Pool({
      connectionString: url,
      max: 5,
      ssl: local ? undefined : { rejectUnauthorized: false },
    });
  }
  return globalThis.__dvPool;
}

// Esquema mínimo, idempotente. Corre una vez por instancia.
const MIGRATION = `
CREATE TABLE IF NOT EXISTS sellers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  first_name    text NOT NULL,
  last_name     text NOT NULL,
  phone         text NOT NULL,
  company       text,
  city          text,
  status        text NOT NULL DEFAULT 'active',
  agent_contact_sent boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);

CREATE TABLE IF NOT EXISTS bookings (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id      uuid NOT NULL REFERENCES sellers(id),
  order_id       text NOT NULL UNIQUE,
  kind           text NOT NULL,
  product_id     text,
  product_title  text NOT NULL,
  product_place  text,
  option_name    text,
  start_date     text,
  end_date       text,
  starts_at      text,
  pax            integer NOT NULL,
  total_amount   text NOT NULL,
  currency       text NOT NULL,
  status         text NOT NULL,
  locator        text,
  payment_url    text,
  payment_status text,
  client_name    text NOT NULL,
  client_email   text,
  client_phone   text,
  conditions     jsonb NOT NULL DEFAULT '[]',
  order_json     jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS login_failures (
  email text NOT NULL,
  at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_failures_idx ON login_failures (email, at);
CREATE INDEX IF NOT EXISTS bookings_seller_idx ON bookings (seller_id, created_at DESC);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS rooms jsonb;
CREATE TABLE IF NOT EXISTS booking_changes (
  id          bigserial PRIMARY KEY,
  booking_id  uuid NOT NULL REFERENCES bookings(id),
  seller_id   uuid NOT NULL REFERENCES sellers(id),
  kind        text NOT NULL,
  summary     text NOT NULL,
  amount      text,
  currency    text,
  status      text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_changes_booking_idx ON booking_changes (booking_id, created_at);

-- Índice de destinos del protocolo (se refresca a diario desde /destinations/export.csv).
CREATE TABLE IF NOT EXISTS dest_index (
  id           text PRIMARY KEY,
  kind         text NOT NULL,
  name         text NOT NULL,
  label        text NOT NULL,
  country_code text,
  parent_id    text,
  hotel_count  integer NOT NULL DEFAULT 0,
  latitude     double precision,
  longitude    double precision
);
-- Una fila por cada comienzo de palabra de cada nombre: "san carlos de bariloche", "carlos de bariloche", ...
-- Así "barilo" encuentra "San Carlos de Bariloche" con un índice de prefijo.
CREATE TABLE IF NOT EXISTS dest_terms (
  term     text NOT NULL,
  dest_id  text NOT NULL,
  is_start boolean NOT NULL,
  is_name  boolean NOT NULL
);
CREATE INDEX IF NOT EXISTS dest_terms_term_idx ON dest_terms (term text_pattern_ops);

-- Hoteles que aparecieron en búsquedas del portal: permiten buscar por nombre mientras el protocolo no lo ofrece.
CREATE TABLE IF NOT EXISTS hotels_seen (
  product_id  text PRIMARY KEY,
  title       text NOT NULL,
  folded      text NOT NULL,
  city        text,
  region      text,
  stars       integer,
  dest_id     text,
  dest_label  text,
  photo       text,
  seen_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hotels_seen_folded_idx ON hotels_seen (folded text_pattern_ops);

-- Personas de la agencia que entraron con su usuario del backoffice del protocolo (pestaña Gestión).
-- Guarda la sesión del backoffice cifrada: con ella se aprueba y se emite, y el backoffice controla el permiso.
CREATE TABLE IF NOT EXISTS operator_sessions (
  seller_id  uuid PRIMARY KEY REFERENCES sellers(id) ON DELETE CASCADE,
  seat_id    integer NOT NULL,
  agency_id  integer NOT NULL,
  role       text NOT NULL,
  token_enc  text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Avisos ya mandados (para no repetir el mismo mail).
-- Ajustes del portal que cambia la agencia desde Gestión (ej. el tipo de cambio para mostrar precios).
CREATE TABLE IF NOT EXISTS portal_settings (
  key        text PRIMARY KEY,
  value      text NOT NULL,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mail_log (
  key     text PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS portal_meta (
  key        text PRIMARY KEY,
  value      text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
`;

async function migrate(): Promise<void> {
  if (!globalThis.__dvMigrated) {
    globalThis.__dvMigrated = pool()
      .query(MIGRATION)
      .then(() => undefined)
      .catch((e) => {
        globalThis.__dvMigrated = undefined;
        throw e;
      });
  }
  return globalThis.__dvMigrated;
}

export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  await migrate();
  const res = await pool().query<T>(text, params);
  return res.rows;
}

/** Corre fn dentro de una transacción con un cliente propio. */
export async function transaction<T>(fn: (q: (text: string, params?: unknown[]) => Promise<unknown>) => Promise<T>): Promise<T> {
  await migrate();
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn((text, params = []) => client.query(text, params));
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function one<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}
