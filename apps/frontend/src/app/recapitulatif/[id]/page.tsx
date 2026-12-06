import type { Metadata } from "next";
import { Suspense } from "react";
import { Recapitulatif } from "./recapitulatif";

export const metadata: Metadata = { title: "Récapitulatif pour l'entrée à l'école" };

export default function Page({ params }: PageProps<"/recapitulatif/[id]">) {
  return (
    <Suspense fallback={null}>
      {params.then(({ id }) => (
        <Recapitulatif id={decodeURIComponent(id)} />
      ))}
    </Suspense>
  );
}
