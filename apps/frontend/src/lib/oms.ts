import tablesPoidsAge from "@/data/oms_poids_age.json";
import tablesPoidsTaille from "@/data/oms_poids_taille.json";
import tablesImc from "@/data/oms_imc_age.json";
import tablesTaille from "@/data/oms_taille_age.json";
import { ageMois, ecartJours } from "./dates";
import type { Enfant, Pesee, Sexe } from "./types";

/**
 * Normes de croissance de l'OMS (2006), de la naissance à 5 ans, en valeurs du z : les quatre
 * courbes des fiches PCIME du Togo (donnees_sante/sources/courbes de croissance.pdf).
 *
 * - Poids pour l'âge : une table, 0 à 60 mois.
 * - Taille pour l'âge et IMC pour l'âge : deux tables, cassure à 2 ans (taille couchée de 0 à
 *   24 mois, debout de 24 à 60 mois).
 * - Poids pour la taille : longueur couchée sous 87 cm (table OMS 0-2 ans), taille debout à
 *   partir de 87 cm (table OMS 2-5 ans), comme la courbe PCIME « Poids-pour-taille
 *   couchée/debout ».
 *
 * Sources : donnees_sante/*.csv (tables OMS officielles), copiées dans src/data/ par
 * scripts/sync-voix.mjs. Règles de l'application : donnees_sante/regles_croissance.md.
 */

export type IndicateurOMS = "poids_age" | "taille_age" | "poids_taille" | "imc_age";

/** Les sept lignes des courbes OMS, de haut en bas. */
export const LIGNES_Z = [3, 2, 1, 0, -1, -2, -3] as const;

/** Taille à partir de laquelle l'enfant est mesuré debout (PCIME) : cassure de la courbe poids pour la taille. */
export const SEUIL_DEBOUT_CM = 87;

type LigneBrute = {
  Month?: number;
  Length?: number;
  Height?: number;
  L: number;
  M: number;
  S: number;
  SD3neg: number;
  SD2neg: number;
  SD1neg: number;
  SD0: number;
  SD1: number;
  SD2: number;
  SD3: number;
};

/** Une ligne de table : abscisse (mois ou cm), paramètres LMS, valeurs des lignes -3 à +3. */
export type LigneOMS = { x: number; L: number; M: number; S: number; sd: Record<(typeof LIGNES_Z)[number], number> };

/** Un morceau continu de courbe (les courbes OMS sont coupées à 2 ans ou à 87 cm). */
export type Segment = { de: number; a: number; lignes: LigneOMS[] };

/**
 * Les lignes de z sont recalculées à partir de L, M et S (comme l'OMS les a obtenues) : les
 * colonnes SD3neg...SD3 des tables sont arrondies au dixième, ce qui dessinait des marches
 * d'escalier sur les courbes presque plates (IMC).
 */
const ligne = (l: LigneBrute): LigneOMS => {
  const sd = {} as LigneOMS["sd"];
  for (const z of LIGNES_Z) sd[z] = l.M * Math.pow(1 + l.L * l.S * z, 1 / l.L);
  return { x: Number(l.Month ?? l.Length ?? l.Height), L: l.L, M: l.M, S: l.S, sd };
};

const POIDS_AGE = tablesPoidsAge as Record<Sexe, LigneBrute[]>;
const TAILLE_AGE = tablesTaille as Record<Sexe, Record<"0-2" | "2-5", LigneBrute[]>>;
const IMC_AGE = tablesImc as Record<Sexe, Record<"0-2" | "2-5", LigneBrute[]>>;
const POIDS_TAILLE = tablesPoidsTaille as Record<Sexe, Record<"couche" | "debout", LigneBrute[]>>;

const segment = (lignes: LigneBrute[], de: number, a: number): Segment => ({
  de,
  a,
  lignes: lignes.map(ligne).filter((l) => l.x >= de && l.x <= a),
});

