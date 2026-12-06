"use client";

import { Copy, GitMerge, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { estErreurReseau } from "@/lib/base";
import { dateCourte } from "@/lib/dates";
import { listerDoutes, RAISONS, trancherDoute, type Doute, type FicheDoublon } from "@/lib/doublons";
import { useStore } from "@/lib/store";
import { Bouton, Carte, CarteEntete } from "./ui";

function Fiche({ titre, f }: { titre: string; f: FicheDoublon }) {
  return (
    <div className="min-w-0 flex-1 rounded-md bg-card-muted px-3 py-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{titre}</p>
      <p className="font-medium">
        {f.prenom}, {f.sexe === "F" ? "née" : "né"} le {dateCourte(f.naissance)}
      </p>
      <p className="text-[0.82rem] text-muted">
        {f.lieu}
        {f.telephone ? ` · ${f.telephone}` : ""}
      </p>
      <p className="text-[0.82rem] text-muted">Inscrit le {dateCourte(f.inscrit_le)}</p>
    </div>
  );
}

/**
 * Doutes à trancher par l'agent : deux dossiers qui sont peut-être le même enfant (souvent un
 * enfant inscrit par la garderie puis au centre). Rien ne s'affiche s'il n'y en a pas.
 */
export function DoublonsAVerifier() {
  const rafraichir = useStore((s) => s.rafraichir);
  const [doutes, setDoutes] = useState<Doute[]>([]);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setDoutes(await listerDoutes());
    } catch (e) {
      if (!estErreurReseau(e)) setErreur((e as Error).message);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void charger(), 0);
    return () => window.clearTimeout(t);
  }, [charger]);

  const trancher = async (id: string, decision: "meme" | "different") => {
    setEnCours(id);
    setErreur(null);
    try {
      await trancherDoute(id, decision);
      setDoutes((d) => d.filter((x) => x.id !== id));
      if (decision === "meme") await rafraichir();
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnCours(null);
    }
  };

  if (!doutes.length && !erreur) return null;
  return (
    <Carte>
      <CarteEntete titre="Doublons à vérifier" description="Le même enfant est peut-être inscrit deux fois (garderie et centre)" icone={Copy} />
      {erreur && <p className="px-4 py-2 text-[0.88rem] text-danger">{erreur}</p>}
      <ul className="divide-y divide-line">
        {doutes.map((d) => (
          <li key={d.id} className="space-y-2 px-4 py-3">
            <p className="text-[0.85rem] text-muted">{RAISONS[d.raison]}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Fiche titre="Dossier existant" f={d.existant} />
              <Fiche titre="Nouveau dossier" f={d.nouveau} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Bouton taille="sm" icone={GitMerge} disabled={enCours === d.id} onClick={() => void trancher(d.id, "meme")}>
                Même enfant : réunir les dossiers
              </Bouton>
              <Bouton taille="sm" variante="secondaire" icone={X} disabled={enCours === d.id} onClick={() => void trancher(d.id, "different")}>
                Enfants différents
              </Bouton>
            </div>
          </li>
        ))}
      </ul>
    </Carte>
  );
}
