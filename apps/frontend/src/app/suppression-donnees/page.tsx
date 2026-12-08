import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { FormulaireSuppression } from "./formulaire";

export const metadata: Metadata = { title: "Suppression des données" };

export default function SuppressionDonnees() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <Link href="/">
        <Logo />
      </Link>
      <h1 className="mt-10 font-vitrine text-4xl font-bold tracking-tight">Suppression des données</h1>
      <div className="mt-6 space-y-4 text-[0.98rem] leading-relaxed">
        <p>
          Si vous avez reçu des messages ou des appels WhatsApp de ɖevi ƒe agbalẽ, ou si vous avez un accès agent, vous
          pouvez demander la suppression de toutes les données vous concernant.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Comment faire</h2>
        <ol className="list-decimal space-y-1 pl-6">
          <li>Remplissez le formulaire ci-dessous avec votre numéro WhatsApp ou votre adresse e-mail.</li>
          <li>Envoyez la demande.</li>
          <li>Les données sont supprimées sous 7 jours.</li>
        </ol>

        <div className="pt-2">
          <FormulaireSuppression />
        </div>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Ce qui est supprimé</h2>
        <ul className="list-disc space-y-1 pl-6">
          <li>votre numéro de téléphone et votre nom de profil WhatsApp ;</li>
          <li>vos réponses aux messages et l&apos;historique des envois et appels ;</li>
          <li>votre compte agent et l&apos;adresse e-mail associée, le cas échéant.</li>
        </ul>
        <p>
          Les copies techniques chez Meta suivent les règles de conservation de WhatsApp. Dans tous les cas, toutes les
          données du prototype sont effacées à la fin du concours.
        </p>
        <p>
          Voir aussi la{" "}
          <Link href="/confidentialite" className="text-brand-fg underline">
            politique de confidentialité
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
