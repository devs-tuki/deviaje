# deviajes.com

Portal B2B para vendedores de viajes que consume Tuki Protocol. Para buscar hay que tener cuenta.

- **Busca y reserva** todo lo que el protocolo le ofrece a la agencia (alojamiento y actividades hoy; las pestañas salen de `GET /capabilities`, así que una vertical nueva aparece sola).
- **Reserva** con revalidación de precio (`quote_offer`) y `create_order`; guarda cada reserva por vendedor y muestra el link de pago (AlohaPay) para mandar por WhatsApp.
- **Agentuki** integrado: usa los endpoints del widget web de la misma agencia, desde el servidor, con una conversación por vendedor.
- **Administración** (`ADMIN_EMAILS`): vendedores (aprobar, suspender, nueva contraseña) y todas las reservas.

## Buscador, filtros y Agentuki (v2, 26-nov-2026)

- **Buscador único:** destinos y hoteles en la misma lista (`/api/destinos`). Los destinos salen de un índice en la base del portal
  (`dest_index` + `dest_terms`), que se refresca a diario (cron de `vercel.json` → `/api/cron/destinos`) y en segundo plano si está vacío o viejo.
  Los hoteles salen de `GET /hotels` del protocolo cuando exista (hoy 404, se saltea) y de los hoteles que ya aparecieron en búsquedas (`hotels_seen`).
- **Resultados:** `/api/buscar` con `mode: "list"` trae todo el resultado (primera página de 100 y el resto con el cursor) en formato compacto
  (`lib/listing.ts`). Filtros con cantidades y orden en el navegador (`lib/filtering.ts`): presupuesto por noche, estrellas, régimen,
  cancelación gratis y las características del catálogo (`GET /features`). Las características se filtran en el protocolo (modo estricto)
  hasta que el producto traiga sus IDs; entonces se filtran y cuentan en el navegador solas (`featureIdsOf` en `lib/facts.ts`).
- **Régimen y cancelación gratis:** `lib/facts.ts` lee los campos normalizados del protocolo cuando lleguen y mientras tanto traduce solo
  los códigos seguros (Juniper) y calcula la cancelación gratis desde la política (D3). Los códigos numéricos de iOL quedan "sin informar".
- **Agentuki:** cada mensaje viaja con una indicación de "te escribe un vendedor" (no se muestra). Comparar hoteles y tarifas arma el pedido con los datos.

## Vuelos (9-dic-2026)

- **Pestaña Vuelos** cuando el protocolo la ofrece (`GET /capabilities`). Buscador propio por ruta (`components/flights`): origen y destino por aeropuerto
  o código de ciudad (BUE = Ezeiza + Aeroparque), ida y vuelta o solo ida, cabina, solo directos, con valija, y la edad de cada menor (la aerolínea
  cobra por tipo de pasajero: bebé <2, menor 2 a 11, adulto 12+).
- **Aeropuertos:** `lib/data/airports.json` sale de la tabla del protocolo (`tuki-protocol/src/tuki_protocol/data/airports.csv.gz` + `METRO_CODES`).
  Nombres en castellano (Nueva York, Londres, San Pablo) en `lib/airports.ts`.
- **Resultados:** cada itinerario con hasta 4 tarifas (equipaje, cambios, devolución). "No informado" es un estado, nunca cero. Filtros de escalas,
  valija y aerolínea en el navegador.
- **Reserva:** vuelve a cotizar, pide nombre como en el documento, fecha de nacimiento, sexo y documento (obligatorio si el vuelo es internacional o la
  fuente lo exige) y que el vendedor confirme que le explicó al cliente equipaje, condiciones y emisión. `create_order` deja un **borrador**:
  nada llega a la aerolínea hasta que una persona de la agencia lo aprueba (backoffice del protocolo). Estados en `lib/flights.ts` (`flightStatus`):
  "confirmada" solo cuando está emitida.
- **Probar local:** `node scripts/mock-protocol.mjs` ya responde vuelos (`scripts/mock-flights.json`, salida real del sandbox del protocolo, NQN ⇄ AEP).

## Gestión: la agencia dentro del portal (9-dic-2026)

- **Un sistema por persona.** El vendedor usa deviajes. La agencia también: entra con **su usuario del backoffice de Tuki**
  ("Ingresá con tu usuario de la agencia") y ve la pestaña **Gestión**. El backoffice queda para configurar (agente, canales, proveedores),
  con un enlace "Más configuración".
- **Los permisos los decide el backoffice, no deviajes.** deviajes valida el usuario contra `/backoffice-api/auth/login`, guarda esa
  sesión cifrada en el servidor (`operator_sessions`, AES-256-GCM con clave derivada de `SESSION_SECRET`) y la usa en cada acción. El
  backoffice controla rol y agencia en cada pedido. Solo entran usuarios de `TUKI_AGENCY_ID`. Al salir del portal se cierra también la
  sesión del backoffice.
- **Vuelos:** "Para aprobar" (aprobar y reservar, rechazar con motivo) y "Para emitir" (número de pasaje por pasajero, o cancelada, vencida,
  problema), con quién lo vendió y cuándo vence. Muestra los vuelos de la agencia de todos los canales.
- **Vendedores y todas las reservas:** lo de siempre, ahora dentro de Gestión. Lo ven los admins del portal (`ADMIN_EMAILS`) y los
  usuarios **administradores** de la agencia. Un usuario de solo lectura ve los vuelos pero no puede tocar nada.
- **Mails (Resend):** a la agencia cuando entra un vuelo para aprobar y un resumen diario (cron `/api/cron/vuelos`, 9:07 hora argentina)
  con lo pendiente y lo que vence en menos de 24 h; al vendedor cuando su reserva se reserva, se rechaza o se emite. Sin `RESEND_API_KEY`
  no se manda nada. Cada aviso se manda una sola vez (`mail_log`).
