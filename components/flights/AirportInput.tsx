"use client";

import { useEffect, useId, useRef, useState } from "react";

export type PickedAirport = { code: string; label: string };

type Item = { iata: string; name: string; city: string; country: string; metro: boolean; label: string };

/** Aeropuerto o ciudad (código IATA). Escribís ciudad, aeropuerto o código y elegís con flechas y Enter. */
export function AirportInput({
  label,
  value,
  onChange,
  error,
  autoFocus,
  placeholder,
}: {
  label: string;
  value: PickedAirport | null;
  onChange: (a: PickedAirport | null) => void;
  error?: string;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [text, setText] = useState(value?.label ?? "");
  const [items, setItems] = useState<Item[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searched, setSearched] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => setText(value?.label ?? ""), [value?.code, value?.label]);

  useEffect(() => {
    const q = text.trim();
    if (value && q === value.label) return;
    if (q.length < 2) {
      setItems([]);
      setOpen(false);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/aeropuertos?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const data = await res.json();
        setItems(data.airports ?? []);
        setActive(0);
        setSearched(q);
        setOpen(true);
      } catch {
        /* cancelada */
      }
    }, 150);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [text, value]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function pick(a: Item) {
    onChange({ code: a.iata, label: a.label });
    setText(a.label);
    setOpen(false);
  }

  const showEmpty = open && !items.length && searched.length >= 2 && !value;

  return (
    <div ref={boxRef} className="relative">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items.length ? `${listId}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        className="field !text-[1.05rem] font-semibold"
        placeholder={placeholder ?? "Ciudad o aeropuerto"}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (value) onChange(null);
        }}
        onFocus={() => items.length && setOpen(true)}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(items.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {error ? <p className="mt-1 text-[0.8125rem] font-semibold text-bad">{error}</p> : null}
      {open && items.length > 0 ? (
        <ul id={listId} role="listbox" className="absolute z-30 left-0 right-0 sm:right-auto sm:min-w-[380px] mt-1 card shadow-xl py-1 max-h-[340px] overflow-auto">
          {items.map((a, i) => (
            <li
              key={a.iata}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(a);
              }}
              onMouseEnter={() => setActive(i)}
              className={`px-3 py-2.5 cursor-pointer flex items-center gap-3 ${i === active ? "bg-monte-50" : ""}`}
            >
              <span className="num font-[800] w-11 shrink-0 text-center rounded bg-paper py-0.5">{a.iata}</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold truncate">
                  {a.city || a.name}
                  {a.country ? <span className="text-muted font-normal">, {a.country}</span> : null}
                </span>
                <span className="block text-[0.85rem] text-muted truncate">{a.metro ? "Todos los aeropuertos de la ciudad" : a.name}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {showEmpty ? (
        <div className="absolute z-30 left-0 right-0 mt-1 card shadow-xl px-3 py-3 text-[0.95rem] text-muted">
          No encontramos “{searched}”. Probá con la ciudad, el aeropuerto o su código (por ejemplo NQN).
        </div>
      ) : null}
    </div>
  );
}
