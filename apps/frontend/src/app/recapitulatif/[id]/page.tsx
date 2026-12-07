import type { Metadata } from "next";
import { Suspense } from "react";
import { Recapitulatif } from "./recapitulatif";

export const metadata: Metadata = { title: "Récapitulatif pour l'entrée à l'école" };

export default async function Page({ params }: PageProps<"/recapitulatif/[id]">) {
  const { id } = await params;
  return (
    <Suspense fallback={null}>
      <Recapitulatif id={decodeURIComponent(id)} />
    </Suspense>
  );
}
