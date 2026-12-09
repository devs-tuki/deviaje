import type { Metadata } from "next";
import { SignupForm } from "./SignupForm";

export const metadata: Metadata = { title: "Crear cuenta" };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ codigo?: string }> }) {
  const { codigo } = await searchParams;
  return (
    <>
      <h1 className="text-[2rem] font-[800] mb-1">Creá tu cuenta de vendedor</h1>
      <p className="text-muted mb-7">Necesitás una cuenta para ver precios y disponibilidad. Te lleva un minuto.</p>
      <SignupForm adminCode={codigo} />
    </>
  );
}
