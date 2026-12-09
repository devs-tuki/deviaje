import "server-only";

/**
 * Configuración del portal. Todo sale de variables de entorno:
 * en producción apunta a la agencia de RG Turismo en el protocolo de prod,
 * en preview/demo a la agencia demo del protocolo de demo.
 */
function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

function optional(name: string, fallback = ""): string {
  return process.env[name] ?? fallback;
}

export const env = {
  /** Base de la API REST del protocolo, sin barra final. Ej: https://tuki-protocol-demo.tukiclub.com/api */
  get protocolApi() {
    return required("TUKI_API_URL").replace(/\/+$/, "");
  },
  /** Token de la agencia (RG en prod, demo en demo). Nunca llega al navegador. */
  get protocolToken() {
    return required("TUKI_API_TOKEN");
  },
  /** Base de los endpoints del widget (Agentuki). Ej: https://tuki-protocol-demo.tukiclub.com/widget */
  get widgetApi() {
    return optional("TUKI_WIDGET_URL").replace(/\/+$/, "");
  },
  /** Clave pública del widget de la misma agencia (pk_...). */
  get widgetKey() {
    return optional("TUKI_WIDGET_KEY");
  },
  /** Origen con el que el portal le habla al widget; tiene que estar en los dominios del widget. */
  get widgetOrigin() {
    return optional("TUKI_WIDGET_ORIGIN", "https://deviajes.com");
  },
  get databaseUrl() {
    return required("DATABASE_URL");
  },
  /** Secreto para firmar las sesiones (32+ caracteres). */
  get sessionSecret() {
    return required("SESSION_SECRET");
  },
  /** Emails con acceso a /admin, separados por coma. */
  get adminEmails(): string[] {
    return optional("ADMIN_EMAILS")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  },
  /** Código para crear las cuentas de ADMIN_EMAILS: /registro?codigo=... Sin él nadie puede tomar un email admin. */
  get adminSignupCode() {
    return optional("ADMIN_SIGNUP_CODE");
  },
  /** "true": las cuentas nuevas quedan pendientes hasta que un admin las aprueba. */
  get requireApproval() {
    return optional("REQUIRE_APPROVAL", "false") === "true";
  },
  get currency() {
    return optional("DEFAULT_CURRENCY", "USD");
  },
  /** Leyenda legal del pie (razón social, legajo). */
  get legalFooter() {
    return optional("LEGAL_FOOTER");
  },
  // --- Gestión: la agencia entra con su usuario del backoffice del protocolo ---
  /** API del backoffice del protocolo. Por defecto, el mismo servidor que TUKI_API_URL en /backoffice-api. */
  get backofficeApi() {
    const explicit = optional("TUKI_BACKOFFICE_API_URL").replace(/\/+$/, "");
    if (explicit) return explicit;
    return required("TUKI_API_URL").replace(/\/+$/, "").replace(/\/api$/, "") + "/backoffice-api";
  },
  /** Número de la agencia del protocolo de este portal (la del token). Solo sus usuarios entran a Gestión. */
  get agencyId(): number | null {
    const n = parseInt(optional("TUKI_AGENCY_ID"), 10);
    return Number.isFinite(n) ? n : null;
  },
  /** Pantallas del backoffice, para "Más configuración" (agente, canales, proveedores). Sin valor no se muestra el enlace. */
  get backofficeWebUrl() {
    return optional("BACKOFFICE_WEB_URL").replace(/\/+$/, "");
  },
  /** Dirección pública del portal, para los enlaces de los mails. */
  get appUrl() {
    return optional("APP_URL", "https://deviajes.com").replace(/\/+$/, "");
  },

  // --- Mails (Resend). Sin RESEND_API_KEY no se manda nada y el portal sigue igual. ---
  get resendKey() {
    return optional("RESEND_API_KEY");
  },
  /** Solo para pruebas locales: otra dirección que reciba los mails en vez de Resend. */
  get mailApiUrl() {
    return optional("MAIL_API_URL", "https://api.resend.com/emails");
  },
  /** Remitente verificado en Resend. Ej: "deviajes <avisos@deviajes.com>" */
  get mailFrom() {
    return optional("MAIL_FROM");
  },
  /** Quiénes de la agencia reciben los avisos de vuelos para aprobar y emitir (separados por coma). */
  get agencyNotifyEmails(): string[] {
    return optional("AGENCY_NOTIFY_EMAILS")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
  },

  /** "demo" muestra una franja que avisa que las reservas son de prueba. */
  get environmentLabel() {
    return optional("PORTAL_ENV", "demo");
  },
};
