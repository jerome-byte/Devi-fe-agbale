// Annonces vocales du pilotage (apps/backend/app/annonces.py, sql/19_annonces.sql).
// Le serveur calcule les familles ciblées ; une personne enregistre, une autre valide.

import { backend } from "./base";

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

const zone = (zoneId: number | null) => (zoneId === null ? "" : `?zone_id=${zoneId}`);

export const cibleAnnonce = (zoneId: number | null) => backend<Cible>(`app/annonces/cible${zone(zoneId)}`);
export const journalAnnonces = () => backend<LigneAnnonce[]>("app/annonces");
export const enregistrerAnnonce = (modele: string, zoneId: number | null) =>
  backend<{ id: string; familles: number }>("app/annonces", "POST", { modele, zone_id: zoneId });
export const validerAnnonce = (id: string) => backend<{ familles: number }>(`app/annonces/${id}/valider`, "POST", {});
export const annulerAnnonce = (id: string) => backend<{ ok: boolean }>(`app/annonces/${id}/annuler`, "POST", {});
