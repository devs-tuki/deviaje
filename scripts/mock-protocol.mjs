// Protocolo de mentira para probar el portal sin red: imita /api (REST) y /widget del Tuki Protocol
// con las mismas formas de respuesta (schemas/tuki_protocol.json). Uso: node scripts/mock-protocol.mjs [puerto]
import http from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const PORT = Number(process.argv[2] || 4010);
const BASE = `http://localhost:${PORT}`;
const TOKEN = "test-token";
const WIDGET_KEY = "pk_test_widget_key_0000000000000000";
const offers = new Map();
const orders = new Map();
const chats = new Map();
// Posventa (§45): dueño de cada orden, cotizaciones de cambios y el principal que llegó al widget.
const owners = new Map();
const changeQuotes = new Map();
const widgetPrincipals = [];

function principalOf(req) {
  const raw = req.headers["x-tuki-principal"];
  if (!raw) return null;
  const p = JSON.parse(raw);
  return { ...p, key: `${p.role}:${p.channel}:${p.subject}` };
}

function canManage(req, orderId) {
  const p = principalOf(req);
  if (!p || p.role === "operator") return true;
  return owners.get(orderId) === p.key;
}

const REQUESTS = [
  ["late_checkout", "Late check-out", false],
  ["early_checkin", "Early check-in", false],
  ["late_arrival", "Llegada tarde", true],
  ["crib", "Cuna para bebé", false],
  ["other", "Otro pedido al hotel", true],
];
// Vuelos: salida real de la fuente simulada del protocolo (scripts/mock-flights.json, NQN ⇄ AEP).
const FLIGHTS = JSON.parse(readFileSync(new URL("./mock-flights.json", import.meta.url), "utf8")).results;
const flightProductOf = new Map();

const DESTS = [
  ["D3855974", "locality", "San Carlos de Bariloche", "San Carlos de Bariloche, Río Negro, Argentina", "AR", "P-RN", 128, "Bariloche"],
  ["D3427833", "locality", "Villa La Angostura", "Villa La Angostura, Neuquén, Argentina", "AR", "P-NQ", 41, ""],
  ["D3435910", "locality", "Buenos Aires", "Buenos Aires, Argentina", "AR", "", 980, "CABA|Capital Federal"],
  ["D3430234", "zone", "Palermo", "Palermo, Buenos Aires, Argentina", "AR", "D3435910", 210, ""],
  ["D2523918", "zone", "Palermo", "Palermo, Sicilia, Italia", "IT", "", 140, ""],
  ["R-tenerife", "region", "Tenerife", "Tenerife, Canarias, España", "ES", "", 320, ""],
  ["D2511174", "locality", "Puerto de la Cruz", "Puerto de la Cruz, Tenerife, España", "ES", "", 60, ""],
  ["R-patagonia", "region", "Patagonia", "Patagonia", "", "", 900, ""],
];

function csv() {
  const head = "id,kind,name,label,country_code,parent_id,hotel_count,latitude,longitude,population,other_names\n";
  return head + DESTS.map((d) => [d[0], d[1], d[2], `"${d[3]}"`, d[4], d[5], d[6], "", "", "", d[7]].join(",")).join("\n") + "\n";
}

function svg(n) {
  const hues = [150, 40, 200, 10, 280, 100];
  const h = hues[n % hues.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},45%,55%)"/><stop offset="1" stop-color="hsl(${h + 40},50%,30%)"/></linearGradient></defs><rect width="800" height="500" fill="url(#g)"/><circle cx="640" cy="120" r="60" fill="hsl(50,90%,70%)" opacity=".8"/><path d="M0 380 L200 220 L360 360 L520 200 L800 400 L800 500 L0 500Z" fill="rgba(0,0,0,.25)"/></svg>`;
}

