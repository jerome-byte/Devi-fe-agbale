"use client";

import { CalendarClock, CheckCircle2, Clock, Syringe, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { CourbeOMS, LectureCourbe } from "@/components/courbe-oms";
import { doseDepuisBase } from "@/lib/base";
import { dateCourte, dateLongue, iso, libelleAge } from "@/lib/dates";
import type { IndicateurOMS } from "@/lib/oms";
import { calendrierEnfant, prochainRdv } from "@/lib/pev";
import type { Enfant, Sexe } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Réponse de GET /famille/{jeton} (apps/backend/app/famille.py). */
export type CarnetFamille = {
  prenom: string;
  sexe: Sexe;
  naissance: string;
  centre: string | null;
  expire_le: string;
  doses: { vaccine_code: string; dose: number; done_at: string }[];
  mesures: { measured_at: string; weight_kg: number; height_cm: number | null }[];
};

/** Le carnet de la famille, mis en forme comme un dossier pour réutiliser le calendrier et les courbes. */
function versEnfant(c: CarnetFamille): Enfant {
  const vaccins: Record<string, string> = {};
  for (const d of c.doses) {
    const id = doseDepuisBase(d.vaccine_code, d.dose);
    if (id) vaccins[id] = d.done_at;
  }
  return {
    id: "",
    prenom: c.prenom,
    nom: "",
    sexe: c.sexe,
    naissance: c.naissance,
    mere: { nom: "", telephone: "" },
    langue: "ewe",
    centre: null,
    centreNom: c.centre ?? "",
    quartier: "",
    garderie: null,
    acteNaissance: false,
    inscritLe: c.naissance,
    vaccins,
    pesees: c.mesures.map((m) => ({
      date: m.measured_at,
      poidsKg: Number(m.weight_kg),
      ...(m.height_cm ? { tailleCm: Number(m.height_cm) } : {}),
      lieu: "centre" as const,
    })),
    reponses: [],
    demandes: [],
    presences: [],
    depistages: {},
  };
}

const STATUT: Record<string, { texte: string; classe: string }> = {
  fait: { texte: "Fait", classe: "bg-ok-soft text-ok" },
  partiel: { texte: "En partie", classe: "bg-warn-soft text-warn" },
  en_retard: { texte: "En retard", classe: "bg-danger-soft text-danger" },
  aujourdhui: { texte: "Aujourd'hui", classe: "bg-info-soft text-info" },
  proche: { texte: "Bientôt", classe: "bg-info-soft text-info" },
  a_venir: { texte: "À venir", classe: "bg-card-muted text-muted" },
};

const COURBES: { valeur: IndicateurOMS; libelle: string }[] = [
  { valeur: "poids_age", libelle: "Poids" },
  { valeur: "taille_age", libelle: "Taille" },
];

export function EspaceFamille({ carnet }: { carnet: CarnetFamille }) {
  const auJour = iso(new Date());
  const enfant = useMemo(() => versEnfant(carnet), [carnet]);
  const calendrier = calendrierEnfant(enfant, auJour);
  const prochain = prochainRdv(enfant, auJour);
  const [courbe, setCourbe] = useState<IndicateurOMS>("poids_age");
  const derniere = enfant.pesees.at(-1);

  return (
    <div className="space-y-5">
      <section>
        <h1 className="text-2xl font-semibold">Carnet de {carnet.prenom}</h1>
        <p className="text-muted">
          {libelleAge(carnet.naissance, auJour)} · {carnet.sexe === "F" ? "née" : "né"} le {dateCourte(carnet.naissance)}
          {carnet.centre ? ` · ${carnet.centre}` : ""}
        </p>
      </section>

      {prochain && (
        <section className={cn("rounded-lg border p-4", prochain.statut === "en_retard" ? "border-danger/30 bg-danger-soft" : "border-line bg-card")}>
          <p className="flex items-center gap-2 font-semibold">
            <CalendarClock size={18} /> {prochain.statut === "en_retard" ? "Vaccin en retard" : "Prochain vaccin"}
          </p>
          <p className="mt-1">
            {prochain.libelle} : {prochain.manquantes.map((d) => d.nom).join(", ")}
          </p>
          <p className="text-[0.9rem] text-fg-soft">
            {prochain.statut === "en_retard"
              ? `Prévu le ${dateLongue(prochain.date)}. Passez au centre de santé dès que possible.`
              : `Le ${dateLongue(prochain.date)}, au centre de santé.`}
          </p>
        </section>
      )}

      <section className="rounded-lg border border-line bg-card">
        <h2 className="flex items-center gap-2 border-b border-line px-4 py-3 font-semibold">
          <Syringe size={18} /> Vaccins
        </h2>
        <ul className="divide-y divide-line">
          {calendrier.map((r) => (
            <li key={r.numero} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
              <span className="min-w-28 font-medium">{r.libelle}</span>
              <span className="flex-1 text-[0.88rem] text-fg-soft">{r.doses.map((d) => d.nom).join(", ")}</span>
              <span className="flex items-center gap-2 text-[0.85rem]">
                <span className="text-muted">
                  {r.statut === "fait" ? dateCourte(enfant.vaccins[r.doses[0].id] ?? r.date) : dateCourte(r.date)}
                </span>
                <span className={cn("rounded px-2 py-0.5 font-medium", STATUT[r.statut].classe)}>
                  {r.statut === "fait" ? <CheckCircle2 size={13} className="mr-1 inline" /> : r.statut === "a_venir" ? <Clock size={13} className="mr-1 inline" /> : null}
                  {STATUT[r.statut].texte}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-lg border border-line bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <h2 className="flex items-center gap-2 font-semibold">
            <TrendingUp size={18} /> Croissance
          </h2>
          <div className="flex gap-1">
            {COURBES.map((c) => (
              <button
                key={c.valeur}
                onClick={() => setCourbe(c.valeur)}
                className={cn("rounded-md px-3 py-1 text-[0.85rem] font-medium", courbe === c.valeur ? "bg-brand-soft text-brand-fg" : "text-muted hover:bg-card-muted")}
              >
                {c.libelle}
              </button>
            ))}
          </div>
        </div>
        {derniere ? (
          <div className="space-y-3 p-4">
            <p className="text-[0.9rem] text-fg-soft">
              Dernière mesure le {dateCourte(derniere.date)} : {String(derniere.poidsKg).replace(".", ",")} kg
              {derniere.tailleCm ? `, ${String(derniere.tailleCm).replace(".", ",")} cm` : ""}.
            </p>
            <CourbeOMS enfant={enfant} auJour={auJour} indicateur={courbe} />
            <LectureCourbe enfant={enfant} indicateur={courbe} interpretation={false} />
          </div>
        ) : (
          <p className="px-4 py-6 text-muted">Pas encore de mesure.</p>
        )}
      </section>

      <p className="text-center text-[0.82rem] text-muted">
        Lien personnel valable jusqu&apos;au {dateCourte(carnet.expire_le.slice(0, 10))}. Ne le partagez qu&apos;avec la famille. Pour toute question, parlez-en à l&apos;agent de votre
        centre de santé.
      </p>
    </div>
  );
}
