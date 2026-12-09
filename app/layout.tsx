import "@fontsource-variable/overpass";
import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "deviajes", template: "%s · deviajes" },
  description: "Portal de reservas para vendedores de viajes.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#1e4a3a", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
