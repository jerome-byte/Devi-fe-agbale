"use client";

import { ArrowLeft, Printer } from "lucide-react";
import Link from "next/link";
import { CourbeOMS } from "@/components/courbe-oms";
import { LogoMarque } from "@/components/logo";
import { Bouton, Squelette } from "@/components/ui";
import { backend } from "@/lib/base";
import { ageMois, dateCourte, iso, libelleAge } from "@/lib/dates";
import { LIBELLE_RESULTAT } from "@/lib/depistage";
import { etatCroissance, LIBELLE_NIVEAU } from "@/lib/oms";
import { calendrierEnfant } from "@/lib/pev";
import { AGES_DEPISTAGE } from "@/lib/regles";
import { useEnfant, useStore } from "@/lib/store";
import { nomCentreEnfant } from "@/lib/voix";

/**
 * Récapitulatif à 6 ans, pour l'entrée à l'école : vaccins, croissance, développement.
 * Réservé à l'agent de santé (l'éducatrice ne voit ni les vaccins ni l'acte de naissance).
 * Contenu provisoire : la liste définitive vient du référent médical (Gerson).
 */
export function Recapitulatif({ id }: { id: string }) {
  const hydrate = useStore((s) => s.hydrate);
  const session = useStore((s) => s.session);
  const e = useEnfant(id);
  if (!hydrate) return <Squelette className="m-10 h-80" />;
  if (!e || session?.role !== "agent") return <p className="p-10 text-center">Récapitulatif réservé à l&apos;agent de santé du centre de l&apos;enfant.</p>;

  const auJour = iso(new Date());
  const calendrier = calendrierEnfant(e, auJour).filter((r) => r.statut !== "a_venir" && r.statut !== "proche");
  const manquants = calendrier.flatMap((r) => r.manquantes);
  const croissance = etatCroissance(e);
  const derniere = e.pesees.at(-1);
  const depistages = AGES_DEPISTAGE.filter((a) => e.depistages[String(a)]);

  const imprimer = () => {
    backend(`app/enfants/${e.id}/recapitulatif`, "POST").catch(() => undefined);
    window.print();
  };

  return (
    <div className="min-h-dvh bg-app px-4 py-8 print:bg-white print:p-0">
      <div className="pas-imprime mx-auto mb-6 flex max-w-3xl items-center justify-between gap-3">
        <Link href={`/enfant/${e.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-fg">
          <ArrowLeft className="size-4" /> Retour au carnet
        </Link>
        <Bouton onClick={imprimer} icone={Printer}>
          Imprimer
        </Bouton>
      </div>

      <article className="mx-auto max-w-3xl space-y-6 rounded-lg border border-line bg-card p-8 text-[0.92rem] print:max-w-none print:border-0 print:p-0">
        <header className="flex items-start justify-between gap-4 border-b border-line pb-4">
          <div>
            <p className="text-[0.8rem] uppercase tracking-wide text-muted">Récapitulatif de santé pour l&apos;entrée à l&apos;école</p>
            <h1 className="mt-1 text-2xl font-semibold">
              {e.prenom} {e.nom}
            </h1>
            <p className="text-fg-soft">
              {e.sexe === "F" ? "Fille" : "Garçon"}, {libelleAge(e.naissance, auJour)} · {e.sexe === "F" ? "née" : "né"} le {dateCourte(e.naissance)}
            </p>
            <p className="text-fg-soft">
              Suivi{e.sexe === "F" ? "e" : ""} au {nomCentreEnfant(e) || "centre de santé"} · acte de naissance : {e.acteNaissance ? "oui" : "non"}
            </p>
          </div>
          <LogoMarque className="size-10 shrink-0" />
        </header>

        <section>
          <h2 className="mb-2 text-lg font-semibold">Vaccinations</h2>
          <p className={manquants.length ? "text-danger" : "text-ok"}>
            {manquants.length
              ? `Calendrier incomplet : ${manquants.length} dose${manquants.length > 1 ? "s" : ""} manquante${manquants.length > 1 ? "s" : ""} (${manquants.map((d) => d.nom).join(", ")}).`
              : "Calendrier vaccinal à jour."}
          </p>
          <table className="mt-2 w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-line text-[0.82rem] text-muted">
                <th className="py-1.5 pr-3 font-medium">Âge</th>
                <th className="py-1.5 pr-3 font-medium">Vaccins</th>
                <th className="py-1.5 font-medium">Fait le</th>
              </tr>
            </thead>
            <tbody>
              {calendrier.map((r) => (
                <tr key={r.numero} className="border-b border-line/60">
                  <td className="py-1.5 pr-3 whitespace-nowrap">{r.libelle}</td>
                  <td className="py-1.5 pr-3">{r.doses.map((d) => d.nom).join(", ")}</td>
                  <td className="py-1.5 whitespace-nowrap">
                    {r.faites.length ? dateCourte(e.vaccins[r.faites[0]]) : <span className="text-danger">non fait</span>}
                    {r.faites.length > 0 && r.manquantes.length > 0 && <span className="text-danger"> (incomplet)</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="break-inside-avoid">
          <h2 className="mb-2 text-lg font-semibold">Croissance</h2>
          {derniere ? (
            <>
              <p>
                Dernière mesure le {dateCourte(derniere.date)} ({ageMois(e.naissance, derniere.date)} mois) : {String(derniere.poidsKg).replace(".", ",")} kg
                {derniere.tailleCm ? `, ${String(derniere.tailleCm).replace(".", ",")} cm` : ""}. Poids pour l&apos;âge : {LIBELLE_NIVEAU[croissance.niveau].toLowerCase()}.
              </p>
              <div className="mt-2">
                <CourbeOMS enfant={e} auJour={auJour} indicateur="poids_age" />
              </div>
            </>
          ) : (
            <p className="text-muted">Aucune mesure enregistrée.</p>
          )}
        </section>

        <section className="break-inside-avoid">
          <h2 className="mb-2 text-lg font-semibold">Développement</h2>
          {depistages.length ? (
            <ul className="space-y-1">
              {depistages.map((a) => {
                const resultat = e.depistages[String(a)];
                const specialiste = e.specialistes?.[String(a)];
                return (
                  <li key={a}>
                    Dépistage à {a} mois : {LIBELLE_RESULTAT[resultat].toLowerCase()}
                    {resultat === "a_orienter" && (specialiste ? `, vu par un spécialiste le ${dateCourte(specialiste)}` : ", passage chez le spécialiste non noté")}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted">Aucun dépistage enregistré.</p>
          )}
        </section>

        <footer className="flex flex-wrap items-end justify-between gap-6 border-t border-line pt-4 text-[0.85rem] text-fg-soft">
          <p>
            Établi le {dateCourte(auJour)} par {session.nom}, {session.lieu}.
            <span className="block text-[0.78rem] text-muted">Document provisoire : contenu à valider par le référent médical.</span>
          </p>
          <p className="w-48 border-t border-line-strong pt-1 text-center text-[0.8rem]">Signature et cachet</p>
        </footer>
      </article>
    </div>
  );
}
