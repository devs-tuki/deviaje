import type { Metadata } from "next";
import { FlightExperience } from "@/components/flights/FlightExperience";
import { SearchExperience } from "@/components/search/SearchExperience";
import { parseFlightSearch } from "@/lib/flights";
import { availableKinds } from "@/lib/kinds";
import { parseSearch } from "@/lib/search-params";
import type { ProductKind } from "@/lib/types";

export const metadata: Metadata = { title: "Buscar" };
export const dynamic = "force-dynamic";

export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [kinds, sp] = await Promise.all([availableKinds(), searchParams]);
  const initial = parseSearch(sp);
  // Vuelos tienen su propio buscador (por ruta, con la edad de cada pasajero).
  const others: ProductKind[] = kinds.filter((k) => k !== "flight");
  if (kinds.includes("flight") && (initial.kind === "flight" || !others.length)) {
    return <FlightExperience kinds={kinds} initial={parseFlightSearch(sp)} />;
  }
  const kind = others.includes(initial.kind) ? initial.kind : (others[0] ?? "accommodation");
  return <SearchExperience kinds={kinds} initial={{ ...initial, kind }} />;
}
