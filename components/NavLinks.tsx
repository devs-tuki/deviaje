"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLinks({ links, mobile = false }: { links: { href: string; label: string }[]; mobile?: boolean }) {
  const path = usePathname();
  return (
    <ul className={mobile ? "flex gap-5 h-11 items-stretch" : "hidden sm:flex gap-6 h-16 items-stretch"}>
      {links.map((l) => {
        const active = path === l.href || path.startsWith(`${l.href}/`) || (l.href === "/buscar" && ["/producto", "/reservar"].some((p) => path.startsWith(p))) ||
          (l.href === "/gestion" && path.startsWith("/admin"));
        return (
          <li key={l.href} className="flex">
            <Link
              href={l.href}
              aria-current={active ? "page" : undefined}
              className={`flex items-center font-semibold border-b-[3px] -mb-px ${
                active ? "border-ruta text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {l.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