/** Les morceaux de la courbe de référence, comme sur les fiches PCIME (vides si une table manque). */
export function referenceOMS(indicateur: IndicateurOMS, sexe: Sexe): Segment[] {
  const morceaux =
    indicateur === "poids_age"
      ? [segment(POIDS_AGE[sexe] ?? [], 0, 60)]
      : indicateur === "taille_age"
        ? [segment(TAILLE_AGE[sexe]?.["0-2"] ?? [], 0, 24), segment(TAILLE_AGE[sexe]?.["2-5"] ?? [], 24, 60)]
        : indicateur === "imc_age"
          ? [segment(IMC_AGE[sexe]?.["0-2"] ?? [], 0, 24), segment(IMC_AGE[sexe]?.["2-5"] ?? [], 24, 60)]
          : [
              segment(POIDS_TAILLE[sexe]?.couche ?? [], 45, SEUIL_DEBOUT_CM),
              segment(POIDS_TAILLE[sexe]?.debout ?? [], SEUIL_DEBOUT_CM, 120),
            ];
  return morceaux.filter((s) => s.lignes.length > 1);
}

/**
 * Ligne de table pour une mesure, comme le calcul de la base (sql/04_rules.sql, sql/23) :
 * âge arrondi au mois le plus proche, taille arrondie au demi-centimètre ; table 0-2 ans avant
 * 24 mois, 2-5 ans ensuite ; couché sous 87 cm, debout à partir de 87 cm.
 */
function ligneDeReference(indicateur: IndicateurOMS, sexe: Sexe, age: number, tailleCm?: number): LigneOMS | null {
  if (indicateur === "poids_taille") {
    if (!tailleCm) return null;
    const bande = tailleCm < SEUIL_DEBOUT_CM ? "couche" : "debout";
    const cle = Math.round(tailleCm * 2) / 2;
    const l = (POIDS_TAILLE[sexe]?.[bande] ?? []).find((x) => Number(x.Length ?? x.Height) === cle);
    return l ? ligne(l) : null;
  }
  if (age < 0 || age > 60.5) return null;
  const mois = Math.round(age);
  const table =
    indicateur === "poids_age"
      ? POIDS_AGE[sexe]
      : (indicateur === "taille_age" ? TAILLE_AGE : IMC_AGE)[sexe]?.[age < 24 ? "0-2" : "2-5"];
  const l = (table ?? []).find((x) => x.Month === Math.min(60, mois));
  return l ? ligne(l) : null;
}

/** Valeur d'une ligne de z pour les paramètres LMS : M × (1 + L·S·z)^(1/L). */
const valeurZ = (l: LigneOMS, z: number) => l.M * Math.pow(1 + l.L * l.S * z, 1 / l.L);

/**
 * z-score de l'OMS. Au-delà de ±3, pour les indicateurs de poids (poids pour l'âge, poids pour
 * la taille, IMC), l'OMS prolonge l'écart entre les lignes 2 et 3 au lieu de la formule LMS
 * (« WHO Child Growth Standards, computation of z-scores ») ; la taille pour l'âge reste en LMS.
 */
export function zLMS(l: LigneOMS, y: number, indicateur: IndicateurOMS): number {
  const z = (Math.pow(y / l.M, l.L) - 1) / (l.L * l.S);
  if (indicateur === "taille_age" || Math.abs(z) <= 3) return z;
  if (z > 3) {
    const sd3 = valeurZ(l, 3);
    return 3 + (y - sd3) / (sd3 - valeurZ(l, 2));
  }
  const sd3neg = valeurZ(l, -3);
  return -3 + (y - sd3neg) / (valeurZ(l, -2) - sd3neg);
}

/** Position d'une mesure sur la courbe (x : âge en mois ou taille en cm ; y : poids, taille ou IMC). */
export function pointOMS(indicateur: IndicateurOMS, naissance: string, p: Pesee): { x: number; y: number } | null {
  const age = ageMois(naissance, p.date);
  switch (indicateur) {
    case "poids_age":
      return { x: age, y: p.poidsKg };
    case "taille_age":
      return p.tailleCm ? { x: age, y: p.tailleCm } : null;
    case "imc_age":
      return p.tailleCm ? { x: age, y: Math.round((p.poidsKg / Math.pow(p.tailleCm / 100, 2)) * 10) / 10 } : null;
    case "poids_taille":
      return p.tailleCm ? { x: p.tailleCm, y: p.poidsKg } : null;
  }
}

