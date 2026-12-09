import type { InputHTMLAttributes } from "react";

type Props = InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; error?: string; hint?: string };

export function Field({ label, name, error, hint, id, ...rest }: Props) {
  const fieldId = id ?? `f-${name}`;
  const describedBy = error ? `${fieldId}-err` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div>
      <label htmlFor={fieldId} className="label">
        {label}
      </label>
      <input id={fieldId} name={name} className="field" aria-invalid={error ? true : undefined} aria-describedby={describedBy} {...rest} />
      {error ? (
        <p id={`${fieldId}-err`} className="mt-1 text-[0.8125rem] font-semibold text-bad">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fieldId}-hint`} className="hint mt-1">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
