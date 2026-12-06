// Lecture des courbes de croissance de l'OMS, comme dans la formation PCIME :
// 1. marquer le point (âge et mesure, ou taille et poids) ;
// 2. le relier au point précédent ;
// 3. lire sa position par rapport aux lignes de z (tableau « Interprétation des indicateurs de
//    croissance » de l'OMS) et l'allure de la courbe (ligne croisée, chute, courbe plate).
// Les seuils d'action de l'application restent ceux de Gerson (regles_croissance.md) :
// à surveiller sous -2, à orienter sous -3, IMC au-dessus de +2 à surveiller.

import { dateCourte, ecartJours } from "./dates";
import { LIGNES_Z, zOMS, type IndicateurOMS } from "./oms";
import type { Enfant } from "./types";

export type Gravite = "normal" | "risque" | "surveiller" | "orienter";

export const INDICATEURS_OMS: Record<IndicateurOMS, { titre: string; onglet: string; axeX: string; axeY: string; unite: string }> = {
  poids_age: { titre: "Poids-pour-l'âge", onglet: "Poids pour l'âge", axeX: "Âge (mois et années révolus)", axeY: "Poids (kg)", unite: "kg" },
  taille_age: { titre: "Taille couchée/debout-pour-l'âge", onglet: "Taille pour l'âge", axeX: "Âge (mois et années révolus)", axeY: "Taille couchée/debout (cm)", unite: "cm" },
  poids_taille: { titre: "Poids-pour-taille couchée/debout", onglet: "Poids pour la taille", axeX: "Taille couchée/debout (cm)", axeY: "Poids (kg)", unite: "kg" },
  imc_age: { titre: "IMC-pour-l'âge", onglet: "IMC pour l'âge", axeX: "Âge (mois et années révolus)", axeY: "IMC (kg/m²)", unite: "kg/m²" },
};

/** Un point exactement sur une ligne est classé dans la catégorie la moins grave (règle OMS). */
const arrondi = (z: number) => Math.round(z * 100) / 100;

/** « entre les lignes -1 et -2 », « sur la ligne 0 », « en dessous de la ligne -3 ». */
export function positionZ(z: number): string {
  const r = arrondi(z);
  if (r > 3) return "au-dessus de la ligne 3";
  if (r < -3) return "en dessous de la ligne -3";
  if (Number.isInteger(r)) return `sur la ligne ${r}`;
  const bas = Math.floor(r);
  return `entre les lignes ${bas + 1} et ${bas}`;
}

/**
 * Tableau d'interprétation des indicateurs de croissance de l'OMS (z-scores, 0 à 5 ans).
 * Taille pour l'âge : au-dessus de 3, très grand (rarement un problème) ; en dessous de -2,
 * retard de croissance ; de -3, retard sévère. Poids pour l'âge : au-dessus de 1, un problème
 * de croissance est possible, à vérifier avec le poids pour la taille ou l'IMC ; en dessous de
 * -2, insuffisance pondérale ; de -3, sévère. Poids pour la taille et IMC : au-dessus de 1,
 * risque possible de surpoids ; de 2, surpoids ; de 3, obèse ; en dessous de -2, émacié ; de
 * -3, sévèrement émacié. Entre les deux : normal.
 */
export function categorieOMS(indicateur: IndicateurOMS, z: number): { libelle: string; gravite: Gravite } {
  const r = arrondi(z);
  switch (indicateur) {
    case "taille_age":
      if (r < -3) return { libelle: "Retard de croissance sévère", gravite: "orienter" };
      if (r < -2) return { libelle: "Retard de croissance", gravite: "surveiller" };
      if (r > 3) return { libelle: "Très grand pour son âge (rarement un problème)", gravite: "risque" };
      return { libelle: "Normal", gravite: "normal" };
    case "poids_age":
      if (r < -3) return { libelle: "Insuffisance pondérale sévère", gravite: "orienter" };
      if (r < -2) return { libelle: "Insuffisance pondérale", gravite: "surveiller" };
      if (r > 1) return { libelle: "Problème de croissance possible : vérifier le poids pour la taille ou l'IMC", gravite: "risque" };
      return { libelle: "Normal", gravite: "normal" };
    case "poids_taille":
    case "imc_age":
      if (r < -3) return { libelle: "Sévèrement émacié", gravite: "orienter" };
      if (r < -2) return { libelle: "Émacié", gravite: "surveiller" };
      if (r > 3) return { libelle: "Obèse", gravite: "surveiller" };
      if (r > 2) return { libelle: "Surpoids", gravite: "surveiller" };
      if (r > 1) return { libelle: "Risque possible de surpoids", gravite: "risque" };
      return { libelle: "Normal", gravite: "normal" };
  }
}

