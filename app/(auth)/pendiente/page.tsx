import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentSeller } from "@/lib/auth";
import { logout } from "../actions";

export const metadata: Metadata = { title: "Cuenta en revisión" };

export default async function PendingPage() {
  const seller = await currentSeller();
  if (!seller) redirect("/ingresar");
  if (seller.status === "active") redirect("/buscar");
  return (
    <>
      <h1 className="text-[2rem] font-[800] mb-2">Estamos revisando tu cuenta</h1>
      <p className="text-muted mb-6">
        Gracias, {seller.first_name}. Apenas la aprobemos vas a poder buscar y reservar ingresando con {seller.email}.
      </p>
      <form action={logout}>
        <button className="btn btn-ghost">Salir</button>
      </form>
    </>
  );
}