const HOTELS = [
  { title: "Hotel Lago Escondido", stars: 4, price: 312, city: "San Carlos de Bariloche", features: ["Pileta climatizada", "Spa", "Estacionamiento", "Wifi"] },
  { title: "Posada del Cerro", stars: 3, price: 188, city: "San Carlos de Bariloche", features: ["Desayuno", "Wifi"] },
  { title: "Gran Hotel Nahuel", stars: 5, price: 540, city: "San Carlos de Bariloche", features: ["Pileta", "Spa", "Gimnasio", "Admite mascotas"] },
  { title: "Cabañas Arrayanes", stars: 3, price: 230, city: "Villa La Angostura", features: ["Cocina", "Estacionamiento"] },
];
// Más hoteles para probar paginado con cursor, filtros y cantidades (como un destino real de demo).
const EXTRA_FEATS = [["Pileta", "Wifi"], ["Wifi"], ["Spa", "Desayuno"], ["Estacionamiento"], [], ["Pileta", "Gimnasio", "Wifi"]];
for (let k = 0; k < 41; k++) {
  HOTELS.push({
    title: `Hotel de prueba ${k + 1}`,
    stars: [2, 3, 3, 4, 4, 5, 0][k % 7],
    price: 60 + ((k * 37) % 400),
    city: "San Carlos de Bariloche",
    features: EXTRA_FEATS[k % EXTRA_FEATS.length],
    ioL: k % 3 === 0,
  });
}
const FEATURE_RX = { PILETA: /pileta/i, SPA: /spa/i, WIFI: /wifi/i, ESTACIONAMIENTO: /estacionamiento/i, GIMNASIO: /gimnasio/i, DESAYUNO: /desayuno/i, MASCOTAS: /mascotas/i, COCINA: /cocina/i };
const CATALOG = [
  ["PILETA", "Pileta", "bienestar"], ["SPA", "Spa", "bienestar"], ["GIMNASIO", "Gimnasio", "bienestar"], ["WIFI", "Wifi", "servicios"],
  ["ESTACIONAMIENTO", "Estacionamiento", "servicios"], ["DESAYUNO", "Desayuno", "servicios"], ["MASCOTAS", "Acepta mascotas", "servicios"],
  ["COCINA", "Cocina", "confort"], ["FRENTE_AL_LAGO", "Frente al lago", "ubicacion"],
];
const featIds = (h) => Object.entries(FEATURE_RX).filter(([, rx]) => h.features.some((f) => rx.test(f))).map(([id]) => id);
const sessions = new Map();

const ACTIVITIES = [
  { title: "Cabalgata al atardecer", price: 45, minutes: 150, meeting: "Estancia Los Pinos" },
  { title: "Kayak en el lago", price: 60, minutes: 180, meeting: "Bahía López" },
];

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(body));
}

function nights(a, b) {
  return Math.max(1, Math.round((Date.parse(b) - Date.parse(a)) / 86400000));
}

