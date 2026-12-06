// Annonces vocales du pilotage (apps/backend/app/annonces.py, sql/19_annonces.sql).
// Le serveur calcule les familles ciblées ; une personne enregistre, une autre valide.
// Annonce enregistrée au micro et ciblage par âge : sql/33_annonces_enregistrees.sql.

import { backend, backendFichier } from "./base";

/** Code des messages d'une annonce enregistrée au micro (apps/backend/app/audio.py). */
export const MODELE_ENREGISTRE = "annonce_vocale";
export const DUREE_MAX_S = 120;

/** Tranches d'âge proposées au pilotage, en mois révolus. */
export const TRANCHES = [
  { id: "tous", libelle: "Tous les âges", min: null, max: null },
  { id: "0-5", libelle: "Moins de 6 mois", min: 0, max: 5 },
  { id: "6-11", libelle: "6 à 11 mois", min: 6, max: 11 },
  { id: "0-11", libelle: "Moins de 1 an", min: 0, max: 11 },
  { id: "12-23", libelle: "1 à 2 ans", min: 12, max: 23 },
  { id: "24-59", libelle: "2 à 5 ans", min: 24, max: 59 },
  { id: "60-72", libelle: "5 à 6 ans", min: 60, max: 72 },
] as const;
export type Tranche = (typeof TRANCHES)[number];

export function libelleTranche(min: number | null, max: number | null): string | null {
  if (min === null && max === null) return null;
  return TRANCHES.find((t) => t.min === min && t.max === max)?.libelle ?? `${min ?? 0} à ${max ?? 72} mois`;
}

export type Cible = {
  familles: number;
  familles_min: number;
  assez_de_familles: boolean;
  envoyees_7j: number;
  par_semaine: number;
  validation_par_un_autre: boolean;
};

export type LigneAnnonce = {
  id: string;
  modele: string;
  zone_id: number | null;
  zone: string | null;
  age_min_mois: number | null;
  age_max_mois: number | null;
  /** Annonce enregistrée au micro : durée du vocal. */
  duree_s: number | null;
  statut: "brouillon" | "envoyee" | "annulee";
  familles_prevues: number | null;
  familles: number | null;
  cree_par_nom: string | null;
  cree_le: string;
  valide_par_nom: string | null;
  valide_le: string | null;
  annule_par_nom: string | null;
  annule_le: string | null;
  cree_par_moi: boolean;
  ecoutes: number;
};

type Ciblage = { zoneId: number | null; tranche: Tranche };

const corpsCiblage = ({ zoneId, tranche }: Ciblage) => ({ zone_id: zoneId, age_min_mois: tranche.min, age_max_mois: tranche.max });

function requete(c: Ciblage) {
  const q = new URLSearchParams();
  for (const [cle, valeur] of Object.entries(corpsCiblage(c))) if (valeur !== null) q.set(cle, String(valeur));
  return q.size ? `?${q}` : "";
}

/** Enregistrement du navigateur en base64, sans l'en-tête « data: ». */
async function enBase64(audio: Blob): Promise<string> {
  const url = await new Promise<string>((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(lecteur.result as string);
    lecteur.onerror = () => reject(lecteur.error);
    lecteur.readAsDataURL(audio);
  });
  return url.slice(url.indexOf(",") + 1);
}

export const cibleAnnonce = (c: Ciblage) => backend<Cible>(`app/annonces/cible${requete(c)}`);
export const journalAnnonces = () => backend<LigneAnnonce[]>("app/annonces");
export const enregistrerAnnonce = (modele: string, c: Ciblage) =>
  backend<{ id: string; familles: number }>("app/annonces", "POST", { modele, ...corpsCiblage(c) });
export const enregistrerAnnonceVocale = async (audio: Blob, c: Ciblage) =>
  backend<{ id: string; familles: number; duree_s: number }>("app/annonces/enregistrement", "POST", {
    audio: await enBase64(audio),
    ...corpsCiblage(c),
  });
export const vocalAnnonce = (id: string) => backendFichier(`app/annonces/${id}/audio`);
export const validerAnnonce = (id: string) => backend<{ familles: number }>(`app/annonces/${id}/valider`, "POST", {});
export const annulerAnnonce = (id: string) => backend<{ ok: boolean }>(`app/annonces/${id}/annuler`, "POST", {});