- **Usuario de la agencia en demo:** `bash pms-demo.sh usuario "Tuki Demo Agency" <email>` en CloudShell (genera la clave y la muestra una vez).
- **Probar local:** el protocolo de mentira trae un backoffice: `agencia@demo.com` (admin) y `lectura@demo.com` (solo lectura),
  clave `clave-de-agencia-123`. `MAIL_API_URL` apunta los mails a un receptor local en vez de Resend.

## Voucher del pasajero y equipaje (9-dic-2026)

- **Voucher:** cuando los pasajes están emitidos, la reserva muestra "Voucher para el pasajero": enviar por WhatsApp, ver, copiar el link
  o mandarlo por mail. El link (`/voucher/<id>.<firma>`) se abre sin usuario; la firma es un HMAC con `SESSION_SECRET` (`lib/voucher.ts`),
  así que nadie adivina el de otra reserva. Muestra código de reserva, pasajes, cada vuelo con aeropuerto y terminal, escalas, equipaje
  por tramo, check-in y a qué hora presentarse, y quién lo atiende (el vendedor). Sin precio. "Descargar PDF" usa la impresión del navegador.
  Antes de emitir no hay voucher: no sirve para viajar. El mail de "Emitido" al vendedor trae el link.
- **Equipaje:** se nombra el bolso chico bajo el asiento cuando la tarifa lo informa (`personal_item`, desde el protocolo), el carry-on y la
  valija despachada. Si la tarifa no trae valija, el aviso antes de reservar y el voucher dicen que se compra después en la web de la aerolínea
  con el código de reserva (los motores de vuelos no venden equipaje adicional).
- Los tramos con vuelos, terminales y equipaje salen de la reserva (`raw.flight.itinerary.legs[].segments` / `.baggage`), que el protocolo
  guarda desde el 9-dic-2026; las reservas anteriores muestran el voucher sin equipaje.

## Moneda: botón USD / ARS (9-dic-2026)

- En el encabezado el vendedor elige ver precios en **USD** o **ARS** (cookie `moneda`; por defecto `DEFAULT_CURRENCY`).
- **Vuelos:** la búsqueda manda la moneda elegida al protocolo (`context.currency`) y el motor (MKTE AIR: Amadeus cotiza en pesos y
  dólares) responde y **reserva en esa moneda**, sin convertir. El checkout dice en qué moneda se reserva y muestra el otro precio del motor.
  Si una fuente solo cotiza en una moneda (la simulada, USD), se convierte con "≈".
- **Hoteles y actividades:** se convierten con el **tipo de cambio que carga la agencia en Gestión** (`portal_settings.usd_ars_rate`;
  si no hay, `USD_ARS_RATE`; si tampoco, quedan en su moneda). Se marcan con "≈" y la ficha y el checkout muestran el precio del proveedor.
  La reserva y el link de pago siguen en la moneda del proveedor. El filtro de presupuesto sigue en la moneda del proveedor.
- Código: `lib/money-display.ts` (regla), `components/CurrencyProvider.tsx` (`<Price>`, `usePrice`), `components/CurrencySwitch.tsx`, `lib/currency.ts`.

## Posventa: cancelar, cambiar y agregar (9-dic-2026)

En la ficha de la reserva, "Gestionar la reserva": **cambiar fechas** (hotel) o fecha y horario (actividad), **mejorar la reserva** (mejor régimen u otra habitación del mismo hotel, con la diferencia estimada), **pedidos al hotel** (late check-out, early check-in, llegada tarde, cuna, camas, piso alto, ocasión especial, otro), **datos del titular y contacto** y **cancelar**. Todo se cotiza primero (penalidad, total nuevo, diferencia) y se confirma después. Un cambio que cuesta más genera un link de pago por la diferencia; lo que se devuelve lo hace la agencia a mano. Cada cambio queda en el "Historial de cambios" (tabla `booking_changes`) y en el registro del protocolo.

- **Quién opera (§45 del protocolo):** el portal manda `X-Tuki-Principal` con el token. Las reservas nuevas quedan a nombre del vendedor (`seller`); los administradores operan como la agencia (`operator`). Una reserva anterior a esto (sin dueño en el protocolo) la gestiona su vendedor igual: el portal ya verificó que es suya.
- **Agentuki del portal:** cada mensaje va al widget con el token y el vendedor, así el agente solo ve y cambia las reservas de ese vendedor.
- Se guardan las habitaciones de cada reserva (`bookings.rooms`) para buscar otras fechas con el mismo grupo. En reservas viejas se asume una sola habitación.
- Necesita el protocolo con la posventa (PR #61 de tuki-protocol) en el entorno al que apunta.
- Código: `components/bookings/AfterSales.tsx`, `app/api/reservas/[id]/posventa/route.ts`, `lib/after-sales.ts`, `lib/principal.ts`. Probar local: el protocolo de mentira responde `/list_extras`, `/quote_change` y `/apply_change` y controla el dueño.

## Correr local

```bash
npm install
node scripts/mock-protocol.mjs        # protocolo de mentira en :4010 (token test-token)
cp .env.example .env.local            # apuntar a http://localhost:4010/api y a un Postgres local
npm run dev
```

## Arquitectura

```
Navegador ── Next.js (Vercel) ── /api/* (sesión obligatoria) ── Tuki Protocol REST (token de la agencia)
                 │                                         └─ /widget/v1/* (Agentuki, clave pública)
                 └─ Postgres: vendedores y reservas
```

El token del protocolo nunca llega al navegador. Producción: agencia RG Turismo en el protocolo de prod. Demo: agencia demo en el protocolo de demo.
