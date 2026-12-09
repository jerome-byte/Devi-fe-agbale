"use client";

import { ArrowRightLeft, Building2 } from "lucide-react";
import { useState } from "react";
import { heure } from "@/lib/dates";
import { useStore } from "@/lib/store";
import type { Enfant } from "@/lib/types";
import { nomCentreEnfant } from "@/lib/voix";
import { Bouton } from "./ui";

/**
 * Carnet d'un enfant suivi dans un autre centre, ouvert par le scan de sa carte (sql/31).
 * L'agent peut y agir pour la journée, ou transférer le suivi si la famille s'installe.
 *
 * Enfant inscrit par une garderie, sans centre de santé : même ouverture, mais l'agent le
 * « rattache » à son centre. Son suivi de santé (rappels de vaccin, acte de naissance, vitamine A,
 * déparasitage, alertes) commence à ce moment-là (sql/38_suivi_premier_passage.sql) ; la garderie
 * garde la présence, les pesées et les dépistages.
 */
export function BandeauHorsCentre({ enfant }: { enfant: Enfant }) {
  const session = useStore((s) => s.session);
  const transferer = useStore((s) => s.transferer);
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const centre = nomCentreEnfant(enfant);
  // Pas de centre de santé : enfant inscrit par une garderie, jamais passé au centre.
  const garderieSeule = !centre;

  if (session?.role !== "agent" || !enfant.accesHorsCentre || centre === session.lieu) return null;
  const e = enfant.sexe === "F" ? "e" : "";

  const valider = async () => {
    setEnvoi(true);
    setErreur(null);
    try {
      await transferer(enfant.id);
    } catch (e) {
      setErreur((e as Error).message.replace(/^Backend \(\d+\) : /, ""));
      setEnvoi(false);
    }
  };

  return (
    <div className="mb-4 rounded-lg border border-warn/40 bg-warn-soft px-4 py-3 text-[0.9rem]">
      <p className="flex items-start gap-2">
        <Building2 size={17} className="mt-0.5 shrink-0 text-warn" />
        {garderieSeule ? (
          <span>
            <strong>{enfant.prenom}</strong> est inscrit{e}
            {enfant.garderie ? (
              <>
                {" "}
                à la garderie <strong>{enfant.garderie}</strong>
              </>
            ) : (
              " par une garderie"
            )}
            , mais pas encore rattaché{e} à un centre de santé. Carnet ouvert jusqu&apos;à {heure(enfant.accesHorsCentre)}, noté au journal. Complétez son dossier (vaccins déjà faits sur le
            carnet papier, acte de naissance, pesée), puis rattachez son dossier à votre centre.
          </span>
        ) : (
          <span>
            <strong>{enfant.prenom}</strong> est suivi{e} au {centre}. Carnet ouvert jusqu&apos;à {heure(enfant.accesHorsCentre)}, noté au journal de son centre.
          </span>
        )}
      </p>
      {!confirmer ? (
        <Bouton taille="sm" variante="secondaire" icone={ArrowRightLeft} className="mt-2" onClick={() => setConfirmer(true)}>
          {garderieSeule ? "Rattacher à mon centre" : "Transférer le suivi dans mon centre"}
        </Bouton>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="text-fg-soft">
            {garderieSeule
              ? `Le suivi de santé de ${enfant.prenom} commence dans votre centre : rappels de vaccin au nom de ${session.lieu}, acte de naissance, vitamine A, déparasitage, et les alertes de cet enfant. ${enfant.garderie ?? "La garderie"} garde la présence, les pesées et les dépistages.`
              : `La famille s'installe près de votre centre ? Les rappels citeront désormais ${session.lieu}, et ${centre} ne verra plus l'enfant.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <Bouton taille="sm" disabled={envoi} onClick={() => void valider()}>
              {envoi ? (garderieSeule ? "Rattachement…" : "Transfert…") : garderieSeule ? "Confirmer le rattachement" : "Confirmer le transfert"}
            </Bouton>
            <Bouton taille="sm" variante="secondaire" disabled={envoi} onClick={() => setConfirmer(false)}>
              Annuler
            </Bouton>
          </div>
        </div>
      )}
      {erreur && <p className="mt-2 text-danger">{erreur}</p>}
    </div>
  );
}
