import type { Metadata } from "next";
import { Suspense } from "react";
import { FlightCheckout } from "@/components/flights/FlightCheckout";

export const metadata: Metadata = { title: "Reservar vuelo" };

export default function FlightCheckoutPage() {
  return (
    <Suspense>
      <FlightCheckout />
    </Suspense>
  );
}
