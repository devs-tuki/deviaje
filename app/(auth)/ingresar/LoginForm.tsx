"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field } from "@/components/Field";
import { login, loginAgency, type FormState } from "../actions";

export function LoginForm({ next, blocked, agency = false }: { next?: string; blocked?: boolean; agency?: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(agency ? loginAgency : login, null);
  return (
    <form action={action} className="space-y-4" noValidate>
      {blocked && !state?.error ? (
        <p role="alert" className="pill tone-bad !rounded-md !px-3 !py-2 w-full">
          Tu cuenta está suspendida. Escribinos para revisarla.
        </p>
      ) : null}
      {state?.error ? (
        <p role="alert" className="pill tone-bad !rounded-md !px-3 !py-2 w-full">
          {state.error}
        </p>
      ) : null}
      <input type="hidden" name="volver" value={next ?? ""} />
      <Field label="Email" name="email" type="email" autoComplete="email" required defaultValue={state?.fields?.email} autoFocus />
      <Field label="Contraseña" name="password" type="password" autoComplete="current-password" required />
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Ingresando…" : agency ? "Ingresar como agencia" : "Ingresar"}
      </button>
      {agency ? (
        <>
          <p className="hint text-center">¿Te olvidaste la contraseña? Pedísela al administrador de tu agencia en Tuki.</p>
          <p className="text-center text-[0.95rem] text-muted pt-2">
            ¿Sos vendedor?{" "}
            <Link href="/ingresar" className="font-bold text-monte underline underline-offset-4">
              Ingresá con tu cuenta de vendedor
            </Link>
          </p>
        </>
      ) : (
        <>
          <p className="hint text-center">¿Te olvidaste la contraseña? Pedile una nueva a tu contacto del equipo.</p>
          <p className="text-center text-[0.95rem] text-muted pt-2">
            ¿Todavía no tenés cuenta?{" "}
            <Link href="/registro" className="font-bold text-monte underline underline-offset-4">
              Registrate
            </Link>
          </p>
          <p className="text-center text-[0.9rem] text-muted">
            ¿Sos de la agencia?{" "}
            <Link href="/ingresar?agencia=1" className="font-semibold text-monte underline underline-offset-4">
              Ingresá con tu usuario de la agencia
            </Link>
          </p>
        </>
      )}
    </form>
  );
}