function addDays(iso, d) {
  const x = new Date(`${iso}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
}

function hotelProduct(i) {
  const h = HOTELS[i];
  return {
    id: `tuki:hotel:H${1000 + i}`,
    kind: "accommodation",
    title: h.title,
    description:
      "Frente al lago, a 10 minutos del centro. Habitaciones amplias con vista, desayuno regional y traslado al cerro en temporada de invierno.\nIdeal para familias y parejas.",
    location: { address: `Av. Bustillo km ${3 + i}`, city: h.city, region: "Río Negro", country: "AR", geo: { lat: -41.1, lon: -71.4 } },
    media: [0, 1, 2, 3].map((k) => ({ url: `${BASE}/img/${i * 4 + k}.svg`, type: "image" })),
    attributes: {
      ...(h.stars ? { stars: h.stars } : {}),
      features: h.features,
      ...(process.env.MOCK_FEATURE_IDS ? { feature_ids: featIds(h) } : {}),
      // Contrato del 26-nov (MOCK_V2=1): catálogo por hotel, features_known e idioma de la descripción.
      ...(process.env.MOCK_V2
        ? { catalog_features: featIds(h).map((id) => ({ id, name: CATALOG.find((c) => c[0] === id)?.[1] ?? id })), features_known: h.features.length > 0, description_language: i % 2 ? "en" : "es" }
        : {}),
    },
  };
}

function activityProduct(i) {
  const a = ACTIVITIES[i];
  return {
    id: `tuki:product:A${2000 + i}`,
    kind: "activity",
    title: a.title,
    description: "Salida guiada con equipo incluido. Apta para principiantes.",
    location: { city: "San Carlos de Bariloche", region: "Río Negro", country: "AR" },
    media: [{ url: `${BASE}/img/${10 + i}.svg`, type: "image" }],
    attributes: {
      duration_minutes: a.minutes,
      meeting_point: a.meeting,
      timezone: "America/Argentina/Buenos_Aires",
      inclusions: ["Guía bilingüe", "Equipo"],
      exclusions: ["Traslado"],
    },
  };
}

function hotelOffers(i, q, partySize) {
  const n = nights(q.time.start, q.time.end);
  const base = HOTELS[i].price;
  const rooms = [
    ["Doble estándar", "BB", 1, true],
    ["Doble superior vista lago", "HB", 1.35, true],
    ["Doble estándar", "RO", 0.88, false],
  ];
  return rooms.map(([name, board, mult, refundable]) => {
    const id = `tuki:offer:${randomUUID().replace(/-/g, "").slice(0, 20)}`;
    const total = (base * mult * n * Math.max(1, partySize / 2)).toFixed(2);
    const freeUntil = new Date(Date.parse(q.time.start) - 3 * 86400000).toISOString();
    const offer = {
      id,
      product_id: `tuki:hotel:H${1000 + i}`,
      travel_window: { kind: "stay", check_in: q.time.start, check_out: q.time.end },
      price: { total: { amount: total, currency: "USD" }, taxes: { amount: (total * 0.1).toFixed(2), currency: "USD" }, refundable: refundable ? "refundable" : "non_refundable" },
      availability: { status: "available", quantity_remaining: i === 1 ? 2 : 8 },
      rules: [
        { code: "room_name", value: name },
        { code: "board_basis", value: HOTELS[i].ioL ? ({ BB: "7", HB: "11", RO: "17" })[board] : board },
        ...(refundable ? [] : [{ code: "non_refundable", value: true }]),
        ...(process.env.MOCK_V2
          ? [
              { code: "meal_plan", value: HOTELS[i].ioL && board === "HB" ? "unknown" : ({ BB: "breakfast", HB: "half_board", RO: "room_only" })[board], notes: HOTELS[i].ioL && board === "HB" ? "Régimen sin confirmar" : ({ BB: "Desayuno incluido", HB: "Media pensión", RO: "Solo alojamiento" })[board] },
              ...(refundable ? [{ code: "free_cancellation_until", value: freeUntil }] : []),
            ]
          : []),
      ],
      policies: [
        {
          type: "cancellation",
          terms: refundable
            ? [
                { effective_to: freeUntil, penalty: { kind: "amount", amount: { amount: "0.00", currency: "USD" } }, refundable: true },
                { effective_from: freeUntil, penalty: { kind: "percent", percent: 100 }, refundable: false },
              ]
            : [{ penalty: { kind: "percent", percent: 100 }, refundable: false }],
        },
      ],
    };
    offers.set(id, offer);
    return offer;
  });
}

function activityOffers(i, q, partySize) {
  const out = [];
  const days = Math.min(3, nights(q.time.start, q.time.end) + 1);
  for (let d = 0; d < days; d++) {
    for (const hour of ["10:00", "16:30"]) {
      const day = addDays(q.time.start, d);
      const starts = new Date(`${day}T${hour}:00-03:00`).toISOString();
      const id = `tuki:offer:${randomUUID().replace(/-/g, "").slice(0, 20)}`;
      const offer = {
        id,
        product_id: `tuki:product:A${2000 + i}`,
        travel_window: { kind: "timeslot", starts_at: starts },
        allocation: { kind: "other", payload: { option_id: "std", option_name: "Salida grupal" } },
        price: { total: { amount: (ACTIVITIES[i].price * partySize).toFixed(2), currency: "USD" }, refundable: "refundable" },
        availability: { status: "available", quantity_remaining: 3, hold_supported: true },
        policies: [{ type: "cancellation", terms: [{ effective_to: new Date(Date.parse(starts) - 86400000).toISOString(), penalty: { kind: "percent", percent: 0 }, refundable: true }, { effective_from: new Date(Date.parse(starts) - 86400000).toISOString(), penalty: { kind: "percent", percent: 100 }, refundable: false }] }],
      };
      offers.set(id, offer);
      out.push(offer);
    }
  }
  return out;
}

// --- Backoffice de mentira (§24): un usuario de la agencia 1 para probar Gestión ---
// agencia@demo.com / clave-de-agencia-123 (admin) · lectura@demo.com / clave-de-agencia-123 (solo lectura)
const SEATS = {
  "agencia@demo.com": { user_id: 7, role: "admin" },
  "lectura@demo.com": { user_id: 8, role: "read_only" },
};
const seatSessions = new Map();

async function backoffice(req, res, path) {
  if (path === "/__principals") return json(res, 200, { widget: widgetPrincipals, owners: [...owners.entries()] });
  if (path === "/auth/login" && req.method === "POST") {
    const b = await body(req);
    const seat = SEATS[String(b.email).toLowerCase()];
    if (!seat || b.password !== "clave-de-agencia-123") return json(res, 401, { detail: { error: "invalid_credentials" } });
    const token = `jwt-${randomUUID()}`;
    seatSessions.set(token, { ...seat, email: b.email });
    res.setHeader("Set-Cookie", `tuki_session=${token}; HttpOnly; Secure; SameSite=Lax; Path=/`);
    return json(res, 200, { status: "ok", ...seat, email: b.email, agency_id: 1, agency_name: "Tuki Demo Agency" });
  }
  const token = /tuki_session=([^;]+)/.exec(req.headers.cookie ?? "")?.[1];
  const seat = token && seatSessions.get(token);
  if (path === "/auth/logout") {
    if (token) seatSessions.delete(token);
    return json(res, 200, { status: "ok" });
  }
  if (!seat) return json(res, 401, { detail: { error: "not_authenticated" } });
  if (path.startsWith("/orders") && req.method === "GET" && path.split("/").length === 2) {
    const list = [...orders.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return json(res, 200, { orders: list, summaries: {}, notes: {}, limit: 300, offset: 0 });
  }
  const m = /^\/orders\/([^/]+)\/(approve|reject|issuer-action)$/.exec(path);
  if (m && req.method === "POST") {
    if (seat.role === "read_only") return json(res, 403, { detail: { error: "forbidden_role" } });
    const order = orders.get(decodeURIComponent(m[1]));
    if (!order) return json(res, 404, { detail: { error: "order_not_found" } });
    const b = await body(req);
    const f = order.documents[0].raw.flight;
    const now = new Date().toISOString();
    if (m[2] === "approve" || m[2] === "reject") {
      if (order.status !== "draft") return json(res, 409, { detail: { error: "invalid_order_state" } });
      f.approval = { ...f.approval, status: m[2] === "approve" ? "approved" : "rejected", decided_at: now, by: seat.email, ...(b.reason ? { reason: b.reason } : {}) };
      if (m[2] === "approve") {
        order.status = "pending_supplier";
        f.ticketing_status = "booked";
        f.booking_references = [{ system: "sandbox", locator: "QX7K2M", kind: "airline" }];
        f.ticketing_time_limit = new Date(Date.now() + 20 * 3600 * 1000).toISOString();
        f.time_limit_source = "estimated";
      } else order.status = "released";
    } else {
      if (order.status !== "pending_supplier") return json(res, 409, { detail: { error: "invalid_order_state" } });
      if (b.action === "ticketed") {
        if (!b.tickets || b.tickets.length !== order.traveler_data.length) return json(res, 422, { detail: { error: "tickets_required" } });
        f.tickets = b.tickets;
        f.ticketing_status = "ticketed";
        order.status = "confirmed";
      } else if (b.action === "problem") f.problem = { note: b.note };
      else {
        order.status = b.action === "cancelled" ? "cancelled" : "released";
        f.ticketing_status = b.action;
      }
    }
    order.updated_at = now;
    return json(res, 200, { order, summary: {} });
  }
  return json(res, 404, { detail: { error: "not_found" } });
}

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString();
  return raw ? JSON.parse(raw) : {};
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, BASE);
    const p = url.pathname;
    if (p.startsWith("/img/")) {
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      return res.end(svg(parseInt(p.slice(5), 10) || 0));
    }
    if (p.startsWith("/backoffice-api/")) return backoffice(req, res, p.slice("/backoffice-api".length));
    if (p.startsWith("/widget/")) {
      if (req.headers.origin !== "http://localhost:3000" && req.headers.origin !== "https://deviajes.com") {
        return json(res, 403, { error: "origin_not_allowed" });
      }
      const key = url.searchParams.get("key");
      if (p === "/widget/v1/config") return json(res, key === WIDGET_KEY ? 200 : 404, key === WIDGET_KEY ? { assistant_name: "Agentuki", welcome_message: null, suggested_questions: [] } : { error: "widget_not_found" });
      if (p === "/widget/v1/history") return json(res, 200, { messages: chats.get(url.searchParams.get("visitor_id")) ?? [], handed_off: false });
      if (p === "/widget/v1/contact") return json(res, 200, { ok: true });
      if (p === "/widget/v1/messages") {
        const b = await body(req);
        if (b.key !== WIDGET_KEY) return json(res, 404, { error: "widget_not_found" });
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(b.visitor_id)) return json(res, 422, { error: "invalid_visitor_id" });
        // Como el protocolo: el principal solo cuenta si viene con el token de la agencia.
        if (req.headers.authorization === `Bearer ${TOKEN}`) widgetPrincipals.push(principalOf(req));
        await sleep(1200);
        const reply = `Para ${b.text.slice(0, 40)}… te recomiendo **Hotel Lago Escondido** (4 estrellas, pileta climatizada). Total aprox. USD 1.248 por 4 noches con desayuno. Link: https://ejemplo.com/reserva/123`;
        const list = chats.get(b.visitor_id) ?? [];
        list.push({ role: "user", content: b.text, images: [] }, { role: "assistant", content: reply, images: [{ url: `${BASE}/img/1.svg` }] });
        chats.set(b.visitor_id, list);
        return json(res, 200, { reply, images: [{ url: `${BASE}/img/1.svg`, caption: "" }], handed_off: false });
      }
      return json(res, 404, { error: "not_found" });
    }
    if (!p.startsWith("/api/")) return json(res, 404, { error: "not_found" });
    if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { code: "unknown_token", category: "authentication", message: "Unknown token" });
    const route = p.slice(4);

    if (route === "/capabilities")
      return json(res, 200, { supported_kinds: ["accommodation", "activity", "flight"], operations: { search: true, create_order: true }, payments: { supported_schemes: ["other"] } });
    if (route === "/hotels") {
      if (!process.env.MOCK_V2) return json(res, 404, { code: "not_found", category: "not_found", message: "Not found" });
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const hotels = HOTELS.map((h, i) => ({ h, i }))
        .filter(({ h }) => h.title.toLowerCase().includes(q))
        .slice(0, Number(url.searchParams.get("limit") || 10))
        .map(({ h, i }) => ({ product_id: `tuki:hotel:H${1000 + i}`, name: h.title, city: h.city, destination: { id: "D3855974", name: "Bariloche", label: "San Carlos de Bariloche, Río Negro, Argentina", kind: "locality" }, stars: h.stars || undefined, image_url: `${BASE}/img/${i * 4}.svg` }));
      return json(res, 200, { query: q, limit: 10, hotels });
    }
    if (route === "/features")
      return json(res, 200, { features: CATALOG.map(([id, name, group]) => ({ id, name, scope: "HOTEL", group })) });
    if (route === "/destinations/export.csv") {
      res.writeHead(200, { "Content-Type": "text/csv" });
      return res.end(csv());
    }
    if (route === "/destinations") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      const found = DESTS.filter((d) => d[2].toLowerCase() === q).map((d) => ({ id: d[0], kind: d[1], name: d[2], label: d[3], country_code: d[4] || undefined, hotel_count: d[6] }));
      return json(res, 200, { destinations: found, total: found.length, limit: 20, offset: 0 });
    }
    if (route === "/search") {
      const b = await body(req);
      await sleep(900);
      const q = b.query;
      const partySize = b.context.party?.length ?? 2;
      const place = q.intent?.place?.id;
      if (place === "R-patagonia") {
        return json(res, 200, {
          results: [],
          pagination: { page: 1, page_size: 20, total_products: 0, total_pages: 0, has_more: false },
          destination: { status: "too_broad", input: place, searched_by: "none", message: "Too broad", destination: { id: "R-patagonia", name: "Patagonia", label: "Patagonia", kind: "region", hotel_count: 900 }, subdestinations: DESTS.slice(0, 2).map((d) => ({ id: d[0], kind: d[1], name: d[2], label: d[3], hotel_count: d[6] })) },
        });
      }
      let results;
      if (q.kind === "flight") {
        results = FLIGHTS.filter((r) => q.flight_options?.max_stops !== 0 || r.product.attributes.slices.every((s) => s.stops === 0));
        if (!q.time?.end) {
          // Solo ida: se queda con el primer tramo de cada itinerario.
          results = results.map((r) => ({ ...r, product: { ...r.product, attributes: { ...r.product.attributes, trip_type: "one_way", slices: r.product.attributes.slices.slice(0, 1) } } }));
        }
        // Como MKTE AIR: el motor cotiza en pesos y dólares (1 USD = $ 1.956) y responde en la moneda del contexto.
        const ars = String(b.context?.currency ?? "").toUpperCase() === "ARS";
        const toArs = (m) => ({ amount: (Number(m.amount) * 1956).toFixed(2), currency: "ARS" });
        results = results.map((r) => ({
          ...r,
          offers: r.offers.map((o) => {
            const usd = o.price.total;
            const flight = { ...o.attributes.flight, alt_price: ars ? usd : toArs(usd) };
            return ars ? { ...o, price: { ...o.price, total: toArs(usd), base: undefined, taxes: undefined }, attributes: { ...o.attributes, flight } } : { ...o, attributes: { ...o.attributes, flight } };
          }),
        }));
        for (const r of results) for (const o of r.offers) {
          offers.set(o.id, o);
          flightProductOf.set(o.id, r.product);
        }
      } else if (q.kind === "activity") {
        const ids = q.product_ids;
        results = ACTIVITIES.map((_, i) => i)
          .filter((i) => !ids || ids.includes(`tuki:product:A${2000 + i}`))
          .map((i) => ({ product: activityProduct(i), ...(q.time ? { offers: activityOffers(i, q, partySize) } : {}) }));
      } else {
        const ids = q.product_ids;
        let idx = HOTELS.map((_, i) => i).filter((i) => !ids || ids.includes(`tuki:hotel:H${1000 + i}`));
        const feats = q.filters?.features ?? [];
        for (const f of feats) {
          const rx = FEATURE_RX[f.toUpperCase()];
          if (rx) idx = idx.filter((i) => HOTELS[i].features.some((t) => rx.test(t)));
        }
        if (q.filters?.min_stars) idx = idx.filter((i) => HOTELS[i].stars >= q.filters.min_stars);
        results = idx.map((i) => ({ product: hotelProduct(i), ...(q.time ? { offers: hotelOffers(i, q, partySize) } : {}) }));
        if (q.sort?.by === "price") results.sort((a, b) => Number(a.offers?.[0]?.price.total.amount ?? 0) - Number(b.offers?.[0]?.price.total.amount ?? 0));
      }
      const pg = b.pagination ?? {};
      if (pg.cursor && sessions.has(pg.cursor)) results = sessions.get(pg.cursor);
      const cursor = pg.cursor ?? `c${randomUUID().slice(0, 8)}`;
      sessions.set(cursor, results);
      const size = pg.page_size ?? 10;
      const page = pg.page ?? 1;
      const total = results.length;
      return json(res, 200, {
        results: results.slice((page - 1) * size, page * size),
        pagination: { page, page_size: size, total_products: total, total_pages: Math.ceil(total / size), has_more: page * size < total, cursor },
        destination: place ? { status: "resolved", input: place, searched_by: "destination", message: "ok", destination: { id: place, name: "Bariloche", label: DESTS.find((d) => d[0] === place)?.[3] ?? place, kind: "locality", hotel_count: 10 } } : undefined,
        ...(q.filters?.features ? { filter_report: { mode: "lenient", features: [], resolved: [], unrecognized: q.filters.features.filter((f) => f.toLowerCase() === "frente al mar") } } : {}),
      });
    }
    if (route === "/quote_offer") {
      const b = await body(req);
      await sleep(600);
      const o = offers.get(b.offer_id);
      if (!o) return json(res, 404, { code: "offer_not_found", category: "not_found", message: "Offer not found" });
      return json(res, 200, o);
    }
    if (route === "/create_order") {
      const b = await body(req);
      await sleep(1200);
      const o = offers.get(b.offer_ids[0]);
      if (!o) return json(res, 404, { code: "offer_not_found", category: "not_found", message: "Offer not found" });
      const id = `tuki:order:${randomUUID().replace(/-/g, "").slice(0, 16).toUpperCase()}`;
      const now = new Date().toISOString();
      if (o.attributes?.flight) {
        const prod = flightProductOf.get(o.id);
        if (b.traveler_data.some((t) => !t.birth_date || !t.gender)) return json(res, 422, { code: "requirements_missing", category: "validation", message: "Passengers need birth_date and gender" });
        const order = {
          id,
          status: "draft",
          items: [{ id: "tuki:item:1", offer_id: o.id, quantity: b.traveler_data.length, price_at_purchase: o.price }],
          total_price: { total: o.price.total },
          traveler_data: b.traveler_data,
          contact: b.contact,
          documents: [{ type: "confirmation", raw: { flight: {
            itinerary: { fare_family: o.attributes.flight.fare_family?.name, legs: prod.attributes.slices.map((s, si) => ({ origin: s.origin.iata, destination: s.destination.iata, departure_local: s.departure.local, arrival_local: s.arrival.local, flights: s.segments.map((g) => `${g.marketing_carrier.code} ${g.flight_number}`), segments: s.segments.map((g) => ({ flight: `${g.marketing_carrier.code} ${g.flight_number}`, origin: g.origin.iata, destination: g.destination.iata, departure_local: g.departure.local, arrival_local: g.arrival.local, origin_terminal: null, destination_terminal: null, operating_carrier: g.marketing_carrier.code, cabin: "economy" })), baggage: { personal_item: { status: "included", pieces: 1 }, ...(o.attributes.flight.per_segment.find((p) => p.slice_index === si)?.baggage ?? {}) } })) },
            approval: { status: "pending", requested_at: now }, booking_references: [], ticketing_status: "not_booked", ticketing_time_limit: null, time_limit_source: "unknown", outcome_unknown: false,
          } } }],
          created_at: now,
          updated_at: now,
        };
        orders.set(id, order);
        return json(res, 200, order);
      }
      const order = {
        id,
        status: o.travel_window.kind === "timeslot" ? "pending_supplier" : "confirmed",
        items: [{ id: `tuki:item:1`, offer_id: o.id, price_at_purchase: o.price }],
        total_price: o.price,
        traveler_data: b.traveler_data,
        contact: b.contact,
        payment_requests: [{ id: "tuki:pay:1", scheme: "other", purpose: "initial", requires_user_action: true, amount: o.price.total, payload: { provider: "alohapay", url: `https://pay.example.com/l/${id.slice(-8)}`, link_id: "L1", status: "pending" } }],
        documents: [{ type: "confirmation", locator: `RG-${Math.floor(Math.random() * 90000 + 10000)}` }],
        created_at: now,
        updated_at: now,
      };
      orders.set(id, order);
      const who = principalOf(req);
      if (who) owners.set(id, who.key);
      return json(res, 200, order);
    }
    if (route === "/get_order") {
      const b = await body(req);
      const o = orders.get(b.order_id);
      if (!o) return json(res, 404, { code: "order_not_found", category: "not_found", message: "Order not found" });
      if (!canManage(req, b.order_id)) return json(res, 403, { code: "order_access_required", category: "authorization", message: "Not yours" });
      return json(res, 200, o);
    }
    if (route === "/list_extras" || route === "/quote_change" || route === "/apply_change") {
      const b = await body(req);
      const o = orders.get(b.order_id);
      if (!o) return json(res, 404, { code: "order_not_found", category: "not_found", message: "Order not found" });
      if (!canManage(req, b.order_id)) return json(res, 403, { code: "order_access_required", category: "authorization", message: "Not yours" });
      const cur = o.total_price.total.currency;
      const total = Number(o.total_price.total.amount);
      const m = (n) => ({ amount: n.toFixed(2), currency: cur });
      if (route === "/list_extras") {
        await sleep(500);
        return json(res, 200, {
          order_id: o.id,
          extras: [
            { id: `tuki:offer:HB${o.id.slice(-6)}`, order_id: o.id, category: "meal_plan", mode: "change", code: "half_board", title: "Media pensión", description: "Cancelación gratis hasta 2030-04-01T00:00:00Z", price: { total: m(total + 180) }, additional_charge: m(180), guaranteed: true },
            ...REQUESTS.map(([code, title, note]) => ({ id: `tuki:extra:${code}`, order_id: o.id, category: "request", mode: "request", code, title, guaranteed: false, ...(note ? { requires_note: true } : {}) })),
          ],
        });
      }
      if (route === "/quote_change") {
        await sleep(500);
        const s = b.spec;
        let delta = {};
        let newTotal = total;
        const notes = [];
        if (s.kind === "cancel") {
          delta = { refund_amount: m(total) };
          newTotal = 0;
          notes.push("Free cancellation");
        } else if (s.kind === "add_extra" && s.extra_id.startsWith("tuki:offer:")) {
          delta = { additional_charge: m(180) };
          newTotal = total + 180;
          notes.push("The new option is booked first and then the current booking is cancelled.", `New total: ${newTotal.toFixed(2)} ${cur}.`);
        } else if (s.kind === "add_extra") {
          const r = REQUESTS.find(([c]) => `tuki:extra:${c}` === s.extra_id);
          if (!r) return json(res, 404, { code: "extra_not_found", category: "not_found", message: "No extra" });
          if (r[2] && !s.note) return json(res, 422, { code: "note_required", category: "validation", message: "Note" });
          notes.push("Request to the hotel, subject to availability; not charged by the agency.");
        } else if (s.kind === "replace_offer") {
          const nw = offers.get(s.new_offer_id);
          if (!nw) return json(res, 404, { code: "offer_not_found", category: "not_found", message: "Offer not found" });
          newTotal = Number(nw.price.total.amount);
          const diff = newTotal - total;
          delta = diff > 0 ? { additional_charge: m(diff) } : diff < 0 ? { refund_amount: m(-diff) } : {};
          notes.push("The new option is booked first and then the current booking is cancelled.", `New total: ${newTotal.toFixed(2)} ${cur}.`);
        }
        const id = `tuki:change_quote:${randomUUID().slice(0, 8).toUpperCase()}`;
        const q = { id, order_id: o.id, spec: s, resulting_order_preview: { items: o.items, total_price: { total: m(newTotal) }, notes }, delta, valid_until: new Date(Date.now() + 600000).toISOString() };
        changeQuotes.set(id, q);
        return json(res, 200, q);
      }
      const q = changeQuotes.get(b.quote_id);
      if (!q) return json(res, 404, { code: "quote_not_found", category: "not_found", message: "Quote expired" });
      if (q.order_id !== o.id) return json(res, 422, { code: "quote_order_mismatch", category: "validation", message: "Other order" });
      await sleep(800);
      const now = new Date().toISOString();
      if (q.spec.kind === "cancel") o.status = "cancelled";
      if (q.spec.kind === "update_fields" && q.spec.fields.contact) o.contact = { ...o.contact, ...q.spec.fields.contact };
      o.total_price = q.resulting_order_preview.total_price.total.amount === "0.00" ? o.total_price : q.resulting_order_preview.total_price;
      if (q.delta.additional_charge) {
        o.payment_requests = [...(o.payment_requests ?? []), { id: `tuki:payreq:${q.id.slice(-8)}`, scheme: "other", purpose: "additional_charge", requires_user_action: true, amount: q.delta.additional_charge, payload: { provider: "alohapay", url: `https://pay.example.com/c/${q.id.slice(-8)}`, link_id: "C1", status: "active" } }];
      }
      o.updated_at = now;
      return json(res, 200, { id: `tuki:change_result:${q.id.slice(-8)}`, order_id: o.id, spec: q.spec, status: "applied", order: o, created_at: now });
    }
    return json(res, 404, { code: "not_found", category: "not_found", message: route });
  })
  .listen(PORT, () => console.log(`mock protocol on ${BASE}`));
