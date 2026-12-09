"use client";

import { Eye, FileCheck2, History, Ruler, Sparkles, Stethoscope, Syringe, UserPlus, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { backend, estErreurReseau, lireJournal, type LigneJournal } from "@/lib/base";
import { dateCourte, heure } from "@/lib/dates";
import { Carte, CarteEntete, Tableau, Vide } from "./ui";

/** Libellés du journal des actions (sql/16_journal_actions.sql). */
const ACTIONS: Record<string, { libelle: string; icone: LucideIcon }> = {
  inscription: { libelle: "Inscription", icone: UserPlus },
  consultation: { libelle: "Dossier consulté", icone: Eye },
  vaccination: { libelle: "Vaccination", icone: Syringe },
  pesee: { libelle: "Poids et taille", icone: Ruler },
  acte_naissance: { libelle: "Acte de naissance", icone: FileCheck2 },
  presence: { libelle: "Arrivée à la garderie", icone: History },
  depistage: { libelle: "Dépistage", icone: Sparkles },
  orientation: { libelle: "Vocal d'orientation", icone: Sparkles },
  specialiste: { libelle: "Rendez-vous chez le spécialiste", icone: Stethoscope },
  signalement: { libelle: "Problème signalé", icone: History },
  signalement_suite: { libelle: "Suite d'un signalement", icone: History },
  fusion: { libelle: "Dossiers réunis (doublon)", icone: History },
  demo: { libelle: "Démonstration", icone: History },
  alerte: { libelle: "Alerte traitée", icone: History },
  demande: { libelle: "Demande de la mère traitée", icone: History },
  acces_hors_centre: { libelle: "Carnet ouvert par un autre centre", icone: Eye },
  transfert: { libelle: "Suivi transféré", icone: History },
  reimpression: { libelle: "Carte imprimée", icone: History },
  lien_famille: { libelle: "Lien de l'espace famille envoyé", icone: History },
  recapitulatif: { libelle: "Récapitulatif 6 ans imprimé", icone: FileCheck2 },
};

const ROLES: Record<string, string> = {
  agent: "agent de santé",
  educatrice: "éducatrice",
  pilotage: "pilotage",
  admin: "administrateur (ancien)",
  serveur: "système",
};

function detail(l: LigneJournal): string {
  const d = l.details ?? {};
  switch (l.action) {
    case "vaccination":
      return Array.isArray(d.doses) ? (d.doses as string[]).join(", ") : "";
    case "pesee":
      return [d.poids_kg ? `${String(d.poids_kg).replace(".", ",")} kg` : null, d.taille_cm ? `${String(d.taille_cm).replace(".", ",")} cm` : null].filter(Boolean).join(" · ");
    case "acte_naissance":
      return d.obtenu ? "obtenu" : "pas encore";
    case "acces_hors_centre":
      return [d.centre_agent, d.motif].filter(Boolean).join(" · ");
    case "transfert":
      if (d.rattachement) return d.vers ? `rattaché à ${d.vers}${d.de ? ` (inscrit par ${d.de})` : ""}` : "rattaché à un centre";
      return d.de && d.vers ? `${d.de} → ${d.vers}` : "";
    case "lien_famille":
      return d.demande === "famille" ? "demandé par la famille (« carnet »)" : "";
    case "demande":
      return d.type === "aide" ? "besoin d'aide" : "question";
    case "depistage":
      return d.age_mois ? `${d.age_mois} mois : ${String(d.resultat ?? "").replace("_", " ")}` : "";
    case "presence":
      return d.present === false ? "pointage annulé" : "";
    case "demo":
      return String(d.etape ?? "");
    default:
      return "";
  }
}

/** Ouverture du dossier : notée dans le journal des actions (une fois toutes les 10 minutes). */
export function useNoterConsultation(enfantId: string, actif: boolean) {
  useEffect(() => {
    if (!actif || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
    backend(`app/enfants/${enfantId}/consultation`, "POST").catch((e) => {
      // Sans réseau ou backend endormi : la consultation n'est pas notée, le dossier s'ouvre quand même.
      if (!estErreurReseau(e)) console.warn("Consultation non notée :", e);
    });
  }, [enfantId, actif]);
}

/** Historique du dossier : qui a inscrit, vacciné, pesé ou consulté, et quand. */
export function HistoriqueDossier({ enfantId, anciensIds = [] }: { enfantId: string; anciensIds?: string[] }) {
  const [lignes, setLignes] = useState<LigneJournal[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    let actif = true;
    lireJournal(enfantId, anciensIds)
      .then((l) => actif && setLignes(l))
      .catch((e: Error) => actif && setErreur(e.message));
    return () => {
      actif = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enfantId, anciensIds.join(",")]);

  return (
    <Carte>
      <CarteEntete titre="Historique du dossier" description="Qui a inscrit, vacciné, pesé ou consulté ce dossier, et quand" icone={History} />
      {erreur ? (
        <p className="px-4 py-6 text-[0.9rem] text-danger">{erreur}</p>
      ) : lignes === null ? (
        <p className="px-4 py-6 text-[0.9rem] text-muted">Chargement…</p>
      ) : lignes.length ? (
        <Tableau>
          <thead>
            <tr>
              <th>Date</th>
              <th>Action</th>
              <th>Par</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => {
              const a = ACTIONS[l.action] ?? { libelle: l.action, icone: History };
              const d = detail(l);
              return (
                <tr key={l.id}>
                  <td className="tnum whitespace-nowrap">
                    {dateCourte(l.at.slice(0, 10))}
                    <span className="block text-[0.82rem] text-muted">{heure(l.at)}</span>
                  </td>
                  <td className="min-w-48">
                    <span className="flex items-center gap-2 font-medium">
                      <a.icone size={15} className="shrink-0 text-muted" /> {a.libelle}
                    </span>
                    {d && <span className="block text-[0.82rem] text-muted">{d}</span>}
                  </td>
                  <td className="whitespace-nowrap">
                    {l.acteur_nom ?? (l.acteur_role === "serveur" ? "Système" : "Compte supprimé")}
                    {l.acteur_role && <span className="block text-[0.82rem] text-muted">{ROLES[l.acteur_role] ?? l.acteur_role}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Tableau>
      ) : (
        <Vide icone={History} titre="Aucune action notée" description="Les actions sont notées depuis la mise en place du journal (3 décembre)." />
      )}
    </Carte>
  );
}
