"use client";

import { useEffect, useId, useRef, useState } from "react";
import { paxSummary } from "@/lib/format";
import type { ProductKind, Room } from "@/lib/types";

/** Pasajeros: por habitación en alojamiento, un solo grupo en el resto. Edad de cada menor. */
export function PaxPicker({ rooms, onChange, kind }: { rooms: Room[]; onChange: (r: Room[]) => void; kind: ProductKind }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const multiRoom = kind === "accommodation";
  const shown = multiRoom ? rooms : [mergeRooms(rooms)];

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  function update(i: number, room: Room) {
    const next = shown.map((r, j) => (j === i ? room : r));
    onChange(next);
  }

  return (
    <div ref={ref} className="relative">
      <span className="label" id={`${id}-l`}>
        Pasajeros
      </span>
      <button
        type="button"
        aria-labelledby={`${id}-l`}
        aria-expanded={open}
        aria-controls={`${id}-p`}
        onClick={() => setOpen((o) => !o)}
        className="field text-left !text-[1.05rem] font-semibold truncate"
      >
        {paxSummary(shown, kind)}
      </button>
      {open ? (
        <div id={`${id}-p`} className="absolute z-30 right-0 left-0 sm:left-auto sm:w-[360px] mt-1 card shadow-xl p-4 space-y-5">
          {shown.map((room, i) => (
            <fieldset key={i} className="space-y-3">
              {multiRoom ? (
                <legend className="flex w-full items-center justify-between font-[800] mb-1">
                  <span>Habitación {i + 1}</span>
                  {shown.length > 1 ? (
                    <button
                      type="button"
                      className="text-[0.85rem] font-semibold text-muted underline underline-offset-2"
                      onClick={() => onChange(shown.filter((_, j) => j !== i))}
                    >
                      Quitar
                    </button>
                  ) : null}
                </legend>
              ) : null}
              <Stepper
                label="Adultos"
                value={room.adults}
                min={1}
                max={9}
                onChange={(adults) => update(i, { ...room, adults })}
              />
              <Stepper
                label="Menores"
                hint="Hasta 17 años"
                value={room.children.length}
                min={0}
                max={6}
                onChange={(n) =>
                  update(i, {
                    ...room,
                    children: n > room.children.length ? [...room.children, 8] : room.children.slice(0, n),
                  })
                }
              />
              {room.children.length ? (
                <div className="grid grid-cols-3 gap-2">
                  {room.children.map((age, k) => (
                    <label key={k} className="text-[0.8rem] font-semibold">
                      Edad menor {k + 1}
                      <select
                        className="field !min-h-[40px] !py-1.5 mt-1"
                        value={age}
                        onChange={(e) => {
                          const children = [...room.children];
                          children[k] = Number(e.target.value);
                          update(i, { ...room, children });
                        }}
                      >
                        {Array.from({ length: 18 }, (_, a) => (
                          <option key={a} value={a}>
                            {a === 0 ? "Menos de 1" : `${a} ${a === 1 ? "año" : "años"}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              ) : null}
            </fieldset>
          ))}
          <div className="flex items-center justify-between gap-3 pt-1 border-t border-line pt-4">
            {multiRoom && shown.length < 6 ? (
              <button
                type="button"
                className="font-bold text-monte underline underline-offset-4"
                onClick={() => onChange([...shown, { adults: 2, children: [] }])}
              >
                Sumar habitación
              </button>
            ) : (
              <span />
            )}
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setOpen(false)}>
              Listo
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function mergeRooms(rooms: Room[]): Room {
  return {
    adults: Math.max(1, rooms.reduce((s, r) => s + r.adults, 0)),
    children: rooms.flatMap((r) => r.children),
  };
}

function Stepper({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
}) {
  return (
    <div className="flex items-center justify-between">
      <div>
        <div className="font-semibold">{label}</div>
        {hint ? <div className="hint">{hint}</div> : null}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="size-10 rounded-full border-[1.5px] border-line-strong font-[800] text-[1.2rem] disabled:opacity-40"
          onClick={() => onChange(value - 1)}
          disabled={value <= min}
          aria-label={`Restar ${label.toLowerCase()}`}
        >
          −
        </button>
        <span className="w-5 text-center font-[800] num" aria-live="polite">
          {value}
        </span>
        <button
          type="button"
          className="size-10 rounded-full border-[1.5px] border-line-strong font-[800] text-[1.2rem] disabled:opacity-40"
          onClick={() => onChange(value + 1)}
          disabled={value >= max}
          aria-label={`Sumar ${label.toLowerCase()}`}
        >
          +
        </button>
      </div>
    </div>
  );
}
