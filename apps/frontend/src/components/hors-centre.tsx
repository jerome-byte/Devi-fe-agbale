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
 */
export function BandeauHorsCentre({ enfant }: { enfant: Enfant }) {
  const session = useStore((s) => s.session);
  const transferer = useStore((s) => s.transferer);
  const [confirmer, setConfirmer] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const centre = nomCentreEnfant(enfant);

  if (session?.role !== "agent" || !enfant.accesHorsCentre || centre === session.lieu) return null;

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
        <span>
          <strong>{enfant.prenom}</strong> est suivi{enfant.sexe === "F" ? "e" : ""} au {centre || "un autre centre"}. Carnet ouvert jusqu&apos;à {heure(enfant.accesHorsCentre)}, noté au
          journal de son centre.
        </span>
      </p>
      {!confirmer ? (
        <Bouton taille="sm" variante="secondaire" icone={ArrowRightLeft} className="mt-2" onClick={() => setConfirmer(true)}>
          Transférer le suivi dans mon centre
        </Bouton>
      ) : (
        <div className="mt-2 space-y-2">
          <p className="text-fg-soft">
            La famille s&apos;installe près de votre centre ? Les rappels citeront désormais {session.lieu}, et {centre || "l'ancien centre"} ne verra plus l&apos;enfant.
          </p>
          <div className="flex flex-wrap gap-2">
            <Bouton taille="sm" disabled={envoi} onClick={() => void valider()}>
              {envoi ? "Transfert…" : "Confirmer le transfert"}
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
