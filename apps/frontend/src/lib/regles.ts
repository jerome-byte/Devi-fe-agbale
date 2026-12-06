import { ageMois } from "./dates";
import { mesureDue } from "./oms";
import { calendrierEnfant, prochainRdv, type RendezVous } from "./pev";
import type { AlerteBase, Enfant } from "./types";

export type TypeAlerte =
  | "retard_grave"
  | "retard"
  | "perdu"
  | "empechement"
  | "aide"
  | "question"
  | "croissance"
  | "specialiste"
  | "aujourdhui"
  | "acte"
  | "pesee"
  | "depistage";

export type Alerte = {
  type: TypeAlerte;
  titre: string;
  detail: string;
  poids: number; // plus c'est haut, plus c'est urgent
  ton: "rouge" | "orange" | "jaune" | "bleu" | "vert";
  /** Alerte de la table alerts (prise en charge, résolution) ; absente pour un simple rappel d'agenda. */
  base?: AlerteBase;
};

export const AGES_DEPISTAGE = [9, 18, 24, 36, 48];

/** Au-delà, un vaccin en retard n'a plus d'alerte dans la base (run_rules, p_lookback_days) : « perdu de vue ». */
const RETARD_PERDU_JOURS = 60;

const INDICATEUR: Record<string, string> = { poids: "le poids", taille: "la taille", imc: "l'IMC" };

/**
 * Alertes de la base (table alerts, sql/17_alertes_risque.sql), déjà filtrées par rôle et par
 * centre : l'application ne les recalcule plus. Le texte affiché vient du dossier (calendrier,
 * dernière mesure calculée par la base).
 */
function alertesDeLaBase(e: Enfant, cal: RendezVous[], uneParType = true): Alerte[] {
  const out: Alerte[] = [];
  const retards = cal.filter((r) => r.joursRetard > 0);
  const croissance = e.croissanceBase;
  for (const a of e.alertesBase ?? []) {
    switch (a.type) {
      case "missed_7d": {
        const pire = retards.find((r) => r.joursRetard >= 7) ?? retards[0];
        out.push({
          type: "retard_grave",
          titre: pire ? `Vaccin manqué depuis ${pire.joursRetard} jours` : "Vaccin manqué depuis plus de 7 jours",
          detail: pire ? `${pire.libelle} : ${pire.manquantes.map((d) => d.nom).join(", ")}. Appeler la famille.` : "Appeler la famille.",
          poids: 90 + Math.min(pire?.joursRetard ?? 7, 60) / 6,
          ton: "rouge",
          base: a,
        });
        break;
      }
      case "reply_unavailable":
        out.push({ type: "empechement", titre: "La famille a un empêchement", detail: "Rappeler la mère pour choisir un autre jour", poids: 88, ton: "rouge", base: a });
        break;
      case "growth_orient":
      case "growth_surveiller":
      case "growth_stagnation": {
        // Une stagnation ouverte bloque la création d'une alerte « à orienter » (règle R7) :
        // le titre suit donc le statut de la dernière mesure, calculé par la base.
        const orienter = a.type === "growth_orient" || croissance?.statut === "a_orienter";
        const stagne = a.type === "growth_stagnation" && !orienter;
        const ind = croissance?.indicateur ? INDICATEUR[croissance.indicateur] : null;
        out.push({
          type: "croissance",
          titre: orienter ? "Croissance : à orienter" : stagne ? "Courbe de poids qui stagne" : "Croissance : à surveiller",
          detail: stagne
            ? croissance?.tendance === "chute"
              ? "Poids en baisse depuis la mesure précédente"
              : "Poids identique depuis plus d'un mois"
            : ind
              ? `${ind[0].toUpperCase()}${ind.slice(1)} sous la ligne ${orienter ? "-3" : "-2"}`
              : "Voir la courbe",
          poids: orienter ? 92 : 75,
          ton: orienter ? "rouge" : "orange",
          base: a,
        });
        break;
      }
      case "birth_cert_missing":
        out.push({ type: "acte", titre: "Pas d'acte de naissance", detail: "Orienter la famille vers l'état civil (gratuit)", poids: 40, ton: "jaune", base: a });
        break;
      case "referral":
        out.push({
          type: "specialiste",
          titre: "Spécialiste : rendez-vous à vérifier",
          detail: "Dépistage « à orienter » : la famille a-t-elle vu le spécialiste ?",
          poids: 80,
          ton: "orange",
          base: a,
        });
        break;
      case "screening_due":
        out.push({ type: "depistage", titre: "Dépistage à faire", detail: "Quelques questions simples sur le développement", poids: 30, ton: "bleu", base: a });
        break;
    }
  }
  if (!uneParType) return out.sort((a, b) => b.poids - a.poids);
  // Une pastille par type : la plus urgente.
  const parType = new Map<TypeAlerte, Alerte>();
  for (const a of out) if ((parType.get(a.type)?.poids ?? -1) < a.poids) parType.set(a.type, a);
  return [...parType.values()];
}

