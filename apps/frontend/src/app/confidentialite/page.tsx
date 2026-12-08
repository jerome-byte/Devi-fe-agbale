import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";

export const metadata: Metadata = { title: "Politique de confidentialité" };

export default function Confidentialite() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-8">
      <Link href="/">
        <Logo />
      </Link>
      <h1 className="mt-10 font-vitrine text-4xl font-bold tracking-tight">Politique de confidentialité</h1>
      <p className="mt-2 text-sm text-muted">Dernière mise à jour : 8 décembre 2026</p>
      <div className="mt-6 space-y-4 text-[0.98rem] leading-relaxed">
        <p>
          ɖevi ƒe agbalẽ est un prototype réalisé pour le Hack4Children 2026 (UNICEF Togo). Les dossiers d&apos;enfants
          affichés dans l&apos;application sont fictifs.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Données traitées</h2>
        <p>
          Les seules données réelles sont celles des membres de l&apos;équipe et des testeurs qui reçoivent les messages
          WhatsApp de la démonstration :
        </p>
        <ul className="list-disc space-y-1 pl-6">
          <li>le numéro de téléphone et le nom de profil WhatsApp ;</li>
          <li>les réponses envoyées aux messages (boutons « 1 » ou « 2 », textes courts) ;</li>
          <li>l&apos;historique des envois et des appels vocaux (date, statut de remise) ;</li>
          <li>l&apos;adresse e-mail des agents qui se connectent, pour le code de vérification.</li>
        </ul>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Utilisation</h2>
        <p>
          Ces données servent uniquement à envoyer les rappels vocaux en éwé, à recevoir les réponses et à afficher leur
          suivi dans l&apos;application. Elles ne sont ni vendues, ni utilisées à des fins publicitaires, ni transmises à
          des tiers.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Prestataires</h2>
        <p>
          Les messages et les appels passent par l&apos;API WhatsApp Business de Meta. Les données sont hébergées chez
          Supabase et l&apos;application chez Vercel. Ces prestataires n&apos;y accèdent que pour assurer le service.
        </p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Conservation</h2>
        <p>Les données sont conservées pendant la durée du concours, puis supprimées.</p>

        <h2 className="pt-4 font-vitrine text-2xl font-bold tracking-tight">Vos droits</h2>
        <p>
          Vous pouvez à tout moment demander l&apos;accès à vos données, leur correction ou leur suppression. La marche à
          suivre est décrite sur la page{" "}
          <Link href="/suppression-donnees" className="text-brand-fg underline">
            Suppression des données
          </Link>
          .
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
