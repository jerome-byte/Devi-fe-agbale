import type { Metadata } from "next";
import { Suspense } from "react";
import { CarteImprimable } from "./carte";

export const metadata: Metadata = { title: "Carte de suivi" };

export default async function Page({ params }: PageProps<"/carte/[id]">) {
  const { id } = await params;
  return (
    <Suspense fallback={null}>
      <CarteImprimable id={decodeURIComponent(id)} />
    </Suspense>
  );
}
