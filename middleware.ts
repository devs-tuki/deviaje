import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "./lib/session";

// Sin sesión no se ve nada del portal: solo la portada, el ingreso, el registro
// y el voucher del pasajero (link firmado: la página verifica la firma).
const PUBLIC = ["/", "/ingresar", "/registro", "/pendiente"];

export async function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.includes(pathname) || pathname.startsWith("/api/") || pathname.startsWith("/voucher/")) return NextResponse.next();
  const id = await verifySession(req.cookies.get(SESSION_COOKIE)?.value);
  if (id) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/ingresar";
  url.search = `?volver=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/|favicon|icon|robots.txt|.*\\.(?:png|jpg|svg|ico|webp)$).*)"],
};
