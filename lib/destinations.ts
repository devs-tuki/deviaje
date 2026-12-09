import "server-only";
import { one, query, transaction } from "./db";
import { exportDestinationsCsv, findDestinations } from "./tuki";
import type { DestinationSummary } from "./types";

/**
 * Autocompletado de destinos.
 *
 * GET /destinations del protocolo busca por nombre completo ("Bariloche"), no por prefijo ("Bari").
 * Antes cada servidor nuevo del portal bajaba la tabla completa antes de responder (lento y, mientras tanto,
 * caía a la búsqueda por nombre exacto). Ahora la tabla vive en la base del portal (dest_index + dest_terms),
 * se refresca una vez por día (cron de Vercel y, si hace falta, en segundo plano) y cada tecla es una consulta
 * con índice de prefijo.
 */

const STALE_MS = 26 * 3600_000;
const META_KEY = "dest_index_refreshed_at";

export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (c !== "\r") field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

type Parsed = DestinationSummary & { names: string[] };

function parseExport(csv: string): Parsed[] {
  const [header, ...lines] = parseCsv(csv);
  if (!header) return [];
  const idx = (name: string) => header.indexOf(name);
  const num = (v: string | undefined) => (v === undefined || v === "" ? undefined : Number(v));
  return lines
    .filter((l) => l.length >= header.length - 1 && l[idx("id")])
    .map((l) => {
      const name = l[idx("name")];
      const other = (l[idx("other_names")] || "").split("|").filter(Boolean);
      return {
        id: l[idx("id")],
        kind: l[idx("kind")] as DestinationSummary["kind"],
        name,
        label: l[idx("label")] || name,
        country_code: l[idx("country_code")] || undefined,
        parent_id: l[idx("parent_id")] || undefined,
        hotel_count: Number(l[idx("hotel_count")] || 0),
        latitude: num(l[idx("latitude")]),
        longitude: num(l[idx("longitude")]),
        names: [name, ...other],
      };
    });
}

