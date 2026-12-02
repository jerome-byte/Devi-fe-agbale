"use client";

// Espace de pilotage (UNICEF) : les cas graves signalés par les garderies.
// - urgence vitale (l'éducatrice appelle aussi les secours) ;
// - enfant en danger (signalement confidentiel).
// C'est la seule exception à la règle « le pilotage ne voit aucun nom » : le prénom de
// l'enfant et le numéro des parents sont donnés pour pouvoir agir. Le dossier de l'enfant
// reste fermé au pilotage.

import { CheckCircle2, Phone, ShieldAlert, Siren } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { heure } from "@/lib/dates";
import { useStore } from "@/lib/store";
import type { AlerteProtection } from "@/lib/types";
import { Bouton, Carte, CarteEntete, Pastille } from "./ui";

const CATEGORIE: Record<AlerteProtection["categorie"], string> = {
  violence_physique: "Violence physique",
  negligence: "Négligence grave",
  violence_sexuelle: "Violence sexuelle",
  exploitation: "Exploitation",
  autre: "Autre situation de danger",
};

type Ligne = {
  cle: string;
  type: "signalement" | "protection";
  id: string;
  titre: string;
  prenom: string | null;
  telephone: string | null;
  garderie: string | null;
  quand: string;
  detail: string | null;
  vuLe: string | null;
};

const jourEtHeure = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)} à ${heure(d)}`;

export function AlertesGraves() {
  const signalements = useStore((s) => s.signalements);
  const protections = useStore((s) => s.protections);
  const marquer = useStore((s) => s.marquerPrisEnCharge);
  const [enCours, setEnCours] = useState<string | null>(null);
  const [voirTraitees, setVoirTraitees] = useState(false);

  // Une alerte grave doit arriver sans recharger la page : on relit la base toutes les 30 s,
  // comme les indicateurs du tableau de bord.
  useEffect(() => {
    const minuteur = window.setInterval(() => void useStore.getState().rafraichir(), 30_000);
    return () => window.clearInterval(minuteur);
  }, []);

  const lignes = useMemo<Ligne[]>(
    () =>
      [
        ...signalements
          .filter((s) => s.unicefAlerteLe)
          .map((s) => ({
            cle: `s${s.id}`,
            type: "signalement" as const,
            id: s.id,
            titre: "Urgence vitale à la garderie",
            prenom: s.prenomEnfant,
            telephone: s.telephoneParents,
            garderie: s.garderie,
            quand: s.unicefAlerteLe!,
            detail: s.secoursAppelesLe ? `Secours appelés à ${heure(s.secoursAppelesLe)}` : "Secours pas encore confirmés par l'éducatrice",
            vuLe: s.unicefVuLe,
          })),
        ...protections.map((p) => ({
          cle: `p${p.id}`,
          type: "protection" as const,
          id: p.id,
          titre: `Enfant en danger : ${CATEGORIE[p.categorie].toLowerCase()}`,
          prenom: p.prenomEnfant,
          telephone: p.telephoneParents,
          garderie: p.garderie,
          quand: p.creeLe,
          detail: [p.note, p.appel1011 ? "Allô 1011 appelé" : null].filter(Boolean).join(" · ") || null,
          vuLe: p.vuLe,
        })),
      ].sort((a, b) => b.quand.localeCompare(a.quand)),
    [signalements, protections],
  );

  const aTraiter = lignes.filter((l) => !l.vuLe);
  const traitees = lignes.filter((l) => l.vuLe);
  if (!lignes.length) return null;

  return (
    <Carte className={aTraiter.length ? "mb-4 border-danger/40" : "mb-4"}>
      <CarteEntete
        titre={aTraiter.length ? `Alertes graves à traiter (${aTraiter.length})` : "Alertes graves"}
        description="Urgences vitales et enfants en danger signalés par les garderies. Seule exception à l'anonymat : prénom et numéro des parents."
        icone={ShieldAlert}
        action={
          traitees.length > 0 && (
            <button onClick={() => setVoirTraitees((v) => !v)} className="shrink-0 text-[0.85rem] font-medium text-brand-fg hover:underline">
              {voirTraitees ? "Masquer" : "Voir"} les prises en charge ({traitees.length})
            </button>
          )
        }
      />
      {aTraiter.length === 0 && !voirTraitees ? (
        <p className="px-4 py-3 text-[0.9rem] text-muted">Toutes les alertes ont été prises en charge.</p>
      ) : (
        <ul className="divide-y divide-line">
          {[...aTraiter, ...(voirTraitees ? traitees : [])].map((l) => (
            <li key={l.cle} className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 py-3">
              <span className={l.type === "signalement" ? "mt-0.5 text-danger" : "mt-0.5 text-warn"}>
                {l.type === "signalement" ? <Siren size={18} /> : <ShieldAlert size={18} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {l.titre}
                  {l.vuLe && (
                    <Pastille ton="ok" taille="sm" className="ml-2 align-middle">
                      Pris en charge
                    </Pastille>
                  )}
                </p>
                <p className="text-[0.88rem] text-fg-soft">
                  {l.prenom ?? "Enfant"}
                  {l.garderie ? ` · ${l.garderie}` : ""} · {jourEtHeure(l.quand)}
                </p>
                {l.detail && <p className="mt-0.5 text-[0.85rem] text-muted">{l.detail}</p>}
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                {l.telephone && (
                  <a
                    href={`tel:${l.telephone.replace(/[^\d+]/g, "")}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong px-2.5 text-[0.85rem] font-medium hover:bg-card-muted"
                  >
                    <Phone size={15} /> Parents
                  </a>
                )}
                {!l.vuLe && (
                  <Bouton
                    taille="sm"
                    icone={CheckCircle2}
                    chargement={enCours === l.cle}
                    onClick={async () => {
                      setEnCours(l.cle);
                      await marquer(l.type, l.id);
                      setEnCours(null);
                    }}
                  >
                    Pris en charge
                  </Bouton>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Carte>
  );
}