/** Conduite de l'application (seuils de Gerson), à partir du z de l'indicateur. */
export function conduite(indicateur: IndicateurOMS, z: number): { libelle: string; gravite: Gravite } {
  const r = arrondi(z);
  if (r < -3) return { libelle: "À orienter", gravite: "orienter" };
  if (r < -2) return { libelle: "À surveiller", gravite: "surveiller" };
  if ((indicateur === "imc_age" || indicateur === "poids_taille") && r > 2) return { libelle: "À surveiller (surpoids)", gravite: "surveiller" };
  return { libelle: "Rien à signaler", gravite: "normal" };
}

export type MesureLue = { date: string; z: number };

/** Les mesures de l'enfant qui entrent dans la courbe, avec leur z, de la plus ancienne à la plus récente. */
export function mesuresLues(indicateur: IndicateurOMS, e: Enfant): MesureLue[] {
  const lues: MesureLue[] = [];
  for (const p of [...e.pesees].sort((a, b) => a.date.localeCompare(b.date))) {
    const z = zOMS(indicateur, e.sexe, e.naissance, p);
    if (z !== null) lues.push({ date: p.date, z });
  }
  return lues;
}

/**
 * Allure de la courbe entre les deux dernières mesures (lecture de l'OMS) :
 * - une courbe qui croise une ligne de z peut indiquer un risque ; elle s'interprète selon
 *   l'endroit où elle commence et sa direction (vers la médiane : bon signe) ;
 * - une montée ou une chute brutale (une ligne de z ou plus) est à expliquer ;
 * - une courbe plate (le poids ou la taille n'augmente plus) signale un arrêt de croissance.
 */
export function evolution(
  indicateur: IndicateurOMS,
  e: Enfant,
): { texte: string; gravite: Gravite } | null {
  const pts = [...e.pesees].sort((a, b) => a.date.localeCompare(b.date));
  const lues = mesuresLues(indicateur, e);
  if (lues.length < 2) return lues.length ? { texte: "Une seule mesure : l'allure de la courbe se lit à partir de deux mesures.", gravite: "normal" } : null;
  const der = lues[lues.length - 1];
  const prec = lues[lues.length - 2];
  const jours = ecartJours(prec.date, der.date);

  // Courbe plate : poids (ou taille) qui n'augmente plus.
  if (indicateur === "poids_age" || indicateur === "taille_age") {
    const mesure = (d: string) => {
      const p = pts.find((x) => x.date === d);
      return indicateur === "poids_age" ? p?.poidsKg : p?.tailleCm;
    };
    const a = mesure(prec.date);
    const b = mesure(der.date);
    const delai = indicateur === "poids_age" ? 30 : 90;
    if (a !== undefined && b !== undefined && jours >= delai && b <= a) {
      return {
        texte:
          indicateur === "poids_age"
            ? b < a
              ? "Courbe descendante : l'enfant a perdu du poids depuis la mesure précédente."
              : "Courbe plate : le poids n'a pas augmenté depuis plus d'un mois (stagnation)."
            : "Courbe plate : la taille n'a pas augmenté depuis plus de trois mois.",
        gravite: "surveiller",
      };
    }
  }

  const ecart = der.z - prec.z;
  if (Math.abs(ecart) >= 1) {
    const vers = Math.abs(der.z) < Math.abs(prec.z);
    return {
      texte: `${ecart < 0 ? "Chute" : "Montée"} brutale de ${Math.abs(ecart).toFixed(1).replace(".", ",")} ligne${Math.abs(ecart) >= 2 ? "s" : ""} de z depuis la mesure précédente${vers ? ", vers la médiane" : ""} : à expliquer.`,
      gravite: vers ? "risque" : "surveiller",
    };
  }

  // Lignes croisées sur les six derniers mois (une descente lente se voit sur plusieurs mesures).
  const depart = lues.find((m) => ecartJours(m.date, der.date) <= 183 && m !== der) ?? prec;
  const croisees = LIGNES_Z.filter((k) => (depart.z < k && der.z >= k) || (depart.z > k && der.z <= k));
  // Vers la médiane (0) : la courbe se rapproche de la normale ; en s'en éloignant : risque.
  const versMediane = Math.abs(der.z) < Math.abs(depart.z);
  const depuis = depart === prec ? "depuis la mesure précédente" : `depuis le ${dateCourte(depart.date)}`;
  if (croisees.length) {
    const lignes = croisees.map((k) => (k > 0 ? `+${k}` : String(k))).join(" et ");
    return {
      texte: `${depuis[0].toUpperCase()}${depuis.slice(1)}, la courbe croise la ligne ${lignes} ${der.z < depart.z ? "vers le bas" : "vers le haut"} : ${versMediane ? "elle se rapproche de la médiane, bon signe" : "elle s'éloigne de la médiane, signe de risque"}.`,
      gravite: versMediane ? "normal" : "risque",
    };
  }
  if (depart.z - der.z >= 0.67) {
    return { texte: `La courbe descend lentement ${depuis} (${(depart.z - der.z).toFixed(1).replace(".", ",")} ligne de z) : à surveiller.`, gravite: "risque" };
  }
  return { texte: "La courbe suit les lignes de référence : croissance régulière.", gravite: "normal" };
}
