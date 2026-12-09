import Link from "next/link";
import { redirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { currentSeller } from "@/lib/auth";
import { env } from "@/lib/env";

export default async function Home() {
  const seller = await currentSeller().catch(() => null);
  if (seller?.status === "active") redirect("/buscar");

  return (
    <div className="min-h-dvh flex flex-col bg-monte text-white">
      <header className="px-5 sm:px-10 py-6 flex items-center justify-between">
        <Logo light />
        <Link href="/ingresar" className="btn btn-sm border-[1.5px] border-white/40 text-white hover:border-white">
          Ingresar
        </Link>
      </header>

      <main className="flex-1 px-5 sm:px-10 pb-20 pt-8 sm:pt-16">
        <div className="max-w-[980px]">
          <h1 className="text-[2.6rem] sm:text-[4.2rem] font-[800] tracking-[-0.035em] leading-[1.02] max-w-[14ch]">
            Hoteles y actividades para vender hoy.
          </h1>
          <p className="mt-6 text-[1.15rem] sm:text-[1.3rem] text-white/80 max-w-[46ch]">
            Precio y disponibilidad reales, reserva confirmada en el momento y el link de pago listo para mandarle a tu
            cliente.
          </p>

          {/* El buscador, a la vista pero cerrado: para buscar hay que tener cuenta. */}
          <div className="mt-12 rounded-[var(--radius-md)] bg-surface text-ink p-2 sm:p-2.5 max-w-[860px] shadow-[0_18px_50px_-20px_rgba(0,0,0,.45)]">
            <div className="grid sm:grid-cols-[1.6fr_1fr_1fr_auto] gap-2">
              <div className="rounded-[var(--radius-sm)] bg-paper px-4 py-3">
                <div className="text-[0.8rem] font-semibold text-muted">Destino</div>
                <div className="text-[1.05rem] font-semibold">Bariloche, Río Negro</div>
              </div>
              <div className="rounded-[var(--radius-sm)] bg-paper px-4 py-3">
                <div className="text-[0.8rem] font-semibold text-muted">Fechas</div>
                <div className="text-[1.05rem] font-semibold num">12 al 16 ene.</div>
              </div>
              <div className="rounded-[var(--radius-sm)] bg-paper px-4 py-3">
                <div className="text-[0.8rem] font-semibold text-muted">Pasajeros</div>
                <div className="text-[1.05rem] font-semibold">2 adultos</div>
              </div>
              <Link href="/registro" className="btn btn-go h-full min-h-[56px]">
                Crear cuenta para buscar
              </Link>
            </div>
          </div>
          <p className="mt-4 text-white/70">
            ¿Ya tenés cuenta?{" "}
            <Link href="/ingresar" className="font-bold text-white underline underline-offset-4">
              Ingresá
            </Link>
          </p>
        </div>

        <section className="mt-24 grid gap-10 sm:grid-cols-3 max-w-[980px]" aria-label="Qué podés hacer">
          <div>
            <h2 className="text-[1.15rem] font-[800]">Buscás y reservás en un lugar</h2>
            <p className="mt-2 text-white/75">Alojamiento y actividades de varios proveedores, con condiciones de cancelación claras antes de reservar.</p>
          </div>
          <div>
            <h2 className="text-[1.15rem] font-[800]">Le mandás el pago a tu cliente</h2>
            <p className="mt-2 text-white/75">Cada reserva trae su link de pago. Lo copiás o lo mandás por WhatsApp en un toque.</p>
          </div>
          <div>
            <h2 className="text-[1.15rem] font-[800]">Le preguntás a Agentuki</h2>
            <p className="mt-2 text-white/75">Un asistente que conoce el inventario y te ayuda a armar la propuesta mientras hablás con tu cliente.</p>
          </div>
        </section>
      </main>

      <footer className="px-5 sm:px-10 py-6 text-[0.85rem] text-white/60 border-t border-white/10">
        {env.legalFooter || "deviajes.com"}
      </footer>
    </div>
  );
}
