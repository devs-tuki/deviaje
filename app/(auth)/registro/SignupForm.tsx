"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field } from "@/components/Field";
import { signup, type FormState } from "../actions";

export function SignupForm({ adminCode }: { adminCode?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signup, null);
  const f = state?.fields ?? {};
  const e = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4" noValidate>
      {state?.error ? (
        <p role="alert" className="pill tone-bad !rounded-md !px-3 !py-2 w-full">
          {state.error}
        </p>
      ) : null}
      {adminCode ? <input type="hidden" name="admin_code" value={adminCode} /> : null}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nombre" name="first_name" autoComplete="given-name" defaultValue={f.first_name} error={e.first_name} required />
        <Field label="Apellido" name="last_name" autoComplete="family-name" defaultValue={f.last_name} error={e.last_name} required />
      </div>
      <Field label="Email" name="email" type="email" autoComplete="email" defaultValue={f.email} error={e.email} required />
      <Field
        label="Celular (WhatsApp)"
        name="phone"
        type="tel"
        autoComplete="tel"
        placeholder="+54 9 11 1234 5678"
        defaultValue={f.phone}
        error={e.phone}
        required
      />
      <Field
        label="Agencia o nombre comercial"
        name="company"
        autoComplete="organization"
        defaultValue={f.company}
        error={e.company}
        hint="Opcional. Si vendés por tu cuenta, dejalo vacío."
      />
      <Field label="Ciudad" name="city" autoComplete="address-level2" defaultValue={f.city} error={e.city} hint="Opcional." />
      <Field
        label="Contraseña"
        name="password"
        type="password"
        autoComplete="new-password"
        error={e.password}
        hint="Al menos 8 caracteres."
        required
      />
      <div>
        <label className="flex items-start gap-3 text-[0.95rem] cursor-pointer">
          <input type="checkbox" name="terms" className="mt-1 size-5 accent-[var(--color-monte)]" defaultChecked={f.terms === "on"} />
          <span>Acepto que mis reservas y mis datos de contacto queden registrados en el portal para gestionar mis ventas.</span>
        </label>
        {e.terms ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{e.terms}</p> : null}
      </div>
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Creando tu cuenta…" : "Crear cuenta"}
      </button>
      <p className="text-center text-[0.95rem] text-muted pt-2">
        ¿Ya tenés cuenta?{" "}
        <Link href="/ingresar" className="font-bold text-monte underline underline-offset-4">
          Ingresá
        </Link>
      </p>
    </form>
  );
}