/** Cada comienzo de palabra de cada nombre, plegado (sin acentos ni mayúsculas). */
function termsOf(d: Parsed): { term: string; isStart: boolean; isName: boolean }[] {
  const out = new Map<string, { term: string; isStart: boolean; isName: boolean }>();
  d.names.forEach((raw, ni) => {
    const f = fold(raw);
    if (!f) return;
    const words = f.split(" ");
    for (let w = 0; w < words.length; w++) {
      const term = words.slice(w).join(" ");
      if (term.length < 2 || out.has(term)) continue;
      out.set(term, { term, isStart: w === 0, isName: ni === 0 });
    }
  });
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Refresco

export type RefreshResult = { status: "refreshed" | "skipped" | "busy"; destinations?: number; ms?: number; reason?: string };

/** Baja la tabla del protocolo y reemplaza el índice. Una sola corrida a la vez. */
export async function refreshDestinationIndex({ force = false } = {}): Promise<RefreshResult> {
  const t0 = Date.now();
  if (!force) {
    const last = await lastRefresh();
    if (last && Date.now() - last.getTime() < 60 * 60_000) return { status: "skipped", reason: "refrescado hace menos de una hora" };
  }
  // Turno: una sola corrida a la vez entre todos los servidores (vence a los 10 minutos si una corrida se cae).
  const lease = await one<{ key: string }>(
    `INSERT INTO portal_meta (key, value, updated_at) VALUES ('dest_refresh_lease', '1', now())
     ON CONFLICT (key) DO UPDATE SET updated_at = now() WHERE portal_meta.updated_at < now() - interval '10 minutes'
     RETURNING key`,
  );
  if (!lease) return { status: "busy" };
  try {
    let csv = await exportDestinationsCsv(1);
    // Una agencia sin hoteles cargados (solo actividades, por ejemplo) igual necesita destinos: árbol completo.
    if (csv.split("\n").length < 50) csv = await exportDestinationsCsv(0);
    const rows = parseExport(csv);
    if (rows.length === 0) throw new Error("La tabla de destinos llegó vacía");

    await transaction(async (q) => {
      await q("DELETE FROM dest_terms");
      await q("DELETE FROM dest_index");
      for (let i = 0; i < rows.length; i += 2000) {
        const b = rows.slice(i, i + 2000);
        await q(
          `INSERT INTO dest_index (id, kind, name, label, country_code, parent_id, hotel_count, latitude, longitude)
           SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::int[], $8::float8[], $9::float8[])
           ON CONFLICT (id) DO NOTHING`,
          [
            b.map((r) => r.id),
            b.map((r) => r.kind),
            b.map((r) => r.name),
            b.map((r) => r.label),
            b.map((r) => r.country_code ?? null),
            b.map((r) => r.parent_id ?? null),
            b.map((r) => r.hotel_count),
            b.map((r) => r.latitude ?? null),
            b.map((r) => r.longitude ?? null),
          ],
        );
        const terms = b.flatMap((r) => termsOf(r).map((t) => ({ ...t, id: r.id })));
        for (let j = 0; j < terms.length; j += 10000) {
          const t = terms.slice(j, j + 10000);
          await q(
            `INSERT INTO dest_terms (term, dest_id, is_start, is_name)
             SELECT * FROM unnest($1::text[], $2::text[], $3::bool[], $4::bool[])`,
            [t.map((x) => x.term), t.map((x) => x.id), t.map((x) => x.isStart), t.map((x) => x.isName)],
          );
        }
      }
      await q(
        `INSERT INTO portal_meta (key, value, updated_at) VALUES ($1, $2, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [META_KEY, String(rows.length)],
      );
    });
    const ms = Date.now() - t0;
    console.log("destinations.refreshed", { destinations: rows.length, ms });
    return { status: "refreshed", destinations: rows.length, ms };
  } finally {
    await query("DELETE FROM portal_meta WHERE key = 'dest_refresh_lease'").catch(() => {});
  }
}

async function lastRefresh(): Promise<Date | null> {
  const row = await one<{ updated_at: Date }>("SELECT updated_at FROM portal_meta WHERE key = $1", [META_KEY]);
  return row ? new Date(row.updated_at) : null;
}

/** Estado del índice: si está vacío o viejo, el que llama dispara un refresco en segundo plano. */
export async function indexState(): Promise<{ ready: boolean; stale: boolean }> {
  const last = await lastRefresh();
  if (!last) return { ready: false, stale: true };
  return { ready: true, stale: Date.now() - last.getTime() > STALE_MS };
}

// ---------------------------------------------------------------------------
// Búsqueda

const KIND_RANK = `CASE d.kind WHEN 'locality' THEN 0 WHEN 'region' THEN 1 WHEN 'zone' THEN 2 WHEN 'province' THEN 3 ELSE 4 END`;

export async function suggestDestinations(q: string, limit = 8): Promise<DestinationSummary[]> {
  const needle = fold(q);
  if (needle.length < 2) return [];
  let out: DestinationSummary[] = [];
  try {
    const state = await indexState();
    if (state.ready) {
      out = await query<DestinationSummary>(
        `SELECT d.id, d.kind, d.name, d.label, d.country_code, d.parent_id, d.hotel_count, d.latitude, d.longitude
           FROM (
             SELECT dest_id,
                    max(CASE
                       WHEN is_name AND is_start AND term = $1 THEN 6
                       WHEN is_name AND is_start THEN 5
                       WHEN is_start AND term = $1 THEN 4
                       WHEN is_start THEN 3
                       WHEN is_name THEN 2
                       ELSE 1 END) AS score
               FROM dest_terms
              WHERE term LIKE $2
              GROUP BY dest_id
           ) m
           JOIN dest_index d ON d.id = m.dest_id
          ORDER BY m.score DESC, (d.hotel_count > 0) DESC, d.hotel_count DESC, ${KIND_RANK}, d.name
          LIMIT $3`,
        [needle, `${needle.replace(/[%_\\]/g, "")}%`, limit + 4],
      );
      // Mismo nombre visible dos veces (dos nodos del árbol con la misma etiqueta): queda el que tiene más hoteles.
      const seen = new Set<string>();
      out = out
        .map(clean)
        .filter((d) => {
          const k = d.label.toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
    }
  } catch (e) {
    console.error("destinations.query_failed", e);
  }
  // Índice todavía vacío (primer arranque) o sin coincidencias: el protocolo por nombre completo.
  if (out.length < 3 && needle.length >= 3) {
    try {
      const live = await findDestinations(q, limit);
      for (const d of live.destinations) if (!out.some((o) => o.id === d.id)) out.push(d);
    } catch (e) {
      console.error("destinations.live_failed", e);
    }
  }
  return out.slice(0, limit);
}

function clean(d: DestinationSummary): DestinationSummary {
  return {
    ...d,
    country_code: d.country_code ?? undefined,
    parent_id: d.parent_id ?? undefined,
    latitude: d.latitude ?? undefined,
    longitude: d.longitude ?? undefined,
  };
}

export async function destinationById(id: string): Promise<DestinationSummary | null> {
  try {
    const d = await one<DestinationSummary>(
      "SELECT id, kind, name, label, country_code, parent_id, hotel_count, latitude, longitude FROM dest_index WHERE id = $1",
      [id],
    );
    return d ? clean(d) : null;
  } catch {
    return null;
  }
}
