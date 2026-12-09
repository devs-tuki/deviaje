import Link from "next/link";
import { AgentProvider, AgentButton } from "@/components/agent/AgentPanel";
import { Logo } from "@/components/Logo";
import { CurrencyProvider } from "@/components/CurrencyProvider";
import { CurrencySwitch } from "@/components/CurrencySwitch";
import { NavLinks } from "@/components/NavLinks";
import { agentEnabled } from "@/lib/agent";
import { isAdmin, requireSeller } from "@/lib/auth";
import { env } from "@/lib/env";
import { currentPref, currentRate } from "@/lib/currency";
import { canSeeManagement } from "@/lib/operator";
import { logout } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const seller = await requireSeller();
  const [management, pref, rate] = await Promise.all([canSeeManagement(seller, isAdmin(seller)), currentPref(), currentRate()]);
  const demo = env.environmentLabel !== "prod";
  const links = [
    { href: "/buscar", label: "Buscar" },
    { href: "/reservas", label: "Mis reservas" },
    ...(management ? [{ href: "/gestion", label: "Gestión" }] : []),
  ];
  return (
    <CurrencyProvider pref={pref} rate={rate}>
    <AgentProvider enabled={agentEnabled()} sellerName={seller.first_name}>
      <div className="min-h-dvh flex flex-col">
        {demo ? (
          <div className="bg-ink text-white text-center text-[0.85rem] py-1.5 px-4">
            Entorno de prueba: las reservas no son reales y no se cobra nada.
          </div>
        ) : null}
        <header className="bg-surface border-b border-line sticky top-0 z-30">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 h-16 flex items-center gap-4 sm:gap-8">
            <Link href="/buscar" className="shrink-0">
              <Logo />
            </Link>
            <NavLinks links={links} />
            <div className="ml-auto flex items-center gap-2 sm:gap-3">
              <CurrencySwitch />
              <AgentButton />
              <details className="relative">
                <summary className="list-none cursor-pointer select-none btn btn-ghost btn-sm !px-3" aria-label="Tu cuenta">
                  <span className="size-7 rounded-full bg-monte text-white grid place-items-center text-[0.8rem] font-[800]">
                    {seller.first_name.charAt(0).toUpperCase()}
                    {seller.last_name.charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden md:inline">{seller.first_name}</span>
                </summary>
                <div className="absolute right-0 mt-2 w-64 card shadow-lg p-2 z-40">
                  <div className="px-3 py-2">
                    <div className="font-bold">
                      {seller.first_name} {seller.last_name}
                    </div>
                    <div className="text-[0.85rem] text-muted truncate">{seller.email}</div>
                  </div>
                  <form action={logout}>
                    <button className="w-full text-left px-3 py-2 rounded-[var(--radius-sm)] hover:bg-paper font-semibold">Salir</button>
                  </form>
                </div>
              </details>
            </div>
          </div>
          <nav className="sm:hidden border-t border-line px-4" aria-label="Secciones">
            <NavLinks links={links} mobile />
          </nav>
        </header>
        <div className="flex-1">{children}</div>
        <footer className="border-t border-line bg-surface">
          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 py-5 text-[0.85rem] text-muted">
            {env.legalFooter || "deviajes.com"}
          </div>
        </footer>
      </div>
    </AgentProvider>
    </CurrencyProvider>
  );
}