/** z-score OMS d'une mesure ; null si la mesure n'entre pas dans la courbe (taille absente, après 5 ans...). */
export function zOMS(indicateur: IndicateurOMS, sexe: Sexe, naissance: string, p: Pesee): number | null {
  const pt = pointOMS(indicateur, naissance, p);
  if (!pt) return null;
  const l = ligneDeReference(indicateur, sexe, ageMois(naissance, p.date), p.tailleCm);
  return l ? zLMS(l, pt.y, indicateur) : null;
}

/** z-score du poids pour l'âge (gardé pour les écrans qui l'utilisent déjà). */
export function zScore(sexe: Sexe, mois: number, poids: number): number {
  const l = ligneDeReference("poids_age", sexe, mois);
  return l ? zLMS(l, poids, "poids_age") : 0;
}

export function poidsMedian(sexe: Sexe, mois: number) {
  return ligneDeReference("poids_age", sexe, mois)?.M ?? 0;
}

export type NiveauCroissance = "normal" | "a_surveiller" | "a_orienter" | "inconnu";

export type EtatCroissance = {
  dernierZ: number | null;
  niveau: NiveauCroissance;
  stagnation: boolean;
  detail: string;
};

export const LIBELLE_NIVEAU: Record<NiveauCroissance, string> = {
  normal: "Normal",
  a_surveiller: "À surveiller",
  a_orienter: "À orienter",
  inconnu: "Pas encore mesuré",
};

/** Écart minimum entre deux mesures pour juger une stagnation (regles_croissance.md). */
const ECART_MIN_JOURS = 30;

/**
 * Résultat du poids pour l'âge affiché dans le dossier :
 * - à orienter : z < -3
 * - à surveiller : z < -2, ou stagnation
 * - stagnation : poids identique ou en baisse entre deux mesures espacées d'au moins un mois,
 *   ou chute d'au moins une ligne de z-score
 */
export function etatCroissance(e: Enfant): EtatCroissance {
  const p = [...e.pesees].sort((a, b) => a.date.localeCompare(b.date));
  if (!p.length) return { dernierZ: null, niveau: "inconnu", stagnation: false, detail: "Aucune mesure enregistrée" };
  const der = p[p.length - 1];
  const z = zScore(e.sexe, ageMois(e.naissance, der.date), der.poidsKg);

  let stagnation = false;
  let detail = "";
  const avant = [...p].reverse().find((x) => ecartJours(x.date, der.date) >= ECART_MIN_JOURS);
  if (avant) {
    const zAv = zScore(e.sexe, ageMois(e.naissance, avant.date), avant.poidsKg);
    if (der.poidsKg <= avant.poidsKg) {
      stagnation = true;
      detail = der.poidsKg === avant.poidsKg ? "Poids identique à la mesure précédente" : "Poids en baisse depuis la mesure précédente";
    } else if (zAv - z >= 1) {
      stagnation = true;
      detail = "La courbe a perdu une ligne de z-score";
    }
  }

  const niveau: NiveauCroissance = z < -3 ? "a_orienter" : z < -2 || stagnation ? "a_surveiller" : "normal";
  if (!detail) {
    detail = niveau === "normal" ? "Courbe dans la zone normale" : niveau === "a_orienter" ? "Sous la ligne -3" : "Sous la ligne -2";
  }
  return { dernierZ: Math.round(z * 10) / 10, niveau, stagnation, detail };
}

/** Rythme des mesures : chaque mois de 0 à 2 ans, tous les 3 mois de 2 à 5 ans. */
export function mesureDue(e: Enfant, auJour: string): { due: boolean; depuis: number | null } {
  const m = ageMois(e.naissance, auJour);
  if (m >= 60) return { due: false, depuis: null };
  const der = e.pesees.reduce((x, p) => (p.date > x ? p.date : x), "");
  const depuis = der ? ecartJours(der, auJour) : null;
  const rythme = m < 24 ? 30 : 91;
  return { due: depuis === null ? m >= 1 : depuis >= rythme, depuis };
}
