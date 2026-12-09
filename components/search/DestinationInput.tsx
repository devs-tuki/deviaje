"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Suggestion } from "@/lib/types";

const KIND: Record<string, string> = {
  locality: "Ciudad",
  region: "Región",
  zone: "Zona",
  province: "Provincia",
  country: "País",
};

/** Lo elegido en el buscador: un destino, o un hotel puntual (va directo a su ficha). */
export type PickedDestination = {
  id: string;
  label: string;
  hotel?: { id: string; name: string; destinationId?: string };
};

/** Buscador único accesible: destinos y hoteles en la misma lista. Escribís, elegís con flechas y Enter. */
export function DestinationInput({
  value,
  onChange,
  error,
  autoFocus,
}: {
  value: PickedDestination | null;
  onChange: (d: PickedDestination | null) => void;
  error?: string;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(value?.label ?? "");
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setText(value?.label ?? ""), [value?.id, value?.label]);

  useEffect(() => {
    const q = text.trim();
    if (value && q === value.label) return;
    if (q.length < 2) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/destinos?q=${encodeURIComponent(q)}`, { signal: ctrl.signal });
        const data = await res.json();
        setItems(data.suggestions ?? (data.destinations ?? []).map((d: object) => ({ type: "destination", ...d })));
        setActive(0);
        setSearched(q);
        setOpen(true);
      } catch {
        /* abortado o sin red: se reintenta con la próxima tecla */
      } finally {
        setLoading(false);
      }
    }, 120);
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

  function pick(d: Suggestion) {
    const picked: PickedDestination =
      d.type === "hotel"
        ? {
            id: d.destination_id ?? "",
            label: d.label ? `${d.name}, ${d.label}` : d.name,
            hotel: { id: d.id, name: d.name, destinationId: d.destination_id },
          }
        : { id: d.id, label: d.label };
    onChange(picked);
    setText(picked.label);
    setOpen(false);
    // Que se lea el principio del nombre, no el final.
    requestAnimationFrame(() => {
      if (inputRef.current) {
        inputRef.current.setSelectionRange(0, 0);
        inputRef.current.scrollLeft = 0;
      }
    });
  }

  const listId = `${id}-list`;
  const showEmpty = open && !loading && searched.length >= 2 && items.length === 0;

  return (
    <div ref={boxRef} className="relative">
      <label htmlFor={id} className="label">
        Destino u hotel
      </label>
      <input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        aria-invalid={error ? true : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        className="field !text-[1.05rem] font-semibold"
        placeholder="Ciudad, región u hotel"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (value) onChange(null);
        }}
        onFocus={() => items.length && setOpen(true)}
        onBlur={(e) => {
          e.currentTarget.scrollLeft = 0;
        }}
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
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 left-0 right-0 sm:right-auto sm:min-w-[420px] mt-1 card shadow-xl py-1 max-h-[340px] overflow-auto"
        >
          {items.map((d, i) => {
            const firstHotel = d.type === "hotel" && (i === 0 || items[i - 1].type !== "hotel");
            const firstDest = d.type === "destination" && i === 0 && items.some((x) => x.type === "hotel");
            return (
              <li key={`${d.type}-${d.id}`} role="presentation">
                {firstDest ? <div className="px-3 pt-2 pb-1 text-[0.75rem] font-bold uppercase tracking-wide text-muted">Destinos</div> : null}
                {firstHotel ? (
                  <div className="px-3 pt-3 pb-1 text-[0.75rem] font-bold uppercase tracking-wide text-muted border-t border-line mt-1">Hoteles</div>
                ) : null}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(d);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`px-3 py-2.5 cursor-pointer flex items-center gap-3 ${i === active ? "bg-monte-50" : ""}`}
                >
                  {d.type === "hotel" ? <BedIcon /> : <PinIcon />}
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold truncate">
                      <Highlight text={d.name} q={searched} />
                      {d.type === "hotel" && d.stars ? <span className="ml-1.5 text-[0.8rem] tracking-[0.05em]">{"★".repeat(d.stars)}</span> : null}
                    </span>
                    <span className="block text-[0.85rem] text-muted truncate">{d.label ?? (d.type === "hotel" ? d.city : "")}</span>
                  </span>
                  <span className="text-[0.8rem] text-muted shrink-0 text-right">
                    {d.type === "hotel" ? "Hotel" : KIND[d.kind] ?? ""}
                    {d.type === "destination" && d.hotel_count ? <span className="block num">{d.hotel_count} hoteles</span> : null}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {showEmpty ? (
        <div className="absolute z-30 left-0 right-0 mt-1 card shadow-xl px-3 py-3 text-[0.95rem] text-muted">
          No encontramos “{searched}”. Probá con el nombre de la ciudad, de la región o del hotel.
        </div>
      ) : null}
    </div>
  );
}

/** Marca en negrita la parte que coincide con lo escrito (sin distinguir acentos ni mayúsculas). */
function Highlight({ text, q }: { text: string; q: string }) {
  // Plegado carácter por carácter: mantiene las posiciones del texto original.
  const f = (x: string) => [...x].map((ch) => ch.normalize("NFD")[0].toLowerCase()).join("");
  const needle = f(q.trim());
  const at = needle ? f(text).indexOf(needle) : -1; // eslint-disable-line
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="bg-transparent text-inherit font-[800] underline decoration-ruta decoration-2 underline-offset-2">{text.slice(at, at + needle.length)}</mark>
      {text.slice(at + needle.length)}
    </>
  );
}

function BedIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted shrink-0" aria-hidden>
      <path d="M3 18V6M3 14h18v4M21 14v-2a3 3 0 0 0-3-3h-7v5" />
      <circle cx="7" cy="11" r="1.6" />
    </svg>
  );
}

function PinIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted shrink-0" aria-hidden>
      <path d="M12 21s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12Z" />
      <circle cx="12" cy="9" r="2.5" />
    </svg>
  );
}