/** Toutes les alertes ouvertes de la base pour cet enfant, une ligne par alerte (pour les traiter). */
export function alertesATraiter(e: Enfant, auJour: string): Alerte[] {
  return alertesDeLaBase(e, calendrierEnfant(e, auJour), false);
}

/**
 * Rappels d'agenda, tirés du calendrier de l'enfant (ce ne sont pas des alertes) : vaccin prévu
 * aujourd'hui, retard de quelques jours (avant l'alerte des 7 jours), enfant perdu de vue,
 * mesure ou dépistage à faire.
 */
function rappels(e: Enfant, cal: RendezVous[], auJour: string, dejaLa: Set<TypeAlerte>): Alerte[] {
  const out: Alerte[] = [];
  const pire = cal.filter((r) => r.joursRetard > 0)[0];
  if (pire && !dejaLa.has("retard_grave")) {
    if (pire.joursRetard > RETARD_PERDU_JOURS) {
      out.push({
        type: "perdu",
        titre: pire.joursRetard > 730 ? "Perdu de vue depuis plus de 2 ans" : `Perdu de vue depuis ${Math.floor(pire.joursRetard / 30)} mois`,
        detail: `${pire.libelle} jamais fait. Visite à domicile.`,
        poids: 45,
        ton: "jaune",
      });
    } else if (pire.joursRetard < 7) {
      out.push({
        type: "retard",
        titre: `Vaccin en retard de ${pire.joursRetard} jour${pire.joursRetard > 1 ? "s" : ""}`,
        detail: `${pire.libelle} : ${pire.manquantes.map((d) => d.nom).join(", ")}`,
        poids: 70 + pire.joursRetard,
        ton: "orange",
      });
    }
  }
  // Demandes des familles (family_requests) : lues seulement par l'agent du centre.
  const demandes = (e.demandes ?? []).filter((d) => !d.traitee);
  if (demandes.some((d) => d.type === "aide")) {
    out.push({
      type: "aide",
      titre: "La mère demande de l'aide",
      detail: "Elle a touché « J'ai besoin d'aide » sur WhatsApp. L'appeler.",
      poids: 96,
      ton: "rouge",
    });
  }
  if (demandes.some((d) => d.type === "question")) {
    out.push({
      type: "question",
      titre: "La mère a une question",
      detail: "Elle a touché « J'ai une question » sur WhatsApp. La rappeler.",
      poids: 82,
      ton: "orange",
    });
  }
  const auj = cal.find((r) => r.statut === "aujourdhui");
  if (auj) {
    out.push({
      type: "aujourdhui",
      titre: "Vaccin prévu aujourd'hui",
      detail: `${auj.libelle} : ${auj.manquantes.map((d) => d.nom).join(", ")}`,
      poids: 60,
      ton: "bleu",
    });
  }
  const m = ageMois(e.naissance, auJour);
  const mesure = mesureDue(e, auJour);
  if (mesure.due) {
    out.push({
      type: "pesee",
      titre: "Mesure à faire",
      detail: `${m < 24 ? "Poids et taille chaque mois" : "Poids et taille tous les 3 mois"}${mesure.depuis !== null ? `, dernière il y a ${mesure.depuis} jours` : ""}`,
      poids: 25,
      ton: "vert",
    });
  }
  const ageCle = AGES_DEPISTAGE.find((a) => m >= a && m < a + 2 && !e.depistages[String(a)]);
  if (ageCle && !dejaLa.has("depistage")) {
    out.push({
      type: "depistage",
      titre: `Dépistage des ${ageCle} mois`,
      detail: "Quelques questions simples sur le développement",
      poids: 30,
      ton: "bleu",
    });
  }
  return out;
}

