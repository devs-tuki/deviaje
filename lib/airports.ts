import "server-only";
import data from "./data/airports.json";

/**
 * Aeropuertos para el buscador de vuelos. Sale de la misma tabla que usa el protocolo
 * (tuki-protocol: src/tuki_protocol/data/airports.csv.gz + METRO_CODES), así lo que el vendedor
 * elige es siempre un código que el protocolo entiende. Para regenerarla, ver README.
 */
type Row = [iata: string, name: string, city: string, country: string, metro: 0 | 1];

export type Airport = { iata: string; name: string; city: string; country: string; metro: boolean };

const ROWS = data as Row[];

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Nombres en castellano de ciudades que en la tabla están en inglés. */
const ALIASES: Record<string, string> = {
  "nueva york": "NYC",
  londres: "LON",
  roma: "ROM",
  milan: "MIL",
  "san pablo": "SAO",
  "sao paulo": "SAO",
  "rio de janeiro": "RIO",
  "rio": "RIO",
  tokio: "TYO",
  moscu: "MOW",
  seul: "SEL",
  pekin: "BJS",
  toronto: "YTO",
  montreal: "YMQ",
  estocolmo: "STO",
  washington: "WAS",
  "buenos aires": "BUE",
  tenerife: "TCI",
  "ciudad de mexico": "MEX",
  bariloche: "BRC",
  "san martin de los andes": "CPC",
  chapelco: "CPC",
  iguazu: "IGR",
  "cataratas": "IGR",
  calafate: "FTE",
  ushuaia: "USH",
  "mar del plata": "MDQ",
  "punta del este": "PDP",
  "florianopolis": "FLN",
  "lisboa": "LIS",
  "munich": "MUC",
  "atenas": "ATH",
  "ginebra": "GVA",
  "zurich": "ZRH",
  "amsterdam": "AMS",
  "bruselas": "BRU",
  "viena": "VIE",
  "praga": "PRG",
  "berlin": "BER",
  "copenhague": "CPH",
  "estambul": "IST",
  "el cairo": "CAI",
  "nueva delhi": "DEL",
  "ciudad del cabo": "CPT",
  "la habana": "HAV",
  "cancun": "CUN",
  "punta cana": "PUJ",
  "miami": "MIA",
  "orlando": "MCO",
};

type Indexed = Airport & { keys: string };
let index: Indexed[] | null = null;
let byCode: Map<string, Indexed> | null = null;

function build() {
  if (index && byCode) return { index, byCode };
  index = ROWS.map(([iata, name, city, country, metro]) => ({
    iata,
    name,
    city,
    country,
    metro: metro === 1,
    keys: ` ${fold(`${city} ${name}`)} `,
  }));
  byCode = new Map(index.map((a) => [a.iata, a]));
  return { index, byCode };
}

export function airportByCode(code: string): Airport | null {
  const a = build().byCode.get(code.toUpperCase());
  return a ? strip(a) : null;
}

function strip(a: Indexed): Airport {
  return { iata: a.iata, name: a.name, city: a.city, country: a.country, metro: a.metro };
}

/**
 * Busca por código IATA, ciudad o nombre del aeropuerto (sin tildes). Orden: código exacto,
 * códigos de ciudad (BUE, NYC), ciudades que empiezan con lo escrito, y después el resto.
 * Los aeropuertos sin ciudad (pistas chicas) van al final.
 */
export function findAirports(q: string, limit = 8): Airport[] {
  const { index, byCode } = build();
  const term = fold(q);
  if (term.length < 2) return [];
  const scored = new Map<string, number>();
  const add = (a: Indexed | undefined, score: number) => {
    if (!a) return;
    scored.set(a.iata, Math.max(scored.get(a.iata) ?? -1, score));
  };
  if (term.length === 3) add(byCode.get(term.toUpperCase()), 100);
  for (const [alias, code] of Object.entries(ALIASES)) {
    if (alias.startsWith(term) || (term.length >= 4 && alias.includes(term))) {
      add(byCode.get(code), 90);
      // Con el código de ciudad, también sus aeropuertos.
      const metro = byCode.get(code);
      if (metro?.metro) {
        const inner = metro.name.match(/\(([^)]+)\)/)?.[1]?.split(/,\s*/) ?? [];
        inner.forEach((c, i) => add(byCode.get(c), 85 - i));
      }
    }
  }
  for (const a of index) {
    const k = a.keys;
    let s = -1;
    if (k.startsWith(` ${term}`)) s = 70;
    else if (k.includes(` ${term}`)) s = 50;
    else if (term.length >= 4 && k.includes(term)) s = 30;
    if (s < 0) continue;
    if (a.metro) s += 12;
    if (!a.city) s -= 25;
    if (/international|internacional/i.test(a.name)) s += 4;
    add(a, s);
  }
  return [...scored.entries()]
    .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
    .slice(0, limit)
    .map(([code]) => strip(byCode.get(code)!));
}

export function airportLabel(a: Airport): string {
  if (a.metro) return `${a.city} (${a.iata}, todos)`;
  return `${a.city || a.name} (${a.iata})`;
}
