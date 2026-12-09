import type { Metadata } from "next";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Ingresar" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const agency = sp.agencia === "1";
  return (
    <>
      <h1 className="text-[2rem] font-[800] mb-1">{agency ? "Ingresá como agencia" : "Ingresá al portal"}</h1>
      <p className="text-muted mb-7">
        {agency
          ? "Con tu usuario de la agencia (el mismo del backoffice de Tuki) aprobás y emitís las reservas de vuelos y administrás a los vendedores."
          : "Con tu cuenta de vendedor buscás, reservás y seguís tus ventas."}
      </p>
      <LoginForm next={sp.volver} blocked={sp.bloqueado === "1"} agency={agency} />
    </>
  );
}
