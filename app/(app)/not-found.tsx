import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-[700px] px-4 py-16">
      <h1 className="text-[1.8rem] font-[800]">No encontramos esta página</h1>
      <p className="text-muted mt-1">Puede que el link esté incompleto o que la reserva sea de otro vendedor.</p>
      <Link href="/buscar" className="btn btn-primary btn-sm mt-5">
        Ir al buscador
      </Link>
    </div>
  );
}
