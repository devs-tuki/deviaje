/** Wordmark: "deviajes" sobre la línea discontinua de la ruta. */
export function Logo({ light = false, size = "md" }: { light?: boolean; size?: "md" | "lg" }) {
  const text = size === "lg" ? "text-[2.6rem]" : "text-[1.45rem]";
  return (
    <span className="inline-flex flex-col leading-none" aria-label="deviajes">
      <span className={`${text} font-[800] tracking-[-0.04em] ${light ? "text-white" : "text-monte"}`}>deviajes</span>
      <span className={`lane mt-[3px] ${size === "lg" ? "h-[6px]" : "h-[3px]"}`} aria-hidden />
    </span>
  );
}
