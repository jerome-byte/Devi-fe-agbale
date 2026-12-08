import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";

export const metadata: Metadata = { title: "Conditions d'utilisation" };

export default function Conditions() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <Link href="/">
        <Logo />
      </Link>
      <h1 className="mt-10 font-vitrine text-4xl font-bold tracking-tight">Conditions d&apos;utilisation</h1>
      <p className="mt-2 text-sm text-muted">Dernière mise à jour : 8 décembre 2026</p>
      <div className="mt-6 space-y-4 text-[0.98rem] leading-relaxed">
        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Objet</h2>
        <p>
          ɖevi ƒe agbalẽ est un prototype de carnet de santé numérique de l&apos;enfant, réalisé pour le Hack4Children
          2026 (UNICEF Togo). Il sert à démontrer le suivi des vaccinations et de la croissance, et l&apos;envoi de rappels
          vocaux en éwé par WhatsApp.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Usage de démonstration</h2>
        <p>
          Le service est fourni gratuitement, en l&apos;état, sans garantie de disponibilité. Les dossiers d&apos;enfants
          sont fictifs. Les informations affichées ne remplacent pas l&apos;avis d&apos;un agent de santé et ne doivent pas
          servir à prendre une décision médicale.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Messages WhatsApp</h2>
        <p>
          Seules les personnes qui ont donné leur accord reçoivent les messages et appels de la démonstration. Pour ne
          plus en recevoir, il suffit de bloquer le numéro dans WhatsApp ou d&apos;écrire à l&apos;adresse de contact
          ci-dessous.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Comptes</h2>
        <p>
          Les accès agents sont réservés à l&apos;équipe et aux évaluateurs du concours. Chacun s&apos;engage à ne pas
          saisir de données réelles d&apos;enfants et à ne pas tenter de contourner les contrôles d&apos;accès.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Données personnelles</h2>
        <p>
          Leur traitement est décrit dans la{" "}
          <Link href="/confidentialite" className="text-brand-fg underline">
            politique de confidentialité
          </Link>
          .
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Modifications</h2>
        <p>
          Ces conditions peuvent évoluer avec le prototype. La date de mise à jour en haut de page indique la dernière
          version.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Contact</h2>
        <p>
          <a href="mailto:bmounetchoubou@gmail.com" className="text-brand-fg underline">
            bmounetchoubou@gmail.com
          </a>
        </p>
      </div>
    </div>
  );
}
