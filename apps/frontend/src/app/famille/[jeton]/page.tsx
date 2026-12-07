// Espace famille : page publique ouverte par le lien reçu sur WhatsApp (sql/32_espace_famille.sql).
// Lue côté serveur avec le jeton du backend, qui ne quitte jamais le serveur Next.
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LogoMarque } from "@/components/logo";
import { EspaceFamille, type CarnetFamille } from "./espace-famille";

export const metadata: Metadata = {
  title: "Carnet de l'enfant",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function lire(jeton: string): Promise<CarnetFamille | null | "indisponible"> {
  const url = process.env.BACKEND_URL;
  const cle = process.env.BACKEND_TOKEN;
  if (!url || !cle || !/^[A-Za-z0-9_-]{32}$/.test(jeton)) return url && cle ? null : "indisponible";
  try {
    const r = await fetch(`${url.replace(/\/$/, "")}/famille/${jeton}`, {
      headers: { authorization: `Bearer ${cle}` },
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    if (r.status === 404) return null;
    return r.ok ? ((await r.json()) as CarnetFamille) : "indisponible";
  } catch {
    // Render (offre gratuite) endort le backend : le premier appel peut échouer.
    return "indisponible";
  }
}

function SqueletteCarnet() {
  return (
    <div className="space-y-3" aria-label="Chargement du carnet">
      <div className="h-8 w-2/3 animate-pulse rounded-md bg-card-muted" />
      <div className="h-40 animate-pulse rounded-lg bg-card-muted" />
      <div className="h-64 animate-pulse rounded-lg bg-card-muted" />
    </div>
  );
}

async function ContenuCarnet({ params }: { params: PageProps<"/famille/[jeton]">["params"] }) {
  const { jeton } = await params;
  const carnet = await lire(jeton);

  if (carnet === null || carnet === "indisponible") {
    return (
      <div className="rounded-lg border border-line bg-card p-6 text-center">
        <h1 className="text-xl font-semibold">{carnet === null ? "Ce lien n'est plus valable" : "Carnet momentanément indisponible"}</h1>
        <p className="mt-2 text-muted">
          {carnet === null
            ? "Il a expiré ou un lien plus récent l'a remplacé. Écrivez « carnet » au numéro WhatsApp du centre de santé pour en recevoir un nouveau."
            : "Réessayez dans une minute."}
        </p>
        <Link href="/" className="mt-4 inline-block text-[0.9rem] font-medium text-brand-fg hover:underline">
          Découvrir ɖevi ƒe agbalẽ
        </Link>
      </div>
    );
  }

  return <EspaceFamille carnet={carnet} />;
}

export default function Page({ params }: PageProps<"/famille/[jeton]">) {
  return (
    <div className="min-h-screen bg-app">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-3xl items-center gap-2.5 px-4 py-3">
          <LogoMarque className="size-7" />
          <span className="font-vitrine text-lg font-bold">ɖevi ƒe agbalẽ</span>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">
        <Suspense fallback={<SqueletteCarnet />}>
          <ContenuCarnet params={params} />
        </Suspense>
      </main>
    </div>
  );
}
