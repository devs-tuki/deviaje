import Link from "next/link";

/** Pestañas de Gestión: vuelos de la agencia, vendedores y reservas del portal, y el backoffice para lo demás. */
export function GestionTabs({
  active,
  canManagePortal,
  backofficeUrl,
  pendingSellers = 0,
}: {
  active: "vuelos" | "vendedores" | "reservas";
  canManagePortal: boolean;
  backofficeUrl?: string;
  pendingSellers?: number;
}) {
  const tabs: { key: typeof active; href: string; label: string }[] = [
    { key: "vuelos", href: "/gestion", label: "Vuelos" },
    ...(canManagePortal
      ? [
          { key: "vendedores" as const, href: "/admin", label: pendingSellers ? `Vendedores (${pendingSellers} pendientes)` : "Vendedores" },
          { key: "reservas" as const, href: "/admin?ver=reservas", label: "Todas las reservas" },
        ]
      : []),
  ];
  return (
    <div className="mt-6 flex flex-wrap items-end gap-x-6 gap-y-2 border-b border-line">
      <div role="tablist" className="flex gap-6">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            role="tab"
            aria-selected={active === t.key}
            className={`pb-2 font-bold border-b-[3px] -mb-px whitespace-nowrap ${active === t.key ? "border-ruta" : "border-transparent text-muted hover:text-ink"}`}
          >
            {t.label}
          </Link>
        ))}
      </div>
      {backofficeUrl ? (
        <a href={backofficeUrl} target="_blank" rel="noopener" className="ml-auto pb-2 font-semibold text-monte underline underline-offset-4">
          Más configuración (agente, canales, proveedores) ↗
        </a>
      ) : null}
    </div>
  );
}