/**
 * Ce que l'écran affiche pour un enfant : les alertes de la base, puis les rappels d'agenda.
 * L'éducatrice ne reçoit que les alertes qui lui sont destinées (la base filtre) ; pour la
 * croissance, elle voit le résultat de la dernière mesure, calculé par la base.
 */
export function alertesEnfant(e: Enfant, auJour: string, role: "agent" | "educatrice" = "agent"): Alerte[] {
  const cal = calendrierEnfant(e, auJour);
  const base = alertesDeLaBase(e, cal);
  const dejaLa = new Set(base.map((a) => a.type));
  const out = [...base];
  if (role === "educatrice") {
    const s = e.croissanceBase?.statut;
    if ((s === "a_surveiller" || s === "a_orienter") && !dejaLa.has("croissance")) {
      out.push({
        type: "croissance",
        titre: s === "a_orienter" ? "Croissance : à orienter" : "Croissance : à surveiller",
        detail: "Résultat de la dernière mesure. Prévenir les parents.",
        poids: s === "a_orienter" ? 92 : 75,
        ton: s === "a_orienter" ? "rouge" : "orange",
      });
    }
    out.push(...rappels(e, cal, auJour, dejaLa).filter((a) => a.type === "pesee" || a.type === "depistage"));
  } else {
    out.push(...rappels(e, cal, auJour, dejaLa));
  }
  return out.sort((a, b) => b.poids - a.poids);
}

export type EnfantPriorise = {
  enfant: Enfant;
  alertes: Alerte[];
  score: number;
  /** Score de risque d'abandon de la base (v_child_risk) ; null hors du rôle agent. */
  risque: number | null;
  prochain: RendezVous | null;
};

/**
 * Liste classée : d'abord par score de risque d'abandon (vue v_child_risk de la base, agent),
 * puis par urgence des alertes. Sans score (éducatrice), seulement par urgence.
 */
export function prioriser(enfants: Enfant[], auJour: string, role: "agent" | "educatrice" = "agent"): EnfantPriorise[] {
  return enfants
    .map((enfant) => {
      const alertes = alertesEnfant(enfant, auJour, role);
      const score = alertes.reduce((s, a, i) => s + a.poids / (i + 1), 0);
      return { enfant, alertes, score, risque: enfant.risque ?? null, prochain: prochainRdv(enfant, auJour) };
    })
    .sort((a, b) => (b.risque ?? -1) - (a.risque ?? -1) || b.score - a.score);
}

export const TON_CLASSES: Record<Alerte["ton"], { pastille: string; fond: string; texte: string; bord: string }> = {
  rouge: { pastille: "bg-clay-500", fond: "bg-clay-50", texte: "text-clay-800", bord: "border-clay-200" },
  orange: { pastille: "bg-sun-500", fond: "bg-sun-50", texte: "text-sun-900", bord: "border-sun-200" },
  jaune: { pastille: "bg-sun-300", fond: "bg-sun-50", texte: "text-sun-900", bord: "border-sun-200" },
  bleu: { pastille: "bg-sky-500", fond: "bg-sky-50", texte: "text-sky-800", bord: "border-sky-200" },
  vert: { pastille: "bg-leaf-500", fond: "bg-leaf-50", texte: "text-leaf-800", bord: "border-leaf-200" },
};
