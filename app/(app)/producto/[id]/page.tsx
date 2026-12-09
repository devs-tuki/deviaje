import type { Metadata } from "next";
import { Suspense } from "react";
import { ProductView } from "@/components/product/ProductView";

export const metadata: Metadata = { title: "Opciones" };

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <ProductView productId={decodeURIComponent(id)} />
    </Suspense>
  );
}
